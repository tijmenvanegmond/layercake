import { test } from "node:test";
import assert from "node:assert/strict";
import { newEmpire } from "../rules/empire.ts";
import { knownTechs } from "../rules/research.ts";
import { migrate, SAVE_VERSION } from "./state.ts";
import { landFirst, rockyPlanets, fly } from "../rules/testkit.ts";
import { sendShip, withColony } from "../rules/empire.ts";

test("a version 9 save gains an empty research queue and keeps its techs", () => {
  let e = newEmpire(3);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  e = withColony(e, e.colonies[0].planet, { ...e.colonies[0].state, techs: ["deep_core", "orbital_logistics"] });
  const { research: _new, ...old } = e;
  const saved = JSON.parse(JSON.stringify({ version: 9, empire: old, colony: a }));
  const s = migrate(saved)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.research, { queue: [], progress: {} });
  assert.deepEqual(knownTechs(s.empire).sort(), ["deep_core", "orbital_logistics"]);
});

test("a version 13 save loads, and preview saves lose their small structures", () => {
  let e = newEmpire(4);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 13, empire: e, colony: a }));
  for (const c of old.empire.colonies) for (const b of c.state.blocks) b.small = "shrine";
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.ok(s.empire.colonies.every((c) => c.state.blocks.every((b) => !("small" in b))));
});

test("a version 15 save groups its warships into fleets", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s0 = Math.floor(a / 100);
  const warships = [{ id: 1, at: s0, hp: 30, planet: a, layer: 2 }, { id: 2, at: s0, hp: 20, planet: a, layer: 2 }];
  const rivals = e.rivals.map((r, i) => (i === 0 ? { ...r, warships: [{ id: 9, at: 3, hp: 30 }] } : r));
  const s = migrate(JSON.parse(JSON.stringify({ version: 15, empire: { ...e, warships, rivals }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(s.empire.navy!.length, 1);
  assert.ok(s.empire.warships!.every((w) => w.fleet === s.empire.navy![0].id));
  assert.equal(s.empire.rivals[0].navy![0].order.kind, "ai");
});

test("a version 16 save loads: survey satellites still up come down, the rest of orbit stays", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 16, empire: e, colony: a }));
  const st = old.empire.colonies[0].state;
  st.orbit[0] = ["depot", "satellite", "solar"];
  const m = st.orbitStock.minerals;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const o = s.empire.colonies[0].state;
  assert.deepEqual(o.orbit[0], ["depot", null, "solar"]);
  assert.equal(o.orbitStock.minerals, m + 50);
});
