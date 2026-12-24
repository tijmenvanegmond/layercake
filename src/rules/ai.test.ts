import { test } from "node:test";
import assert from "node:assert/strict";
import { aiBuild, aiExport, aiFocus, aiFood, aiLand, aiMonth, aiRank, aiShipyard, aiSwitch, aiTrade, needs, specPicks } from "./ai.ts";
import { FLIGHT, MARKET } from "./data.ts";
import { check, apply, countOrbital, economy, hoverOver, launchCapacity, newGame, planOf, setPlan, tick } from "./engine.ts";
import { colonyOn } from "./empire.ts";
import type { Route } from "./logistics.ts";
import { flatRing, richColony } from "./testkit.ts";
import type { GameState } from "./types.ts";

const colony = () => { const { e, a } = richColony(3); return colonyOn(e, a)!.state; };

test("aiLand: scans, then lands where the first city's border takes the most land, the same way every time", () => {
  const s = aiLand(newGame(42, 20, "continental"));
  assert.equal(s.phase, "colony");
  assert.deepEqual(aiLand(newGame(42, 20, "continental")), s);
  // no other site it could have picked (with what it scanned) would have held more land
  let scanned = newGame(42, 20, "continental");
  for (let k = 0; scanned.ship!.battery >= FLIGHT.satellite; k++) scanned = apply(scanned, { kind: "scan", block: Math.floor((k * 20) / 3) % 20 });
  const held = s.blocks.filter((b) => b.owned).length;
  for (let k = 0; k < 20; k++) { const o = hoverOver(scanned, k); if (!check(o, { kind: "land", block: k })) assert.ok(apply(o, { kind: "land", block: k }).blocks.filter((b) => b.owned).length <= held); }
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

test("aiBuild buys the best worth for its minerals, and saves up for it rather than buy something worse", () => {
  const s = { ...colony(), queue: [], tick: 0, seed: 0 };
  const ranked = aiRank(s);
  assert.ok(ranked.length > 3, "it sees options");
  for (let k = 1; k < ranked.length; k++) assert.ok(ranked[k - 1].score >= ranked[k].score, "best value for the price first");
  const bought = aiBuild(s);
  assert.deepEqual(bought.queue[0].action, ranked.find((x) => !check(s, x.a))!.a);
  // too poor for the best today but it comes soon at its income: nothing cheaper is bought meanwhile
  const poor = { ...s, stock: { ...s.stock, minerals: 120, alloys: 0 }, orbitStock: { ...s.orbitStock, alloys: 0, minerals: 0 } };
  const top = aiRank(poor)[0];
  assert.deepEqual(aiBuild(poor).queue.map((o) => o.action), check(poor, top.a) ? [] : [top.a, ...aiBuild(poor).queue.slice(1).map((o) => o.action)]);
});

test("aiBuild: a colony that finds nothing to buy rests (doesn't weigh its options again) a while, unless it runs short", () => {
  const s = { ...colony(), queue: [], tick: 0, seed: 0, stock: { ...colony().stock, minerals: 5000, alloys: 500 } };
  // no land of its own and every orbit slot taken: nothing to build, so it rests half a year
  const full = { ...s, blocks: s.blocks.map((b) => ({ ...b, owned: false })), orbit: s.orbit.map(() => ["habitat", "habitat"]) };
  const rested = aiBuild(full);
  assert.equal(rested.queue.length, 0);
  assert.equal(rested.aiRest, 6);
  // resting, a rich colony buys nothing; once the rest is over it does
  assert.ok(aiBuild(s).queue.length > 0);
  assert.equal(aiBuild({ ...s, tick: 3, aiRest: 6 }).queue.length, 0);
  assert.ok(aiBuild({ ...s, tick: 6, aiRest: 6 }).queue.length > 0);
  // short of a good (here food, with mouths to feed), it looks again at once
  const hungry = { ...s, tick: 3, aiRest: 6, stock: { ...s.stock, food: 0 }, pops: 40 };
  assert.ok(economy(hungry).shortages.includes("food"));
  assert.ok(aiBuild(hungry).queue.length > 0);
});

test("aiFocus: a rival plans one colony a month, the one running short first, then the rest by turns", () => {
  const s = { ...colony(), queue: [], tick: 0, seed: 0, stock: { ...colony().stock, minerals: 5000, alloys: 500 } };
  const hungry = { ...s, stock: { ...s.stock, food: 0 }, pops: 40 };
  assert.deepEqual([...aiFocus([s, s, hungry], 0)], [2]);
  assert.deepEqual([...aiFocus([s, s, s], 0)], [0]);
  assert.deepEqual([...aiFocus([s, s, s], 1)], [1]);
  // a resting colony and one with every builder busy wait their turn without taking it
  assert.deepEqual([...aiFocus([{ ...s, aiRest: 6 }, s], 0)], [1]);
  // planning in focus doesn't wait for the third month; out of focus it plans nothing
  assert.ok(aiMonth({ ...s, tick: 1 }, false, true).queue.length > 0);
  assert.equal(aiMonth(s, false, false).queue.filter((o) => o.action.kind !== "research").length, aiMonth({ ...s, tick: 1 }).queue.filter((o) => o.action.kind !== "research").length);
});

test("rivals put wind turbines on their highest generators", () => {
  const s = flatRing([0]);
  const short = { ...s, blocks: s.blocks.map((b, i) => (i >= 1 && i <= 3 ? { ...b, district: "energy", level: 1, owned: true, height: i === 2 ? 3 : 1 }
    : i >= 4 && i <= 6 ? { ...b, district: "industry", level: 1, owned: true } : b)) };
  const mills = aiRank(short).filter((x) => x.a.kind === "building" && x.a.id === "wind_turbine");
  assert.ok(mills.length > 0, "a wind turbine is on its list");
  assert.equal("block" in mills[0].a && mills[0].a.block, 2, "the peak first");
});

test("needs: what piles up is worth little, what runs short a lot", () => {
  const s = colony(), e = economy(s);
  const full = needs({ ...s, stock: { ...s.stock, food: 5000 } }, e), empty = needs({ ...s, stock: { ...s.stock, food: 0 } }, { ...e, net: { ...e.net, food: -2 } });
  assert.ok(full.food < 0.1 && empty.food >= 3);
});

test("aiSwitch: with no minerals coming in it switches industry off until a mine pays, then back on", () => {
  // a flat ring, a city and three industrial districts eating every mineral there is, and ground for a mine next door
  const s = flatRing([0]);
  const hungry = { ...s, blocks: s.blocks.map((b, i) => (i >= 1 && i <= 3 ? { ...b, deposit: "none", district: "industry", level: 1, owned: true } : i === 4 ? { ...b, terrain: "mountain", deposit: "minerals", owned: true } : { ...b, deposit: "none" })), stock: { ...s.stock, minerals: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 }, off: [] };
  assert.ok(economy(hungry).net.minerals < 1, "the test wants a colony eating all its minerals");
  const off = aiSwitch(hungry);
  assert.equal(off.off!.length, 1);
  assert.equal(off.blocks[off.off![0]].district, "industry");
  assert.deepEqual(aiSwitch({ ...off, stock: { ...off.stock, minerals: 400 } }).off, [], "rich again: back on");
});

test("a rival world short of food drains its depot's food share, and feeds again once it grows a surplus", () => {
  const s = colony();
  const hungry = { ...s, pops: 1000, stock: { ...s.stock, food: 0 } };
  assert.ok(economy(hungry).net.food < 0);
  assert.equal(planOf(aiFood(hungry), "food"), "drain");
  const fed = { ...setPlan(s, "food", "drain"), pops: 0, stock: { ...s.stock, food: 1e4 } };
  assert.ok(economy(fed).net.food > 0);
  assert.equal(planOf(aiFood(fed), "food"), "feed");
});

test("at war with a War Factory up, it saves its research for mechs", () => {
  let s = newGame(3, 20, "continental");
  s = { ...s, phase: "colony", stock: { minerals: 0, food: 100, alloys: 0, research: 150, fuel: 0 }, techs: ["war_orbital_defence"],
    blocks: s.blocks.map((b, k) => (k === 0 ? { ...b, owned: true, district: "military", level: 1, building: "war_factory" } : b)) };
  assert.deepEqual(aiMonth(s, true, false).techs, s.techs, "too little for Ground Forces: it waits");
  assert.ok(aiMonth(s, false, false).techs.length > 1, "in peace it takes whatever it can");
  assert.ok(aiMonth({ ...s, stock: { ...s.stock, research: 400 } }, true, false).techs.includes("war_ground_forces"));
});

test("rivals specialize: by what a colony has and lacks in peace, a Citadel first when arming, and never the same twice first", () => {
  const flat = flatRing([0]), lots = { minerals: 9000, food: 900, alloys: 900, research: 0, fuel: 0 };
  const s: GameState = { ...flat, stock: lots, blocks: flat.blocks.map((b, i) => (i === 0 ? { ...b, level: 2 } : i < 4 ? { ...b, owned: true, district: "farm", level: 1 } : b)) };
  const w = { food: 3, energy: 0.3, minerals: 1, alloys: 1, research: 0.5, fuel: 0, housing: 0.1, floor: 3 };
  assert.equal(specPicks(s, false, w)[0], "farming");
  assert.ok(!specPicks(s, false, w).includes("citadel"), "no Citadel in peace");
  assert.equal(specPicks(s, true, w)[0], "citadel");
  // a Mining City is worth more over oil, and a rival short of power builds the rig once it has one
  const dry = { ...s, blocks: s.blocks.map((b, i) => (i > 0 && i < 4 ? { ...b, district: "mine", deposit: "none", vision: 2 as const } : b)) };
  const wet = { ...dry, blocks: dry.blocks.map((b, i) => (i > 0 && i < 4 ? { ...b, deposit: "oil" } : b)) }, dim = { ...w, energy: 3, minerals: 0.2 };
  assert.ok(specPicks(wet, false, dim).indexOf("mining") < specPicks(dry, false, dim).indexOf("mining"));
  const town = { ...wet, blocks: wet.blocks.map((b, i) => (i === 0 ? { ...b, level: 3, focus: "mining" } : i > 1 && i < 6 ? { ...b, owned: true, district: "industry", level: 1 } : b)) };
  assert.ok(aiRank(town).some((o) => o.a.kind === "building" && o.a.id === "oil_rig"));
  const has = { ...s, blocks: s.blocks.map((b, i) => (i ? b : { ...b, level: 3, focus: "farming" })) };
  assert.notEqual(specPicks(has, false, w)[0], "farming");
  // its plans for the level 2 city are picks, all of them allowed
  const picks = aiRank(s).flatMap((o) => (o.a.kind === "upgrade" && o.a.block === 0 ? [o.a] : []));
  assert.ok(picks.length && picks.every((a) => a.focus && !check(s, a)));
});
