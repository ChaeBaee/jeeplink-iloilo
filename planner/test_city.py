from datetime import date
from decimal import Decimal
from io import StringIO
from itertools import pairwise

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from .management.commands.seed_city import validate_path
from .models import Route, Stop
from .routing import plan


class CityTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_city", stdout=StringIO())
        cls.stops = {s.code[2:]: s for s in Stop.objects.all()}

    def trips(self, a, b, passenger="regular"):
        return plan(self.stops[a], self.stops[b], passenger, date(2026, 1, 1))

    def test_coverage_and_continuity(self):
        self.assertEqual(len(self.stops), 120)
        routes = Route.objects.prefetch_related("visits")
        self.assertEqual(
            {r.line for r in routes},
            {str(i) for i in range(1, 26)} | {"PD", "PL", "LD", "LL", "OA", "OD", "SM", "SB"},
        )
        self.assertEqual(len(routes), 66)
        for route in routes:
            self.assertTrue(route.guide_url.startswith("https://shemaegomez.com/"))
            visits = list(route.visits.all())
            self.assertFalse(visits[0].path)
            for a, b in pairwise(visits):
                self.assertGreater(b.km, a.km)
                self.assertGreaterEqual(len(b.path), 2)
                if a.path:
                    self.assertEqual(a.path[-1], b.path[0])

    def test_route_14_uses_el_98(self):
        for route in Route.objects.filter(line="14"):
            stops = {v.stop.code for v in route.visits.all()}
            self.assertIn("c-savemore", stops)
            self.assertFalse(stops & {"c-sm", "c-hyper", "c-strata"})

    def test_direct_lines_and_mapped_fare(self):
        trips = self.trips("jaro", "sm")
        self.assertEqual(
            {t.legs[0].route.line for t in trips if not t.transfers}, {"6", "21", "LD"}
        )
        self.assertEqual(trips[0].total, Decimal(15))
        self.assertEqual(self.trips("jaro", "sm", "student")[0].total, Decimal(12))
        data = trips[0].map_data()[0]
        self.assertGreater(len(data["path"]), len(data["points"]) * 3)
        self.assertEqual(data["points"][0][:2], data["path"][0])
        self.assertEqual(data["points"][-1][:2], data["path"][-1])

    def test_leganes_corridors(self):
        for a, b, line in [
            ("leganes", "sm", "LD"),
            ("strata", "leganes", "LD"),
            ("leganes", "isatu", "LL"),
            ("plazapaz", "leganes", "LL"),
        ]:
            self.assertIn(line, [t.legs[0].route.line for t in self.trips(a, b) if not t.transfers])

    def test_guide_connections(self):
        for a, b, code in [
            ("pureoton", "atria", "OA"),
            ("cabanbanan", "upv", "OD"),
            ("sanmiguel", "festive", "SM"),
            ("barbara", "super", "SB"),
            ("paviaplaza", "isatu", "PL"),
            ("hibao", "jaro", "14"),
            ("rj", "bitoon", "16"),
            ("festive", "libertad", "5"),
        ]:
            self.assertIn(code, [t.legs[0].route.line for t in self.trips(a, b) if not t.transfers])

    def test_no_trip_date_control(self):
        for url in ("/", "/fares/", "/offline/"):
            self.assertNotContains(self.client.get(url), 'type="date"')

    def test_connections(self):
        trips = self.trips("cpu", "molo")
        self.assertTrue(trips)
        for trip in trips:
            self.assertEqual(trip.transfers, 1)
            a, b = trip.legs
            self.assertTrue(a.stops[-1].transfer)
            self.assertEqual(a.stops[-1], b.stops[0])
            self.assertNotEqual(a.route.line, b.route.line)
            self.assertGreaterEqual(trip.total, 30)

    def test_continuation_across_downtown(self):
        direct = [t for t in self.trips("sunburst", "ui") if not t.transfers]
        leg = next(t.legs[0] for t in direct if t.legs[0].route.line == "25")
        self.assertEqual([s.code for s in leg.stops], ["c-sunburst", "c-libertad", "c-ui"])
        self.assertGreater(leg.distance, 0)
        self.assertGreater(len(leg.map_data()["path"]), 3)

    def test_each_direction_in_directory(self):
        for i in [*range(1, 26), "PD", "PL", "LD", "LL", "OA", "OD", "SM", "SB"]:
            response = self.client.get("/", {"line": i})
            self.assertEqual(len(response.context["maps"]), 2)
            self.assertContains(response, f"Route {i} ·")
            self.assertContains(response, "Ride guide")
            self.assertNotContains(response, "Fare unavailable for this passenger")

    def test_repeatable_and_separate(self):
        unrelated = Stop.objects.create(
            code="c-unrelated", name="Private", latitude=10, longitude=122
        )
        call_command("seed_demo", stdout=StringIO())
        call_command("seed_city", stdout=StringIO())
        self.assertTrue(Stop.objects.filter(pk=unrelated.pk).exists())
        self.assertEqual(Route.objects.count(), 70)
        response = self.client.get("/")
        self.assertNotContains(response, "Demo data")
        self.assertNotContains(response, "JeepLink sample fares")
        self.assertNotContains(response, "Private")
        self.assertContains(response, "25 city routes")

    def test_pavia_boarding_areas(self):
        for origin in ["gtpavia", "robpavia"]:
            for dest, expected in [
                ("sm", {"4", "PD"}),
                ("isatu", {"22", "PL"}),
                ("libertad", {"3"}),
                ("festive", {"4"}),
            ]:
                direct = {t.legs[0].route.line for t in self.trips(origin, dest) if not t.transfers}
                self.assertTrue(expected <= direct, (origin, dest, direct))
            for dest, expected in [("cpu", "3"), ("strata", "4"), ("plazapaz", "PL")]:
                self.assertIn(
                    expected,
                    [t.legs[0].route.line for t in self.trips(dest, origin) if not t.transfers],
                )
        self.assertFalse(self.trips("gtpavia", "robpavia"))

    def test_city_fare_change_and_puj_comparison(self):
        params = {"origin": "jaro", "destination": "sm", "date": "2026-09-27"}
        before = self.client.get("/", params)
        self.assertEqual(before.context["trips"][0].total, Decimal(15))
        self.assertEqual(before.context["trips"][0].alternate_total, Decimal(13))
        params.update(date="2026-09-28", passenger="student")
        after = self.client.get("/", params)
        trip = after.context["trips"][0]
        self.assertEqual(trip.total, Decimal("13.50"))
        self.assertEqual(trip.alternate_total, Decimal("11.25"))
        self.assertContains(after, "Traditional estimate")
        self.assertNotContains(after, "Bus fares")
        params.update(passenger="regular")
        self.assertEqual(self.client.get("/", params).context["trips"][0].total, Decimal(17))

    def test_pavia_prices_and_vehicle_switch(self):
        for start in ("gtpavia", "robpavia"):
            params = {"origin": start, "destination": "sm", "date": "2026-12-31", "sort": "fare"}
            for passenger in ("regular", "student"):
                params["passenger"] = passenger
                choices = {}
                for vehicle in ("modern", "traditional"):
                    params["vehicle"] = vehicle
                    page = self.client.get("/", params)
                    trips = list(page.context["trips"])
                    self.assertEqual([t.total for t in trips], sorted(t.total for t in trips))
                    choices[vehicle] = {t.legs[0].route.line: t for t in trips if not t.transfers}
                    self.assertEqual(set(choices[vehicle]), {"PD", "SB", "4"})
                    self.assertContains(page, f"vehicle={vehicle}")
                for code, modern in choices["modern"].items():
                    traditional = choices["traditional"][code]
                    self.assertEqual(modern.total, traditional.alternate_total)
                    self.assertEqual(traditional.total, modern.alternate_total)
                    self.assertLess(traditional.total, modern.total)
                    self.assertEqual(modern.map_data(), traditional.map_data())
                if passenger == "regular":
                    self.assertEqual(choices["modern"]["PD"].total, Decimal("21.75"))
                    self.assertEqual(choices["modern"]["4"].total, Decimal("24.25"))

    def test_both_fares_on_each_leg(self):
        trips = plan(
            self.stops["cpu"],
            self.stops["molo"],
            "student",
            date(2026, 10, 1),
            vehicle="traditional",
        )
        self.assertTrue(trips)
        for trip in trips:
            self.assertEqual(trip.transfers, 1)
            self.assertEqual(trip.total, sum(leg.fare for leg in trip.legs))
            self.assertEqual(trip.alternate_total, sum(leg.alternate_fare for leg in trip.legs))
            self.assertTrue(all(leg.rule.vehicle == "traditional" for leg in trip.legs))
            self.assertGreater(trip.alternate_total, trip.total)

    def test_rejects_corrupt_paths(self):
        with self.assertRaises(CommandError):
            validate_path(
                {"meters": 100, "points": [[10.71, 122.56], [10.711, 122.56]]}, [10.7, 122.5]
            )
        with self.assertRaises(CommandError):
            validate_path({"meters": 3, "points": [[10.71, 122.56], [10.711, 122.56]]}, None)
