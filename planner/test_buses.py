from datetime import date
from decimal import Decimal

from django.test import SimpleTestCase

from .fares import EFFECTIVE, bus_estimates


class BusTests(SimpleTestCase):
    def test_base_rates(self):
        rows = bus_estimates(Decimal(5), EFFECTIVE)
        self.assertEqual(len(rows), 6)
        self.assertEqual((rows[0]["regular"], rows[0]["student"]), (15, 12))
        self.assertEqual((rows[1]["regular"], rows[1]["student"]), (18, Decimal("14.50")))
        self.assertEqual(rows[2]["regular"], 12)
        self.assertEqual(rows[3]["regular"], Decimal("12.25"))

    def test_extra_distance_and_dates(self):
        rows = bus_estimates(Decimal("5.01"), EFFECTIVE)
        self.assertEqual(rows[0]["regular"], Decimal("17.50"))
        self.assertEqual(rows[1]["student"], Decimal("17.00"))
        self.assertFalse(bus_estimates(Decimal("7"), date(2026, 9, 27)))

    def test_calculator_with_no_database(self):
        page = self.client.get("/bus-fares/", {"km": "10.00", "date": "2026-10-01"})
        self.assertContains(page, "₱27.50")
        self.assertContains(page, "₱33.00")
        self.assertContains(page, "Ordinary provincial")
        for bad in ("0", "-1", "1001", "NaN", "hi", "1.222"):
            response = self.client.get("/bus-fares/", {"km": bad})
            self.assertIn("km", response.context["form"].errors)
            self.assertFalse(response.context["prices"])
