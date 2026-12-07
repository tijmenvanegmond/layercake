import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUND } from "./data.ts";
import { check, economy } from "./engine.ts";
import { checkInvade, colonyOn, invade, tickEmpire } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { capture, enemyBlocks, garrisonCap, groundMonth, landTroops, nextTarget, raise } from "./ground.ts";
import type { GameState } from "./types.ts";
import { newWarship } from "./war.ts";
import { richColony } from "./testkit.ts";

/** A flat ring with one level-1 city at block 0 and farms around it. */
function ring(n = 10): GameState {
  const { e, a } = richColony();
  const s = colonyOn(e, a)!.state;
  const blocks = s.blocks.slice(0, n).map((b, i) => ({ ...b, terrain: "plains", height: 1, vision: 2 as const, owned: true, holder: undefined,
    district: i === 0 ? "city" : i < 4 || i > n - 3 ? "farm" : null, building: null, level: i === 0 ? 1 : 0, border: 3, growth: 0 }));
  return { ...s, blocks, orbit: blocks.map(() => []), queue: [], units: 0 };
}

test("cities raise a garrison up to their cap", () => {
  let s = ring();
  assert.equal(garrisonCap(s), GROUND.cap);
  for (let k = 0; k < 40; k++) s = raise(s);
  assert.equal(s.units, GROUND.cap);
});

test("troops land far from the cities, and their blocks stop working for you", () => {
  const s = landTroops(ring(), "veyl", 8);
  const k = s.blocks.findIndex((b) => b.holder === "veyl");
  assert.equal(k, 5, "opposite the city");
  assert.equal(s.blocks[k].owned, false);
  assert.equal(check(s, { kind: "district", id: "farm", block: k }), "Held by enemy troops");
  const farm = landTroops({ ...ring(), blocks: ring().blocks.map((b, i) => (i === 5 ? { ...b, district: "farm" } : b)) }, "veyl", 8);
  assert.equal(economy(farm).net.food, economy(ring()).net.food, "the farm under enemy troops yields nothing");
  assert.equal(landTroops(s, "veyl", 2).front!.units, 10, "more troops reinforce");
});

test("the stronger side pushes the front block by block; cities cost their level, cliffs one more", () => {
  let s = landTroops(ring(), "veyl", 20);
  assert.deepEqual(nextTarget(s, true), { block: 4, cost: 1 });
  const hilly = { ...s, blocks: s.blocks.map((b, i) => (i === 4 ? { ...b, height: 3 } : b)) };
  assert.equal(nextTarget(hilly, true)!.cost, 1, "block 6 is still flat");
  const walled = { ...hilly, blocks: hilly.blocks.map((b, i) => (i === 6 ? { ...b, height: 3 } : b)) };
  assert.equal(nextTarget(walled, true)!.cost, 1 + GROUND.cliffExtra);
  let months = 0, fell = false;
  while (!fell && months < 60) { const r = groundMonth(s, true); s = r.state; fell = r.fell; months++; }
  assert.ok(fell, "the last city falls");
  const won = capture(s);
  assert.equal(enemyBlocks(won), 0);
  assert.equal(won.front, undefined);
  assert.ok(won.blocks.filter((b) => b.district === "city")[0].owned);
});

test("a strong garrison drives the invaders off; at peace the front just holds", () => {
  let s: GameState = { ...landTroops(ring(), "veyl", 2), units: 10 };
  for (let k = 0; k < 10 && s.front; k++) s = groundMonth(s, true).state;
  assert.equal(s.front, undefined);
  assert.equal(enemyBlocks(s), 0);
  let p: GameState = { ...landTroops(ring(), "veyl", 20), units: 1 };
  for (let k = 0; k < 10; k++) p = groundMonth(p, false).state;
  assert.equal(enemyBlocks(p), 1, "no fighting without a war: a shared planet");
});

/** You at war with the first rival, with a fleet holding its home orbit and plenty of goods. */
function siege(): { e: Empire; a: number; target: number } {
  let { e, a } = richColony();
  const r = e.rivals[0], target = r.colonies[0].planet;
  e = { ...e, known: [...e.known, sysOf(target)], warships: [0, 1, 2, 3, 4].map((i) => newWarship(i + 900, sysOf(target))),
    rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e.month }, warships: [] } : x)) };
  return { e: tickEmpire(e), a, target };
}

test("you can invade an enemy colony whose orbit you hold, and take it", () => {
  let { e, a, target } = siege();
  assert.equal(e.rivals[0].colonies[0].state.blockaded, true);
  assert.equal(checkInvade(e, a, e.rivals[1].colonies[0].planet), "You aren't at war with them");
  assert.equal(checkInvade(e, a, target), null);
  for (let k = 0; k < 4; k++) {
    for (let m = 0; m < 30 && (e.yards.length || e.fleet.some((f) => f.kind === "troops")); m++) e = tickEmpire(e);
    if (colonyOn(e, target)) break;
    if (!checkInvade(e, a, target)) e = invade(e, a, target);
  }
  for (let m = 0; m < 120 && !colonyOn(e, target); m++) e = tickEmpire(e);
  assert.ok(colonyOn(e, target), "the colony is yours");
  assert.ok(!e.rivals[0].colonies.some((c) => c.planet === target));
  assert.ok(e.news.some((n) => /is yours/.test(n.text)));
});

test("a rival holding your orbit sends troops by the same rules", () => {
  let { e, a } = richColony();
  const lots = { minerals: 2000, energy: 2000, food: 2000, alloys: 2000, research: 0 };
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 }, warships: [0, 1, 2].map((k) => newWarship(500 + k, sysOf(a))),
    colonies: r.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: lots } })) } : r)) };
  for (let m = 0; m < 8 && !e.rivals[0].yards.some((y) => y.kind === "troops"); m++) e = tickEmpire(e);
  assert.ok(e.rivals[0].yards.some((y) => y.kind === "troops" && y.target === a) || e.rivals[0].fleet.some((f) => f.kind === "troops"));
});
