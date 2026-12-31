import csv
import json

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, transaction

from planner.models import FareRule, Route, RouteStop, Stop

DATA = settings.BASE_DIR / "data"


def rows(name, columns):
    with (DATA / f"{name}.csv").open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, strict=True)
        if reader.fieldnames != columns.split():
            raise CommandError(f"Unexpected columns in {name}.csv")
        for row in reader:
            if None in row or None in row.values():
                raise CommandError(f"Malformed {name}.csv row {reader.line_num}")
            if "verified_on" in row:
                if row["verified_on"]:
                    raise CommandError("Demo data cannot be marked verified.")
                row["verified_on"] = None
            yield row


def insert(record):
    record.full_clean()
    record.save()
    return record


class Command(BaseCommand):
    help = "Replace only the demo network from the bundled CSV files."

    @transaction.atomic
    def handle(self, **options):
        try:
            Route.objects.filter(is_demo=True).delete()
            Stop.objects.filter(is_demo=True).delete()
            stops = {}
            for row in rows("stops", "code name latitude longitude transfer"):
                row["transfer"] = {"yes": True, "no": False}[row["transfer"]]
                stops[row["code"]] = insert(Stop(is_demo=True, **row))

            routes = {}
            for row in rows("routes", "line direction sign color source verified_on"):
                routes[row["line"], row["direction"]] = insert(Route(is_demo=True, **row))
            if not routes:
                raise CommandError("No routes found.")

            for row in rows("route_stops", "line direction sequence stop km"):
                route = routes[row.pop("line"), row.pop("direction")]
                insert(RouteStop(route=route, stop=stops[row.pop("stop")], **row))

            paths = json.loads((DATA / "city" / "paths.json").read_bytes())["lines"]
            for route in routes.values():
                visits = list(route.visits.all())
                if len(visits) < 2 or visits[0].km != 0:
                    raise CommandError("Each direction needs at least two stops starting at km 0.")
                edges = paths.get(route.line, {}).get(route.direction, [])
                if [edge["to"] for edge in edges] == [v.stop.code for v in visits[1:]] and edges[0][
                    "from"
                ] == visits[0].stop.code:
                    for v, edge in zip(visits[1:], edges, strict=True):
                        v.path = edge["points"]
                    RouteStop.objects.bulk_update(visits[1:], ["path"])
                for index, visit in enumerate(visits, start=1):
                    if visit.sequence != index or (index > 1 and visit.km <= visits[index - 2].km):
                        raise CommandError(f"Invalid sequence or distance on {route.sign}.")

            fields = "line direction passenger effective_from base included_km extra_per_km source verified_on"
            for row in rows("fares", fields):
                route = routes[row.pop("line"), row.pop("direction")]
                insert(FareRule(route=route, **row))
        except (KeyError, ValidationError, IntegrityError, csv.Error, OSError, ValueError) as exc:
            raise CommandError(f"Invalid demo data. Import rolled back. {exc}") from exc
        self.stdout.write(
            self.style.SUCCESS(f"Loaded {len(stops)} stops and {len(routes)} directions.")
        )
