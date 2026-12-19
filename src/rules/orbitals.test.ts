import { test } from "node:test";
import assert from "node:assert/strict";
import { ORBITALS, SHIP_CLASSES, WAR } from "./data.ts";
import { apply, check, depotCapacity, launchCapacity, ORBITAL_BY_ID, upgradeOf } from "./engine.ts";
import { buildWarship, checkBuildWarship, colonyOn, declareWar, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pathBetween, sysOf } from "./galaxy.ts";
import { battle, fleetTime, maxHp, newWarship } from "./war.ts";
import { build, richColony } from "./testkit.ts";
import type { GameState } from "./types.ts";

const colony = (e: Empire, a: number) => colonyOn(e, a)!.state;
/** A free slot over a block you hold, in a layer the structure takes. */
function slotFor(s: GameState, id: string) {
  const o = ORBITAL_BY_ID[id];
  for (let block = 0; block < s.blocks.length; block++) for (const layer of o.layers) if (!check(s, { kind: "orbital", id, block, layer })) return { block, layer };
  throw new Error(`no slot for ${id}`);
}

test("every upgrade chain is well formed: levels count up from a level-1 entry of the same kind", () => {
  for (const o of ORBITALS) {
    if (!o.from) { assert.equal(o.level, 1, o.id); assert.equal(o.kind, o.id); continue; }
    const below = ORBITAL_BY_ID[o.from];
    assert.equal(below.kind, o.kind, o.id);
    assert.equal(below.level + 1, o.level, o.id);
    assert.deepEqual(below.layers, o.layers, `${o.id} sits where ${below.id} does`);
  }
  assert.equal(new Set(ORBITALS.filter((o) => !o.from).map((o) => o.id)).size, 9, "the eight structures plus the orbital cannon");
});

test("orbitals upgrade in place: the slot keeps one id, the upgrade costs its step, scrapping refunds the whole chain", () => {
  const { e, a } = richColony();
  let s = { ...colony(e, a), techs: ["orbital_logistics"] };
  const at = slotFor(s, "depot");
  const cap0 = depotCapacity(s);
  assert.match(check(s, { kind: "orbital", id: "depot2", ...at })!, /Upgrades a built Orbital Depot/);
  s = apply(s, { kind: "orbital", id: "depot", ...at });
  assert.equal(depotCapacity(s), cap0 + 600);
  assert.equal(upgradeOf("depot")!.id, "depot2");
  const before = s.orbitStock.alloys;
  s = apply(s, { kind: "orbital", id: "depot2", ...at });
  assert.equal(s.orbit[at.block][at.layer], "depot2");
  assert.equal(depotCapacity(s), cap0 + 1400);
  assert.ok(before - s.orbitStock.alloys > 0, "paid the step");
  s = apply(s, { kind: "orbital", id: "depot3", ...at });
  assert.equal(depotCapacity(s), cap0 + 2400);
  assert.match(check(s, { kind: "orbital", id: "depot", ...at })!, /taken/);
  const m = s.orbitStock.minerals;
  s = apply(s, { kind: "deorbit", ...at });
  assert.equal(s.orbit[at.block][at.layer], null);
  assert.ok(s.orbitStock.minerals - m >= Math.floor((60 + 60 + 80) * 0.5), "half of all three steps back");
});

test("a survey satellite surveys, then deorbits: it never keeps the slot", () => {
  const { e, a } = richColony();
  const s = colony(e, a);
  const at = slotFor(s, "satellite");
  const t = apply(s, { kind: "orbital", id: "satellite", ...at });
  assert.equal(t.orbit[at.block][at.layer], null);
  assert.ok(t.blocks[at.block].vision >= 2, "the block below is surveyed");
});

test("a Twin Tether lifts twice what an elevator does", () => {
  const { e, a } = richColony();
  let s = { ...colony(e, a), techs: ["elevator_theory", "mass_drivers", "orbital_logistics"] };
  const k = s.blocks.findIndex((b, i) => b.owned && !b.building && !check(s, { kind: "orbital", id: "elevator", block: i, layer: 0 }));
  s = apply(s, { kind: "orbital", id: "elevator", block: k, layer: 0 });
  const one = launchCapacity(s).elevators;
  s = apply(s, { kind: "orbital", id: "elevator2", block: k, layer: 0 });
  assert.equal(launchCapacity(s).elevators, 2 * one);
});

