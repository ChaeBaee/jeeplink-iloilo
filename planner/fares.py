"""Reference matrices. Bus comparisons never create routes in the jeepney graph."""

from datetime import date
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal

EFFECTIVE = date(2026, 9, 28)
MATRIX_URL = "https://ptvnews.ph/ltfrb-releases-new-matrices-for-puv-fare-hikes-effective-sept-28/"

# Base fare for five kilometers, then charge per additional km (regular, student).
BUSES = (
    ("Ordinary city", ("15", "2.49"), ("12", "1.99")),
    ("Air-conditioned city", ("18", "2.98"), ("14.50", "2.38")),
    ("Ordinary provincial", ("12", "2.20"), ("9.50", "1.76")),
    ("Air-conditioned provincial", ("12.25", "2.45"), ("9.75", "1.96")),
    ("Deluxe provincial", ("13", "2.60"), ("10.50", "2.08")),
    ("Super deluxe provincial", ("13.50", "2.70"), ("10.75", "2.16")),
)


def estimate(distance, included, base, extra, *, quarter=True):
    steps = max(Decimal(0), distance - included).to_integral_value(rounding=ROUND_CEILING)
    price = Decimal(base) + steps * Decimal(extra)
    return (price * 4).to_integral_value(rounding=ROUND_HALF_UP) / 4 if quarter else price


def bus_estimates(distance, day):
    if day < EFFECTIVE:
        return []
    return [
        {
            "name": name,
            "regular": estimate(distance, 5, *regular),
            "student": estimate(distance, 5, *student),
            "regular_rate": regular,
            "student_rate": student,
        }
        for name, regular, student in BUSES
    ]
