// Empty colonies, the end of the game, and the month's cost. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { POP } from "./data.ts";
import { economy, popGrowth, tick } from "./engine.ts";
import { colonyOn, deserted, gameOver, gone, tickEmpire, withColony } from "./empire.ts";
import { raise } from "./ground.ts";
import { sysOf } from "./galaxy.ts";
import { richColony } from "./testkit.ts";
import { newWarship } from "./war.ts";
import type { GameState } from "./types.ts";

const finite = (x: unknown): boolean => (typeof x === "number" ? Number.isFinite(x) : !x || typeof x !== "object" ? true : Object.values(x).every(finite));

test("a colony at 0 pops: no NaN anywhere, nothing is staffed, and settlers trickle back once there is food", () => {
  const { e, a } = richColony(3);
  const s: GameState = { ...colonyOn(e, a)!.state, pops: 0, units: 0, troops: {} };
  const eco = economy(s);
  assert.ok(finite(eco) && finite(popGrowth(s, eco)));
  assert.equal(eco.staffing, eco.workersDemand > 0 ? 0 : 1);
  let t = s;
  for (let m = 0; m < 24; m++) t = tick(t);
  assert.ok(finite(t));
  assert.ok(t.pops! > 0, "pops come back into the empty homes");
});

test("a starving garrison goes home to farm, and a colony running out of food drafts nobody", () => {
  const { e, a } = richColony(3);
  // nothing in the store and nothing in the depot (soldiers eat from the depot first)
  const s: GameState = { ...colonyOn(e, a)!.state, pops: 0, units: 60, stock: { ...colonyOn(e, a)!.state.stock, food: 0 }, orbitStock: { ...colonyOn(e, a)!.state.orbitStock, food: 0 } };
  assert.ok(economy(s).shortages.includes("food"));
  const t = tick(s);
  assert.ok(t.units! < 60, "soldiers left");
  assert.ok(Math.abs(t.pops! - (60 - t.units!) * POP.infantry) < 0.02, "and became pops again");
  const hungry: GameState = { ...colonyOn(e, a)!.state, pops: 8, units: 0, stock: { ...colonyOn(e, a)!.state.stock, food: 0 } };
  assert.equal(raise(hungry).units ?? 0, 0);
});

test("a colony with no city and no pops is abandoned, troops or not; one with a city stays an outpost; a foothold stays", () => {
  const { e, a } = richColony(3);
  const s = colonyOn(e, a)!.state;
  const empty: GameState = { ...s, pops: 0, units: 0, troops: {}, blocks: s.blocks.map((b) => (b.district === "city" ? { ...b, district: null, level: 0 } : b)) };
  assert.ok(deserted(empty));
  assert.ok(!deserted({ ...s, pops: 0, units: 0, troops: {} }), "a city left: an empty outpost, not abandoned");
  assert.ok(deserted({ ...empty, units: 12 }), "a garrison alone doesn't hold a colony (Tijmen 2026-12-12)");
  assert.ok(!deserted({ ...empty, pops: 3 }), "pops without a city stay (they can build one)");
  assert.ok(!deserted({ ...empty, beachhead: true }), "an invasion's foothold is the ground war's to decide");
  const next = tickEmpire(withColony(e, a, empty));
  assert.ok(!colonyOn(next, a), "the colony is gone");
  assert.ok(next.news.some((n) => n.text.includes("abandoned")));
});

test("game over: lost with no colony and no colony ship once the clock runs; won when every rival is gone", () => {
  const { e: start, a } = richColony(3), e = { ...start, month: 5 };
  assert.equal(gameOver(e), null);
  assert.equal(gameOver({ ...e, month: 0, colonies: [], fleet: [] }), null, "a new game before the first launch is not over");
  assert.deepEqual(gameOver({ ...e, colonies: [], fleet: [] }), { kind: "lost", month: e.month });
  assert.equal(gameOver({ ...e, colonies: [], fleet: [], warships: [newWarship(99, sysOf(a), a, 1, "colony")] }), null, "a colony ship left");
  const dead = { ...e, rivals: e.rivals.map((r) => ({ ...r, colonies: [], fleet: [] })) };
  assert.ok(dead.rivals.every(gone));
  assert.deepEqual(gameOver(dead), { kind: "won", month: e.month });
  assert.equal(gameOver({ ...dead, playOn: true }), null, "chose to keep playing");
  // a faction that is gone stays gone: it plays no more turns
  const later = tickEmpire(tickEmpire(dead));
  assert.ok(later.rivals.every((r) => !r.colonies.length && !r.fleet.length));
});

test("the economy is kept with its state: asking twice costs nothing and gives the same object", () => {
  const { e, a } = richColony(3);
  const s = colonyOn(e, a)!.state;
  assert.equal(economy(s), economy(s));
  assert.deepEqual(economy({ ...s }), economy(s), "a copy computes the same economy");
});
