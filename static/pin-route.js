"use strict";

function pinEngine(atlas, routeFinder = findTrips) {
  const { edges, stops } = atlas;
  const points = atlas.points.slice();
  const meters = (a, b) =>
    Math.hypot(110610 * (a[0] - b[0]), 109390 * (a[1] - b[1]));
  const out = [],
    back = [];
  // Subdivide named, walkable street edges so a long block can have a
  // pickup even if OSM only has vertices at its intersections.
  const key = ([a, b]) => Math.round(a * 1e5) + "," + Math.round(b * 1e5);
  const vertex = new Map();
  const names = new Map();
  const splits = new Map();
  const edgeKey = (a, b) =>
    Math.min(a, b) * atlas.points.length + Math.max(a, b);
  for (const [name, ids] of atlas.pickupRoads || []) {
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1],
        b = ids[i];
      names.set(edgeKey(a, b), name);
      vertex.set(key(points[a]), a);
      vertex.set(key(points[b]), b);
    }
  }
  function connect(a, b) {
    const cost = meters(points[a], points[b]);
    (out[a] ??= []).push([b, cost]);
    (back[b] ??= []).push([a, cost]);
  }
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i],
      b = edges[i + 1],
      k = edgeKey(a, b);
    const length = meters(points[a], points[b]);
    if (!names.has(k) || length < 40) {
      connect(a, b);
      continue;
    }
    if (!splits.has(k)) {
      const p = points[Math.min(a, b)],
        q = points[Math.max(a, b)];
      const count = Math.floor(length / 40);
      const ids = [];
      for (let j = 1; j <= count; j++) {
        ids.push(points.length);
        points.push(p.map((v, axis) => v + ((q[axis] - v) * j) / (count + 1)));
      }
      splits.set(k, ids);
    }
    const middle = splits.get(k);
    const chain = [a, ...(a < b ? middle : middle.slice().reverse()), b];
    for (let j = 1; j < chain.length; j++) connect(chain[j - 1], chain[j]);
  }
  // Match the same pair of OSM vertices on foot and on the directed
  // service. A nearby parallel road cannot supply a boarding link.
  function roadStarts(data, forward) {
    const starts = [];
    data.nodes.forEach(({ path, route }, next) => {
      let remaining = 0,
        best;
      for (let j = path.length - 1; j > 0; j--) {
        const a = vertex.get(key(path[j - 1])),
          b = vertex.get(key(path[j]));
        const length = meters(path[j - 1], path[j]);
        if (a != null && b != null && a !== b) {
          const k = edgeKey(a, b),
            name = names.get(k);
          const ids = splits.get(k);
          if (
            name &&
            (ids ||
              out[a]?.some(([id]) => id === b) ||
              out[b]?.some(([id]) => id === a))
          ) {
            for (const id of [...(ids || []), a]) {
              if (
                id === a &&
                (j === 1 ||
                  new Set(
                    [...(out[id] || []), ...(back[id] || [])].map(([n]) => n),
                  ).size !== 2)
              )
                continue;
              const left = remaining + meters(points[id], path[j]);
              if (left < 35 || meters(points[id], path[0]) < 30) continue;
              const access = forward({ id, gap: 0, code: "roadside" });
              if (
                !access ||
                access.meters > 2500 ||
                (best && access.meters >= best.access.meters)
              )
                continue;
              best = {
                code: "roadside",
                name,
                route,
                access,
                links: [[next, Math.round(left / 10)]],
                ridePath: [points[id], ...path.slice(j)],
              };
            }
          }
        }
        remaining += length;
      }
      if (best) starts.push(best);
    });
    return starts;
  }
  function snap(point) {
    let gap = Infinity,
      id;
    for (let i = 0; i < points.length; i++) {
      if (!out[i] && !back[i]) continue;
      const d = meters(point, points[i]);
      if (d < gap) {
        id = i;
        gap = d;
      }
    }
    return { point, id, gap };
  }
  const anchors = Object.entries(stops)
    .map(([code, p]) => ({ ...snap(p.slice(0, 2)), code }))
    .filter((s) => s.gap <= 100);
  // Dijkstra with a min-heap. A reverse traversal preserves direction at drop-off.
  function from(source, reverse) {
    const graph = reverse ? back : out;
    const dist = new Float64Array(points.length).fill(Infinity),
      via = new Int32Array(points.length).fill(-1);
    const heap = [];
    function push(entry) {
      let i = heap.length;
      while (i && heap[(i - 1) >> 1][0] > entry[0]) {
        heap[i] = heap[(i - 1) >> 1];
        i = (i - 1) >> 1;
      }
      heap[i] = entry;
    }
    function pop() {
      const first = heap[0],
        last = heap.pop();
      if (heap.length) {
        let i = 0;
        while (i * 2 + 1 < heap.length) {
          let j = i * 2 + 1;
          if (j + 1 < heap.length && heap[j + 1][0] < heap[j][0]) j++;
          if (heap[j][0] >= last[0]) break;
          heap[i] = heap[j];
          i = j;
        }
        heap[i] = last;
      }
      return first;
    }
    push([source.gap, source.id]);
    dist[source.id] = source.gap;
    while (heap.length) {
      const [length, id] = pop();
      if (length > dist[id]) continue;
      for (const [next, d] of graph[id] || []) {
        const cost = length + d;
        if (cost > 3000 || cost >= dist[next]) continue;
        dist[next] = cost;
        via[next] = id;
        push([cost, next]);
      }
    }
    return (target) => {
      const length = dist[target.id] + target.gap;
      if (!Number.isFinite(length) || length > 3000) return null;
      const path = [];
      for (let n = target.id; n !== -1; n = via[n]) path.push(points[n]);
      if (!reverse) path.reverse();
      return {
        code: target.code,
        meters: Math.ceil(length),
        path,
        pin: source.point,
        reverse,
      };
    };
  }
  function plan(data, query, pins) {
    const start = pins[query.origin],
      end = pins[query.destination];
    const a = start
      ? snap(start)
      : anchors.find((p) => p.code === query.origin);
    const b = end
      ? snap(end)
      : anchors.find((p) => p.code === query.destination);
    if ((start && a.gap > 150) || (end && b.gap > 150)) return [];
    if (a && b && meters(a.point, b.point) < 10) return [];
    const forward = a ? from(a, false) : null;
    const reverse = end ? from(b, true) : null;
    const candidates = (search) =>
      anchors
        .map(search)
        .filter((p) => p && p.meters <= 2500)
        .sort((x, y) => x.meters - y.meters)
        .slice(0, 5);
    const starts = start
      ? candidates(forward)
      : [{ code: query.origin, meters: 0 }];
    const ends = end
      ? candidates(reverse)
      : [{ code: query.destination, meters: 0 }];
    const options = [];
    for (const first of starts)
      for (const last of ends) {
        if (first.code === last.code) continue;
        const rides = routeFinder(data, {
          ...query,
          origin: first.code,
          destination: last.code,
          sort: "fare",
        });
        const direct = rides.find((t) => t.legs.length === 1);
        for (const trip of new Set([rides[0], direct])) {
          if (!trip) continue;
          options.push({
            ...trip,
            walkMeters: first.meters + last.meters,
            access: start ? first : null,
            exit: end ? last : null,
          });
        }
      }
    if (start) {
      const boards = roadStarts(data, forward);
      if (boards.length) {
        const augmented = { ...data, nodes: data.nodes.concat(boards) };
        for (const last of ends) {
          const rides = routeFinder(augmented, {
            ...query,
            origin: "roadside",
            destination: last.code,
          });
          for (const trip of rides) {
            const access = trip.legs[0].stops[0].access;
            options.push({
              ...trip,
              access,
              exit: end ? last : null,
              walkMeters: access.meters + last.meters,
            });
          }
        }
      }
    }
    const price = (t) => t.total ?? Infinity;
    const byCost = (x, y) =>
      price(x) - price(y) ||
      x.legs.length - y.legs.length ||
      x.walkMeters - y.walkMeters;
    const bySteps = (x, y) => x.walkMeters - y.walkMeters || byCost(x, y);
    const byRides = (x, y) => x.legs.length - y.legs.length || bySteps(x, y);
    const result = [];
    for (const order of query.sort === "fare"
      ? [byCost, byRides, bySteps]
      : [byRides, bySteps, byCost]) {
      const best = options.sort(order)[0];
      if (best && !result.includes(best)) result.push(best);
    }
    // Include other signs serving essentially the same nearby pickup.
    const direct = result.find(
      (t) => t.legs.length === 1 && t.access?.code === "roadside",
    );
    if (direct) {
      const lines = new Set(result.map((t) => t.legs[0].route.line));
      for (const trip of options.sort(byRides)) {
        if (result.length >= 5) break;
        if (
          trip.legs.length !== 1 ||
          trip.access?.code !== "roadside" ||
          trip.walkMeters > direct.walkMeters + 50 ||
          lines.has(trip.legs[0].route.line)
        )
          continue;
        if (meters(trip.access.path.at(-1), direct.access.path.at(-1)) > 50)
          continue;
        lines.add(trip.legs[0].route.line);
        result.push(trip);
      }
    }
    result.sort(query.sort === "fare" ? byCost : byRides);
    const walk = forward && b && forward(b);
    if (walk && walk.meters > 0 && meters(a.point, b.point) > 10) {
      walk.end = b.point;
      result.push({
        legs: [],
        walkMeters: walk.meters,
        access: walk,
        total: 0,
        distance: 0,
      });
    }
    return result;
  }
  return { snap, plan };
}

