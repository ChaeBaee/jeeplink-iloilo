from django.urls import path
from django.views.generic import RedirectView

from planner.offline import nearby_network, offline, worker
from planner.views import index, puj_fares

urlpatterns = [
    path("sw.js", worker),
    path("nearby-network/", nearby_network),
    path("offline/", offline, name="offline"),
    path("", index, name="planner"),
    path("fares/", puj_fares, name="puj_fares"),
    path("bus-fares/", RedirectView.as_view(pattern_name="puj_fares", query_string=True)),
]
