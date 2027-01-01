from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.http import Http404

from planner.offline import document


class Command(BaseCommand):
    help = "Export a portable JeepLink HTML file with the current city network and fares."

    def add_arguments(self, parser):
        parser.add_argument("--android", action="store_true")

    def handle(self, **options):
        try:
            html = document(android=options["android"])
        except Http404 as exc:
            raise CommandError(str(exc)) from exc
        folder = settings.BASE_DIR / "build"
        if options["android"]:
            folder /= "android"
        target = folder / "JeepLink-Iloilo.html"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(html, encoding="utf8", newline="\n")
        self.stdout.write(self.style.SUCCESS(f"Saved {target}"))
