import { test } from "node:test";
import assert from "node:assert/strict";
import { DRONE, FLIGHT } from "./data.ts";
import { newGame } from "./engine.ts";
import { buildDrone, checkBuildDrone, checkProbeTo, checkSend, colonyOn, droneGoal, droneShip, flyProbe, probeHeight, sendProbe, sendShip, survey, surveyable, tickEmpire } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pid } from "./galaxy.ts";
import { build, fly, richColony, rockyPlanets, openEmpire, withShip } from "./testkit.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };

test("a colony ship arrives with its survey drones, which fly round, sweep on battery, and fly on to other worlds", () => {
  let e = openEmpire(4);
  const [a, b] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  assert.equal(e.probes.length, DRONE.carried);
  const d = e.probes[0], n = colonyOn(e, a)!.state.blocks.length;
  assert.deepEqual([d.planet, d.ship.at, d.ship.battery], [a, Math.floor(n / 2), DRONE.battery]);
  // over your own world it sweeps onto the colony's blocks
  e = months(flyProbe(e, d.id, (d.ship.at + 3) % n), 1);
  assert.ok(colonyOn(e, a)!.state.blocks[(d.ship.at + 2) % n].vision >= 1, "it surveyed on its way");
  assert.equal(e.probes[0].ship.at, (d.ship.at + 3) % n);
  // to another world in the system: a trip, then it sweeps your chart of it
  assert.equal(checkProbeTo(e, d.id, a), "Already there");
  assert.match(checkProbeTo(e, d.id, pid(0, 99))!, /No such planet/);
  e = sendProbe(e, d.id, b);
  assert.equal(droneShip(e, e.probes[0])!.dest, b);
  for (let k = 0; k < 60 && e.probes[0].planet !== b; k++) e = tickEmpire(e);
  assert.equal(e.probes[0].planet, b);
  e = months(probeHeight(e, d.id, true), 2);
  assert.ok(e.charts[b].some((v) => v === 2), "a deep sweep from low orbit, on the chart");
  // a colony ship arriving there starts from the chart
  const seen = e.charts[b].filter((v) => v > 0).length;
  e = fly(sendShip(withShip(e), b));
  assert.ok(colonyOn(e, b)!.state.blocks.filter((x) => x.vision > 0).length >= seen);
  assert.equal(e.charts[b], undefined, "the colony holds what was seen now");
});

test("a colony ship in orbit flies on to another world, keeping what it scanned on the chart", () => {
  let e = openEmpire(4);
  const [a, b] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  e = months(e, 2); // its sweeps
  const seen = colonyOn(e, a)!.state.blocks.filter((x) => x.vision > 0).length;
  assert.ok(seen > 0);
  assert.equal(checkSend(e, a), "Your ship is already here");
  e = sendShip(e, b);
  assert.ok(colonyOn(e, a), "it spools up over the world it was scanning, and goes on scanning till it jumps");
  e = fly(e);
  assert.ok(!colonyOn(e, a));
  assert.ok(e.charts[a].filter((v) => v > 0).length >= seen);
  assert.equal(colonyOn(e, b)!.state.phase, "orbit");
  assert.equal(colonyOn(e, b)!.state.ship!.battery, FLIGHT.battery);
});

test("one survey order: the Yard builds a drone that stays round its world, or flies to the system it was sent to", () => {
  let { e, a } = richColony();
  const before = e.probes.length;
  assert.equal(checkBuildDrone(e, a), null);
  e = build(buildDrone(e, a));
  assert.equal(e.probes.length, before + 1);
  const d = e.probes[e.probes.length - 1];
  assert.deepEqual([d.planet, droneShip(e, d)!.to], [a, undefined], "ready over its own world");
  assert.ok(d.ship.battery >= DRONE.battery);
  assert.match(checkBuildDrone({ ...e, colonies: e.colonies.map((c) => (c.planet === a ? { ...c, state: { ...c.state, orbit: c.state.orbit.map(() => [null, null]) } } : c)) }, a)!, /Shipyard/);
  // ordered for a system: the same drone, flying there
  const target = surveyable(e)[0];
  e = build(survey(e, a, target));
  assert.ok(e.probes.some((x) => droneShip(e, x)?.dest === droneGoal(e, target)));
  assert.ok(e.fleet.every((f) => f.kind !== "survey"), "no survey ships any more");
  assert.ok(newGame(1, 12, "continental").drones === undefined);
});
