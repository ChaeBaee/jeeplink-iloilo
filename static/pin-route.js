"use strict";

function pinEngine(atlas, routeFinder = findTrips) {
  const { points, edges, stops } = atlas;
  const meters = (a, b) =>
    Math.hypot(110610 * (a[0] - b[0]), 109390 * (a[1] - b[1]));
  const out = [],
    back = [];
  for (let i = 0; i < edges.length; i += 2) {
    const a = edges[i],
      b = edges[i + 1],
      cost = meters(points[a], points[b]);
    (out[a] ??= []).push([b, cost]);
    (back[b] ??= []).push([a, cost]);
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
          [10.65, 122.45],
          [10.82, 122.63],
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
          latitude > 10.81 ||
          longitude < 122.46 ||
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
