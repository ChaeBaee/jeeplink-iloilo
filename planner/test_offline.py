import json
import shutil
import subprocess
from datetime import date
from decimal import Decimal
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.management import call_command
from django.core.serializers.json import DjangoJSONEncoder
from django.test import TestCase

from .fares import puj_estimates
from .models import FareRule, Stop
from .offline import STATIC, document, hundredths, network
from .routing import plan


class OfflineTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_city", stdout=StringIO())
        call_command("seed_demo", stdout=StringIO())

    def test_self_contained_city_document(self):
        response = self.client.get("/offline/?origin=private-search")
        self.assertContains(response, 'id="network"')
        self.assertContains(response, "GT Mall Pavia")
        self.assertContains(response, "Guide map ↗", count=10)
        self.assertContains(response, "View route map", count=33)
        self.assertNotContains(response, "private-search")
        self.assertNotContains(response, "<script src=")
        self.assertNotContains(response, 'rel="stylesheet"')
        self.assertNotContains(response, 'src="/static/')
        data, _ = network()
        self.assertEqual(len(data["services"]), 66)
        self.assertEqual(len({v["code"] for v in data["nodes"]}), 120)
        self.assertTrue(all(v["code"].startswith("c-") for v in data["nodes"]))

    @patch("planner.management.commands.export_offline.document", return_value="planner")
    def test_android_export_creates_missing_build_directories(self, render):
        with TemporaryDirectory() as root, self.settings(BASE_DIR=Path(root)):
            call_command("export_offline", "--android", stdout=StringIO())
            render.assert_called_once_with(android=True)
            target = Path(root) / "build" / "android" / "JeepLink-Iloilo.html"
            self.assertEqual(target.read_text(encoding="utf8"), "planner")

    def test_android_layout_only_in_android_export(self):
        mobile = document(android=True)
        self.assertIn('id="open-pins"', mobile)
        self.assertIn("Per extra km", mobile)
        self.assertNotIn('type="date"', mobile)
        self.assertNotIn("<footer", mobile)
        portable = document()
        self.assertNotIn('id="open-pins"', portable)
        self.assertNotIn('type="date"', portable)

    def test_nearby_network_uses_mapped_city_connections(self):
        response = self.client.get("/nearby-network/")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        landmarks = {n["code"] for n in data["nodes"]}
        self.assertIn("c-ui", data["walks"])
        for start, walks in data["walks"].items():
            self.assertIn(start, landmarks)
            for walk in walks:
                self.assertIn(walk["code"], landmarks)
                self.assertNotEqual(start, walk["code"])
                self.assertTrue(0 < walk["meters"] <= 1000)
                self.assertGreater(len(walk["path"]), 1)
        self.assertContains(self.client.get("/"), 'id="theme"')
        self.assertContains(self.client.get("/fares/"), 'id="theme"')
        self.assertContains(self.client.get("/"), 'id="nearby"')
        self.assertNotContains(self.client.get("/?line=24"), 'id="nearby"')

    def test_nearby_prices_and_transfer_tradeoffs(self):
        if not shutil.which("node"):
            self.skipTest("Install Node.js to test the shared suggestions engine")
        data, _ = network()
        result = subprocess.run(
            ["node", "test_nearby.cjs"],
            cwd=STATIC.parent / "tools",
            input=json.dumps(data, cls=DjangoJSONEncoder),
            text=True,
            capture_output=True,
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_update_on_data_change(self):
        first = self.client.get("/sw.js")
        self.assertEqual(first["Content-Type"], "application/javascript")
        self.assertNotContains(first, "__VERSION__")
        self.assertEqual(first.content, self.client.get("/sw.js").content)
        FareRule.objects.filter(route__is_demo=False).update(base=20)
        self.assertNotEqual(first.content, self.client.get("/sw.js").content)

    def test_offline_plans_match_django(self):
        if not shutil.which("node"):
            self.skipTest("Install Node.js to compare the offline engine with Django")
        data, _ = network()
        stops = {s.code: s for s in Stop.objects.all()}
        cases = []
        expected = []
        for origin, destination, day, passenger, vehicle, sort in [
            ("jaro", "sm", "2026-09-28", "regular", "modern", "transfers"),
            ("cpu", "molo", "2026-11-10", "student", "traditional", "fare"),
            ("gtpavia", "sm", "2026-10-01", "student", "modern", "transfers"),
            ("robpavia", "isatu", "2026-09-27", "regular", "traditional", "fare"),
            ("sm", "robpavia", "2023-01-01", "student", "modern", "fare"),
            ("robpavia", "gtpavia", "2026-12-30", "regular", "modern", "transfers"),
        ]:
            query = dict(
                origin="c-" + origin,
                destination="c-" + destination,
                date=day,
                passenger=passenger,
                vehicle=vehicle,
                sort=sort,
            )
            cases.append(query)
            trips = plan(
                stops[query["origin"]],
                stops[query["destination"]],
                passenger,
                date.fromisoformat(day),
                sort,
                vehicle,
            )
            expected.append(
                [
                    [
                        hundredths(t.distance),
                        hundredths(t.total) if t.total is not None else None,
                        [[leg.route.line, leg.stops[-1].code] for leg in t.legs],
                    ]
                    for t in trips
                ]
            )

        script = """
        const {findTrips, fare} = require('./routing.js');
        const [data, queries] = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
        const options = queries.map(query => findTrips(data, query).map(t =>
          [t.distance,t.total,t.legs.map(l => [l.route.line,l.stops.at(-1).code])]));
        const prices = [400,401,850].map(km => fare(data.rates,km,'2026-09-28','modern','student'));
        console.log(JSON.stringify([options,prices]));
        """
        result = subprocess.run(
            ["node", "-e", script],
            cwd=STATIC,
            input=json.dumps([data, cases], cls=DjangoJSONEncoder),
            text=True,
            capture_output=True,
            check=True,
            timeout=30,
        )
        actual, prices = json.loads(result.stdout)
        self.assertEqual(actual, expected)
        self.assertEqual(
            prices,
            [
                hundredths(puj_estimates(Decimal(km), date(2026, 9, 28))[0]["student"])
                for km in ("4", "4.01", "8.50")
            ],
        )


class UnseededTests(TestCase):
    def test_demo_is_not_cached_as_city_data(self):
        call_command("seed_demo", stdout=StringIO())
        self.assertEqual(self.client.get("/offline/").status_code, 404)
        self.assertEqual(self.client.get("/sw.js").status_code, 404)
        self.assertNotContains(self.client.get("/"), "phone.js")
