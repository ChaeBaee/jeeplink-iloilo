"""Compile short landmark connections from the public Overpass extract in docs/data.md."""

import json
import re
import sys
from itertools import pairwise
from pathlib import Path
from trace import DATA, distance, read

import networkx as nx

LIMIT = 1000
MAX_OFFSET = 80


def streets(ways):
    graph = nx.DiGraph()
    points = {}
    names = {}
    for way in ways:
        tags = way["tags"]
        if tags.get("access", "yes") not in {"yes", "public", "permissive", "designated"}:
            continue
        foot = tags.get("foot")
        if foot and foot not in {"yes", "designated", "permissive", "official"}:
            continue
        if tags.get("service") in {"driveway", "parking_aisle", "drive-through"}:
            continue
        if tags["highway"] in {"cycleway", "trunk", "trunk_link"} and not foot:
            continue
        if tags.get("sidewalk") == "no" and tags["highway"] in {"primary", "secondary"}:
            continue
        for node, point in zip(way["nodes"], way["geometry"], strict=True):
            points[node] = [point["lat"], point["lon"]]
            names.setdefault(tags.get("name", ""), set()).add(node)
        for a, b in pairwise(way["nodes"]):
            meters = distance(points[a], points[b])
            if tags.get("oneway:foot") != "-1":
                graph.add_edge(a, b, weight=meters)
            if tags.get("oneway:foot") not in {"yes", "true", "1"}:
                graph.add_edge(b, a, weight=meters)
    return graph, points, names


def compile_walks(raw):
    graph, points, names = streets(raw["elements"])
    connected = max(nx.weakly_connected_components(graph), key=len)
    anchors = {}
    for stop in read("landmarks.csv"):
        location = float(stop["latitude"]), float(stop["longitude"])
        options = (
            (distance(location, points[n]), n)
            for road, nodes in names.items()
            if re.search(stop["road"], road, re.I)
            for n in nodes
            if n in connected
        )
        offset, node = min(options, default=(float("inf"), None))
        if offset > MAX_OFFSET:
            # Some mall pins are on a highway with separate pedestrian paths.
            offset, node = min((distance(location, points[n]), n) for n in connected)
            if offset > 45:
                continue
        anchors["c-" + stop["code"]] = (node, offset)

    # Include endpoint offsets in the limit but draw only actual mapped segments.
    nearby = {}
    for start, (source, offset) in anchors.items():
        lengths, paths = nx.single_source_dijkstra(graph, source, cutoff=LIMIT)
        links = []
        for end, (target, gap) in anchors.items():
            if target == source or target not in paths:
                continue
            meters = lengths[target] + offset + gap
            if meters <= LIMIT:
                links.append(
                    {
                        "code": end,
                        "meters": round(meters),
                        "path": [points[n] for n in paths[target]],
                    }
                )
        if links:
            nearby[start] = sorted(links, key=lambda link: link["meters"])
    return {"osm_date": raw["osm3s"]["timestamp_osm_base"], "maxMeters": LIMIT, "nearby": nearby}


if __name__ == "__main__":
    source = json.loads(Path(sys.argv[1]).read_bytes())
    if source.get("remark"):
        raise ValueError(source["remark"])
    walks = compile_walks(source)
    (DATA / "walks.json").write_text(
        json.dumps(walks, separators=(",", ":")) + "\n", encoding="utf8"
    )
    print(
        sum(map(len, walks["nearby"].values())),
        "connections from",
        len(walks["nearby"]),
        "landmarks",
    )
