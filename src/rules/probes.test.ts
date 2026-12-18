import { test } from "node:test";
import assert from "node:assert/strict";
import { DRONE, FLIGHT } from "./data.ts";
import { apply, newGame } from "./engine.ts";
import { checkProbeTo, checkRedirect, colonyOn, flyProbe, newEmpire, probeHeight, redirectShip, sendProbe, sendShip, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pid } from "./galaxy.ts";
import { fly, landFirst, rockyPlanets } from "./testkit.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };

test("a colony ship arrives with its survey drones, which fly round, sweep on battery, and fly on to other worlds", () => {
  let e = newEmpire(4);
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
  assert.equal(e.probes[0].trip!.to, b);
  for (let k = 0; k < 60 && e.probes[0].trip; k++) e = tickEmpire(e);
  assert.equal(e.probes[0].planet, b);
  e = months(probeHeight(e, d.id, true), 2);
  assert.ok(e.charts[b].some((v) => v === 2), "a deep sweep from low orbit, on the chart");
  // a colony ship arriving there starts from the chart
  const seen = e.charts[b].filter((v) => v > 0).length;
  e = fly(sendShip({ ...e, ships: e.ships + 1 }, b));
  assert.ok(colonyOn(e, b)!.state.blocks.filter((x) => x.vision > 0).length >= seen);
  assert.equal(e.charts[b], undefined, "the colony holds what was seen now");
});

test("a colony ship in orbit flies on to another world, keeping what it scanned on the chart", () => {
  let e = newEmpire(4);
  const [a, b] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  e = months(e, 2); // its sweeps
  const seen = colonyOn(e, a)!.state.blocks.filter((x) => x.vision > 0).length;
  assert.ok(seen > 0);
  assert.equal(checkRedirect(e, a, a), "Already here");
  e = redirectShip(e, a, b);
  assert.ok(!colonyOn(e, a));
  assert.equal(e.charts[a].filter((v) => v > 0).length, seen);
  assert.ok(e.fleet.some((f) => f.kind === "colony" && f.from === a && f.to === b));
  e = fly(e);
  assert.equal(colonyOn(e, b)!.state.phase, "orbit");
  assert.equal(colonyOn(e, b)!.state.ship!.battery, FLIGHT.battery);
});

test("a Survey Drone built at a colony joins your drones over its block", () => {
  let e = newEmpire(4);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s = colonyOn(e, a)!.state, before = e.probes.length;
  e = withColony(e, a, apply({ ...s, stock: { ...s.stock, minerals: 999 } }, { kind: "orbital", id: "satellite", block: 2, layer: 0 }));
  e = tickEmpire(e);
  assert.equal(e.probes.length, before + 1);
  const d = e.probes[e.probes.length - 1];
  assert.deepEqual([d.planet, d.ship.low], [a, true]);
  assert.equal(colonyOn(e, a)!.state.drones, undefined);
  assert.ok(newGame(1, 12, "continental").drones === undefined);
});
