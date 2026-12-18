// The month never stops: rival AI bugs found by long runs, a rival's failed turn kept to itself, and blockades you can
// answer (Tijmen 2026-12-11: "the game's update (resources, building) can stop updating while the rest seems to work").
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiLand } from "./ai.ts";
import { check, costOf, newGame, order } from "./engine.ts";
import { checkRaiseArmy, colonyOn, declareWar, exposedAt, isolated, landersOf, tickEmpire, TURN_FAILED, withColony } from "./empire.ts";
import type { LogEntry } from "./types.ts";
import type { Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { newWarship } from "./war.ts";
import { richColony } from "./testkit.ts";

const failedTurns = (e: Empire) => e.news.filter((n) => n.text.includes(TURN_FAILED));

test("a rival landing on a shared planet skips blocks held by others' troops instead of throwing", () => {
  const s = newGame(5, 16, "continental");
  const held = { ...s, blocks: s.blocks.map((b, i) => (i % 2 === 0 ? { ...b, holder: "player" } : b)) };
  const landed = aiLand(held); // the old scan loop threw "Held by enemy troops" here
  assert.ok(landed.blocks.every((b, i) => b.holder || i % 2 === 1));
  assert.equal(landed.phase, "colony", "it still scanned the free blocks and landed");
});

test("a rival whose turn throws sits that month out, and the news says so", () => {
  const { e } = richColony();
  const r = e.rivals[0], news: LogEntry[] = [];
  const out = isolated(r, 5, news, () => { throw new Error("boom"); });
  assert.equal(out, r, "the rival stays as it was");
  assert.equal(news.length, 1);
  assert.match(news[0].text, /skipped its turn.*boom/);
  assert.equal(isolated(r, 5, news, () => ({ ...r, credits: 1 })).credits, 1, "a turn that works goes through");
});

test("long wars run without a rival turn failing (seeds that used to throw out of the month)", () => {
  for (const seed of [7, 9]) {
    let e = richColony(seed).e;
    for (let m = 0; m < 620; m++) {
      if (m === 30) for (const r of e.rivals) { try { e = declareWar(e, r.id); } catch { /* not met yet */ } }
      const before = failedTurns(e).length;
      e = tickEmpire(e);
      assert.equal(failedTurns(e).length, before, `seed ${seed} month ${e.month}: ${failedTurns(e).at(-1)?.text}`);
    }
  }
});

/** Your colony with a rival at war blockading it from low orbit. */
function blockaded() {
  const { e: e0, a } = richColony();
  const r = e0.rivals[0];
  const e: Empire = { ...e0, rivals: e0.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: 0 }, warships: [newWarship(500, sysOf(a), a, 0), newWarship(501, sysOf(a), a, 0)] } : x)) };
  void r;
  return { e, a };
}

test("your army over a colony blockaded from low orbit doesn't sit there: it lands and joins the garrison", () => {
  const { e: e0, a } = blockaded();
  const units = colonyOn(e0, a)!.state.units ?? 0;
  const e: Empire = { ...e0, landers: [{ planet: a, units: 12, troops: {} }] };
  assert.ok(exposedAt(e, a), "enemy warships in low orbit threaten troop ships in high orbit too");
  assert.match(checkRaiseArmy(e, a) ?? "", /blockade/);
  const next = tickEmpire(e);
  assert.equal(landersOf(next).length, 0, "no army left waiting in orbit");
  assert.ok((colonyOn(next, a)!.state.units ?? 0) >= units + 12 - 1, "it came down into the garrison");
});

test("an Orbital Cannon is paid from the ground, so a blockaded colony can still build one", () => {
  const { e, a } = blockaded();
  const blocked = tickEmpire(e);
  let s = colonyOn(blocked, a)!.state;
  assert.ok(s.blockaded && (s.siege ?? 0) === 0, "blockaded from low orbit");
  const block = s.blocks.findIndex((b) => b.owned && !b.holder && !b.district);
  s = { ...s, techs: [...s.techs, "war_orbital_defence"], blocks: s.blocks.map((b, i) => (i === block ? { ...b, district: "military", level: 1 } : b)),
    stock: { ...s.stock, minerals: 500, alloys: 200 }, orbitStock: { ...s.orbitStock, alloys: 0, minerals: 0 } };
  const a1 = { kind: "orbital" as const, id: "cannon", block, layer: 0 as const };
  assert.deepEqual(costOf(s, a1).orbit, {}, "nothing from the depot");
  assert.equal(check(s, a1), null);
  let x = withColony(blocked, a, order(s, a1));
  for (let k = 0; k < 12 && !colonyOn(x, a)!.state.orbit[block]?.[0]; k++) x = tickEmpire(x);
  assert.equal(colonyOn(x, a)!.state.orbit[block]?.[0], "cannon", "built under the blockade");
});
