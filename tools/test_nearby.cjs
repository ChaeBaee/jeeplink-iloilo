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
assert.equal(direct.saved, 1225);
assert.equal(
  compare("wvsu", "festive", { vehicle: "traditional" })[0].saved,
  1000,
);
assert.notEqual(
  compare("wvsu", "festive", { passenger: "student" })[0].saved,
  1225,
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
