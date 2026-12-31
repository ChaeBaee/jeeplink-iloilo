from django.shortcuts import render
from django.utils import timezone

from .forms import TripForm
from .models import Route, Stop
from .routing import plan


def index(request):
    params = request.GET.copy()
    if not params:
        params.update({"origin": "jaro", "destination": "molo"})
    params.setdefault("date", timezone.localdate().isoformat())
    params.setdefault("passenger", "regular")
    params.setdefault("sort", "transfers")
    form = TripForm(params)
    ready = Stop.objects.filter(is_demo=True).exists()
    trips = plan(**form.cleaned_data) if ready and form.is_valid() else []
    routes = (
        Route.objects.filter(is_demo=True)
        .order_by("line", "direction")
        .prefetch_related("visits__stop")
    )
    return render(
        request,
        "planner.html",
        {
            "form": form,
            "trips": trips,
            "ready": ready,
            "routes": routes,
            "maps": [trip.map_data() for trip in trips],
        },
    )
