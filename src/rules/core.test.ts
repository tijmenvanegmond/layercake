// Planet tapping: building on volcanoes, Core Taps and the molten core they drain. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiRank } from "./ai.ts";
import { apply, check, coreLeft, coreMax, coreRichness, coreMonth, economy, heatOf, newGame, quakeChance, sharedCore, tapFactor, tick } from "./engine.ts";
import { BUILDING_BY_ID } from "./ring.ts";
import { syncRing } from "./shared.ts";
import { CORE, TECHS } from "./data.ts";
import type { Block, GameState } from "./types.ts";

/** "terrain/district/building/height" per block, everything held and surveyed; a barren planet unless told otherwise. */
function planet(spec: string[], techs: string[] = [], planetClass = "barren"): GameState {
  const blocks: Block[] = spec.map((s) => {
    const [terrain, d, b, h] = s.split("/");
    return { terrain, height: h && h !== "-" ? Number(h) : 1, deposit: "none", district: d && d !== "-" ? d : null, building: b && b !== "-" ? b : null,
      level: d && d !== "-" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const };
  });
  return { seed: 3, planetClass, phase: "colony", blocks, techs, tick: 0, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [],
    stock: { minerals: 5000, food: 5000, alloys: 500, research: 0, fuel: 0 }, orbitStock: { minerals: 500, food: 500, alloys: 500, research: 0, fuel: 0 } };
}
const ALL = TECHS.map((t) => t.id);