test("cruisers need a Drydock, are tougher, and slow their fleet down", () => {
  let { e, a } = richColony();
  assert.match(checkBuildWarship(e, a, "cruiser")!, /Drydock/);
  const s = colony(e, a);
  const yard = s.orbit.findIndex((o) => o[0] === "shipyard");
  e = withColony(e, a, apply({ ...s, orbitStock: { ...s.orbitStock, alloys: 1000, minerals: 1000 } }, { kind: "orbital", id: "shipyard2", block: yard, layer: 0 }));
  assert.equal(checkBuildWarship(e, a, "cruiser"), null);
  e = build(buildWarship(e, a, "cruiser"));
  const c = e.warships.find((w) => w.cls === "cruiser")!;
  assert.ok(c, "a cruiser came off the slipway");
  assert.equal(c.hp, SHIP_CLASSES.cruiser.hp);
  assert.equal(maxHp(newWarship(1, 0)), SHIP_CLASSES.frigate.hp);
  const g = e.galaxy, far = g.systems.findIndex((_, i) => pathBetween(g, 0, i).length === 3);
  assert.ok(fleetTime(g, 0, far, [newWarship(1, 0), c]) > fleetTime(g, 0, far, [newWarship(1, 0)]));
  // in battle a cruiser outlasts a frigate and hits harder
  const r = battle([{ ...newWarship(1, 5, undefined, 1, "cruiser") }], [newWarship(2, 5)], new Set(), new Set());
  assert.equal(r.b[0].hp, SHIP_CLASSES.frigate.hp - SHIP_CLASSES.cruiser.attack * WAR.pace);
  assert.equal(r.a[0].hp, SHIP_CLASSES.cruiser.hp - SHIP_CLASSES.frigate.attack * WAR.pace);
});

test("battleships need a Fleet Yard, outlast cruisers and set the slowest pace", () => {
  let { e, a } = richColony();
  const s = colony(e, a), yard = s.orbit.findIndex((o) => o[0] === "shipyard"), rich = { ...s, orbitStock: { ...s.orbitStock, alloys: 2000, minerals: 2000 }, techs: [...s.techs, "war_orbital_defence", "war_siege"] };
  const dock = apply(rich, { kind: "orbital", id: "shipyard2", block: yard, layer: 0 });
  e = withColony(e, a, dock);
  assert.match(checkBuildWarship(e, a, "battleship")!, /Fleet Yard/);
  e = withColony(e, a, apply(dock, { kind: "orbital", id: "shipyard3", block: yard, layer: 0 }));
  assert.equal(checkBuildWarship(e, a, "battleship"), null);
  e = build(buildWarship(e, a, "battleship"));
  const b = e.warships.find((w) => w.cls === "battleship")!;
  assert.ok(b, "a battleship came off the slipway");
  assert.equal(b.hp, SHIP_CLASSES.battleship.hp);
  assert.ok(SHIP_CLASSES.battleship.hp > SHIP_CLASSES.cruiser.hp && SHIP_CLASSES.battleship.attack > SHIP_CLASSES.cruiser.attack);
  const g = e.galaxy, far = g.systems.findIndex((_, i) => pathBetween(g, 0, i).length === 3);
  assert.ok(fleetTime(g, 0, far, [newWarship(1, 0, undefined, 1, "cruiser"), b]) > fleetTime(g, 0, far, [newWarship(1, 0, undefined, 1, "cruiser")]));
});

test("an upgraded defence platform fights with its level's guns", () => {
  const { e, a } = richColony();
  let s = { ...colony(e, a), techs: ["war_orbital_defence", "war_siege"] };
  const at = slotFor(s, "defence");
  s = apply(apply(s, { kind: "orbital", id: "defence", ...at }), { kind: "orbital", id: "defence2", ...at });
  let x = withColony(e, a, s);
  x = declareWar({ ...x, rivals: x.rivals.map((r, i) => (i === 0 ? { ...r, met: true } : r)) }, x.rivals[0].id);
  const raider = { ...newWarship(900, sysOf(a), a, 1), fleet: undefined };
  x = { ...x, rivals: x.rivals.map((r, i) => (i === 0 ? { ...r, warships: [raider] } : r)) };
  x = tickEmpire(x);
  const rec = (x.battles ?? []).find((b) => b.planet === a);
  assert.ok(rec, "the battle is recorded for the show");
  const gun = rec!.mine.find((f) => f.what === "defence2")!;
  assert.equal(gun.max, ORBITAL_BY_ID.defence2.guns!.hp);
  assert.equal(gun.attack, ORBITAL_BY_ID.defence2.guns!.attack);
  assert.equal(rec!.theirs[0].dmg, Math.min(rec!.theirs[0].hp, rec!.mine.reduce((t, f) => t + f.attack, 0) * (rec!.mineHome ? 1.5 : 1) * WAR.pace));
});
