from django.urls import path

from planner.views import bus_fares, index

urlpatterns = [path("", index, name="planner"), path("bus-fares/",bus_fares,name="bus_fares")]
