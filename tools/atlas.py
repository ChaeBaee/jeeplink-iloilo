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
        roads.append([level, tags.get("name", "") if level >= 2 else "", path])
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
