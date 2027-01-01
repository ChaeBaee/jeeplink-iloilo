"""Build the local transit basemap and directed walking graph from Overpass JSON."""

import json
import sys
from pathlib import Path
from trace import DATA, read

import networkx as nx
from walks import streets


def compact(point):
    return [round((point[0] - 10) * 100000), round((point[1] - 122) * 100000)]


def compile_atlas(raw, water):
    ways = raw["elements"]
    graph, points, _ = streets(ways)
    core = max(nx.weakly_connected_components(graph), key=len)
    ids = {}
    coords = []

    def index(node, point):
        if node not in ids:
            ids[node] = len(coords)
            coords.append(compact((point["lat"], point["lon"])))
        return ids[node]

    # Keep only named streets where a walking path and a vehicle path
    # can share an edge. These are suggestions, never certified loading zones.
    pickup_roads = []
    roads = []
    for way in ways:
        tags = way["tags"]
        kind = tags["highway"]
        level = (
            3
            if kind in {"trunk", "primary"}
            else 2
            if kind in {"secondary", "tertiary"}
            else 0
            if kind in {"steps", "footway", "path", "cycleway", "service"}
            else 1
        )
        path = [index(node, p) for node, p in zip(way["nodes"], way["geometry"], strict=True)]
        name = tags.get("name", "")
        roads.append([level, name if level >= 2 else "", path])
        if (
            name
            and (
                kind in {"primary", "secondary", "tertiary", "unclassified", "residential"}
                or (
                    kind == "trunk"
                    and tags.get("foot") == "yes"
                    and tags.get("sidewalk") in {"right", "left", "both", "yes"}
                )
            )
            and not any(tags.get(k, "no") != "no" for k in ("bridge", "tunnel", "junction"))
            and not any("no_stopping" in value for value in tags.values())
            and not any(word in name.lower() for word in ("flyover", "bridge", "underpass"))
        ):
            pickup_roads.append([name, path])
    # A pair denotes one directed edge. Preserve pedestrian one-way restrictions.
    edges = [ids[n] for a, b in graph.edges if a in core for n in (a, b)]
    shapes = []
    for way in water["elements"]:
        tags = way["tags"]
        kind = "park" if "leisure" in tags else "river" if "waterway" in tags else "water"
        shapes.append(
            [kind, [index(n, p) for n, p in zip(way["nodes"], way["geometry"], strict=True)]]
        )
    stops = {
        "c-" + s["code"]: [float(s["latitude"]), float(s["longitude"]), s["name"]]
        for s in read("landmarks.csv")
    }
    return dict(
        points=coords,
        roads=roads,
        pickupRoads=pickup_roads,
        edges=edges,
        shapes=shapes,
        stops=stops,
        dates=[r["osm3s"]["timestamp_osm_base"] for r in (raw, water)],
    )


if __name__ == "__main__":
    inputs = [json.loads(Path(p).read_bytes()) for p in sys.argv[1:]]
    if any("remark" in r for r in inputs):
        raise ValueError("Incomplete map extract")
    atlas = compile_atlas(*inputs)
    (DATA / "atlas.json").write_text(json.dumps(atlas, separators=(",", ":")) + "\n", newline="\n")
    print(len(atlas["points"]), "map vertices,", len(atlas["edges"]) // 2, "directed links")
