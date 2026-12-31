from django.core.paginator import Paginator
from django.db.models import Prefetch
from django.shortcuts import render
from django.utils import timezone

from .fares import EFFECTIVE, MATRIX_URL, bus_estimates
from .forms import BusFareForm, TripForm
from .models import RouteStop, Stop
from .routing import Leg, Trip, plan, services


def bus_fares(request):
    params = request.GET.copy()
    params.setdefault("km", "5")
    params.setdefault("date", timezone.localdate().isoformat())
    form = BusFareForm(params)
    prices = (
        bus_estimates(form.cleaned_data["km"], form.cleaned_data["date"]) if form.is_valid() else []
    )
    return render(
        request,
        "buses.html",
        {"form": form, "prices": prices, "matrix_url": MATRIX_URL, "effective": EFFECTIVE},
    )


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
    routes = sorted(routes, key=lambda r: (0, int(r.line)) if r.line.isdigit() else (1, r.line))
    overview = [r for r in routes if r.line == selected]
    if overview:
        trips = [
            Trip([Leg(r, r.ordered, r.ordered[-1].stop, r.ordered[-1].km, None)]) for r in overview
        ]
    else:
        trips = plan(**form.cleaned_data) if ready and form.is_valid() else []
    page = Paginator(trips, 8).get_page(request.GET.get("page"))
    pavia = form.is_valid() and (
        form.cleaned_data["origin"].is_pavia or form.cleaned_data["destination"].is_pavia
    )
    if city and not overview and form.is_valid():
        for trip in page:
            for leg in trip.legs:
                leg.bus_comparison = bus_estimates(leg.distance, form.cleaned_data["date"])[:4]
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
            "pavia": pavia,
            "matrix_url": MATRIX_URL,
            "effective": EFFECTIVE,
            "overview": overview,
            "query": params.urlencode(),
            "maps": [trip.map_data() for trip in page],
        },
    )
