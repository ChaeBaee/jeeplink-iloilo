from django import forms

from .models import PASSENGERS, Stop


class TripForm(forms.Form):
    origin = forms.ModelChoiceField(
        queryset=Stop.objects.none(), to_field_name="code", empty_label="Choose a start"
    )
    destination = forms.ModelChoiceField(
        queryset=Stop.objects.none(), to_field_name="code", empty_label="Choose a destination"
    )
    passenger = forms.ChoiceField(choices=PASSENGERS)
    date = forms.DateField(widget=forms.DateInput(attrs={"type": "date"}))
    sort = forms.ChoiceField(choices=[("transfers", "Fewest transfers"), ("fare", "Lowest fare")])

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for field in ("origin", "destination"):
            self.fields[field].queryset = Stop.objects.filter(is_demo=True).order_by("name")
        for field in self.fields.values():
            field.widget.attrs["class"] = (
                "form-select" if isinstance(field.widget, forms.Select) else "form-control"
            )

    def clean(self):
        values = super().clean()
        if values.get("origin") and values["origin"] == values.get("destination"):
            self.add_error("destination", "Choose a different destination.")
        return values
