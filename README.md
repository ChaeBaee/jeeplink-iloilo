# JeepLink Iloilo

[![Django checks](https://github.com/ChaeBaee/jeeplink-iloilo/actions/workflows/tests.yml/badge.svg)](https://github.com/ChaeBaee/jeeplink-iloilo/actions/workflows/tests.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-007668)](LICENSE)

**A jeepney route and fare planner for Iloilo City.** Pick two landmarks to see which sign to look for, where to board, where to change jeepneys and how much to pay for each ride. Compare direct trips and one-transfer options with regular or student fares.

> **Demo only.** The two sample lines use familiar landmarks, fictional services and unverified prices. Confirm your trip with a local operator before traveling.

![JeepLink comparing a direct ride from Jaro Plaza to Molo Plaza with a transfer at SM City Iloilo](docs/planner.png)

## Try a trip

| Start | Destination | What to try |
| --- | --- | --- |
| Jaro Plaza | Molo Plaza | Compare the ₱20 direct ride with the ₱27 connection at regular rates. |
| Jaro Plaza | Villa Plaza | Select **Student** to see the two fares of ₱11.20 and ₱16.80. |
| Molo Plaza | Jaro Plaza | Check the return sign, then pick a date before 2025 to see how missing fares appear. |

Open a trip to follow its stops on the map. Expand **Route & fare sources** for the source, effective date and verification status. The directions and fare comparison work without JavaScript or map tiles.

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
& $python manage.py seed_demo
& $python manage.py runserver
```

Open [localhost:8000](http://127.0.0.1:8000/). Stop the server with **Ctrl+C**. For later runs from the project folder, use `.\.venv\Scripts\python.exe manage.py runserver`.

The environment is disposable. After stopping Django, delete **only the project’s `.venv` folder** to remove its Python packages. Repeat the virtual environment and installation steps to restore them. Your local settings and SQLite data stay in `.env` and `db.sqlite3`. Git ignores all three.

## How it works

- **Routing** uses a directed NetworkX graph. Every stop visit belongs to one route direction. A rider can switch lines once at an explicitly designated interchange.
- **Pricing** uses the latest applicable rule for each ride on the selected date. The planner uses decimal pesos. Trips with a missing fare show **Fare unavailable** and sort after complete totals when comparing prices.
- **Maps** use Leaflet and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Lines connect sample stops and do not trace the streets a driver would take.

See [Data and setup notes](docs/data.md) for the CSV format, update process, limitations and PostgreSQL configuration.

## Test

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py test
```

GitHub Actions runs checks, migrations, the sample import and tests on pushes and pull requests. Tests use an isolated database and require no live services.

## License

[MIT](LICENSE) for the project code and sample data. [Bootstrap](static/vendor/bootstrap/LICENSE) and [Leaflet](static/vendor/leaflet/LICENSE) retain their own licenses. The map in the screenshot is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
