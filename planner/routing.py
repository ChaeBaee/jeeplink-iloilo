from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal
from itertools import pairwise

import networkx as nx
from django.db.models import Prefetch

from .models import FareRule, Route, RouteStop, Stop


@dataclass
class Leg:
    route: Route
    stops: list[Stop]
    terminal: Stop
    distance: Decimal
    rule: FareRule | None

    @property
    def fare(self):
        if self.rule is None:
            return None
        extra = max(Decimal(0), self.distance - self.rule.included_km)
        return (
            self.rule.base
            + extra.to_integral_value(rounding=ROUND_CEILING) * self.rule.extra_per_km
        )


@dataclass
class Trip:
    legs: list[Leg]

    @property
    def transfers(self):
        return len(self.legs) - 1

    @property
    def total(self):
        fares = [leg.fare for leg in self.legs]
        return None if None in fares else sum(fares)

    @property
    def distance(self):
        return sum(leg.distance for leg in self.legs)

    @property
    def stop_count(self):
        return sum(len(leg.stops) - 1 for leg in self.legs)

    def map_data(self):
        return [
            {
                "line": leg.route.line,
                "color": leg.route.color,
                "points": [[float(s.latitude), float(s.longitude), s.name] for s in leg.stops],
            }
            for leg in self.legs
        ]


def build_graph(passenger, date):
    graph = nx.DiGraph()
    visits = RouteStop.objects.filter(stop__is_demo=True).select_related("stop")
    rules = FareRule.objects.filter(passenger=passenger, effective_from__lte=date)
    routes = Route.objects.filter(is_demo=True).prefetch_related(
        Prefetch("visits", queryset=visits, to_attr="ordered"),
        Prefetch("fares", queryset=rules, to_attr="applicable"),
    )
    interchanges = {}
    for route in routes:
        for visit in route.ordered:
            graph.add_node(visit.pk, visit=visit, route=route)
            if visit.stop.transfer:
                others = interchanges.setdefault(visit.stop_id, [])
                for other in others:
                    if graph.nodes[other]["route"].line != route.line:
                        graph.add_edge(other, visit.pk, transfer=True)
                        graph.add_edge(visit.pk, other, transfer=True)
                others.append(visit.pk)
        for a, b in pairwise(route.ordered):
            graph.add_edge(a.pk, b.pk, transfer=False)
    return graph


def make_leg(graph, path):
    route = graph.nodes[path[0]]["route"]
    visits = [graph.nodes[node]["visit"] for node in path]
    return Leg(
        route,
        [v.stop for v in visits],
        route.ordered[-1].stop,
        visits[-1].km - visits[0].km,
        next(iter(route.applicable), None),
    )


def plan(origin, destination, passenger, date, sort="transfers"):
    graph = build_graph(passenger, date)
    trips = []

    def walk(path, change, seen):
        current = path[-1]
        if graph.nodes[current]["visit"].stop_id == destination.pk:
            legs = (
                [make_leg(graph, path)]
                if change is None
                else [make_leg(graph, path[:change]), make_leg(graph, path[change:])]
            )
            trips.append(Trip(legs))
            return

        for node, edge in graph[current].items():
            stop_id = graph.nodes[node]["visit"].stop_id
            if edge["transfer"]:
                # Require a ride before changing, and permit just one change.
                if change is None and len(path) > 1:
                    walk(path + [node], len(path), seen)
            elif stop_id not in seen:
                walk(path + [node], change, seen | {stop_id})

    for node, data in graph.nodes(data=True):
        if data["visit"].stop_id == origin.pk and origin != destination:
            walk([node], None, {origin.pk})

    def rank(trip):
        cost = (trip.total is None, trip.total)
        if sort == "fare":
            return cost, trip.transfers, trip.distance
        return trip.transfers, cost, trip.distance

    return sorted(trips, key=rank)
