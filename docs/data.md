# City routes, fares and data maintenance

## What is covered

The city dataset contains 25 numbered lines, 100 landmarks and 50 ordered direction lists. The app covers direct rides and trips with one transfer. It does not include every loading bay, provincial jeepney, bus, ferry or temporary diversion. The searchable **Routes** directory links to rider guides for individual lines and destination categories.

- [LTFRB Memorandum Circular 2023-036](https://naro.law.upd.edu.ph/issuances/1644), issued August 23, 2023, is the registered plan. The [readable copy](https://ilonggoengineer.com/wp-content/uploads/2025/04/mc-2023-036.pdf) describes streets and landmarks. The circular groups routes by classification.
- [She Mae Gomez’s city index](https://shemaegomez.com/iloilo-city-jeepney-routes/) supplies the familiar 1–25 numbering and links to individual commuter guides. This independent source also lists several outside-city routes separately. The app links to her articles without bundling the articles or embedded maps.
- Landmark coordinates and road shapes derive from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The bundled extract is dated December 31, 2026. The app uses local Leaflet code and online tiles subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

The route plan establishes corridors. JeepLink selects representative landmarks and splits the published circuits into two sections for browsing. A trip can follow the ordered circuit across the split. The planner never reverses a sequence to manufacture a return trip. It does not assume a vehicle continues through the outer terminus. Stops on opposite sides of a street can share one landmark. A change may require walking or crossing a road.

The route and fare source dates describe the references. Blank verification dates mean no field check has been recorded. Check service, current detours, safe boarding locations and vehicle type locally. There is no live GPS or automatic feed.

## How paths are built

[Landmarks](../data/city/landmarks.csv) include a road-name pattern and a transfer flag. [Lines](../data/city/lines.csv) store the sequence of landmark codes and the guide URL. [Paths](../data/city/paths.json) store the directed street vertices and distance for each pair. Each selected leg uses only the portion between boarding and alighting.

[The compiler](../tools/trace.py) finds nearby nodes on the named streets and chooses a connected path through them. It considers both carriageways, respects mapped one-way edges and discourages shortcuts along service roads. It does not model every turn restriction, PUJ exemption, private access rule or temporary road closure. The path is an estimate, especially between distant landmarks.

To refresh geometry, export the following query as raw JSON from [Overpass Turbo](https://overpass-turbo.eu/). Use a local file named `roads.json` outside the repository. Paths can change when OSM changes.

```overpass
[out:json][timeout:80];
way["highway"~"^(primary|secondary|tertiary|trunk|unclassified|residential|living_street|primary_link|secondary_link|tertiary_link|trunk_link|service)$"](10.668,122.47,10.80,122.61);
out geom;
```

```powershell
.\.venv\Scripts\python.exe tools/trace.py ..\roads.json
.\.venv\Scripts\python.exe manage.py seed_city
.\.venv\Scripts\python.exe manage.py test
```

Review flagged detours, signs and street changes against the latest published instructions before redistributing an update. Refresh manually after route changes. The initial street audit checked 571 city connections comprising 14,064 directed edges against the downloaded network. This checks geometry, not service availability.

## Fare estimates

For the city network, the [LTFRB non-aircon modern PUJ guide](https://www.ltfrb.gov.ph/wp-content/uploads/2024/11/Fare-Guide_Modernized-Non-Aircon-Provisional-Fare-Increase_08Oct2023.pdf) effective October 8, 2023 is a reference scenario. It assumes ₱15 regular or ₱12 student for the first four kilometers, plus ₱1.80 or ₱1.44 respectively per additional kilometer. The app rounds estimated extra distance up to a whole kilometer, then rounds the total to the nearest ₱0.25. It applies the calculation independently to each ride. No price appears before the first effective date.

A route-specific fare matrix can use a different measured distance. A different vehicle class or a newer fare order can change the price. The trip date selects the applicable fare record only. It does not recreate historical service.

## Updating the local database

The web interface is read-only. Only operators with local project and database access can run the import. `seed_city` validates the sequence, guide URLs, geometry continuity and distances in a transaction. Failed imports roll back. The optional `seed_demo` command retains the original A1 and B2 test network in separate records. It is shown only when no city routes are loaded.

## Configuration

Local development uses SQLite. With `DEBUG=True`, a blank `SECRET_KEY` creates a temporary key per process. For deployment, set `DEBUG=False`, a private persistent `SECRET_KEY` and comma-separated `ALLOWED_HOSTS` in the environment. Serve collected static files, configure HTTPS and review `python manage.py check --deploy` before exposing the app.

For a PostgreSQL deployment, install `psycopg[binary]>=3.2,<4` in the deployment environment and replace the SQLite block in `config/settings.py` with the following configuration. Supply the referenced variables through the hosting provider.

```python
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ["PGDATABASE"],
        "USER": os.environ["PGUSER"],
        "PASSWORD": os.environ["PGPASSWORD"],
        "HOST": os.environ["PGHOST"],
        "PORT": os.getenv("PGPORT", "5432"),
    }
}
```

Run migrations against the new database. This creates the schema. It does not copy SQLite records. Use `seed_demo` only for a demonstration instance.
