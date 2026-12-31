# JeepLink Iloilo

[![Django checks](https://github.com/ChaeBaee/jeeplink-iloilo/actions/workflows/tests.yml/badge.svg)](https://github.com/ChaeBaee/jeeplink-iloilo/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-007668)](LICENSE)

**Find which jeepney to ride in Iloilo City and Pavia.** Search 102 landmarks across 25 numbered city routes and two Pavia services. Compare direct trips and one-transfer options, see where to board and change vehicles, and follow the route on a street map.

> **Independent planning guide.** Route names and corridors draw on [LTFRB MC 2023-036](https://naro.law.upd.edu.ph/issuances/1644) and [She Mae Gomez’s route guide](https://shemaegomez.com/iloilo-city-jeepney-routes/). Road paths, pickup locations, transfers and fares are estimates. Confirm the sign, boarding side and posted fare with the operator.

![JeepLink showing Route 21 from Jaro Plaza to SM City Iloilo along mapped streets](docs/planner.png)

## Try a trip

| Start | Destination | What to try |
| --- | --- | --- |
| GT Mall Pavia | SM City Iloilo | Compare Route 4 via Festive Walk and the Pavia–Diversion jeepney. |
| Robinsons Pavia Terminal | Plaza Libertad | See Route 3 via CPU and Jaro. |
| Robinsons Pavia Terminal | ISAT U | Compare Route 22 with the Pavia–La Paz jeepney. |
| Jaro Plaza | SM City Iloilo | Compare Routes 21 and 6. Switch to student pricing. |
| CPU | Molo Plaza | Check where to change vehicles and compare the fares for both legs. |
| Molo Plaza | Plaza Libertad | Compare the Baluarte and General Luna routes. |

Open **Routes** to look up a landmark or line number. Try **CPU** for Routes 3 and 22, or **25** to compare the outbound and return paths. Every line links to its individual ride guide.

Open a trip to follow its stops on the map. Expand **Route & fare sources** for the source, effective date and verification status. The directions and fare comparison work without JavaScript or map tiles.

## Compare Iloilo jeepney fares

Choose **Modern PUJ** for the minibus-style jeepney, or **Traditional jeepney**. The selection controls trip totals and the lowest-fare ranking. Each ride also shows the other vehicle’s estimated price. Open **PUJ fares** to check regular and student prices by distance.

| First 4 km | Regular | Student | Extra km, regular | Extra km, student |
| --- | ---: | ---: | ---: | ---: |
| Modern PUJ | ₱17.00 | ₱13.50 | ₱2.40 | ₱1.92 |
| Traditional jeepney | ₱14.00 | ₱11.25 | ₱2.00 | ₱1.60 |

These are the [September 28, 2026 rates reported by PTV](https://ptvnews.ph/ltfrb-releases-new-matrices-for-puv-fare-hikes-effective-sept-28/). [LTFRB Region 6 requires the updated matrix to be displayed](https://www.panaynews.net/no-matrix-no-fare-hike-ltfrb-warns-public-utility-vehicle-drivers-as-higher-fares-take-effect-today/) before operators charge higher fares. The app uses mapped distance estimates. Check the posted fare for your actual stops.

[Preview the jeepney fare calculator](docs/puj-fares.png)

## Run on Windows

Use Python 3.12 and PowerShell. SQLite, Bootstrap and Leaflet are enough for local use. No API key or separate database server is needed.

```powershell
git clone https://github.com/ChaeBaee/jeeplink-iloilo.git
Set-Location jeeplink-iloilo
py -3.12 -m venv .venv
$python = ".\.venv\Scripts\python.exe"
& $python -m pip install -r requirements.txt
Copy-Item .env.example .env
& $python manage.py migrate
& $python manage.py seed_city
& $python manage.py runserver
```

Already using JeepLink? Run the migration and `seed_city` steps after updating to load Pavia stops and the revised fares. City routes take priority over the separate fictional network.

Open [localhost:8000](http://127.0.0.1:8000/). Stop the server with **Ctrl+C**. For later runs from the project folder, use `.\.venv\Scripts\python.exe manage.py runserver`.

The environment is disposable. After stopping Django, delete **only the project’s `.venv` folder** to remove its Python packages. Repeat the virtual environment and installation steps to restore them. Your local settings and SQLite data stay in `.env` and `db.sqlite3`. Git ignores all three.

## How it works

- **Routing** uses a directed NetworkX graph. Every stop visit belongs to one route direction. The planner allows one change at a shared landmark marked for transfers.
- **Pricing** uses the latest applicable rule for each ride on the selected date. Changing vehicles starts a new fare. Choose a vehicle type to compare the prices for both legs. Trips with a missing fare show **Fare unavailable** and sort after complete totals when comparing prices.
- **Maps** use Leaflet and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Road geometry is computed ahead of time from a directed street network. No routing API or location permission is needed.

See [Data and setup notes](docs/data.md) for the CSV format, update process, limitations and PostgreSQL configuration.

## Test

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py test
```

GitHub Actions runs checks, migrations, both data imports and tests on pushes and pull requests. Tests use an isolated database and require no live services.

## License

[MIT](LICENSE) covers project code. Geographic data derived from OpenStreetMap is available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [Bootstrap](static/vendor/bootstrap/LICENSE) and [Leaflet](static/vendor/leaflet/LICENSE) retain their own licenses. The map in the screenshot is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
