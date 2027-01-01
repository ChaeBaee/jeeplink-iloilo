import csv
import json
from decimal import Decimal
from itertools import pairwise
from math import hypot
from urllib.parse import urlparse

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, transaction

from planner.fares import FIRST_GUIDE, INCLUDED_KM, RATES, VEHICLES
from planner.models import FareRule, Route, RouteStop, Stop

DATA = settings.BASE_DIR / "data" / "city"
SOURCE = "LTFRB MC 2023-036 / She Mae Gomez"
PAVIA_SOURCE = "She Mae Gomez / Pavia commuter guides"
LEGANES_SOURCE = "She Mae Gomez / Leganes commuter guides"
REGIONAL_SOURCE = "She Mae Gomez / Provincial commuter guides"
REGIONAL_COLORS = {
    "PD": "#096d79",
    "PL": "#923e69",
    "LD": "#225ca0",
    "LL": "#984927",
    "OA": "#6c4b9a",
    "OD": "#277052",
    "SM": "#9d4333",
    "SB": "#245c8a",
}
PALETTE = ("#00796b", "#7146ac", "#1b62ac", "#ac481e", "#9b3560", "#226833")


def read_csv(name):
    with (DATA / name).open(encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream, strict=True)


def validate_path(edge, previous):
    points = edge["points"]
    if len(points) < 2 or (previous and points[0] != previous):
        raise CommandError("Broken road geometry")
    for lat, lon in points:
        if not (10.65 < lat < 10.85 and 122.415 < lon < 122.62):
            raise CommandError("Point outside the city extract")
    length = sum(hypot(110610 * (a[0] - b[0]), 109390 * (a[1] - b[1])) for a, b in pairwise(points))
    if edge["meters"] < 10 or round(length) != edge["meters"]:
        raise CommandError("Inconsistent segment length")
    return points


def load_network():
    shapes = json.loads((DATA / "paths.json").read_bytes())["lines"]
    lines = list(read_csv("lines.csv"))
    if [r["line"] for r in lines] != [str(i) for i in range(1, 26)] + list(REGIONAL_COLORS):
        raise CommandError(
            "Expected lines 1 through 25 and regional lines PD, PL, LD, LL, OA, OD, SM and SB"
        )

    # Only replace records from this importer. Never overwrite unrelated data.
    existing = Route.objects.filter(
        is_demo=False,
        source__in=(SOURCE, PAVIA_SOURCE, LEGANES_SOURCE, REGIONAL_SOURCE),
        verified_on=None,
    )
    old_stops = list(existing.values_list("visits__stop_id", flat=True))
    existing.delete()
    Stop.objects.filter(
        pk__in=old_stops, is_demo=False, code__startswith="c-", routestop__isnull=True
    ).delete()
    stops = {}
    for item in read_csv("landmarks.csv"):
        key = item["code"]
        stop = Stop(
            code=f"c-{key}",
            name=item["name"],
            latitude=item["latitude"],
            longitude=item["longitude"],
            transfer={"yes": True, "no": False}[item["transfer"]],
        )
        stop.full_clean()
        stop.save()
        stops[key] = stop

    visits = []
    for line in lines:
        number = line["line"]
        guide = urlparse(line["guide"])
        if guide.scheme != "https" or guide.netloc != "shemaegomez.com":
            raise CommandError("Invalid guide link")
        previous = None
        for direction in ("outbound", "return"):
            codes = line[direction].split()
            edges = shapes[number][direction]
            if len(codes) != len(edges) + 1 or len(codes) < 2:
                raise CommandError(f"Shape mismatch on line {number}")
            if previous and codes[0] != line["outbound"].split()[-1]:
                raise CommandError("Mismatched turnaround")
            route = Route(
                line=number,
                direction=direction,
                sign=line["sign"],
                source=LEGANES_SOURCE
                if number in {"LD", "LL"}
                else PAVIA_SOURCE
                if number in {"PD", "PL"}
                else REGIONAL_SOURCE
                if number in REGIONAL_COLORS
                else SOURCE,
                guide_url=line["guide"],
                color=REGIONAL_COLORS[number]
                if number in REGIONAL_COLORS
                else PALETTE[(int(number) - 1) % len(PALETTE)],
            )
            route.full_clean()
            route.save()
            meters = 0
            for i, code in enumerate(codes):
                points = []
                if i:
                    edge = edges[i - 1]
                    if (edge["from"], edge["to"]) != (codes[i - 1], code):
                        raise CommandError(f"Outdated path on line {number}. Rebuild paths.json.")
                    points = validate_path(edge, previous)
                    meters += edges[i - 1]["meters"]
                    previous = points[-1]
                visits.append(
                    RouteStop(
                        route=route,
                        stop=stops[code],
                        sequence=i + 1,
                        path=points,
                        km=Decimal(meters).scaleb(-3).quantize(Decimal("0.01")),
                    )
                )
            for start, matrix in RATES.items():
                for vehicle, label in VEHICLES:
                    if vehicle == "modern" and start == FIRST_GUIDE:
                        label = "Air-conditioned modern PUJ"
                    for passenger, (base, extra) in matrix[vehicle].items():
                        FareRule.objects.create(
                            route=route,
                            vehicle=vehicle,
                            passenger=passenger,
                            effective_from=start,
                            base=base,
                            included_km=INCLUDED_KM,
                            extra_per_km=extra,
                            source=f"LTFRB {label} guide (estimate)",
                        )
    RouteStop.objects.bulk_create(visits)
    return len(stops), len(visits)


class Command(BaseCommand):
    help = "Load the Iloilo City and provincial planning network and local road paths."

    @transaction.atomic
    def handle(self, **options):
        try:
            stops, visits = load_network()
        except (
            KeyError,
            ValueError,
            TypeError,
            IntegrityError,
            ValidationError,
            csv.Error,
            OSError,
        ) as exc:
            raise CommandError(f"City import rolled back. {exc}") from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Loaded 25 city lines and 8 provincial connections, {stops} landmarks and {visits} visits."
            )
        )
