from django.core.paginator import Paginator
from django.db.models import Prefetch
from django.shortcuts import render
from django.utils import timezone

from .fares import (
    EFFECTIVE,
    FIRST_GUIDE,
    HISTORICAL_URL,
    LOCAL_URL,
    MATRIX_URL,
    VEHICLES,
    puj_estimates,
)
from .forms import PUJFareForm, TripForm
from .models import RouteStop, Stop
from .routing import Leg, Trip, plan, services


def puj_fares(request):
    params = request.GET.copy()
    params.setdefault("km", "4")
    params.setdefault("date", timezone.localdate().isoformat())
    form = PUJFareForm(params)
    prices = (
        puj_estimates(form.cleaned_data["km"], form.cleaned_data["date"]) if form.is_valid() else []
    )
    return render(
        request,
        "fares.html",
        {
            "form": form,
            "prices": prices,
            "city": services(True).exists(),
            "matrix_url": MATRIX_URL,
            "local_url": LOCAL_URL,
            "historical_url": HISTORICAL_URL,
            "first_guide": FIRST_GUIDE,
            "effective": EFFECTIVE,
            "historical": bool(prices) and form.cleaned_data["date"] < EFFECTIVE,
        },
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
    params.setdefault("vehicle", "modern")
    if not city:
        params["vehicle"] = "modern"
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
    params.pop("page", None)
    vehicles = []
    for value, label in VEHICLES:
        toggle = params.copy()
        toggle["vehicle"] = value
        vehicles.append((value, label, toggle.urlencode()))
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
            "vehicles": vehicles,
            "other_label": "Traditional" if params["vehicle"] == "modern" else "Modern PUJ",
            "local_url": LOCAL_URL,
            "overview": overview,
            "query": params.urlencode(),
            "maps": [trip.map_data() for trip in page],
        },
    )
