from decimal import Decimal

from django import forms

from .fares import VEHICLES
from .models import PASSENGERS, Stop


class PUJFareForm(forms.Form):
    km = forms.DecimalField(
        label="Ride distance (km)",
        min_value=Decimal("0.01"),
        max_value=1000,
        decimal_places=2,
        widget=forms.NumberInput(attrs={"class": "form-control", "inputmode": "decimal"}),
    )
    date = forms.DateField(
        label="Trip date", widget=forms.DateInput(attrs={"type": "date", "class": "form-control"})
    )


class TripForm(forms.Form):
    origin = forms.ModelChoiceField(
        queryset=Stop.objects.none(), to_field_name="code", empty_label="Choose a start"
    )
    destination = forms.ModelChoiceField(
        queryset=Stop.objects.none(), to_field_name="code", empty_label="Choose a destination"
    )
    vehicle = forms.ChoiceField(choices=VEHICLES)
    passenger = forms.ChoiceField(choices=PASSENGERS)
    date = forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))
    sort = forms.ChoiceField(choices=[("transfers", "Fewest transfers"), ("fare", "Lowest fare")])

    def __init__(self, *args, city=False, **kwargs):
        super().__init__(*args, **kwargs)
        stops = Stop.objects.filter(is_demo=not city)
        if city:
            stops = (
                stops.filter(code__startswith="c-", routestop__route__is_demo=False)
                .exclude(routestop__route__guide_url="")
                .distinct()
            )
        for field in ("origin", "destination"):
            self.fields[field].queryset = stops.order_by("name")
        for field in self.fields.values():
            field.widget.attrs["class"] = (
                "form-select" if isinstance(field.widget, forms.Select) else "form-control"
            )

    def clean(self):
        values = super().clean()
        if values.get("origin") and values["origin"] == values.get("destination"):
            self.add_error("destination", "Choose a different destination.")
        return values
