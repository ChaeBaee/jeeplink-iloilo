"""A self-contained public city planner for the service worker and file downloads."""

import base64
import json
from decimal import Decimal
from hashlib import sha256

from django.conf import settings
from django.http import Http404, HttpResponse, JsonResponse
from django.template.loader import render_to_string
from django.views.decorators.cache import cache_control
from django.views.decorators.gzip import gzip_page

from .fares import INCLUDED_KM, LOCAL_URL, MATRIX_URL, RATES, VEHICLES
from .forms import TripForm
from .models import FareRule, Stop
from .routing import service_graph

STATIC = settings.BASE_DIR / "static"


def hundredths(amount):
    return int(Decimal(amount) * 100)


def network():
    # Export the same directed links, transfers and through rides used by plan().
    graph = service_graph(True, FareRule.objects.all())
    routes = {}
    nodes = []
    indices = {node: i for i, node in enumerate(graph)}
    for key, data in graph.nodes(data=True):
        route, visit = data["route"], data["visit"]
        routes[route.pk] = route
        # Preserve traversal order so tied fares and distances keep the same ranking.
        links = [
            [indices[target], None if edge["transfer"] else hundredths(edge["km"])]
            for target, edge in graph[key].items()
        ]
        nodes.append(
            {
                "code": visit.stop.code,
                "name": visit.stop.name,
                "route": route.pk,
                "path": visit.path,
                "links": links,
            }
        )

    if not nodes:
        raise Http404("Run seed_city to enable the offline planner.")

    services = {}
    for key, route in routes.items():
        services[key] = {
            "line": route.line,
            "sign": route.sign,
            "color": route.color,
            "direction": route.get_direction_display(),
            "terminal": route.ordered[-1].stop.name,
            "distance": hundredths(route.ordered[-1].km),
            "visits": [indices[v.pk] for v in route.ordered],
            "rules": [
                [
                    r.effective_from,
                    r.vehicle,
                    r.passenger,
                    hundredths(r.included_km),
                    hundredths(r.base),
                    hundredths(r.extra_per_km),
                ]
                for r in route.applicable
            ],
        }
    rates = [
        [start, vehicle, passenger, INCLUDED_KM * 100, hundredths(base), hundredths(extra)]
        for start, matrix in sorted(RATES.items(), reverse=True)
        for vehicle, prices in matrix.items()
        for passenger, (base, extra) in prices.items()
    ]
    directory = sorted(routes.values(), key=lambda r: (r.line.zfill(3), r.direction))
    walks = json.loads((settings.BASE_DIR / "data/city/walks.json").read_bytes())["nearby"]
    return {"nodes": nodes, "services": services, "rates": rates, "walks": walks}, directory


@gzip_page
@cache_control(private=True, max_age=300)
def nearby_network(request):
    data, _ = network()
    return JsonResponse(data, json_dumps_params={"separators": (",", ":")})


def inline_asset(name):
    content = (STATIC / name).read_text(encoding="utf8")
    return content.split("/*# sourceMappingURL=")[0].split("//# sourceMappingURL=")[0]


def svg(name):
    return "data:image/svg+xml;base64," + base64.b64encode((STATIC / name).read_bytes()).decode()


def comparison():
    """Keep the conflicting published alignment out of the routing graph."""
    paths = json.loads((settings.BASE_DIR / "data/city/paths.json").read_bytes())["lines"][
        "14-guide"
    ]
    names = dict(Stop.objects.filter(code__startswith="c-").values_list("code", "name"))
    result = []
    for direction, edges in paths.items():
        stops = [{"name": names["c-" + edges[0]["from"]], "path": []}]
        stops.extend({"name": names["c-" + edge["to"]], "path": edge["points"]} for edge in edges)
        distance = round(sum(edge["meters"] for edge in edges) / 10)
        route = {
            "line": "14",
            "sign": "Hibao-an – Jaro via SM City · Guide only",
            "direction": direction.title(),
            "color": "#7146ac",
        }
        result.append(
            {
                "distance": distance,
                "legs": [
                    {
                        "route": route,
                        "stops": stops,
                        "terminal": stops[-1]["name"],
                        "distance": distance,
                    }
                ],
            }
        )
    return result


def document(android=False):
    data, routes = network()
    data["comparison"] = comparison()
    return render_to_string(
        "planner.html",
        {
            "offline": True,
            "android": android,
            "city": True,
            "ready": True,
            "form": TripForm(city=True),
            "routes": routes,
            "network": data,
            "atlas": json.loads((settings.BASE_DIR / "data/city/atlas.json").read_bytes()),
            "matrix_url": MATRIX_URL,
            "local_url": LOCAL_URL,
            "vehicles": VEHICLES,
            "logo": svg("jeep.svg"),
            "skyline": svg("city.svg"),
            "styles": "\n".join(
                inline_asset(p)
                for p in (
                    "vendor/bootstrap/bootstrap.min.css",
                    "vendor/leaflet/leaflet.css",
                    "app.css",
                    *(["android.css"] if android else []),
                )
            ),
            "scripts": "\n".join(
                inline_asset(p)
                for p in (
                    "vendor/leaflet/leaflet.js",
                    "atlas.js",
                    "pin-route.js",
                    "planner.js",
                    "routing.js",
                    "nearby.js",
                    *(["android.js"] if android else []),
                    "offline.js",
                )
            ),
            "licenses": "\n".join(
                p.read_text(encoding="utf8")
                for p in (
                    settings.BASE_DIR / "LICENSE",
                    STATIC / "vendor/bootstrap/LICENSE",
                    STATIC / "vendor/leaflet/LICENSE",
                )
            ),
        },
    )


def offline(request):
    return HttpResponse(document(), headers={"Cache-Control": "no-cache"})


def worker(request):
    # A changed fare, path, template or bundled script triggers a fresh install.
    version = sha256(document().encode()).hexdigest()[:20]
    script = inline_asset("sw.js").replace("__VERSION__", version)
    return HttpResponse(
        script, content_type="application/javascript", headers={"Cache-Control": "no-cache"}
    )
