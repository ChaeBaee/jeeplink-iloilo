from dataclasses import dataclass
from decimal import Decimal
from itertools import pairwise

import networkx as nx
from django.db.models import Prefetch

from .fares import estimate
from .models import FareRule, Route, RouteStop, Stop


@dataclass
class Leg:
    route: Route
    visits: list[RouteStop]
    terminal: Stop
    distance: Decimal
    rule: FareRule | None
    alternate_rule: FareRule | None = None

    @property
    def stops(self):
        return [v.stop for v in self.visits]

    @property
    def fare(self):
        return self.price(self.rule)

    @property
    def alternate_fare(self):
        return self.price(self.alternate_rule)

    def price(self, rule):
        if rule is None:
            return None
        return estimate(
            self.distance,
            rule.included_km,
            rule.base,
            rule.extra_per_km,
            quarter=bool(self.route.guide_url),
        )

    def map_data(self):
        segments = [v.path for v in self.visits[1:]]
        if all(segments):
            path = [segments[0][0]] + [p for segment in segments for p in segment[1:]]
            markers = [path[0]] + [segment[-1] for segment in segments]
        else:
            path = []
            markers = [[float(s.latitude), float(s.longitude)] for s in self.stops]
        return {
            "line": self.route.line,
            "color": self.route.color,
            "path": path,
            "points": [[*xy, s.name] for xy, s in zip(markers, self.stops, strict=True)],
        }


@dataclass
class Trip:
    legs: list[Leg]

    @property
    def transfers(self):
        return len(self.legs) - 1

    @property
    def alternate_total(self):
        fares = [leg.alternate_fare for leg in self.legs]
        return None if None in fares else sum(fares)

    @property
    def total(self):
        fares = [leg.fare for leg in self.legs]
        return None if None in fares else sum(fares)

    @property
    def distance(self):
        return sum(leg.distance for leg in self.legs)

    @property
    def stop_count(self):
        return sum(len(leg.visits) - 1 for leg in self.legs)

    def map_data(self):
        return [leg.map_data() for leg in self.legs]


def services(city):
    if city:
        return Route.objects.filter(is_demo=False).exclude(guide_url="")
    return Route.objects.filter(is_demo=True)


def build_graph(passenger, date, city=False):
    rules = FareRule.objects.filter(passenger=passenger, effective_from__lte=date)
    return service_graph(city, rules)


def service_graph(city, rules):
    graph = nx.DiGraph()
    visits = RouteStop.objects.filter(stop__is_demo=not city).select_related("stop")
    routes = services(city).prefetch_related(
        Prefetch("visits", queryset=visits, to_attr="ordered"),
        Prefetch("fares", queryset=rules, to_attr="applicable"),
    )
    interchanges = {}
    outbound = {}
    for route in routes.order_by("direction", "line"):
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
            graph.add_edge(a.pk, b.pk, transfer=False, km=b.km - a.km)
        # A city line is one ordered circuit split at a landmark for display.
        # Continue across that point, without reversing or crossing the depot.
        if city and route.ordered and not route.is_provincial:
            if route.direction == "outbound":
                outbound[route.line] = route.ordered[-1]
            elif route.line in outbound and len(route.ordered) > 1:
                end = outbound[route.line]
                first, second = route.ordered[:2]
                if end.stop_id == first.stop_id:
                    graph.add_edge(end.pk, second.pk, transfer=False, km=second.km)
    return graph


def make_leg(graph, path, vehicle):
    route = graph.nodes[path[0]]["route"]
    visits = [graph.nodes[node]["visit"] for node in path]
    terminal = graph.nodes[path[-1]]["route"].ordered[-1].stop
    distance = sum(graph[a][b]["km"] for a, b in pairwise(path))
    selected = next((r for r in route.applicable if r.vehicle == vehicle), None)
    alternate = next((r for r in route.applicable if r.vehicle != vehicle), None)
    return Leg(route, visits, terminal, distance, selected, alternate)


def plan(origin, destination, passenger, date, sort="transfers", vehicle="modern"):
    if origin.is_pavia and destination.is_pavia:
        return []
    graph = build_graph(passenger, date, city=not origin.is_demo)
    options = {}

    def walk(path, change):
        current = path[-1]
        if graph.nodes[current]["visit"].stop_id == destination.pk:
            legs = (
                [make_leg(graph, path, vehicle)]
                if change is None
                else [
                    make_leg(graph, path[:change], vehicle),
                    make_leg(graph, path[change:], vehicle),
                ]
            )
            trip = Trip(legs)
            # A loop may pass the same landmark twice. Prefer the shorter
            # boarding opportunity for each line combination and interchange.
            key = tuple((leg.route.line, leg.visits[-1].stop_id) for leg in legs)
            if key not in options or trip.distance < options[key].distance:
                options[key] = trip
            return

        for node, edge in graph[current].items():
            if edge["transfer"]:
                if (
                    change is None
                    and len(path) > 1
                    and graph.nodes[node]["visit"].stop_id != origin.pk
                ):
                    walk(path + [node], len(path))
            elif graph.nodes[node]["visit"].stop_id != origin.pk:
                walk(path + [node], change)

    for node, data in graph.nodes(data=True):
        if data["visit"].stop_id == origin.pk and origin != destination:
            walk([node], None)

    def rank(trip):
        total = trip.total
        cost = (total is None, total)
        if sort == "fare":
            return cost, trip.transfers, trip.distance
        return trip.transfers, cost, trip.distance

    return sorted(options.values(), key=rank)
