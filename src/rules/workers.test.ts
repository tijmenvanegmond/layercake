// Mining ships and survey drones as real ships (war.ts isWorker): shot at, escorted, jumping on fuel, in no fleet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIP_CLASSES } from "./data.ts";
import { headedFor } from "./bodies.ts";
import { colonyOn, droneShip, minerShip, orderMinerShip, sendProbe, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { laneNeighbours, pid, sysOf } from "./galaxy.ts";
import { checkOrder, fleetStatus, groupLoose, members, orderFleet, setStance } from "./navy.ts";
import { launch } from "./probes.ts";
import { richColony } from "./testkit.ts";
import { flying, jumping, newWarship, overPlanet } from "./war.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };
/** Your colony on `a` with an idle mining ship (id 700) over slot 0, and `b` another world there. */
function withMiner(hold = {}) {
  const { e, a, b } = richColony();
  return { a, b, e: { ...e, nextId: 800, warships: [{ ...newWarship(700, sysOf(a), a, 1, "miner"), slot: 0 }], miners: [{ id: 700, hold }] } as Empire };
}
/** The first rival at war with you, with `n` cruisers over planet `p`, slot 0. */
const raided = (e: Empire, p: number, n = 2): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i ? r : { ...r, met: true, relation: -90, war: { since: 0 },
  warships: Array.from({ length: n }, (_, k) => ({ ...newWarship(500 + k, sysOf(p), p, 1, "cruiser"), slot: 0, fleet: 1 })),
  navy: [{ id: 1, name: "1st Fleet", order: { kind: "ai" as const }, stance: "aggressive" as const }] })) });

test("a mining ship under enemy guns is shot at, and what it carried drifts where it was", () => {
  const { e: e0, a } = withMiner({ minerals: 40 });
  // over a world with nothing to run to: its only colony is the one under fire
  let e = raided(e0, a, 4);
  for (let k = 0; k < 8 && e.miners.length; k++) e = tickEmpire(e);
  assert.equal(minerShip(e, 700), undefined);
  assert.equal(e.miners.length, 0, "its orders go with it");
  assert.ok((e.debris!.find((d) => d.planet === a)!.goods.minerals ?? 0) > 20, "its load is there to salvage");
});

test("a mining ship leaves a world with enemy guns over it, and keeps away while they are there", () => {
  const { e: e0, a, b } = withMiner();
  const job = { kind: "salvage" as const, at: b };
  let e: Empire = { ...e0, debris: [{ planet: b, goods: { alloys: 300 }, since: 0 }], miners: [{ id: 700, job, hold: {} }], warships: [{ ...newWarship(700, sysOf(b), b, 1, "miner"), slot: 9 }] };
  e = raided(e, b, 1);
  e = tickEmpire(e);
  const w = minerShip(e, 700)!;
  assert.equal(headedFor(w), a, "off home");
  assert.equal(e.miners[0].job?.at, b, "it keeps its job");
  // guns gone: back to work by itself
  e = { ...e, rivals: e.rivals.map((r) => ({ ...r, war: null, warships: [] })) };
  e = months(e, 8);
  assert.equal(overPlanet(minerShip(e, 700)!), b);
});

test("a survey drone is shot down like any ship", () => {
  let { e, a } = richColony();
  e = raided(launch(e, a, 0), a, 4);
  assert.equal(droneShip(e, e.probes[0])!.hp, SHIP_CLASSES.probe.hp);
  for (let k = 0; k < 6 && e.probes.length; k++) e = tickEmpire(e);
  assert.equal(e.probes.length, 0);
  assert.ok(!e.warships.some((w) => w.cls === "probe"));
});

test("mining ships and drones join no fleet and cost no upkeep", () => {
  let { e, a } = withMiner();
  e = launch(e, a, 3);
  e = groupLoose(e.galaxy, { ...e, warships: [...e.warships, newWarship(701, sysOf(a), a)] }, false);
  e = months(e, 2);
  assert.deepEqual(e.navy.map((f) => members(e.warships, f.id).map((w) => w.id)), [[701]]);
  assert.ok(e.warships.filter((w) => w.id !== 701).every((w) => w.fleet === undefined && w.hp === SHIP_CLASSES[w.cls!].hp));
});

test("escort: a fleet goes where the ship it guards goes, until that ship is gone", () => {
  let { e, a, b } = withMiner();
  e = groupLoose(e.galaxy, { ...e, warships: [...e.warships, newWarship(701, sysOf(a), a)] }, false);
  const f = e.navy[0].id;
  assert.match(checkOrder(e, f, { kind: "escort", ship: 999 })!, /\w/);
  assert.equal(checkOrder(e, f, { kind: "escort", ship: 700 }), null);
  e = orderFleet(setStance(e, f, "aggressive"), f, { kind: "escort", ship: 700 });
  assert.equal(fleetStatus(e, f), "escort");
  e = { ...e, debris: [{ planet: b, goods: { alloys: 900 }, since: 0 }] };
  e = orderMinerShip(e, 700, { job: { kind: "salvage", at: b } });
  for (let k = 0; k < 12 && overPlanet(members(e.warships, f)[0]) !== b; k++) e = tickEmpire(e);
  assert.equal(overPlanet(members(e.warships, f)[0]), b, "alongside at the field");
  e = tickEmpire({ ...e, miners: [], warships: e.warships.filter((w) => w.id !== 700) });
  assert.equal(e.navy[0].order.kind, "hold");
});

test("with jump fuel a mining ship and a drone jump to the next system like a warship", () => {
  let { e, a } = withMiner();
  const s = colonyOn(e, a)!.state, to = laneNeighbours(e.galaxy, sysOf(a))[0], there = pid(to, 0);
  e = withColony(e, a, { ...s, techs: [...s.techs, "jump_drive"], orbitStock: { ...s.orbitStock, fuel: 20 } });
  e = { ...e, known: [...e.known, to], galaxy: { ...e.galaxy, gates: [] }, debris: [{ planet: there, goods: { alloys: 300 }, since: 0 }] };
  e = launch(e, a, 3);
  const id = e.probes[0].id;
  e = orderMinerShip(e, 700, { job: { kind: "salvage", at: there } }, true);
  e = sendProbe(e, id, there, true);
  assert.ok([700, id].every((x) => { const w = e.warships.find((y) => y.id === x)!; return w.jump && jumping(w) && !flying(w); }));
  assert.ok(colonyOn(e, a)!.state.orbitStock.fuel < 20, "burnt from the depot");
  e = months(e, 2);
  assert.ok([700, id].every((x) => overPlanet(e.warships.find((y) => y.id === x)!) === there));
  assert.equal(e.probes[0].planet, there);
});
