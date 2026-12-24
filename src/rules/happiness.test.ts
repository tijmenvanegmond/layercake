// Happiness, unrest, revolts and migration between factions. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { HAPPY } from "./data.ts";
import { check, economy, hoverOver, settle } from "./engine.ts";
import type { Empire } from "./empire.ts";
import { colonyOn, othersOn, sendShip, tickEmpire, withColony } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { flip } from "./ground.ts";
import { happiness, migrate, moodMonth, revolt } from "./pops.ts";
import { syncRing } from "./shared.ts";
import type { Block, GameState } from "./types.ts";
import { fly, richColony, withShip } from "./testkit.ts";

/** A hand-built colony past its pioneer years: "district" or "-" per block, all plains, all owned. */
function colony(spec: string[], pops: number, food = 500): GameState {
  const blocks: Block[] = spec.map((d) => ({ terrain: "plains", height: 1, deposit: "none", district: d === "-" ? null : d, building: null,
    level: d === "city" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const }));
  return { seed: 0, planetClass: "barren", phase: "colony", blocks, techs: [], tick: HAPPY.pioneer.months, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [], pops,
    stock: { minerals: 500, food, alloys: 0, research: 0, fuel: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 } };
}
const pts = (s: GameState, what: string) => happiness(s).why.find((w) => w.what === what)?.pts ?? 0;

test("happiness: what adds and what takes away, and the breakdown adds up", () => {
  const s = colony(["city", "farm", "farm", "-"], 4);
  const h = happiness(s);
  assert.equal(h.value, HAPPY.base + h.why.reduce((t, w) => t + w.pts, 0));
  assert.equal(pts(s, "Food to spare"), HAPPY.fed);
  assert.equal(pts({ ...s, levy: true }, "Levy"), -HAPPY.levy);
  assert.equal(pts({ ...s, levy: true, scars: 3 }, "Levy"), 0, "with war on the planet people rally to the levy");
  assert.equal(pts({ ...s, scars: 3 }, "War on the planet"), -3 * HAPPY.scar);
  assert.equal(pts({ ...s, blockaded: true }, "Blockade"), -HAPPY.blockade[0]);
  assert.equal(pts({ ...s, blockaded: true, siege: 1 }, "Blockade"), -HAPPY.blockade[1]);
  const park = { ...s, blocks: s.blocks.map((b, i) => (i === 0 ? { ...b, building: "park" } : b)) };
  assert.equal(pts(park, "Parks and markets"), 8);
  const taken = { ...s, blocks: s.blocks.map((b, i) => (i === 0 ? { ...b, taken: true } : b)) };
  assert.equal(pts(taken, "Conquered cities"), -HAPPY.occupied);
  // jobless and homeless pops are unhappy; a colony that's just landed has its pioneer spirit
  assert.ok(pts(colony(["city", "-", "-", "-"], 4), "Jobless") < 0);
  assert.ok(pts({ ...s, tick: 0 }, "Pioneer spirit") === HAPPY.pioneer.pts);
  // starving
  const hungry = colony(["city", "-", "-", "-"], 10, 0);
  assert.equal(pts(hungry, "Starving"), -HAPPY.starving);
});

test("unrest builds while happiness is low, slows every job but the farms, and fades again", () => {
  const sad: GameState = { ...colony(["city", "-", "-", "-"], 4), levy: true, blockaded: true, scars: 6 };
  assert.ok(happiness(sad).value < HAPPY.unrestBelow, `${happiness(sad).value}`);
  let s = sad;
  for (let m = 0; m < 3; m++) s = moodMonth(s);
  assert.ok((s.unrest ?? 0) > 0);
  assert.equal(s.scars, 3, "war scars fade a month at a time");
  const calm = colony(["city", "farm", "mine", "-"], 4);
  assert.ok(economy({ ...calm, unrest: 1 }).net.minerals < economy(calm).net.minerals, "jobs run slower");
  assert.equal(economy({ ...calm, unrest: 1 }).net.food, economy(calm).net.food, "people still feed themselves (Tijmen 2026-12-18)");
  let back: GameState = { ...calm, unrest: 0.5 };
  for (let m = 0; m < 10; m++) back = moodMonth(back);
  assert.equal(back.unrest, 0);
  const settled = moodMonth(calm);
  assert.equal(moodMonth(settled), settled, "nothing changed: the same object");
});

test("happiness never jumps: it eases toward what the colony gives, a few points a month", () => {
  const s = { ...colony(["city", "farm", "farm", "-"], 4), mood: 80 };
  const h = happiness(s);
  assert.equal(h.value, 80);
  assert.ok(h.target < 70);
  const next = moodMonth(s);
  assert.equal(next.mood, 80 - HAPPY.ease);
  let t: GameState = next;
  for (let m = 0; m < 40; m++) t = moodMonth(t);
  assert.equal(t.mood, h.target, "it gets there");
});

