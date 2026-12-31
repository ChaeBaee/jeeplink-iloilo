"""Shared PUJ rates for the Iloilo trip planner and distance calculator."""

from datetime import date
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal

EFFECTIVE = date(2026, 9, 28)
FIRST_GUIDE = date(2023, 10, 8)
MATRIX_URL = "https://ptvnews.ph/ltfrb-releases-new-matrices-for-puv-fare-hikes-effective-sept-28/"
LOCAL_URL = "https://www.panaynews.net/no-matrix-no-fare-hike-ltfrb-warns-public-utility-vehicle-drivers-as-higher-fares-take-effect-today/"
HISTORICAL_URL = "https://ltfrb.gov.ph/wp-content/uploads/2024/11/Fare-Guide_Modernized-Aircon-Provisional-Fare-Increase_08Oct2023.pdf"
VEHICLES = (("modern", "Modern PUJ"), ("traditional", "Traditional jeepney"))
INCLUDED_KM = 4

# Each pair is the base fare and the additional charge per kilometer.
# Use the published student column, which has its own rounded minimum.
RATES = {
    FIRST_GUIDE: {
        "modern": {"regular": ("15.00", "2.20"), "student": ("12.00", "1.76")},
        "traditional": {"regular": ("13.00", "1.80"), "student": ("10.50", "1.44")},
    },
    EFFECTIVE: {
        "modern": {"regular": ("17.00", "2.40"), "student": ("13.50", "1.92")},
        "traditional": {"regular": ("14.00", "2.00"), "student": ("11.25", "1.60")},
    },
}


def estimate(distance, included, base, extra, *, quarter=True):
    steps = max(Decimal(0), distance - included).to_integral_value(rounding=ROUND_CEILING)
    price = Decimal(base) + steps * Decimal(extra)
    return (price * 4).to_integral_value(rounding=ROUND_HALF_UP) / 4 if quarter else price


def puj_estimates(distance, day):
    effective = max((start for start in RATES if start <= day), default=None)
    if effective is None:
        return []
    rows = []
    for vehicle, name in VEHICLES:
        rates = RATES[effective][vehicle]
        rows.append(
            {
                "name": name,
                "regular": estimate(distance, INCLUDED_KM, *rates["regular"]),
                "student": estimate(distance, INCLUDED_KM, *rates["student"]),
                "regular_rate": rates["regular"],
                "student_rate": rates["student"],
            }
        )
    return rows
