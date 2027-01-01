"use strict";

const assert = require("node:assert/strict");
const { findTrips, nearbyTrips } = require("../static/routing.js");
const data = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const defaults = {
  date: "2027-01-01",
  passenger: "regular",
  vehicle: "modern",
  sort: "transfers",
};

function compare(origin, destination, changes = {}) {
  const query = {
    ...defaults,
    origin: "c-" + origin,
    destination: "c-" + destination,
    ...changes,
  };
  const original = findTrips(data, query);
  const offers = nearbyTrips(data, query, original);
  for (const { ride, walk, base, saved, skipsTransfer } of offers) {
    assert.equal(ride.legs.at(-1).stops.at(-1).code, query.destination);
    assert.equal(ride.legs[0].stops[0].code, walk.code);
    assert(saved > 0 || skipsTransfer);
    if (saved !== null) {
      assert.equal(base, Math.min(...original.map((t) => t.total)));
      assert.equal(base - ride.total, saved);
    }
    if (skipsTransfer) {
      assert.equal(ride.legs.length, 1);
      assert(original.every((t) => t.legs.length === 2));
    }
  }
  return offers;
}

const [same] = compare("ui", "molo");
assert.equal(same.walk.code, "c-market");
assert.equal(same.saved, 250);
assert.equal(same.ride.legs[0].route.line, "17");
assert(!same.skipsTransfer);
assert.deepEqual(compare("ui", "molo", { sort: "fare" }), [same]);
const [direct] = compare("wvsu", "festive");
assert(direct.skipsTransfer);
// The Jaro transfer onto Route 14 now costs two base fares.
assert.equal(direct.base, 3400);
assert.equal(direct.saved, 750);
assert.equal(
  compare("wvsu", "festive", { vehicle: "traditional" })[0].saved,
  600,
);
assert.notEqual(
  compare("wvsu", "festive", { passenger: "student" })[0].saved,
  750,
);
assert.equal(compare("cpu", "molo")[0].ride.legs.length, 2);
assert.equal(compare("robpavia", "libertad")[0].walk.code, "c-ungka");
assert.equal(compare("jaro", "sm").length, 0);
assert.equal(compare("ui", "ui").length, 0);
assert.equal(compare("ui", "molo", { line: "17" }).length, 0);
assert.equal(compare("ui", "molo", { date: "2020-01-01" }).length, 0);
assert.equal(compare("wvsu", "festive", { date: "2020-01-01" })[0].saved, null);

// Force a direct alternative above the original fare and check the difference
// stays negative. The UI uses the sign to distinguish cost from savings.
const query = { ...defaults, origin: "c-wvsu", destination: "c-festive" };
const [premium] = nearbyTrips(data, query, [{ legs: [{}, {}], total: 2500 }]);
assert.equal(premium.saved, -150);
assert(premium.skipsTransfer);
assert.equal(nearbyTrips(data, query, [{ legs: [{}], total: 2500 }]).length, 0);

// Run the same pin routing logic as the app against the compiled local street graph.
const atlas = require("../data/city/atlas.json");
const engine = require("../static/pin-route.js")(
  {
    ...atlas,
    points: atlas.points.map(([a, b]) => [10 + a / 1e5, 122 + b / 1e5]),
  },
  findTrips,
);
const pinned = { ...defaults, origin: "from", destination: "to" };
const { rankWalks } = require("../static/routing.js");
const roadside = { ...defaults, origin: "c-wvsu", destination: "c-festive" };
const [road] = engine.nearby(
  data,
  roadside,
  findTrips(data, roadside),
  rankWalks,
);
assert(road.skipsTransfer);
assert(road.walk.meters < direct.walk.meters);
assert(road.saved > direct.saved);
const pins = { from: [10.78603, 122.58878], to: [10.71366, 122.55213] };
const plans = engine.plan(data, pinned, pins);
assert(plans.some((t) => t.legs.length === 1 && t.legs[0].route.line === "LD"));
// Two pins halfway along a long block with no named stops nearby.
const block = [
  [10.7, 122.5],
  [10.7, 122.56],
];
const street = require("../static/pin-route.js")(
  {
    points: block,
    edges: [0, 1, 1, 0],
    stops: {},
    pickupRoads: [["Main Street", [0, 1]]],
  },
  findTrips,
);
const testRide = {
  nodes: [
    { code: "a", name: "A", route: 1, links: [[1, 656]], path: [] },
    { code: "b", name: "B", route: 1, links: [], path: block },
  ],
  services: { 1: { rules: data.rates, line: "14", terminal: "B" } },
};
const from = [10.701, 122.51],
  to = [10.701, 122.55];
const [partial] = street.plan(testRide, pinned, { from, to });
assert.equal(partial.walkMeters, 222);
assert.equal(partial.distance, 437);
assert.equal(partial.total, 1950);
assert.deepEqual(partial.legs[0].stops.at(-1).path, [
  [10.7, 122.51],
  [10.7, 122.55],
]);
assert.equal(street.plan(testRide, pinned, { from: to, to: from }).length, 0);
assert(
  plans.every(
    (t) =>
      t.access && t.exit && t.walkMeters === t.access.meters + t.exit.meters,
  ),
);
assert.equal(engine.plan(data, pinned, { ...pins, from: [0, 0] }).length, 0);
assert.equal(engine.plan(data, pinned, { ...pins, to: pins.from }).length, 0);
assert(
  engine
    .plan(data, pinned, {
      from: atlas.stops["c-ui"].slice(0, 2),
      to: atlas.stops["c-market"].slice(0, 2),
    })
    .some((t) => !t.legs.length && t.total === 0),
);

// A five-minute walk to a passing service, retaining an exact destination.
const [mall] = engine.plan(
  data,
  { ...defaults, origin: "pin", destination: "c-sm" },
  { pin: [10.737, 122.54] },
);
assert(mall.access.meters < 400);
assert.equal(mall.legs.length, 1);
const [pickup, next] = mall.legs[0].stops;
assert.match(pickup.street, /Aquino/);
assert.deepEqual(mall.access.path.at(-1), next.path[0]);
assert.equal(mall.legs[0].stops.at(-1).code, "c-sm");
assert(!mall.exit);
const excluded = require("../static/pin-route.js")(
  {
    points: block,
    edges: [0, 1, 1, 0],
    stops: {},
    pickupRoads: [],
  },
  findTrips,
);
// Only the two known landmarks remain eligible on an excluded block.
const [fallback] = excluded.plan(testRide, pinned, { from, to });
assert.equal(fallback.distance, 656);
assert.equal(fallback.legs[0].stops[0].name, "A");
assert.equal(fallback.legs[0].stops.at(-1).name, "B");
