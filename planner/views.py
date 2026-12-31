from django.core.paginator import Paginator
from django.db.models import Prefetch
from django.shortcuts import render
from django.utils import timezone

from .forms import TripForm
from .models import RouteStop, Stop
from .routing import Leg, Trip, plan, services


def index(request):
    params = request.GET.copy()
    city = services(True).exists()
    if city:
        params.setdefault("origin", "c-jaro")
        params.setdefault("destination", "c-sm")
        for field in ("origin", "destination"):
            if params[field] and not params[field].startswith("c-"):
                params[field] = "c-" + params[field]
    elif not params:
        params.update({"origin": "jaro", "destination": "molo"})
    params.setdefault("date", timezone.localdate().isoformat())
    params.setdefault("passenger", "regular")
    params.setdefault("sort", "transfers")
    form = TripForm(params, city=city)
    ready = city or Stop.objects.filter(is_demo=True).exists()

    selected = params.get("line") if city else None
    visits = RouteStop.objects.select_related("stop")
    if not selected:
        visits = visits.defer("path")
    routes = (
        services(city)
        .order_by("direction")
        .prefetch_related(Prefetch("visits", queryset=visits, to_attr="ordered"))
    )
    routes = sorted(routes, key=lambda r: int(r.line) if city else r.line)
    overview = [r for r in routes if r.line == selected]
    if overview:
        trips = [
            Trip([Leg(r, r.ordered, r.ordered[-1].stop, r.ordered[-1].km, None)]) for r in overview
        ]
    else:
        trips = plan(**form.cleaned_data) if ready and form.is_valid() else []
    page = Paginator(trips, 8).get_page(request.GET.get("page"))
    params.pop("page", None)
    return render(
        request,
        "planner.html",
        {
            "form": form,
            "trips": page,
            "ready": ready,
            "routes": routes,
            "city": city,
            "overview": overview,
            "query": params.urlencode(),
            "maps": [trip.map_data() for trip in page],
        },
    )
