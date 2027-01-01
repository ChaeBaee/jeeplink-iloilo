# City routes, fares and data maintenance

## What is covered

The city dataset contains 25 numbered lines, eight provincial connections, 120 landmarks and 66 ordered direction lists. The app covers direct rides and trips with one transfer. It does not include every loading bay, provincial jeepney, bus, ferry or temporary diversion. The searchable **Routes** directory links to rider guides for individual lines and destination categories.

- [LTFRB Memorandum Circular 2023-036](https://naro.law.upd.edu.ph/issuances/1644), issued August 23, 2023, is the registered plan. The [readable copy](https://ilonggoengineer.com/wp-content/uploads/2025/04/mc-2023-036.pdf) describes streets and landmarks. The circular groups routes by classification.
- [She Mae Gomez’s city index](https://shemaegomez.com/iloilo-city-jeepney-routes/) supplies the familiar 1–25 numbering and links to individual commuter guides. This independent source also lists several outside-city routes separately. The app links to her articles without bundling the articles or embedded maps.
- Landmark coordinates and road shapes derive from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The bundled extract is dated January 1, 2027 UTC. The app uses local Leaflet code and online tiles subject to the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

The route plan establishes corridors. JeepLink selects representative landmarks and splits the published circuits into two sections for browsing. A trip can follow the ordered circuit across the split. The planner never reverses a sequence to manufacture a return trip. It does not assume a vehicle continues through the outer terminus. Stops on opposite sides of a street can share one landmark. A change may require walking or crossing a road.

The route and fare source dates describe the references. Blank verification dates mean no field check has been recorded. Check service, current detours, safe boarding locations and vehicle type locally. Location can set a passenger pin. There is no live vehicle tracking or automatic feed.

The [route review](route-review.md) lists every city and provincial guide, compares all ten embedded lines, and records differences and partial routes.

## Leganes connections

**LD** and **LL** are planner labels. The [Diversion guide](https://shemaegomez.com/leganes-jeepney-route/) connects Leganes Plaza to Tagbak, Jaro Plaza, SM City and the Tanza area. The map ends at Tanza–Infante and omits the final turnaround. For the northbound trip check [SM Strata across from SM City](https://shemaegomez.com/faq/jaro-plaza-to-sm-city-iloilo/). The [La Paz guide](https://shemaegomez.com/leganes-la-paz-route/) connects Leganes Plaza to La Paz Plaza via Jaro and ISAT U. Neither route assumes a through ride across its turnaround.

These guides establish corridors. Exact pickup spots, vehicle types and current entry times need local confirmation. [Iloilo Province has reported limits on first-town PUJ entry](https://www.iloilo.gov.ph/index.php/en/public-administration-news/40-first-town-jeepneys-can-now-enter-iloilo-city). For [Festive Walk](https://shemaegomez.com/faq/leganes-to-festive/), check a transfer to Route 21 at Tagbak or Jaro.

## Pavia boarding areas

[Route 3 via CPU](https://shemaegomez.com/ungka-cpu-jeepney-route/), [Route 4 via Festive Walk](https://shemaegomez.com/ungka-diversion-route/) and [Route 22 via ISAT U](https://shemaegomez.com/ungka-isatu-jeepney-route/) include the Pavia boarding area based on commuter guides. The official plan lists Ungka. [Some returning units stop short of the malls](https://shemaegomez.com/faq/sm-city-to-gt-mall-pavia/).

GT Mall Pavia and Robinsons Pavia Terminal are across the highway from each other. Both markers approximate their road frontage. They do not locate exact loading bays or prescribe the order in which vehicles enter the terminals. Confirm the boarding point with dispatch staff.

**PD** and **PL** are JeepLink labels for [Pavia–Diversion](https://shemaegomez.com/pavia-diversion-jeepney-route/) and [Pavia–La Paz](https://shemaegomez.com/pavia-la-paz-jeepney-route/). Look for the names on the vehicles. Both include Pavia Plaza and Aganan. Confirm any continuation to Iloilo Gateway. Neither line is a new numbered city route.

## Nearby rides

The [walking compiler](../tools/walks.py) generates [short connections](../data/city/walks.json) from OpenStreetMap using the extract below. It matches landmark pins to nearby street nodes and can use a nearby mapped path when the named road is unsuitable. Distances include the offsets to these nodes. Only the mapped part is drawn. The collector excludes restricted roads, selected service roads and major highways without mapped pedestrian access. These are planning estimates. Pavement, crossings, barriers, stairs and exact boarding sides have not been field-checked.

```overpass
[out:json][timeout:100];
way["highway"~"^(primary|secondary|tertiary|unclassified|residential|living_street|service|footway|pedestrian|path|steps|cycleway|primary_link|secondary_link|tertiary_link|trunk|trunk_link)$"]["access"!~"^(private|no|customers|permit|destination|delivery)$"]["foot"!~"^(no|private|customers|use_sidepath)$"](10.656,122.42,10.845,122.619);
out geom;
```

Save the raw JSON to `build/walkways.json` and run `python tools/walks.py build/walkways.json` after updating landmarks. The current extract has 610 directed walks from 91 of 120 landmarks. Walking time assumes 75 m/min. Paths over 1 km are excluded.

The browser and Android app use the same comparison code. For trips with a match at the selected start, the planner checks every nearby pickup against the least expensive known fare for that destination, date, passenger and vehicle. A direct ride can also qualify if the start requires a transfer. A longer walk is omitted when another option is at least as cheap and requires no more rides. Fare differences are hidden when either estimate is missing. Online pages request the public network separately and cache it for five minutes. Offline files contain all the required data.

## Offline map and pin routing

The [atlas compiler](../tools/atlas.py) packs OpenStreetMap vertices, road classes, water, parks, landmarks and directed walking edges into [atlas.json](../data/city/atlas.json). Alongside the walking extract above, save this Overpass result to `build/water.json` and run `python tools/atlas.py build/walkways.json build/water.json`. Refresh the atlas after changing any landmark. Both extracts date from January 1, 2027 UTC. The water and park layer covers the central area.

```overpass
[out:json][timeout:80];
(way["waterway"~"^(river|canal)$"](10.66,122.46,10.81,122.62);
 way["natural"="water"](10.66,122.46,10.81,122.62);
 way["leisure"="park"](10.66,122.46,10.81,122.62););
out geom;
```

Pins search for the nearest reachable boarding or exit point per directed segment. The engine matches pairs of road vertices shared with named walking edges, projects pins onto street edges, and skips mapped bridges, tunnels, roundabouts and marked no-stopping ways. Trunk roads need explicit pedestrian access and sidewalk tags. A temporary start links only to the next visit on that service. The map and estimated fare use the remaining portion of the segment. Roadside suggestions indicate direction and approximate location. Confirm loading signs and crossings locally.

Pins snap to a walking edge within 150 m. Dijkstra searches forward for boarding and backward for alighting. Each pinned end uses a 2.5 km walking limit. Android and the saved file also check roadside savings from named landmarks. Candidates prioritize fewer transfers, less walking and lower prices, with walking-only trips up to 3 km. Unmapped gaps at the ends count toward estimates but may cross barriers. Maps do not confirm public access, safe crossings or accessibility. Pins stay in memory until the page closes or reloads.

## How paths are built

[Landmarks](../data/city/landmarks.csv) include a road-name pattern and a transfer flag. [Lines](../data/city/lines.csv) store the sequence of landmark codes and the guide URL. [Paths](../data/city/paths.json) store the directed street vertices and distance for each pair. Each selected leg uses only the portion between boarding and alighting. [Comparison data](../data/city/comparison.csv) adds a separate Route 14 reference overlay excluded from the trip graph.

[The compiler](../tools/trace.py) finds nearby nodes on the named streets and chooses a connected path through them. It considers both carriageways, respects mapped one-way edges and discourages shortcuts along service roads. It does not model every turn restriction, PUJ exemption, private access rule or temporary road closure. The path is an estimate, especially between distant landmarks.

To refresh geometry, export the following query as raw JSON from [Overpass Turbo](https://overpass-turbo.eu/). Use a local file named `roads.json` outside the repository. Paths can change when OSM changes.

```overpass
[out:json][timeout:80];
way["highway"~"^(primary|secondary|tertiary|unclassified|residential|living_street|service|primary_link|secondary_link|tertiary_link|trunk|trunk_link)$"]["access"!~"^(private|no)$"](10.656,122.42,10.845,122.619);
out geom;
```

```powershell
.\.venv\Scripts\python.exe tools/trace.py ..\roads.json
.\.venv\Scripts\python.exe manage.py seed_city
.\.venv\Scripts\python.exe manage.py test
```

Review flagged detours, signs and street changes against the latest published instructions before redistributing an update. Refresh manually after route changes. The January review checked 830 connections and 20,726 directed edges against the downloaded network. Service availability requires separate confirmation.

## Fare estimates

The [shared rates](../planner/fares.py) supply the calculator and the city data importer. **Modern PUJ** means a modern jeepney, including the minibus-style vehicles seen on the Ungka corridor. Availability depends on the operator. The vehicle selector changes the fare assumption without changing the route.

From September 28, 2026, the modern PUJ base fare for 4 km is ₱17 regular or ₱13.50 student, with additional rates of ₱2.40 and ₱1.92 per kilometer. Traditional jeepneys start at ₱14 regular or ₱11.25 student, with additional rates of ₱2.00 and ₱1.60. See [PTV’s fare tables](https://ptvnews.ph/ltfrb-releases-new-matrices-for-puv-fare-hikes-effective-sept-28/) and [the Western Visayas guidance on displayed matrices](https://www.panaynews.net/no-matrix-no-fare-hike-ltfrb-warns-public-utility-vehicle-drivers-as-higher-fares-take-effect-today/).

For October 8, 2023 through September 27, 2026 the planner models [air-conditioned modern PUJs](https://ltfrb.gov.ph/wp-content/uploads/2024/11/Fare-Guide_Modernized-Aircon-Provisional-Fare-Increase_08Oct2023.pdf) and [traditional jeepneys](https://www.ltfrb.gov.ph/wp-content/uploads/2024/11/Fare-Guide_Traditional-PUJ-Provisional-Fare-Increase_08Oct2023.pdf). Earlier dates return no price.

The estimate counts each started kilometer over four and rounds each ride to the nearest ₱0.25. This is a distance-based planning assumption. The interface applies today’s Manila date to both fare tools. Legacy dated Django queries can still look up historical estimates.

JeepLink has no verified stop-to-stop operator matrices for the provincial connections. Check the posted price before boarding. Reseed the city data after changing the reference rates.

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
