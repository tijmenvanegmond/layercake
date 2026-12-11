import { test } from "node:test";
import assert from "node:assert/strict";
import { aiExport, aiLand, aiMonth, aiShipyard, aiTrade } from "./ai.ts";
import { MARKET } from "./data.ts";
import { check, apply, countOrbital, launchCapacity, newGame, tick } from "./engine.ts";
import { colonyOn } from "./empire.ts";
import type { Route } from "./logistics.ts";
import { richColony } from "./testkit.ts";
import type { GameState } from "./types.ts";

const colony = () => { const { e, a } = richColony(3); return colonyOn(e, a)!.state; };

test("aiLand: scans, then lands where the first city's border takes the most land, the same way every time", () => {
  const s = aiLand(newGame(42, 20, "continental"));
  assert.equal(s.phase, "colony");
  assert.deepEqual(aiLand(newGame(42, 20, "continental")), s);
  // no other site it could have picked (with what it scanned) would have held more land
  let scanned = newGame(42, 20, "continental");
  for (let k = 0; scanned.scansLeft > 0; k++) scanned = apply(scanned, { kind: "scan", block: Math.floor((k * 20) / 3) % 20 });
  const held = s.blocks.filter((b) => b.owned).length;
  for (let k = 0; k < 20; k++) if (!check(scanned, { kind: "land", block: k })) assert.ok(apply(scanned, { kind: "land", block: k }).blocks.filter((b) => b.owned).length <= held);
});

test("aiMonth never changes the state it is given", () => {
  let s = colony();
  for (let m = 0; m < 24; m++) {
    const before = JSON.stringify(s);
    const next = aiMonth(s, m % 2 === 0);
    assert.equal(JSON.stringify(s), before, `month ${m}`);
    s = tick(next);
  }
});

test("aiMonth at war calls a levy and fortifies; at peace the levy goes home", () => {
  let s = colony();
  const military = (x: GameState) => x.blocks.some((b) => b.district === "military") || x.queue.some((o) => o.action.kind === "district" && o.action.id === "military");
  for (let m = 0; m < 36 && !military(s); m++) s = tick(aiMonth(s, true));
  assert.ok(military(s), "it lays down a military district for its defences");
  assert.equal(aiMonth(s, true).levy, true);
  assert.ok(!aiMonth({ ...s, levy: true }, false).levy);
});

test("aiShipyard orders one shipyard and only one", () => {
  const s = colony();
  const bare = { ...s, orbit: s.orbit.map(() => [null, null]), queue: [] };
  assert.equal(countOrbital(bare, "shipyard"), 0);
  const ordered = aiShipyard(bare);
  assert.ok(ordered.queue.some((o) => o.action.kind === "orbital" && o.action.id === "shipyard"));
  assert.equal(aiShipyard(ordered), ordered, "already on order");
});

test("aiExport lifts a big surface pile into orbit, and stops once the pile is gone", () => {
  const s = colony();
  assert.ok(launchCapacity(s).up >= 1, "the test wants launch capacity");
  const piled = aiExport({ ...s, lifts: [], stock: { ...s.stock, minerals: MARKET.aiExport * 3 }, orbitStock: { ...s.orbitStock, minerals: 0 } });
  const lift = piled.lifts?.find((l) => l.up && l.resource === "minerals");
  assert.ok(lift && lift.amount > 0);
  const gone = aiExport({ ...piled, stock: { ...piled.stock, minerals: 0 } });
  assert.ok(!gone.lifts?.some((l) => l.up && l.resource === "minerals" && l.amount > 0));
});

test("aiTrade drops a trade route to a side it has no pact with", () => {
  const { e, a } = richColony(3);
  const to = e.rivals[0].colonies[0].planet;
  const route: Route = { id: 99, from: a, to, resource: "minerals", rule: { kind: "fixed", amount: 10 }, priority: 0, trade: { side: "sell" } };
  const x = { ...e, rivals: e.rivals.map((r) => ({ ...r, pact: false })), routes: [route] };
  assert.ok(!aiTrade(x).routes.some((r) => r.id === 99));
});
