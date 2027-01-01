"""Compile local road paths from an Overpass highway extract. See docs/data.md."""

import csv
import json
import math
import re
import sys
from collections import defaultdict
from itertools import pairwise
from pathlib import Path

import networkx as nx

DATA = Path(__file__).resolve().parents[1] / "data" / "city"


def read(name):
    with (DATA / name).open(encoding="utf8") as f:
        return list(csv.DictReader(f))


def distance(a, b):
    return math.hypot(110610 * (a[0] - b[0]), 109390 * (a[1] - b[1]))


def build(ways):
    graph = nx.DiGraph()
    coords = {}
    roads = defaultdict(set)
    for way in ways:
        tags = way["tags"]
        if tags.get("access") in {"no", "private"} or tags.get("motor_vehicle") in {
            "no",
            "private",
        }:
            continue
        oneway = tags.get("oneway", "yes" if tags.get("junction") == "roundabout" else "no")
        name = tags.get("name", "")
        factor = {"service": 5, "residential": 2, "living_street": 4, "unclassified": 1.4}.get(
            tags["highway"], 1
        )
        for node, point in zip(way["nodes"], way["geometry"], strict=True):
            coords[node] = [point["lat"], point["lon"]]
            roads[name].add(node)
        for a, b in pairwise(way["nodes"]):
            weight = distance(coords[a], coords[b]) * factor
            if oneway != "-1":
                graph.add_edge(a, b, weight=weight, name=name)
            if oneway not in ("yes", "1", "true"):
                graph.add_edge(b, a, weight=weight, name=name)
    core = max(nx.strongly_connected_components(graph), key=len)
    graph = graph.subgraph(core).copy()
    candidates = {}
    for stop in read("landmarks.csv"):
        location = float(stop["latitude"]), float(stop["longitude"])
        code = stop["code"]
        nodes = {
            n
            for road in roads
            if re.search(stop["road"], road, re.I)
            for n in roads[road]
            if n in core
        }
        ranked = sorted((distance(location, coords[n]), n) for n in nodes)
        closest = ranked[0][0]
        if closest > 125:
            print("CHECK", code, int(closest))
        candidates[code] = {n: d for d, n in ranked[:18] if d <= closest + 48}
    return graph, coords, candidates


def trace(graph, coords, candidates, codes):
    # Consider nearby nodes on both carriageways. Carry the winning endpoint
    # forward so consecutive segments meet at exactly the same road node.
    source = "start"
    costs = {n: d * 3 for n, d in candidates[codes[0]].items()}
    parents = []
    for code in codes[1:]:
        for n, cost in costs.items():
            graph.add_edge(source, n, weight=cost)
        targets = candidates[code]
        paths = {}
        for n, offset in targets.items():
            length, path = nx.bidirectional_dijkstra(graph, source, n)
            paths[n] = (length + offset * 3, path[1:])
        graph.remove_node(source)
        costs = {n: p[0] for n, p in paths.items()}
        parents.append(paths)
    node = min(costs, key=costs.get)
    result = []
    for i, links in reversed(list(enumerate(parents))):
        path = links[node][1]
        node = path[0]
        points = [coords[n] for n in path]
        length = round(sum(distance(a, b) for a, b in pairwise(points)))
        names = list(dict.fromkeys(graph[a][b]["name"] for a, b in pairwise(path)))
        if length < 20 or length > max(450, distance(points[0], points[-1]) * 1.9):
            print(codes[i], codes[i + 1], length, "/".join(names))
        result.append({"from": codes[i], "to": codes[i + 1], "meters": length, "points": points})
    return result[::-1]


def main():
    raw = json.loads(Path(sys.argv[1]).read_bytes())
    graph, coords, candidates = build(raw["elements"])
    shapes = {}
    # Trace the conflicting published Route 14 alignment for map comparison
    # only. seed_city loads the planning lines from lines.csv.
    for line in read("lines.csv") + read("comparison.csv"):
        key = line["line"]
        out, back = line["outbound"].split(), line["return"].split()
        assert out[-1] == back[0]
        edges = trace(graph, coords, candidates, out + back[1:])
        shapes[key] = {"outbound": edges[: len(out) - 1], "return": edges[len(out) - 1 :]}
    demo = defaultdict(list)
    for stop in read("../route_stops.csv"):
        demo[(stop["line"], stop["direction"])].append(stop["stop"])
    for (line, direction), codes in demo.items():
        shapes.setdefault(line, {})[direction] = trace(graph, coords, candidates, codes)
    payload = {"osm_date": raw["osm3s"]["timestamp_osm_base"], "lines": shapes}
    (DATA / "paths.json").write_text(
        json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf8"
    )


if __name__ == "__main__":
    main()
