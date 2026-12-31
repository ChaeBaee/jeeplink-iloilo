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
  { nodes, services },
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
      const key = JSON.stringify(
        legs.map((l) => [l.route.line, l.stops.at(-1).code]),
      );
      const distance = (first?.distance || 0) + km;
      if (!options.has(key) || distance < options.get(key).distance) {
        const total = legs.some((l) => l.price === null)
          ? null
          : legs.reduce((n, l) => n + l.price, 0);
        options.set(key, { legs, distance, total });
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

if (typeof module !== "undefined") module.exports = { findTrips, fare };
