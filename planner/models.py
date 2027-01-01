from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models

from .fares import VEHICLES

PASSENGERS = [("regular", "Regular"), ("student", "Student")]


class Stop(models.Model):
    code = models.SlugField(unique=True)
    name = models.CharField(max_length=90)
    latitude = models.DecimalField(
        max_digits=8, decimal_places=5, validators=[MinValueValidator(-90), MaxValueValidator(90)]
    )
    longitude = models.DecimalField(
        max_digits=8, decimal_places=5, validators=[MinValueValidator(-180), MaxValueValidator(180)]
    )
    transfer = models.BooleanField(default=False)
    is_demo = models.BooleanField(default=False)

    @property
    def is_pavia(self):
        return self.code in {"c-gtpavia", "c-robpavia"}

    def __str__(self):
        return self.name


class SourcedRecord(models.Model):
    source = models.CharField(max_length=180)
    verified_on = models.DateField(null=True, blank=True)

    class Meta:
        abstract = True


# Public maps embedded in the route index. Only link out to the originals.
GUIDE_MAPS = {
    "1": "1-DPGv82VEZf-JVVSDBqY-a2ZdDRonA8",
    "2": "1V-3Bh3HxxrNWuxs-tdNPQhBPNazKAOA",
    "3": "1MMCTYkNoRM0EqfwgZl41G9svXPxiCOo",
    "4": "18HT-LgpgqWqeLuil5A2Bf5UO3QI5bow",
    "5": "1_SZ-9REEELGwGvmKyVcVcBqp3tQ_r1Y",
    "7": "1fSM2XVdutimFh16z3paEz8-cVduOJpc",
    "9": "1U7xHkU6VfibbtB8ISjO71M0bN8Ewo6E",
    "11": "1jk7GaoqaVZYtDaPPoXrpcaBNijm9fps",
    "15": "1uq_dR5LMaf6A-Fnje_T8ofxb_IC_XMs",
    "25": "1VKwFFL-nBXWWpuzhsiL-8jxgqQc__tE",
}


class Route(SourcedRecord):
    guide_url = models.URLField(blank=True)
    line = models.CharField(max_length=8)
    direction = models.CharField(
        max_length=8, choices=[("outbound", "Outbound"), ("return", "Return")]
    )
    sign = models.CharField(max_length=80)
    color = models.CharField(max_length=7, validators=[RegexValidator(r"^#[0-9a-fA-F]{6}$")])
    is_demo = models.BooleanField(default=False)

    @property
    def guide_map(self):
        if not self.is_demo and self.line in GUIDE_MAPS:
            return f"https://www.google.com/maps/d/viewer?mid={GUIDE_MAPS[self.line]}"
        return ""

    @property
    def is_provincial(self):
        return self.line in {"PD", "PL", "LD", "LL", "OA", "OD", "SM", "SB"}

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["line", "direction", "is_demo"], name="unique_service")
        ]


class RouteStop(models.Model):
    route = models.ForeignKey(Route, on_delete=models.CASCADE, related_name="visits")
    stop = models.ForeignKey(Stop, on_delete=models.PROTECT)
    # Incoming road vertices, including the previous stop and this stop.
    path = models.JSONField(default=list, blank=True)
    sequence = models.PositiveSmallIntegerField(validators=[MinValueValidator(1)])
    km = models.DecimalField(max_digits=6, decimal_places=2, validators=[MinValueValidator(0)])

    class Meta:
        ordering = ["sequence"]
        constraints = [models.UniqueConstraint(fields=["route", "sequence"], name="unique_visit")]


class FareRule(SourcedRecord):
    vehicle = models.CharField(max_length=12, choices=VEHICLES, default="modern")
    route = models.ForeignKey(Route, on_delete=models.CASCADE, related_name="fares")
    passenger = models.CharField(max_length=10, choices=PASSENGERS)
    effective_from = models.DateField()
    base = models.DecimalField(
        max_digits=7, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))]
    )
    included_km = models.DecimalField(
        max_digits=6, decimal_places=2, validators=[MinValueValidator(0)]
    )
    extra_per_km = models.DecimalField(
        max_digits=6, decimal_places=2, validators=[MinValueValidator(0)]
    )

    class Meta:
        ordering = ["-effective_from"]
        constraints = [
            models.UniqueConstraint(
                fields=["route", "vehicle", "passenger", "effective_from"], name="unique_fare_start"
            )
        ]
