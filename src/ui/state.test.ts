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