function setupPins(fields, data) {
  const dialog = document.querySelector("#pin-dialog");
  const note = document.querySelector("#pin-note");
  const confirm = document.querySelector("#confirm-pin");
  const pins = {};
  let field,
    map,
    engine,
    request = 0;
  const controls = [fields.origin, fields.destination];
  function select(name, locate = false) {
    field = name;
    document.querySelector("#pin-title").textContent =
      name === "origin" ? "Choose your start" : "Choose your destination";
    dialog.showModal();
    engine ??= pinEngine(cityAtlas);
    if (!map) {
      map = L.map("pin-map", {
        zoomControl: false,
        minZoom: 11,
        maxZoom: 19,
        maxBounds: [
          [10.65, 122.41],
          [10.85, 122.63],
        ],
        maxBoundsViscosity: 1,
      });
      L.control.zoom({ position: "topright" }).addTo(map);
      addBasemap(map);
      map.on("click", (e) => map.panTo(e.latlng, { animate: false }));
      map.on("moveend", describe);
      map.on("movestart", () => {
        confirm.disabled = true;
      });
    }
    const code = fields[name].value;
    map.invalidateSize();
    map.setView(
      (pins[code] || cityAtlas.stops[code] || [10.713, 122.56]).slice(0, 2),
      15,
      { animate: false },
    );
    describe();
    if (locate) locateMe();
  }
  function center() {
    const p = map.getCenter();
    return [p.lat, p.lng];
  }
  function describe() {
    const p = center();
    const near = engine.snap(p);
    confirm.disabled = near.gap > 150;
    note.textContent = confirm.disabled
      ? "Outside the mapped walking network. Pick a point nearer a street."
      : p.map((n) => n.toFixed(5)).join(", ") +
        " · " +
        Math.round(near.gap) +
        " m to mapped path";
  }
  function locateMe() {
    const key = ++request;
    const fail = () => {
      if (key === request)
        note.textContent =
          "Location unavailable. Check permission and location settings, or tap the map.";
    };
    if (!navigator.geolocation) return fail();
    note.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (key !== request) return;
        const { latitude, longitude, accuracy } = pos.coords;
        if (
          latitude < 10.66 ||
          latitude > 10.845 ||
          longitude < 122.42 ||
          longitude > 122.62
        ) {
          note.textContent = "Outside Iloilo coverage. Place a pin manually.";
          return;
        }
        map.setView([latitude, longitude], 16, { animate: false });
        describe();
        if (!confirm.disabled)
          note.textContent =
            "Location accuracy ±" +
            Math.round(accuracy) +
            " m. Adjust the pin before confirming.";
      },
      fail,
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 },
    );
  }
  dialog.onclose = () => {
    request++;
  };
  dialog.querySelector(".close").onclick = () => dialog.close();
  document.querySelector("#locate").onclick = locateMe;
  document.querySelector("#gps").onclick = () => select("origin", true);
  document.querySelector("#from-pin").onclick = () => select("origin");
  document.querySelector("#to-pin").onclick = () => select("destination");
  confirm.onclick = () => {
    const point = center(),
      key = "pin-" + (Object.keys(pins).length + 1);
    pins[key] = point;
    const label = "Pin · " + point.map((n) => n.toFixed(4)).join(", ");
    for (const input of controls) input.add(new Option(label, key));
    fields[field].value = key;
    fields[field].dispatchEvent(new Event("change"));
    dialog.close();
  };
  if (location.hash === "#pin-start") select("origin");
  return (query) =>
    !query.line && (pins[query.origin] || pins[query.destination])
      ? engine.plan(data, query, pins)
      : null;
}
if (typeof module !== "undefined") module.exports = pinEngine;
