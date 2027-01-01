"use strict";

// Distances are in hundredths of a kilometer and money is in centavos.
// Rules arrive newest first, including the historical fare matrix.
function fare(rules, distance, date, vehicle, passenger) {
  const rule = rules.find(
    ([start, kind, rider]) =>
      start <= date && kind === vehicle && rider === passenger,
  );
  if (!rule) return null;
  const [, , , included, base, extra] = rule;
  const steps = Math.max(0, Math.ceil((distance - included) / 100));
  return Math.round((base + steps * extra) / 25) * 25;
}

function findTrips(
  { nodes, services, roadPins },
  { origin, destination, date, vehicle, passenger, sort, line },
) {
  function leg(path, distance) {
    const stops = path.map((id) => nodes[id]);
    const route = services[stops[0].route];
    const price = (kind) => fare(route.rules, distance, date, kind, passenger);
    return {
      route,
      stops,
      distance,
      terminal: services[stops.at(-1).route].terminal,
      price: price(vehicle),
      alternate: price(vehicle === "modern" ? "traditional" : "modern"),
    };
  }

  if (line) {
    return Object.values(services)
      .filter((route) => route.line === line)
      .sort((a, b) => a.direction.localeCompare(b.direction))
      .map((route) => ({
        legs: [leg(route.visits, route.distance)],
        distance: route.distance,
      }));
  }

  const pavia = ["c-gtpavia", "c-robpavia"];
  if (
    origin === destination ||
    (pavia.includes(origin) && pavia.includes(destination))
  )
    return [];
  const options = new Map();
  function walk(path, km, first) {
    const node = nodes[path.at(-1)];
    if (node.code === destination) {
      const last = leg(path, km);
      const legs = first ? [first, last] : [last];
      const key = JSON.stringify([
        legs[0].stops[0].boardingSegment,
        ...legs.map((l) => [l.route.line, l.stops.at(-1).code]),
      ]);
      const distance = (first?.distance || 0) + km;
      const access = legs[0].stops[0].access;
      const exit = node.exit;
      const walkMeters = (access?.meters || 0) + (exit?.meters || 0);
      const previous = options.get(key);
      const previousWalk = previous?.walkMeters ?? 0;
      if (
        !previous ||
        walkMeters < previousWalk ||
        (walkMeters === previousWalk && distance < previous.distance)
      ) {
        const total = legs.some((l) => l.price === null)
          ? null
          : legs.reduce((n, l) => n + l.price, 0);
        const trip = { legs, distance, total };
        if (roadPins) Object.assign(trip, { access, exit, walkMeters });
        options.set(key, trip);
      }
      return;
    }
    let boarding;
    for (const [next, length] of node.links) {
      if (nodes[next].code === origin) continue;
      if (length !== null) {
        walk([...path, next], km + length, first);
      } else if (!first && path.length > 1) {
        boarding ??= leg(path, km);
        walk([next], 0, boarding);
      }
    }
  }
  nodes.forEach((node, id) => {
    if (node.code === origin) walk([id], 0, null);
  });
  return [...options.values()].sort((a, b) => {
    const cost = (a.total ?? Infinity) - (b.total ?? Infinity);
    const transfers = a.legs.length - b.legs.length;
    return (
      (sort === "fare" ? cost || transfers : transfers || cost) ||
      a.distance - b.distance
    );
  });
}

// Compare every pickup against the complete result set, independent of page and sort.
// A first direct ride qualifies even when it costs more than a two-ride trip.
function nearbyTrips(data, query, trips) {
  const links = data.walks[query.origin] || [];
  if (query.line || !trips.length || !links.length) return [];
  const fares = trips.map((t) => t.total).filter((n) => n !== null);
  const base = fares.length ? Math.min(...fares) : null;
  const needsTransfer = trips.every((t) => t.legs.length > 1);
  const options = [];
  for (const walk of links) {
    if (walk.code === query.destination) continue;
    const rides = findTrips(data, {
      ...query,
      origin: walk.code,
      sort: "fare",
    });
    const seen = new Set();
    for (const ride of rides) {
      const direct = ride.legs.length === 1;
      const skipsTransfer = needsTransfer && direct;
      const saved =
        base === null || ride.total === null ? null : base - ride.total;
      if (!(saved > 0 || skipsTransfer) || seen.has(direct)) continue;
      // A vehicle returning past the starting landmark can be boarded there.
      if (ride.legs[0].stops.some((s) => s.code === query.origin)) continue;
      seen.add(direct);
      options.push({ walk, ride, base, saved, skipsTransfer });
      if (direct) break;
    }
  }
  return rankWalks(options);
}

// Keep trade-offs: a longer walk must save more or require fewer rides.
function rankWalks(options) {
  return options
    .filter(
      (a) =>
        !options.some((b) => {
          const costA = a.ride.total ?? Infinity;
          const costB = b.ride.total ?? Infinity;
          return (
            b.walk.meters <= a.walk.meters &&
            costB <= costA &&
            b.ride.legs.length <= a.ride.legs.length &&
            (b.walk.meters < a.walk.meters ||
              costB < costA ||
              b.ride.legs.length < a.ride.legs.length)
          );
        }),
    )
    .sort(
      (a, b) =>
        a.walk.meters - b.walk.meters ||
        a.ride.legs.length - b.ride.legs.length,
    );
}

if (typeof module !== "undefined")
  module.exports = { findTrips, fare, nearbyTrips, rankWalks };
