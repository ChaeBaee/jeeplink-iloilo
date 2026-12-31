from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.http import Http404

from planner.offline import document


class Command(BaseCommand):
    help = "Export a portable JeepLink HTML file with the current city network and fares."

    def handle(self, **options):
        try:
            html = document()
        except Http404 as exc:
            raise CommandError(str(exc)) from exc
        target = settings.BASE_DIR / "build" / "JeepLink-Iloilo.html"
        target.parent.mkdir(exist_ok=True)
        target.write_text(html, encoding="utf8", newline="\n")
        self.stdout.write(self.style.SUCCESS(f"Saved {target}"))
