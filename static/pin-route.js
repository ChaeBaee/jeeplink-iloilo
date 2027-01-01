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
  const key = ([x, y]) => Math.round(x * 1e5) + ":" + Math.round(y * 1e5);
  const vertices = new Map();
  points.forEach((p, i) => {
    if (out[i] || back[i]) vertices.set(key(p), i);
  });
  const streets = new Map();
  const edgeKey = (a, b) => Math.min(a, b) * points.length + Math.max(a, b);
  for (const [name, ids] of atlas.pickupRoads) {
    for (let i = 1; i < ids.length; i++)
      streets.set(edgeKey(ids[i - 1], ids[i]), name);
  }
  // Project onto the walking edge itself, even on long blocks without junctions.
  function snap(point) {
    let best = { gap: Infinity };
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i],
        b = edges[i + 1];
      const u = points[a],
        v = points[b];
      const x = (v[0] - u[0]) * 110610,
        y = (v[1] - u[1]) * 109390;
      const dx = (point[0] - u[0]) * 110610,
        dy = (point[1] - u[1]) * 109390;
      const t = Math.max(
        0,
        Math.min(1, (dx * x + dy * y) / (x * x + y * y || 1)),
      );
      const gap = Math.sqrt((dx - t * x) ** 2 + (dy - t * y) ** 2);
      if (gap >= best.gap) continue;
      const foot = [u[0] + t * (v[0] - u[0]), u[1] + t * (v[1] - u[1])];
      best = { point, foot, a, b, gap, both: out[b]?.some(([id]) => id === a) };
    }
    return best;
  }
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
    for (const id of [source.a, source.b]) {
      const d = meters(points[id], source.foot);
      if (d && !source.both && id !== (reverse ? source.a : source.b)) continue;
      dist[id] = source.gap + d;
      push([dist[id], id]);
    }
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
    function trace(id, length) {
      if (!Number.isFinite(length) || length > 3000) return null;
      const path = [];
      for (let n = id; n !== -1; n = via[n]) path.push(points[n]);
      path.push(source.foot);
      if (!reverse) path.reverse();
      return {
        meters: Math.ceil(length),
        path,
        pin: source.point,
        reverse,
      };
    }
    return { dist, trace, source, reverse };
  }
  function walkOnly(search, target) {
    const { source, dist, trace } = search;
    const choices = [];
    for (const id of [target.a, target.b]) {
      const d = meters(points[id], target.foot);
      if (d && !target.both && id !== target.a) continue;
      choices.push(trace(id, dist[id] + d + target.gap));
    }
    if (
      source.a === target.a &&
      source.b === target.b &&
      (source.both ||
        meters(points[source.a], source.foot) <=
          meters(points[target.a], target.foot))
    )
      choices.push(
        trace(-1, source.gap + meters(source.foot, target.foot) + target.gap),
      );
    const walk = choices.filter(Boolean).sort((a, b) => a.meters - b.meters)[0];
    if (walk) walk.path.push(target.foot);
    return walk;
  }

  // Each directed ride segment gets its nearest reachable boarding / exit
  // point. Only shared street vertices and the pin's own street are eligible.
  function nearest(path, search) {
    let best = null,
      offset = 0;
    const { source, dist } = search;
    function consider(i, id, point, at, length, street) {
      if (!(length <= 2500) || (best && length >= best.length)) return;
      best = { i, id, point, at, length, street };
    }
    let prev = vertices.get(key(path[0]));
    if (prev !== undefined)
      consider(0, prev, path[0], 0, dist[prev] + meters(points[prev], path[0]));
    for (let i = 1; i < path.length; i++) {
      const point = path[i],
        id = vertices.get(key(point)),
        length = meters(path[i - 1], point);
      // Only suggest a street if the very same edge is in the walking graph.
      const street =
        prev !== undefined &&
        id !== undefined &&
        streets.get(edgeKey(prev, id));
      if (street) {
        if (
          (prev === source.a && id === source.b) ||
          (prev === source.b && id === source.a)
        ) {
          consider(
            i,
            -1,
            source.foot,
            offset + meters(path[i - 1], source.foot),
            source.gap,
            street,
          );
        }
        // Stay off junctions. Include a mid-block point reachable from either end.
        for (const [a, b, sign] of [
          [prev, id, 1],
          [id, prev, -1],
        ]) {
          if (!Number.isFinite(dist[a])) continue;
          const links = search.reverse ? back[a] : out[a];
          if (!links?.some(([n]) => n === b)) continue;
          const junction =
            new Set([...(out[a] || []), ...(back[a] || [])].map(([n]) => n))
              .size !== 2;
          const step = junction ? 18 : 0;
          if (step && length < 36) continue;
          const fraction = sign === 1 ? step / length : 1 - step / length;
          const pos = path[i - 1].map((v, k) => v + fraction * (point[k] - v));
          consider(
            i,
            a,
            pos,
            offset + fraction * length,
            dist[a] + meters(points[a], pos),
            street,
          );
        }
      }
      offset += length;
      prev = id;
    }
    if (prev !== undefined)
      consider(
        path.length - 1,
        prev,
        path.at(-1),
        offset,
        dist[prev] + meters(points[prev], path.at(-1)),
      );
    if (!best || !offset) return null;
    best.fraction = best.at / offset;
    best.walk = search.trace(best.id, best.length);
    if (best.id !== -1) {
      if (search.reverse) best.walk.path.unshift(best.point);
      else best.walk.path.push(best.point);
    }
    return best;
  }
  function connect(data, query, forward, reverse) {
    const nodes = data.nodes.map((n) => ({ ...n, links: [...n.links] }));
    for (const [id, node] of data.nodes.entries()) {
      for (const [next, km] of node.links) {
        if (km === null) continue;
        const target = data.nodes[next],
          path = target.path;
        const start = forward && nearest(path, forward);
        const end = reverse && nearest(path, reverse);
        function name(p) {
          if (p.fraction < 0.001) return node.name;
          if (p.fraction > 0.999) return target.name;
          return (
            (p.street || "Road") + " toward " + target.name.split(" / ")[0]
          );
        }
        // Temporary nodes cannot introduce new transfer points. Clip both
        // geometry and distance, including two pins within the same segment.
        let pickup;
        if (start) {
          pickup = {
            code: query.origin,
            name: name(start),
            route: node.route,
            access: start.walk,
            street: start.street,
            toward: target.name,
            links: [],
            path: [],
          };
          // Nearby comparisons also need downstream pickups on the same line
          // when walking farther puts the ride inside the base fare.
          if (query.origin === "roadside") pickup.boardingSegment = next;
          nodes.push(pickup);
          const remaining = Math.round(km * (1 - start.fraction));
          if (remaining > 0) {
            const tail = [start.point, ...path.slice(start.i)];
            pickup.links.push([
              nodes.push({ ...nodes[next], path: tail }) - 1,
              remaining,
            ]);
          }
        }
        if (!end) continue;
        function finish(from, section, distance) {
          if (distance < 1) return;
          const drop = {
            code: query.destination,
            name: name(end),
            route: target.route,
            exit: end.walk,
            links: [],
            path: [...section, end.point],
          };
          from.links.push([nodes.push(drop) - 1, distance]);
        }
        finish(nodes[id], path.slice(0, end.i), Math.round(km * end.fraction));
        if (pickup)
          finish(
            pickup,
            [start.point, ...path.slice(start.i, end.i)],
            Math.round(km * (end.fraction - start.fraction)),
          );
      }
    }
    return routeFinder({ ...data, nodes, roadPins: true }, query);
  }
  function plan(data, query, pins) {
    const start = pins[query.origin],
      end = pins[query.destination];
    const a = snap(start || stops[query.origin].slice(0, 2));
    const b = snap(end || stops[query.destination].slice(0, 2));
    if (a.gap > 150 || b.gap > 150 || meters(a.point, b.point) < 10) return [];
    const forward = from(a, false);
    const reverse = end ? from(b, true) : null;
    const options = connect(data, query, start && forward, reverse);
    const price = (t) => t.total ?? Infinity;
    const byCost = (x, y) =>
      price(x) - price(y) ||
      x.legs.length - y.legs.length ||
      x.walkMeters - y.walkMeters ||
      x.distance - y.distance;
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
      (t) => t.legs.length === 1 && t.legs[0].stops[0].street,
    );
    if (direct) {
      const lines = new Set(result.map((t) => t.legs[0].route.line));
      for (const trip of options.sort(byRides)) {
        if (result.length >= 5) break;
        if (
          trip.legs.length !== 1 ||
          !trip.legs[0].stops[0].street ||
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
    const walk = walkOnly(forward, b);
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
  function nearby(data, query, trips, rank) {
    if (query.line || !trips.length) return [];
    const start = snap(stops[query.origin].slice(0, 2));
    if (start.gap > 150) return [];
    const rides = connect(
      data,
      { ...query, origin: "roadside" },
      from(start, false),
      null,
    );
    const prices = trips.map((t) => t.total).filter((n) => n !== null);
    const base = prices.length ? Math.min(...prices) : null;
    const transfer = trips.every((t) => t.legs.length > 1);
    const offers = [];
    for (const ride of rides) {
      const walk = ride.access;
      if (
        walk.meters > 1000 ||
        walk.meters < 10 ||
        ride.legs[0].stops.some((stop) => stop.code === query.origin)
      )
        continue;
      const saved =
        base === null || ride.total === null ? null : base - ride.total;
      const skipsTransfer = transfer && ride.legs.length === 1;
      if (saved > 0 || skipsTransfer)
        offers.push({ ride, walk, saved, skipsTransfer, base });
    }
    return rank(offers);
  }
  return { snap, plan, nearby };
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
  return {
    nearby(query, trips) {
      engine ??= pinEngine(cityAtlas);
      return engine.nearby(data, query, trips, rankWalks);
    },
    plan: (query) =>
      !query.line && (pins[query.origin] || pins[query.destination])
        ? engine.plan(data, query, pins)
        : null,
  };
}
if (typeof module !== "undefined") module.exports = pinEngine;
