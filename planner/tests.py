from datetime import date
from decimal import Decimal
from io import StringIO
from pathlib import Path
from shutil import copytree
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from .management.commands import seed_demo
from .models import FareRule, Route, RouteStop, Stop
from .routing import plan

DAY = date(2026, 1, 1)


def seed():
    call_command("seed_demo", stdout=StringIO())


class PlannerTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        seed()
        cls.jaro = Stop.objects.get(code="jaro")
        cls.molo = Stop.objects.get(code="molo")
        cls.villa = Stop.objects.get(code="villa")

    def test_direct(self):
        trip = plan(self.jaro, self.molo, "regular", DAY)[0]
        self.assertEqual(trip.transfers, 0)
        self.assertEqual(trip.total, Decimal("20.00"))
        self.assertEqual(trip.legs[0].route.sign, "Jaro – Molo")
        self.assertEqual(trip.stop_count, 4)
        self.assertEqual(trip.map_data()[0]["points"][0][-1], "Jaro Plaza")

    def test_change_and_two_fares(self):
        (trip,) = plan(self.jaro, self.villa, "student", DAY)
        self.assertEqual(trip.transfers, 1)
        first, second = trip.legs
        self.assertEqual(first.stops[-1].name, "SM City Iloilo")
        self.assertEqual(first.stops[-1], second.stops[0])
        self.assertEqual(first.fare, Decimal("11.20"))
        self.assertEqual(second.fare, Decimal("16.80"))
        self.assertEqual(trip.total, Decimal("28.00"))
        response = self.client.get(
            "/", {"origin": "jaro", "destination": "villa", "passenger": "student"}
        )
        for text in [
            "Transfer at SM City Iloilo",
            "₱11.20",
            "₱16.80",
            "₱28.00",
            "Get off at Villa Plaza",
        ]:
            self.assertContains(response, text)

    def test_return_uses_its_own_sequence(self):
        trip = plan(self.molo, self.jaro, "regular", DAY)[0]
        self.assertEqual(trip.legs[0].route.direction, "return")
        self.assertEqual(trip.distance, Decimal("6.5"))

    def test_no_implicit_reverse(self):
        Route.objects.filter(line="A1", direction="return").delete()
        self.assertFalse(plan(self.molo, self.jaro, "student", DAY))

    def test_shared_stop_does_not_authorize_transfer(self):
        Stop.objects.update(transfer=False)
        self.assertFalse(plan(self.jaro, self.villa, "regular", DAY))
        response = self.client.get("/", {"origin": "jaro", "destination": "villa"})
        self.assertContains(response, "No matching trip")
        self.assertContains(response, "Try another landmark")

    def test_effective_date_inclusive(self):
        rule = FareRule.objects.get(
            route__line="A1", route__direction="outbound", passenger="regular"
        )
        rule.pk = None
        rule.effective_from = DAY
        rule.base = Decimal("17.50")
        rule.save()
        before = plan(self.jaro, self.molo, "regular", date(2025, 12, 31))
        self.assertEqual(before[0].total, Decimal("20"))
        self.assertEqual(plan(self.jaro, self.molo, "regular", DAY)[0].total, Decimal("23.50"))

    def test_no_fare_before_first_rule(self):
        response = self.client.get(
            "/", {"origin": "jaro", "destination": "molo", "date": "2024-01-01"}
        )
        self.assertContains(response, "Fare unavailable")
        self.assertNotContains(response, "₱0.00")

    def test_missing_leg_cannot_win(self):
        FareRule.objects.filter(route__line="B2").delete()
        direct, connecting = plan(self.jaro, self.molo, "regular", DAY, "fare")
        self.assertEqual(direct.total, Decimal("20"))
        self.assertIsNone(connecting.total)
        self.assertIsNotNone(connecting.legs[0].fare)
        self.assertIsNone(connecting.legs[1].fare)

    def test_known_total_precedes_incomplete_direct(self):
        FareRule.objects.filter(route__line="A1").delete()
        sm = Stop.objects.get(code="sm")
        first, second = plan(sm, self.molo, "regular", DAY, "fare")
        self.assertEqual(first.total, Decimal("13"))
        self.assertIsNone(second.total)

    def test_sort_order(self):
        FareRule.objects.filter(route__line="A1").update(extra_per_km=9)
        self.assertEqual(plan(self.jaro, self.molo, "regular", DAY)[0].transfers, 0)
        self.assertEqual(plan(self.jaro, self.molo, "regular", DAY, "fare")[0].transfers, 1)

    def test_default_and_invalid_searches(self):
        response = self.client.get("/")
        for text in ["Demo data", "JeepLink sample routes", "JeepLink sample fares", "Unverified"]:
            self.assertContains(response, text)
        response = self.client.get("/", {"origin": "jaro", "destination": "jaro"})
        self.assertContains(response, "Choose a different destination")
        response = self.client.get(
            "/", {"origin": "missing", "destination": "molo", "passenger": "bad"}
        )
        self.assertFalse(response.context["trips"])
        self.assertIn("origin", response.context["form"].errors)
        self.assertIn("passenger", response.context["form"].errors)

    def test_seed_is_repeatable_and_isolated(self):
        real = Stop.objects.create(code="separate", name="Separate", latitude=10, longitude=122)
        seed()
        self.assertTrue(Stop.objects.filter(pk=real.pk).exists())
        self.assertNotContains(self.client.get("/"), "Separate")
        self.assertEqual(Stop.objects.filter(is_demo=True).count(), 8)
        self.assertEqual(Route.objects.count(), 4)
        self.assertEqual(RouteStop.objects.count(), 20)
        self.assertEqual(FareRule.objects.count(), 8)

    def test_invalid_import_rolls_back(self):
        with TemporaryDirectory() as directory:
            data = Path(directory) / "bad"
            copytree(seed_demo.DATA, data)
            csv = data / "route_stops.csv"
            csv.write_text(csv.read_text().replace("festive,2", "festive,0"))
            with patch.object(seed_demo, "DATA", data), self.assertRaises(CommandError):
                seed()
        self.assertTrue(Stop.objects.filter(pk=self.jaro.pk).exists())
        self.assertEqual(RouteStop.objects.count(), 20)


class EmptyTests(TestCase):
    def test_setup_hint(self):
        self.assertContains(self.client.get("/"), "No stops loaded yet")
