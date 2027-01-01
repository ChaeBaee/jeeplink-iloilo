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
assert.equal(direct.saved, 1000);
assert.equal(
  compare("wvsu", "festive", { vehicle: "traditional" })[0].saved,
  800,
);
assert.notEqual(
  compare("wvsu", "festive", { passenger: "student" })[0].saved,
  1000,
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
const pins = { from: [10.78603, 122.58878], to: [10.71366, 122.55213] };
const plans = engine.plan(data, pinned, pins);
assert(plans.some((t) => t.legs.length === 1 && t.legs[0].route.line === "LD"));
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
// A short walk to the passing route should beat a detour to its next landmark.
const start = [10.737, 122.54];
const directToMall = engine.plan(
  data,
  { ...defaults, origin: "pin", destination: "c-sm" },
  { pin: start },
);
const road = directToMall[0];
assert(road.access.meters < 400);
assert.equal(road.legs.length, 1);
const [pickup, next] = road.legs[0].stops;
assert.equal(pickup.code, "roadside");
assert.match(pickup.name, /Aquino/);
assert.deepEqual(road.access.path.at(-1), next.path[0]);
assert.equal(road.legs[0].stops.at(-1).code, "c-sm");
const original = data.nodes[pickup.links[0][0]];
assert.notDeepEqual(original.path[0], next.path[0]);
assert.deepEqual(original.path.at(-1), next.path.at(-1));
assert(road.distance < data.services[pickup.route].distance);

// Long shared block, no nearby landmark anchors. A synthetic start may
// only ride forward on the matching street, never on a parallel road.
const points = [
  [10.7, 122.5],
  [10.7, 122.51],
  [10.7001, 122.5],
  [10.7001, 122.51],
];
const block = {
  points,
  edges: [0, 1, 1, 0],
  stops: {},
  pickupRoads: [["Test Street", [0, 1]]],
};
const mini = {
  nodes: [
    { code: "a", route: 1, path: [], links: [[1, 109]] },
    { code: "b", route: 1, path: points.slice(0, 2), links: [] },
  ],
  services: { 1: { rules: data.rates, line: "1", terminal: "B" } },
};
function testBlock(destination, atlas = block) {
  const test = require("../static/pin-route.js")(atlas, findTrips);
  return test.plan(
    mini,
    { ...defaults, origin: "here", destination },
    { here: [10.7, 122.505] },
  );
}
const [half] = testBlock("b");
assert(half.distance >= 52 && half.distance <= 57);
assert(half.access.meters < 25);
assert.equal(testBlock("a").length, 0);
assert.equal(testBlock("b", { ...block, pickupRoads: [] }).length, 0);
assert.equal(testBlock("b", { ...block, edges: [2, 3, 3, 2] }).length, 0);