test("content pops drift to a clearly happier neighbour, never to a sadder one; between planets it is slower", () => {
  const sad = { ...colony(["city", "farm", "farm", "farm"], 4), levy: true, blockaded: true };
  const glad = { ...colony(["city", "city", "farm", "farm", "farm", "farm", "farm", "farm"], 3), blocks: colony(["city", "city", "farm", "farm", "farm", "farm", "farm", "farm"], 3).blocks.map((b, i) => (i === 0 ? { ...b, building: "park" } : b)) };
  assert.ok(happiness(glad).value > happiness(sad).value + HAPPY.drift);
  const ring = migrate([{ by: "player", state: sad }, { by: "veyl", state: glad }]);
  assert.equal(ring.moves.length, 1);
  assert.equal(ring.moves[0].from, "player");
  assert.equal(ring.states[0].pops! + ring.states[1].pops!, 7, "nobody is lost on the way");
  const system = migrate([{ by: "player", state: sad }, { by: "veyl", state: glad }], HAPPY.systemRate);
  assert.ok(system.moves[0].pops < ring.moves[0].pops);
  const none = migrate([{ by: "player", state: sad }, { by: "veyl", state: glad }], 1, () => false);
  assert.equal(none.moves.length, 0, "only linked colonies trade people");
});

test("revolt: at full unrest the city nearest a happier neighbour goes over with all its people; a last city only strikes", () => {
  const n = 12;
  const flat = (cities: number[], own: (i: number) => boolean): GameState => settle({ ...colony(Array.from({ length: n }, (_, i) => (cities.includes(i) ? "city" : "-")), 6), blocks: colony(Array.from({ length: n }, (_, i) => (cities.includes(i) ? "city" : "-")), 6).blocks.map((b, i) => ({ ...b, owned: own(i), border: 1 })) });
  let you: GameState = { ...flat([1, 4], (i) => i < 6), unrest: 1, levy: true, blockaded: true };
  let them = flat([8], (i) => i >= 6);
  them = { ...them, blocks: them.blocks.map((b, i) => (i === 8 ? { ...b, building: "park" } : b)) };
  [you, them] = syncRing([{ by: "player", state: you }, { by: "veyl", state: them }]) as [GameState, GameState];
  const views = [{ by: "player", state: you }, { by: "veyl", state: them }];
  const r = revolt(views, 0)!;
  assert.deepEqual(r, { block: 4, to: 1 }, "the city nearest them");
  const [w, l] = flip(them, you, "veyl", r.block, 0);
  assert.equal(Math.round((w.pops! + l.pops!) * 100) / 100, 12, "nobody dies in a revolt");
  assert.equal(w.blocks[4].district, "city");
  assert.equal(revolt(views, 1), null, "content: no revolt");
  const one = { ...you, blocks: you.blocks.map((b, i) => (i === 4 ? { ...b, district: null, level: 0 } : b)) };
  assert.equal(revolt([{ by: "player", state: one }, views[1]], 0), null, "a colony keeps its last city");
});

test("occupation: troops on your own land hold unrest down while you hold conquered cities; the conquest fades", () => {
  // a sad colony (levy, blockade, scars) that has taken a city: 4 pops
  const base: GameState = { ...colony(["city", "city", "farm", "-"], 4), levy: true, blockaded: true, scars: 6 };
  const taken: GameState = { ...base, blocks: base.blocks.map((b, i) => (i === 1 ? { ...b, taken: true, takenAt: base.tick } : b)) };
  assert.ok(happiness(taken).value < HAPPY.unrestBelow, `${happiness(taken).value}`);
  assert.equal(happiness(taken).order, 0, "no troops, no order");
  assert.equal(happiness({ ...base, units: 8 }).order, 0, "troops only oppress where you hold conquered cities");
  const held: GameState = { ...taken, units: 2 };
  assert.equal(happiness(held).order, Math.round(HAPPY.order.pts * 2 / 4), "points per soldier per pop");
  assert.equal(happiness({ ...taken, units: 40 }).order, HAPPY.order.cap, "up to the cap");
  assert.equal(happiness({ ...taken, units: 40 }).target, happiness(taken).target, "nobody is happier for it");
  // a stack on your own land counts; one standing on enemy land (off at the front) doesn't
  const stack = (block: number) => ({ ...taken, stacks: [{ id: 1, block, units: 8, troops: {}, }] }) as GameState;
  assert.equal(happiness(stack(0)).order, HAPPY.order.cap);
  const away = stack(3);
  assert.equal(happiness({ ...away, blocks: away.blocks.map((b, i) => (i === 3 ? { ...b, holder: "veyl", owned: false } : b)) }).order, 0);
  // enough troops: unrest doesn't build, and unrest already there fades
  let calm: GameState = { ...taken, units: 40 }, wild: GameState = taken;
  for (let m = 0; m < 12; m++) { calm = moodMonth(calm); wild = moodMonth(wild); }
  assert.equal(calm.unrest ?? 0, 0);
  assert.ok((wild.unrest ?? 0) > 0);
  let quiet: GameState = { ...wild, units: 40 };
  for (let m = 0; m < 30; m++) quiet = moodMonth(quiet);
  assert.equal(quiet.unrest, 0);
  // the conquered malus fades over HAPPY.occupiedFade months
  const pts0 = pts(taken, "Conquered cities");
  assert.equal(pts({ ...taken, tick: taken.tick + HAPPY.occupiedFade / 2 }, "Conquered cities"), Math.round(pts0 / 2));
  assert.equal(pts({ ...taken, tick: taken.tick + HAPPY.occupiedFade }, "Conquered cities"), 0);
  assert.equal(happiness({ ...taken, units: 40, tick: taken.tick + HAPPY.occupiedFade }).order, 0, "once it's yours, no more need");
});

