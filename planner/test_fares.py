from datetime import date
from decimal import Decimal

from django.test import SimpleTestCase

from .fares import EFFECTIVE, puj_estimates


class PUJFareTests(SimpleTestCase):
    def test_minimum_fares(self):
        for km in ["0.01", "3.95", "4.00"]:
            modern, traditional = puj_estimates(Decimal(km), EFFECTIVE)
            self.assertEqual((modern["regular"], modern["student"]), (17, Decimal("13.50")))
            self.assertEqual(
                (traditional["regular"], traditional["student"]), (14, Decimal("11.25"))
            )

    def test_extra_kilometers_and_rounding(self):
        modern, traditional = puj_estimates(Decimal("4.01"), EFFECTIVE)
        self.assertEqual(
            (modern["regular"], modern["student"]), (Decimal("19.50"), Decimal("15.50"))
        )
        self.assertEqual((traditional["regular"], traditional["student"]), (16, Decimal("12.75")))
        self.assertEqual(puj_estimates(Decimal("10"), EFFECTIVE)[0]["regular"], Decimal("31.50"))

    def test_historical_aircon_guide(self):
        before = puj_estimates(Decimal("5"), date(2026, 9, 27))
        self.assertEqual(before[0]["regular"], Decimal("17.25"))
        self.assertEqual(before[0]["student"], Decimal("13.75"))
        self.assertFalse(puj_estimates(Decimal(5), date(2023, 10, 7)))

    def test_standalone_and_legacy_link(self):
        self.assertRedirects(self.client.get("/bus-fares/?km=6"), "/fares/?km=6")
        page = self.client.get("/fares/", {"km": "4", "date": "2026-10-01"})
        for label in (
            "₱17.00",
            "₱13.50",
            "₱14.00",
            "₱11.25",
            "Modern PUJ",
            "Traditional jeepney",
            "LTFRB Region 6",
        ):
            self.assertContains(page, label)
        self.assertNotContains(page, "provincial bus")
        for bad in ("0", "-1", "1001", "NaN", "hi", "1.222"):
            response = self.client.get("/fares/", {"km": bad})
            self.assertIn("km", response.context["form"].errors)
            self.assertFalse(response.context["prices"])
