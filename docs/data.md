# Data and setup notes

## Sample network

JeepLink ships with eight approximate landmark locations. The routes, service signs, boarding locations, transfer permission, distances and prices were created for this demo. There is no operator feed or automatic refresh. The only external requests the planner makes in the browser are for OpenStreetMap tiles.

| File | Contents |
| --- | --- |
| [stops.csv](../data/stops.csv) | Unique code, display name, approximate latitude and longitude, and whether switching lines is allowed |
| [routes.csv](../data/routes.csv) | Line, outbound or return direction, vehicle sign, color and provenance |
| [route_stops.csv](../data/route_stops.csv) | Ordered visits and cumulative kilometers for each direction |
| [fares.csv](../data/fares.csv) | Effective date, passenger type, base fare, included kilometers, extra charge and provenance |

Edit the UTF-8 CSV files and run `python manage.py seed_demo` inside the project environment. The importer validates identifiers, coordinates, choices and distances. Each direction must start at sequence 1 and kilometer 0. Later distances must increase. The command replaces the demo records in one transaction. A failed import leaves the previous records intact.

The web interface is read-only. Only people with access to the local project and database can change data. The importer sets the demo flag on stops and routes and rejects verification dates. Visits and fare rules belong to those routes. The planner only queries the demo network. A blank verification date is shown as **Unverified**.

## Sample pricing

The trip date defaults to the current date in Asia/Manila. For each leg the planner subtracts the boarding distance from the arrival distance. It selects the newest fare rule that has taken effect for the line, direction and passenger type. The base fare covers the first four kilometers in the sample. Each additional started kilometer incurs one extra charge.

For example, a 6.4 km regular ride on A1 costs ₱14 plus three increments of ₱2, or ₱20. Changing vehicles starts a new fare. Missing rates leave the total unknown. This simplified calculation does not implement an official fare matrix.

## Before using real services

Obtain permission to redistribute each dataset. Confirm signage, stop order, direction, transfer access, fares and effective dates with transport authorities or operators. Record the source and date of each check. Recheck when services or fares change. Add a separate reviewed import and query path for verified records before making them visible.

There are no schedules, live vehicle positions, walking links or accessibility guarantees. The bundled map libraries run locally. Street tiles require internet access and remain subject to the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Choose a suitable tile provider before operating at scale.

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