test("a conquered city on a shared ring stays yours while your troops hold it; without them it goes back", () => {
  const n = 12;
  const flat = (cities: number[], own: (i: number) => boolean): GameState => settle({ ...colony(Array.from({ length: n }, (_, i) => (cities.includes(i) ? "city" : "-")), 6), blocks: colony(Array.from({ length: n }, (_, i) => (cities.includes(i) ? "city" : "-")), 6).blocks.map((b, i) => ({ ...b, owned: own(i), border: 1 })) });
  // Tijmen's case: a blockaded colony at war on its planet has taken a city next door, and sits round 30
  let you: GameState = { ...flat([1, 4], (i) => i < 6), blockaded: true, scars: 6 };
  you = { ...you, blocks: you.blocks.map((b, i) => (i === 4 ? { ...b, taken: true, takenAt: you.tick } : i === 2 || i === 3 ? { ...b, district: "farm" } : b)) };
  let them = flat([8], (i) => i >= 6);
  them = { ...them, blocks: them.blocks.map((b, i) => (i === 8 ? { ...b, building: "park" } : i === 7 || i === 9 ? { ...b, district: "farm" } : b)) };
  [you, them] = syncRing([{ by: "player", state: you }, { by: "veyl", state: them }]) as [GameState, GameState];
  assert.ok(Math.abs(happiness(you).target - 30) <= 5, `${happiness(you).target}`);
  const run = (st: GameState) => { for (let m = 0; m < 60; m++) st = moodMonth({ ...st, scars: 6 }); return revolt([{ by: "player", state: st }, { by: "veyl", state: them }], 0); };
  assert.deepEqual(run(you), { block: 4, to: 1 }, "no troops: it revolts back");
  assert.equal(run({ ...you, units: 6 }), null, "a garrison of a soldier a pop holds it");
});

/** You and the first rival side by side on its home planet. */
function sideBySide(): { e: Empire; planet: number } {
  let { e } = richColony();
  const r = e.rivals[0], planet = r.colonies[0].planet;
  e = { ...withShip(e), known: [...e.known, sysOf(planet)], rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: 60 } : x)) };
  e = fly(sendShip(e, planet));
  let s = colonyOn(e, planet)!.state;
  s = { ...s, blocks: s.blocks.map((b) => ({ ...b, vision: Math.max(b.vision, 1) as 0 | 1 | 2 })) };
  const site = s.blocks.findIndex((_, k) => !check(hoverOver(s, k), { kind: "land", block: k }));
  e = withColony(e, planet, settle({ ...s, phase: "colony", blocks: s.blocks.map((b, k) => (k === site ? { ...b, district: "city", level: 3, border: 3 } : b)) }));
  return { e, planet };
}

test("a rival's unhappy people move to you across the border, and they hold it against you", () => {
  let { e, planet } = sideBySide();
  // you: a park and jobs to spare; them: a levy, scars and a blockade
  const you = colonyOn(e, planet)!.state, city = you.blocks.findIndex((b) => b.district === "city" && !b.holder);
  const jobs = you.blocks.map((b, i) => i).filter((i) => you.blocks[i].owned && !you.blocks[i].holder && !you.blocks[i].district).slice(0, 3);
  e = withColony(e, planet, { ...you, pops: 2, tick: 100, blocks: you.blocks.map((b, i) => (i === city ? { ...b, building: "park" } : jobs.includes(i) ? { ...b, district: "farm" } : b)) });
  // them: starving and crowded (the AI can't fix that within a month)
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => (c.planet === planet ? { ...c, state: { ...c.state, tick: 100, mood: 20, pops: economy(c.state).housing + 4, stock: { ...c.state.stock, food: 0 } } } : c)) } : r)) };
  const them = othersOn(e, planet)[0].state;
  assert.ok(happiness(colonyOn(e, planet)!.state).value > happiness(them).value + HAPPY.drift, `${happiness(colonyOn(e, planet)!.state).value} vs ${happiness(them).value}`);
  const before = e.rivals[0].relation, pops = colonyOn(e, planet)!.state.pops!;
  e = tickEmpire(e);
  assert.ok(colonyOn(e, planet)!.state.pops! > pops, "settlers came");
  assert.ok(e.rivals[0].relation < before, "they resent it");
});