test("Lava Foundations: generators and mines go on a volcano; cities, farms, industry and landings still don't", () => {
  const s = planet(["plains/city", "volcano/-/-/2", "plains", "plains"]);
  for (const id of ["energy", "mine", "industry", "city", "farm"]) assert.match(check(s, { kind: "district", id, block: 1 })!, /volcano/i);
  const t = { ...s, techs: ["lava_foundations"] };
  for (const id of ["energy", "mine"]) assert.equal(check(t, { kind: "district", id, block: 1 }), null, id);
  for (const id of ["city", "farm", "industry"]) assert.match(check(t, { kind: "district", id, block: 1 })!, /Can't build/);
  assert.match(check(t, { kind: "dig", block: 1 })!, /dig into volcano/);
  // the lava pays: a generator on a volcano makes 4 more than on plains
  const gen = economy(apply(t, { kind: "district", id: "energy", block: 1 })).blocks[1];
  assert.ok(gen.sources.includes("Generator on a volcano: +4 energy (lava heat)"));
  assert.deepEqual(TECHS.find((x) => x.id === "core_tap")!.requires, ["lava_foundations", "geothermal_taps"]);
});

test("Core Taps go on a volcano's mine or generator until Mantle Bores, and need a core to tap", () => {
  const s = planet(["plains/city", "volcano/energy/-/2", "mountain/mine", "plains/farm"], ["lava_foundations"]);
  assert.match(check(s, { kind: "building", id: "core_tap", block: 1 })!, /Needs Core Tap/);
  const bare = { ...s, techs: [...s.techs, "core_tap"] };
  assert.match(check(bare, { kind: "building", id: "core_tap", block: 1 })!, /Needs a Mining City/);
  const t = { ...bare, blocks: bare.blocks.map((b, i) => (i ? b : { ...b, level: 3, focus: "mining" })) };
  assert.equal(check(t, { kind: "building", id: "core_tap", block: 1 }), null);
  assert.match(check(t, { kind: "building", id: "core_tap", block: 2 })!, /only goes on volcano \(Mantle Bores: anywhere\)/);
  assert.match(check(t, { kind: "building", id: "core_tap", block: 3 })!, /needs Mining or Generator/);
  assert.equal(check({ ...t, techs: [...t.techs, "mantle_bores"] }, { kind: "building", id: "core_tap", block: 2 }), null);
  // a ring habitat has nothing underneath; a dead core has nothing left
  assert.match(check({ ...t, planetClass: "ring_habitat", techs: ALL }, { kind: "building", id: "core_tap", block: 2 })!, /No molten core/);
  assert.match(check({ ...t, core: 0 }, { kind: "building", id: "core_tap", block: 1 })!, /core is cold/);
});

test("the core: its size by class and body, and how hard a tap runs: it goes with the core", () => {
  const n = (cls: string) => coreMax({ planetClass: cls, blocks: newGame(1, 20, cls).blocks });
  assert.equal(n("continental"), 20 * CORE.perBlock);
  assert.ok(n("volcanic") > n("continental") && n("continental") > n("barren"));
  assert.ok(n("rock_moon") > 0 && n("rock_moon") < n("continental") / 2 + 1);
  assert.equal(n("ring_habitat"), 0);
  // a full core surges, easing to x1 where the fade starts, then falling to nothing; a richer core gives more throughout
  assert.equal(tapFactor(1), CORE.surge);
  assert.ok(tapFactor(0.75) > 1 && tapFactor(0.75) < CORE.surge);
  assert.equal(tapFactor(CORE.fadeBelow), 1);
  assert.equal(tapFactor(CORE.fadeBelow / 2), 0.5);
  assert.equal(tapFactor(0), 0);
  assert.equal(tapFactor(CORE.fadeBelow, [], 1.6), 1.6);
  assert.ok(n("continental") / CORE.tapDrain >= 500, "one tap takes years and years to drain a planet's core");
  assert.equal(quakeChance(2, 0.9), 0, "no quakes while the core is hot");
  assert.ok(quakeChance(2, 0.1) > quakeChance(1, 0.1) && quakeChance(1, 0.1) > quakeChance(1, 0.4));
});

test("a Core Tap drains the core: a surge while full, x1 at half, less as it cools, and a dead core kills volcanoes and vents", () => {
  let s = planet(["plains/city", "volcano/energy/core_tap/2", "geothermal/energy", "volcano/-/-/2", "plains/farm", "plains/city"], ALL);
  const max = coreMax(s), rich = coreRichness(s), tap = BUILDING_BY_ID.core_tap.effect.add!;
  const m = (k: number) => Math.round(tap.minerals! * k * 100) / 100;
  assert.equal(heatOf(s), 1);
  const out = (x: GameState) => economy(x).blocks[1].yield;
  assert.equal(out(s).minerals, m(rich * CORE.surge), "a full core surges, times its richness (a barren world's is thin)");
  assert.equal(out({ ...s, planetClass: "volcanic", core: undefined }).minerals, m(1.6 * CORE.surge), "a volcanic world's taps hit hardest");
  s = tick(s);
  assert.equal(coreLeft(s), max - CORE.tapDrain, "one lit tap draws CORE.tapDrain heat a month");
  // half way down: x1; a quarter left: half that, said in its sources
  const noX = ALL.filter((t) => t !== "heat_exchangers");
  const q = { ...s, core: max / 4, techs: noX };
  assert.equal(out({ ...s, core: max / 2, techs: noX }).minerals, m(rich));
  assert.equal(out(q).minerals, m(rich / 2));
  assert.ok(economy(q).blocks[1].sources.some((x) => /Core Tap at 30%: the core is cooling/.test(x)));
  // Heat Exchangers keep x1 down to a quarter, then it falls the same way
  assert.equal(out({ ...q, techs: ALL }).minerals, m(rich));
  assert.equal(out({ ...q, techs: ALL, core: max / 8 }).minerals, m(rich / 2));
  // run it dry: the tap gives nothing, volcanoes turn to mountains, vents to plains, and the log says so once
  let d: GameState = { ...s, core: 1 };
  d = tick(d);
  assert.equal(coreLeft(d), 0);
  assert.deepEqual(d.blocks.map((b) => b.terrain), ["plains", "mountain", "plains", "mountain", "plains", "plains"]);
  assert.equal(d.blocks[1].district, "energy", "what stood on the volcano still stands");
  assert.ok(d.log.some((l) => /core went cold: its volcanoes are extinct/.test(l.text)));
  assert.equal(out(d).minerals ?? 0, 0);
  d = tick(d);
  assert.ok(!d.log.slice(-3).some((l) => /core went cold/.test(l.text) && l.tick === d.tick), "said once");
  // a dark tap draws nothing
  const off = tick({ ...s, off: [1] });
  assert.equal(coreLeft(off), coreLeft(s));
});

test("a cooling core quakes: buildings near taps collapse now and then, never the tap itself; a hot core is calm", () => {
  const spec = ["plains/city/lab", "volcano/energy/core_tap/2", "plains/energy/power_plant", "plains/farm/hydroponics", "plains", "plains/farm/purifier", "plains", "plains", "plains", "plains"];
  const run = (core: number) => {
    let s: GameState = { ...planet(spec, ALL), core }, quakes = 0;
    for (let m = 0; m < 120; m++) {
      const before = s.blocks.map((b) => [b.building, b.building2].filter(Boolean).length).reduce((a, b) => a + b, 0);
      s = coreMonth({ ...s, tick: s.tick + 1, core: Math.max(core, 1) });
      const after = s.blocks.map((b) => [b.building, b.building2].filter(Boolean).length).reduce((a, b) => a + b, 0);
      if (after < before) quakes++;
    }
    return { s, quakes };
  };
  const hot = run(coreMax(planet(spec)));
  assert.equal(hot.quakes, 0);
  const cold = run(5);
  assert.ok(cold.quakes > 0, "quakes happen");
  assert.equal(cold.s.blocks[1].building, "core_tap");
  assert.equal(cold.s.blocks[5].building, "purifier", "out of reach of the tap");
  assert.ok(cold.s.log.some((l) => /Quake! .* collapsed/.test(l.text)));
  assert.deepEqual(run(5).s.blocks, cold.s.blocks, "seeded: the same quakes every time");
});

test("a tidal moon's giant kneads heat back into its core", () => {
  const s = { ...planet(["plains/city", "plains", "plains", "plains"], [], "lava_moon"), core: 10 };
  assert.equal(coreLeft(tick(s)), 10 + CORE.regen.lava_moon);
  assert.equal(coreLeft(tick({ ...s, core: undefined })), coreMax(s), "never above full");
});

test("shared planets draw on one core: every faction's taps come off the same heat", () => {
  const a = planet(["volcano/energy/core_tap/2", "plains/city", "plains", "plains", "plains", "plains"], ALL);
  const b = planet(["plains", "plains", "plains", "plains/city", "volcano/energy/core_tap/2", "volcano/energy/core_tap/2"], ALL);
  const max = coreMax(a);
  const mark = (s: GameState, keep: number[]) => ({ ...s, blocks: s.blocks.map((x, i) => (keep.includes(i) ? x : { ...x, owned: false })) });
  let views = [{ by: "player", state: mark(a, [0, 1, 2]) }, { by: "r1", state: mark(b, [3, 4, 5]) }];
  for (let m = 0; m < 3; m++) {
    const states = syncRing(views.map((v) => ({ ...v, state: tick(v.state) })));
    views = views.map((v, k) => ({ ...v, state: states[k] }));
  }
  const drawn = 3 * 3 * CORE.tapDrain;
  for (const v of views) assert.equal(coreLeft(v.state), max - drawn, "3 taps for 3 months, whoever owns them");
  assert.equal(sharedCore(views.map((v) => v.state)), max - drawn);
  // syncing again (after an action) changes nothing
  const again = syncRing(views);
  assert.deepEqual(again.map((s) => s.core), [max - drawn, max - drawn]);
});

test("rivals tap the core while it is hot and stop putting up taps once it has cooled", () => {
  const p = planet(["plains/city", "volcano/energy/-/2", "plains/farm", "plains/energy", "plains/energy", "plains/city"], ALL);
  const s = { ...p, tick: 3, blocks: p.blocks.map((b, i) => (i ? b : { ...b, focus: "mining" })) };
  const taps = (x: GameState) => aiRank(x).filter((o) => o.a.kind === "building" && o.a.id === "core_tap").length;
  assert.ok(taps(s) > 0, "a hot core: a Core Tap is on its list");
  assert.equal(taps({ ...s, core: coreMax(s) * (CORE.aiStop - 0.05) }), 0, "a cooled core: no new taps");
});
