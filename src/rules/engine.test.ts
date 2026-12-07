// Rule tests. Run: npm test   (node --test, no extra packages)
import { aiLand, aiMonth } from "./ai.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeSynergies, promised, apply, buildTime, cancelOrder, check, economy, ruinFind, SMALL_BY_ID, goalReached, launchCapacity, layerStacks, liftEnergy, newGame, order, orbitalCost, preview, setLift, tick } from "./engine.ts";
import { AUTO_LIFT, BUILD_TIME, LAUNCH, REFUND, BUILDINGS, CITY, DEEP_COST, DEPOSITS, ORBIT_COST_STEP, ORBIT_SYNERGIES, ORBITALS, SCANS, SURVEY_COST, DIG, DISTRICTS, MAX_HEIGHT, PLANET_CLASSES, RUIN_FINDS, SMALLS, SYNERGIES, TERRAIN, TERRAIN_ACTIONS, TERRAIN_BONUSES, TECHS } from "./data.ts";
import type { Block, GameState } from "./types.ts";

/** A hand-built planet: each entry is "terrain/district/building/height/deposit" with "-" for none.
 *  Height defaults to 1 and deposit to none, so tests don't trip over cliffs unless they mean to. */
function planet(spec: string[], stock: Partial<GameState["stock"]> = {}, techs: string[] = []): GameState {
  const blocks: Block[] = spec.map((s) => {
    const [terrain, d, b, h, dep] = s.split("/");
    return { terrain, height: h && h !== "-" ? Number(h) : 1, deposit: dep && dep !== "-" ? dep : "none",
      district: d && d !== "-" ? d : null, building: b && b !== "-" ? b : null, level: d === "city" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const };
  });
  return { seed: 0, planetClass: "barren", phase: "colony", scansLeft: 0, blocks, techs, tick: 0, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null, null]), lifts: [], queue: [],
    stock: { minerals: 1000, energy: 1000, food: 1000, alloys: 0, research: 0, ...stock },
    orbitStock: { minerals: 1000, energy: 1000, food: 1000, alloys: 0, research: 0, ...stock } };
}

test("data tables reference only ids that exist", () => {
  const t = new Set(TERRAIN.map((x) => x.id)), d = new Set(DISTRICTS.map((x) => x.id));
  const b = new Set(BUILDINGS.map((x) => x.id)), te = new Set(TECHS.map((x) => x.id));
  for (const x of DISTRICTS) for (const k of x.terrain) assert.ok(t.has(k), `${x.id} terrain ${k}`);
  for (const x of BUILDINGS) for (const k of x.districts) assert.ok(d.has(k), `${x.id} district ${k}`);
  for (const x of TERRAIN) if (x.needsTech) assert.ok(te.has(x.needsTech));
  for (const x of TERRAIN_ACTIONS) { assert.ok(t.has(x.from) && t.has(x.to)); if (x.tech) assert.ok(te.has(x.tech)); }
  for (const s of SYNERGIES) for (const m of [s.a, s.b]) {
    if (m.terrain) assert.ok(t.has(m.terrain)); if (m.district) assert.ok(d.has(m.district)); if (m.building) assert.ok(b.has(m.building));
  }
  for (const c of PLANET_CLASSES) for (const k of Object.keys(c.weights)) assert.ok(t.has(k));
  const dep = new Set(DEPOSITS.map((x) => x.id));
  for (const x of TERRAIN) {
    for (const k of Object.keys(x.deposits)) assert.ok(dep.has(k), `${x.id} deposit ${k}`);
    for (const h of x.heights) assert.ok(h >= 0 && h <= MAX_HEIGHT);
  }
  for (const x of TERRAIN_BONUSES) { if (x.terrain) assert.ok(t.has(x.terrain)); if (x.deposit) assert.ok(dep.has(x.deposit)); }
  for (const k of Object.keys(DIG.payout)) assert.ok(dep.has(k));
  const orb = new Set(ORBITALS.map((x) => x.id));
  for (const x of ORBIT_SYNERGIES) assert.ok(orb.has(x.a) && orb.has(x.b), x.id);
  const sm = new Set(SMALLS.map((x) => x.id));
  for (const x of SMALLS) {
    for (const k of x.terrain) assert.ok(t.has(k), `${x.id} terrain ${k}`);
    for (const k of x.with) assert.ok(d.has(k), `${x.id} with ${k}`);
    for (const k of x.deposit ?? []) assert.ok(dep.has(k));
    if (x.tech) assert.ok(te.has(x.tech), `${x.id} tech ${x.tech}`);
    for (const bo of x.bonus ?? []) { if (bo.terrain) assert.ok(t.has(bo.terrain)); if (bo.deposit) assert.ok(dep.has(bo.deposit)); }
  }
  for (const s of SYNERGIES) for (const m of [s.a, s.b]) if (m.small) assert.ok(sm.has(m.small), `${s.id} small ${m.small}`);
  for (const x of TERRAIN) for (const k of x.keep ?? []) if (k.tech) assert.ok(te.has(k.tech));
  // every blocker can be dealt with: cleared, or something small stands on it
  for (const x of TERRAIN.filter((x) => x.blocker)) {
    assert.ok(TERRAIN_ACTIONS.some((a) => a.from === x.id) || SMALLS.some((sd) => sd.terrain.includes(x.id)), `${x.id} is a dead end`);
  }
});

test("features: blockers stop districts and landing, and are cleared, tapped or kept", () => {
  let s = planet(["plains/city", "jungle", "volcano/-/-/2", "ruins", "swamp/-/-/0", "ice"], { minerals: 2000, energy: 2000 });
  for (const i of [1, 2, 3, 4, 5]) assert.match(check(s, { kind: "district", id: "farm", block: i })!, /jungle|volcano|Ruins|Swamp|glacier/i);
  assert.match(check(s, { kind: "district", id: "mine", block: 2 })!, /volcano/i, "a deposit doesn't let a mine onto a volcano");
  assert.match(check(s, { kind: "dig", block: 2 })!, /dig into volcano/);
  // keep: held jungle and ruins yield on their own; Xenobotany adds research to the jungle
  const y = economy(s).blocks;
  assert.equal(y[1].yield.food, 1);
  assert.equal(y[3].yield.research, 1);
  assert.equal(economy({ ...s, techs: ["xenobotany"] }).blocks[1].yield.research, 1);
  // clear: jungle into plains takes 6 months (3 with Clearing Crews) and gives timber
  const a = { kind: "terrain", id: "clear_jungle", block: 1 } as const;
  assert.equal(buildTime(s, a), 6);
  assert.equal(buildTime({ ...s, techs: ["clearing_crews"] }, a), 3);
  const c = apply(s, a);
  assert.equal(c.blocks[1].terrain, "plains");
  assert.equal(c.stock.minerals, s.stock.minerals + 30);
  assert.equal(check(c, { kind: "district", id: "farm", block: 1 }), null);
  // tap: a volcano takes a Magma Tap once researched
  assert.match(check(s, { kind: "small", id: "magma_tap", block: 2 })!, /Magma Taps/);
  s = { ...s, techs: ["magma_taps"] };
  const t = apply(s, { kind: "small", id: "magma_tap", block: 2 });
  assert.equal(economy(t).blocks[2].yield.energy, 4);
  // excavate: ruins pay out the find the seed fixed for that block, and become plains
  const f = ruinFind(s.seed, 3);
  assert.ok(RUIN_FINDS.includes(f));
  const x = apply(s, { kind: "terrain", id: "excavate", block: 3 });
  assert.equal(x.blocks[3].terrain, "plains");
  for (const [k, v] of Object.entries(f.gain)) assert.equal(x.stock[k as "minerals"], s.stock[k as "minerals"] - (k === "energy" ? 30 : 0) + v!);
  assert.match(x.log.at(-1)!.text, /Excavation/);
  assert.deepEqual(ruinFind(s.seed, 3), f, "the find is fixed per block");
});

test("features: you can't land on a blocker, and generation spreads them by planet class", () => {
  let s = newGame(5, 30, "tropical");
  s = apply(apply(apply(s, { kind: "scan", block: 0 }), { kind: "scan", block: 10 }), { kind: "scan", block: 20 });
  const j = s.blocks.findIndex((b) => b.vision > 0 && b.terrain === "jungle");
  if (j >= 0) assert.match(check(s, { kind: "land", block: j })!, /jungle/);
  const count = (cls: string, t: string) => [1, 2, 3, 4, 5, 6].reduce((n, seed) => n + newGame(seed, 30, cls).blocks.filter((b) => b.terrain === t).length, 0);
  assert.ok(count("tropical", "jungle") > count("desert", "jungle"));
  assert.ok(count("arctic", "ice") > 10 && count("tropical", "ice") === 0);
  assert.ok(count("volcanic", "volcano") > count("continental", "volcano"));
  assert.ok(newGame(5, 30, "tropical").blocks.every((b) => b.small === null));
});

test("small structures: one per block, beside some districts, with neighbour bonuses", () => {
  let s = planet(["plains/city", "plains", "fertile/farm", "plains/industry", "ore/-/-/1/minerals", "plains"], { minerals: 2000 });
  assert.equal(SMALL_BY_ID.plot.months, 1);
  // a shrine next to the city: +1 research on the shrine, +1 worker in the city
  const before = economy(s);
  s = apply(s, { kind: "small", id: "shrine", block: 1 });
  const after = economy(s);
  assert.equal(after.blocks[1].yield.research, 1);
  assert.equal(after.workersSupply - before.workersSupply, 1);
  assert.ok(after.synergies.some((x) => x.synergy.id === "pilgrims"));
  assert.match(check(s, { kind: "small", id: "mast", block: 1 })!, /Already has a Shrine/);
  // beside a district only where it fits: a farm plot can share with a farm, not with industry
  assert.equal(check(s, { kind: "small", id: "plot", block: 2 }), null);
  assert.match(check(s, { kind: "small", id: "plot", block: 3 })!, /can't stand on|can't share/);
  // a district can't go up beside a small structure that won't share with it
  assert.match(check(s, { kind: "district", id: "mine", block: 1 })!, /Shrine here can't share/);
  // the mine head works a known deposit without a district
  const m = apply(s, { kind: "small", id: "minehead", block: 4 });
  assert.equal(economy(m).blocks[4].yield.minerals, 1);
  assert.match(check({ ...s, blocks: s.blocks.map((b, i) => (i === 4 ? { ...b, vision: 1 as const } : b)) }, { kind: "small", id: "minehead", block: 4 })!, /Deep-survey/);
  // demolish takes the small structure away when nothing else is there (half back)
  const d = apply(m, { kind: "demolish", block: 4 });
  assert.equal(d.blocks[4].small, null);
  assert.equal(d.stock.minerals, m.stock.minerals + 25);
  // a watchtower deep-surveys around it
  let w = planet(["plains/city", "plains", "plains", "plains", "plains", "plains"], { minerals: 500 });
  w = { ...w, blocks: w.blocks.map((b, i) => (i >= 2 ? { ...b, vision: 0 as const, owned: false } : b)) };
  w = apply(w, { kind: "small", id: "watchtower", block: 1 });
  assert.deepEqual(w.blocks.map((b) => b.vision), [2, 2, 2, 2, 0, 2]);
});

test("newGame is deterministic, even-sized, fogged, and waiting in orbit", () => {
  const a = newGame(42, 12, "continental"), b = newGame(42, 12, "continental");
  assert.deepEqual(a, b);
  assert.equal(a.blocks.length, 12);
  assert.equal(newGame(1, 13, "desert").blocks.length, 14);
  assert.equal(newGame(1, 3, "desert").blocks.length, 6);
  assert.equal(newGame(1, 99, "desert").blocks.length, 30);
  assert.equal(a.phase, "orbit");
  assert.equal(a.scansLeft, SCANS);
  assert.ok(a.blocks.every((x) => !x.owned && x.vision === 0 && !x.district));
  assert.deepEqual(tick(a), a, "time stands still before landing");
});

test("landing: scan sweeps reveal terrain, then land on seen dry ground", () => {
  let s = newGame(3, 12, "continental");
  assert.match(check(s, { kind: "land", block: 5 })!, /Scan/);
  assert.match(check(s, { kind: "district", id: "city", block: 5 })!, /Land/);
  s = apply(s, { kind: "scan", block: 5 });
  assert.deepEqual(s.blocks.map((b) => b.vision), [0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
  assert.equal(s.scansLeft, SCANS - 1);
  s = apply(apply(s, { kind: "scan", block: 0 }), { kind: "scan", block: 9 });
  assert.match(check(s, { kind: "scan", block: 1 })!, /No scans/);
  const site = s.blocks.findIndex((b) => b.vision > 0 && b.terrain !== "water");
  const wet = s.blocks.findIndex((b) => b.vision > 0 && b.terrain === "water");
  if (wet >= 0) assert.match(check(s, { kind: "land", block: wet })!, /water/);
  s = apply(s, { kind: "land", block: site });
  assert.equal(s.phase, "colony");
  assert.deepEqual([s.blocks[site].owned, s.blocks[site].district, s.blocks[site].vision], [true, "city", 2]);
  assert.equal(s.blocks[site].level, 1);
  assert.ok(s.blocks.filter((b) => b.owned).length >= 1, "the landing city claims its neighbours unless a cliff is in the way");
});

test("cities claim land: reach = level + 1, a cliff costs two steps, upgrades widen it", () => {
  // 12 blocks, city on block 0; block 3 sits up on a cliff (height 3 next to height 1 on both sides)
  const spec = Array(12).fill("plains"); spec[0] = "plains/city"; spec[3] = "plains/-/-/3";
  let s = planet(spec, { minerals: 5000, energy: 100 });
  const owned = () => s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0);
  s = apply(s, { kind: "upgrade", block: 0 }); // any action re-derives ownership; now level 2, reach 3
  assert.equal(s.stock.minerals, 5000 - CITY.upgradeCost[2]);
  assert.deepEqual(owned(), [0, 1, 2, 9, 10, 11], "right: the cliff up to block 3 needs 2 steps, only 1 left");
  assert.match(check(s, { kind: "district", id: "farm", block: 4 })!, /borders/);
  assert.match(check(s, { kind: "upgrade", block: 1 })!, /Only cities/);
  s = apply(s, { kind: "upgrade", block: 0 }); // reach 4
  assert.deepEqual(owned(), [0, 1, 2, 3, 8, 9, 10, 11]);
  s = apply(s, { kind: "upgrade", block: 0 }); // reach 5: down the cliff from 3 to 4 costs 2 more, only 1 left
  assert.deepEqual(owned(), [0, 1, 2, 3, 7, 8, 9, 10, 11]);
  assert.match(check(s, { kind: "upgrade", block: 0 })!, /biggest/);
  assert.equal(economy(s).blocks[0].yield.workers, 4 + 3 * CITY.perLevel.workers);
});

test("expanding needs scanning: reach stops at unknown blocks until a ground scan", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 5000, energy: 100 });
  s.blocks.forEach((b, i) => { if (i >= 2 && i <= 10) { b.vision = 0; b.owned = false; } });
  s = apply(s, { kind: "district", id: "farm", block: 1 });
  assert.deepEqual(s.blocks.map((b) => b.owned), [true, true, false, false, false, false, false, false, false, false, false, true]);
  assert.match(check(s, { kind: "survey", block: 3 })!, /next to/);
  s = apply(s, { kind: "survey", block: 2 });
  assert.equal(s.blocks[2].vision, 2);
  assert.equal(s.blocks[2].owned, true, "the city reaches into the newly scanned block");
  assert.equal(s.stock.energy, 100 - SURVEY_COST);
  s = apply(s, { kind: "survey", block: 10 });
  assert.ok(s.blocks[10].owned);
});

test("a new city's border starts 1 step out and grows month by month up to its reach", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 2000, energy: 1000, food: 1000 });
  s.blocks[0].border = 1; s.blocks[0].level = 1; // fresh landing city: reach 2, border 1
  s = apply(s, { kind: "district", id: "city", block: 4 });
  const owned = () => s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(owned(), [0, 1, 3, 4, 5, 11]);
  for (let t = 0; t < CITY.growMonths - 1; t++) s = tick(s);
  assert.deepEqual(owned(), [0, 1, 3, 4, 5, 11], "not yet");
  assert.equal(s.blocks[4].growth, CITY.growMonths - 1);
  s = tick(s);
  assert.deepEqual(owned(), [0, 1, 2, 3, 4, 5, 6, 10, 11], "both borders grew to 2");
  for (let t = 0; t < 50; t++) s = tick(s);
  assert.equal(s.blocks[4].border, 2, "stops at reach (level 1 + 1)");
  s = apply(s, { kind: "upgrade", block: 4 });
  for (let t = 0; t < CITY.growMonths * 2; t++) s = tick(s);
  assert.equal(s.blocks[4].border, 3, "upgrading lets it grow on, more slowly");
  assert.ok(s.blocks[7].owned);
});

test("new cities can be founded on any scanned land outside the borders", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city"; spec[3] = "water/-/-/0";
  let s = planet(spec, { minerals: 2000, energy: 100 });
  s.blocks[0].border = 1;
  s.blocks.forEach((b, i) => { if (i >= 2 && i <= 10) { b.vision = 1; b.owned = false; } });
  s.blocks[6].vision = 0;
  assert.equal(s.blocks[2].owned, false, "border 1 doesn't reach it yet");
  assert.match(check(s, { kind: "district", id: "farm", block: 2 })!, /only a new city/);
  assert.match(check(s, { kind: "district", id: "city", block: 6 })!, /scan it first/);
  assert.match(check(s, { kind: "district", id: "city", block: 3 })!, /Ocean Platforms/, "still has to suit a city");
  assert.equal(check(s, { kind: "district", id: "city", block: 8 }), null, "far away is fine once scanned");
  s = apply(s, { kind: "district", id: "city", block: 2 });
  assert.deepEqual(s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0), [0, 1, 2, 3, 11], "the new city's border takes in its seen neighbour");
});

test("demolishing a city gives up land without districts", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 2000 });
  s = apply(s, { kind: "district", id: "city", block: 2 });
  s = apply(s, { kind: "district", id: "farm", block: 3 });
  s = apply(s, { kind: "demolish", block: 2 });
  assert.deepEqual(s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0), [0, 1, 2, 3, 10, 11], "block 3 keeps its farm");
});

test("orbit: three layers with one slot per block each; a block and its opposite share a lane", () => {
  const s = planet(["mountain/mine", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 2000, minerals: 1000 });
  s.blocks[1].owned = false;
  s.blocks[4].owned = false;
  assert.match(check(s, { kind: "orbital", id: "solar", block: 1, layer: 2 })!, /opposite/, "neither 1 nor its opposite 4 is held");
  s.blocks[4].owned = true;
  assert.equal(check(s, { kind: "orbital", id: "solar", block: 1, layer: 2 }), null, "holding the opposite block is enough");
  s.blocks[1].holder = "veyl";
  assert.match(check(s, { kind: "orbital", id: "solar", block: 1, layer: 2 })!, /Another faction/, "but not over a block someone else holds");
  let t = s;
  for (const layer of [0, 1, 2] as const) t = apply(t, { kind: "orbital", id: "solar", block: 2, layer });
  assert.deepEqual(t.orbit[2], ["solar", "solar", "solar"]);
  assert.match(check(t, { kind: "orbital", id: "solar", block: 2, layer: 1 })!, /taken/, "one slot per layer: orbit is finite");
  assert.deepEqual(orbitalCost(t, "solar", 2, 2), { alloys: Math.round(30 * (1 + 2 * ORBIT_COST_STEP)) }, "higher costs more");
  assert.equal(economy(t).orbitNet.energy - economy(s).orbitNet.energy, 12, "solar power stays in orbit");
  assert.equal(economy(t).net.energy, economy(s).net.energy, "and doesn't reach the ground by itself");
  // each structure has its layers
  assert.match(check(t, { kind: "orbital", id: "shipyard", block: 3, layer: 0 })!, /mid orbit/);
  assert.equal(check(t, { kind: "orbital", id: "shipyard", block: 3, layer: 1 }), null);
  // scrapping frees the slot and returns half the orbital cost
  const u = apply(t, { kind: "deorbit", block: 2, layer: 2 });
  assert.equal(u.orbit[2][2], null);
  assert.equal(u.orbitStock.alloys, t.orbitStock.alloys + Math.floor(Math.round(30 * 1.5) * REFUND));
});

test("orbit: the elevator is tethered to the block below, boosts it, and lane synergies span both ends", () => {
  const s = planet(["mountain/mine", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 2000, minerals: 1000 }, ["elevator_theory", "orbital_logistics"]);
  const before = economy(s).blocks[0].yield.minerals!;
  assert.match(check(s, { kind: "orbital", id: "elevator", block: 0, layer: 1 })!, /low orbit/);
  assert.match(check({ ...s, blocks: s.blocks.map((b, i) => (i === 3 ? { ...b, owned: false } : b)) }, { kind: "orbital", id: "elevator", block: 3, layer: 0 })!,
    /stands on the block below/, "over block 3 when only block 0 opposite it is held");
  let t = apply(s, { kind: "orbital", id: "elevator", block: 0, layer: 0 });
  assert.equal(t.stock.minerals, 1000 - ORBITALS.find((o) => o.id === "elevator")!.groundCost!.minerals!, "its foot is paid from the surface");
  assert.equal(economy(t).blocks[0].yield.minerals, before * 1.5);
  assert.match(check(t, { kind: "building", id: "spaceport", block: 0 })!, /foot/, "it takes the building slot below");
  t = apply(t, { kind: "orbital", id: "zero_g", block: 3, layer: 1 }); // opposite block 0: same lane
  const e = economy(t);
  assert.equal(e.orbitSynergies.length, 1);
  assert.equal(e.orbit[3][1]!.yield.alloys, 4 + 2, "freight line from the elevator across the planet");
  t = apply(t, { kind: "orbital", id: "zero_g", block: 1, layer: 0 }); // other lane: no freight
  assert.equal(economy(t).orbitSynergies.length, 1);
});

test("survey satellite surveys blocks near the block below, further from higher up", () => {
  const s = planet(Array(12).fill("plains"), { minerals: 500 });
  s.blocks.forEach((b) => (b.vision = 1));
  const t = apply(s, { kind: "orbital", id: "satellite", block: 6, layer: 0 });
  assert.deepEqual(t.blocks.map((b) => b.vision), [1, 1, 1, 1, 2, 2, 2, 2, 2, 1, 1, 1]);
  const u = apply(s, { kind: "orbital", id: "satellite", block: 6, layer: 2 });
  assert.deepEqual(u.blocks.map((b) => b.vision), [1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1]);
});

test("goal: every block held and a structure in every lane", () => {
  const s = planet(Array(6).fill("plains"));
  const o = (...ids: (string | null)[][]) => ids.map((x) => [...x, null, null, null].slice(0, 3));
  assert.equal(goalReached(s), false);
  assert.equal(goalReached({ ...s, orbit: o(["solar"], [], [], [], [null, "solar"], [null, null, "solar"]) }), true, "lanes 0, 1 (via block 4), 2 (via 5)");
  assert.equal(goalReached({ ...s, orbit: o(["solar"], [], [], ["solar"], [], ["solar"]) }), false, "lane 1 empty");
});

test("old saves: stacks fit into the layers, the most constrained first; what can't fit is dropped", () => {
  const { orbit, dropped } = layerStacks([["solar", "elevator", "habitat", "zero_g"], [], ["depot"]]);
  assert.deepEqual(orbit[0], ["elevator", "habitat", "solar"]);
  assert.deepEqual(dropped, ["zero_g"]);
  assert.deepEqual(orbit[1], [null, null, null]);
  assert.deepEqual(orbit[2], ["depot", null, null]);
});

test("terrain limits districts, and water needs Ocean Platforms", () => {
  const s = planet(["water", "ore", "plains"]);
  assert.match(check(s, { kind: "district", id: "city", block: 0 })!, /Ocean Platforms/);
  assert.equal(check({ ...s, techs: ["ocean_platforms"] }, { kind: "district", id: "city", block: 0 }), null);
  assert.match(check(s, { kind: "district", id: "farm", block: 1 })!, /Can't build/);
  assert.equal(check(s, { kind: "district", id: "mine", block: 1 }), null);
});

test("buildings need the right district, and building costs minerals", () => {
  const s = planet(["plains/city", "plains/farm", "plains"], { minerals: 160 });
  assert.match(check(s, { kind: "building", id: "lab", block: 2 })!, /district first/);
  assert.match(check(s, { kind: "building", id: "lab", block: 1 })!, /City/);
  const s2 = apply(s, { kind: "building", id: "lab", block: 0 });
  assert.equal(s2.blocks[0].building, "lab");
  assert.equal(s2.stock.minerals, 10);
  assert.equal(s.blocks[0].building, null, "apply must not mutate");
  assert.match(check(s2, { kind: "district", id: "farm", block: 2 })!, /minerals/);
});

test("ring wraps: last and first blocks are neighbours", () => {
  const s = planet(["mountain/mine", "plains", "plains", "plains", "plains", "plains/city"]);
  const syn = activeSynergies(s.blocks);
  assert.deepEqual(syn.map((x) => [x.synergy.id, x.a, x.b]), [["dust", 0, 5]]);
});

test("symmetric synergy fires once per pair, chains fire per pair", () => {
  const s = planet(["plains/city/lab", "plains/city/lab", "plains/city/lab", "plains", "plains", "plains"]);
  const campus = activeSynergies(s.blocks).filter((x) => x.synergy.id === "campus");
  assert.equal(campus.length, 2);
  // middle lab gets +2 from each side
  const e = economy(planet(["plains/city/lab", "plains/city/lab", "plains/city/lab", "plains/city", "plains/city", "plains/city"]));
  assert.equal(e.blocks[0].yield.research, 5);
  assert.equal(e.blocks[1].yield.research, 7);
});

test("terrain bonus and building multiplier", () => {
  const e = economy(planet(["fertile/farm/hydroponics", "plains/city", "plains", "plains", "plains", "plains"]));
  assert.equal(e.blocks[0].yield.food, (4 + 2) * 1.5);
});

test("negative synergy: smog cuts farm output", () => {
  const e = economy(planet(["plains/farm", "plains/industry", "plains/city", "plains/city", "plains", "plains"]));
  assert.equal(e.blocks[0].yield.food, 3);
});

test("understaffing scales job blocks down", () => {
  // one city = 4 workers; 3 farms = 6 jobs -> 2/3 staffing
  const e = economy(planet(["plains/city", "plains/farm", "plains/farm", "plains/farm", "plains", "plains"]));
  assert.equal(e.staffing, 4 / 6);
  assert.ok(Math.abs(e.blocks[1].yield.food! - 4 * 4 / 6) < 1e-9);
  assert.equal(e.blocks[0].yield.workers, 4, "cities are not scaled");
});

test("shortage halves blocks that consume the missing resource", () => {
  const s = planet(["plains/city", "mountain/mine", "plains", "plains", "plains", "plains"], { energy: 0 });
  const e = economy(s);
  assert.deepEqual(e.shortages, ["energy"]);
  assert.equal(e.blocks[1].efficiency, 0.5);
});

test("tick adds net yield and never goes below zero", () => {
  const t = tick(planet(["plains/city", "plains/farm", "plains", "plains", "plains", "plains"], { food: 0 }));
  assert.equal(t.tick, 1);
  assert.equal(t.stock.food, 4, "farm 4 + colony base 1 - city 1");
  const u = tick(planet(["plains/city", "plains/city", "plains/city", "mountain/mine", "mountain/mine", "mountain/mine"], { energy: 0.2 }));
  assert.equal(u.stock.energy, 0);
});

test("dig lowers a block, digs out its deposit, and peaks need Deep Excavation", () => {
  let s = planet(["ore/-/-/2/minerals", "mountain/-/-/3/crystals", "plains/city", "water/-/-/0"], { minerals: 0, energy: 100, research: 100 });
  s.blocks[2].level = 4; // big enough to reach every block, cliffs included
  s = apply(s, { kind: "dig", block: 0 });
  assert.deepEqual([s.blocks[0].terrain, s.blocks[0].height, s.blocks[0].deposit], ["plains", 1, "none"]);
  assert.equal(s.stock.minerals, DIG.minerals + 200);
  assert.match(check(s, { kind: "dig", block: 1 })!, /Deep Excavation/);
  assert.match(check(s, { kind: "dig", block: 2 })!, /Clear the block/);
  assert.match(check(s, { kind: "dig", block: 3 })!, /sea level/);
  assert.match(check(s, { kind: "research", id: "deep_excavation" })!, /Needs Prospecting first/, "the tree has prerequisites");
  s = { ...s, techs: ["prospecting"] };
  s = apply(s, { kind: "research", id: "deep_excavation" });
  assert.equal(s.stock.research, 20);
  s = apply(s, { kind: "dig", block: 1 });
  assert.deepEqual([s.blocks[1].terrain, s.blocks[1].height], ["plains", 2]);
  assert.equal(s.stock.research, 80, "crystals pay out research");
});

test("reclaim turns water into fertile land at height 1", () => {
  const s = apply(planet(["water/-/-/0", "plains/city"], {}, ["land_reclamation"]), { kind: "terrain", id: "reclaim", block: 0 });
  assert.deepEqual([s.blocks[0].terrain, s.blocks[0].height], ["fertile", 1]);
});

test("cliffs: neighbours two or more levels apart share no synergies", () => {
  const flat = planet(["mountain/mine/-/2", "plains/city", "plains", "plains", "plains", "plains"]);
  assert.equal(activeSynergies(flat.blocks).length, 1);
  const cliff = planet(["mountain/mine/-/3", "plains/city/-/1", "plains", "plains", "plains", "plains"]);
  assert.equal(activeSynergies(cliff.blocks).length, 0);
});

test("mines work any dry deposit; deposits and height change yields", () => {
  const s = planet(["plains/-/-/1/crystals", "water/-/-/0/minerals", "plains/city", "plains/energy/-/3", "plains/energy/-/1", "plains/city"]);
  assert.equal(check(s, { kind: "district", id: "mine", block: 0 }), null);
  assert.match(check(s, { kind: "district", id: "mine", block: 1 })!, /Ocean Platforms/, "oil rigs on water need the tech");
  const e = economy(apply(s, { kind: "district", id: "mine", block: 0 }));
  assert.equal(e.blocks[0].yield.research, 3);
  assert.equal(e.blocks[3].yield.energy, 4 + 2, "height 3 generator gets +1 per level from 2");
  assert.equal(e.blocks[4].yield.energy, 4);
});

test("demolish removes the building first, then the district, with a refund", () => {
  let s = planet(["plains/city/park"], { minerals: 0 });
  s = apply(s, { kind: "demolish", block: 0 });
  assert.deepEqual(s.blocks[0], { terrain: "plains", height: 1, deposit: "none", district: "city", building: null, level: 1, border: 9, growth: 0, owned: true, vision: 2 });
  assert.equal(s.stock.minerals, 50);
  s = apply(s, { kind: "demolish", block: 0 });
  assert.equal(s.blocks[0].district, null);
  assert.equal(s.stock.minerals, 125);
});

test("preview shows the net change of an action", () => {
  const s = planet(["plains/city", "plains", "plains", "plains", "plains", "plains"]);
  assert.equal(preview(s, { kind: "district", id: "farm", block: 1 })!.food, 4);
  assert.equal(preview(s, { kind: "district", id: "mine", block: 1 }), null);
});

test("surface scan then deep survey; Deep Core Sensors halve the deep cost", () => {
  const spec = Array(8).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { energy: 200, research: 200 });
  s.blocks[0].border = 1;
  s.blocks.forEach((b, i) => { if (i >= 2 && i <= 6) { b.vision = 0; b.owned = false; } });
  assert.match(check(s, { kind: "deep", block: 2 })!, /Surface-scan/);
  s = apply(s, { kind: "survey", block: 2 });
  assert.equal(s.blocks[2].vision, 1);
  assert.equal(s.stock.energy, 200 - SURVEY_COST);
  s = apply(s, { kind: "deep", block: 2 });
  assert.equal(s.blocks[2].vision, 2);
  assert.equal(s.stock.energy, 200 - SURVEY_COST - DEEP_COST);
  s = apply({ ...s, techs: [...s.techs, "prospecting"] }, { kind: "research", id: "deep_core" });
  s.blocks[4].vision = 1;
  s = apply(s, { kind: "deep", block: 4 });
  assert.equal(s.stock.energy, 200 - SURVEY_COST - DEEP_COST - Math.ceil(DEEP_COST / 2), "works far from your land too");
  assert.equal(s.log.at(-1)!.text, "Researched Deep Core Sensors");
});

test("oil: wells make energy, pipelines feed industry, digging it out pays energy", () => {
  const s = planet(["plains/mine/-/1/oil", "plains/industry", "plains/city", "plains/city", "plains/-/-/1/oil", "plains/city"], { energy: 100 });
  const e = economy(s);
  assert.equal(e.blocks[0].yield.energy, -1 + 5 + 0, "oil well: +5 energy on top of the mine's -1");
  assert.equal(e.blocks[0].yield.minerals, 1, "little ore");
  assert.ok(e.synergies.some((x) => x.synergy.id === "pipeline"));
  const t = apply(s, { kind: "dig", block: 4 });
  assert.equal(t.stock.energy, 100 - DIG.cost + 250);
});

test("research unlocks: arcology, spaceport (cheaper orbit), zero-g foundry, elevator", () => {
  let s = planet(["plains/city", "plains/city", "plains", "plains", "plains", "plains"], { minerals: 2000, alloys: 500, research: 500 });
  assert.match(check(s, { kind: "building", id: "arcology", block: 0 })!, /Arcology Project/);
  assert.match(check(s, { kind: "orbital", id: "zero_g", block: 0, layer: 0 })!, /Orbital Logistics/);
  assert.match(check(s, { kind: "orbital", id: "elevator", block: 0, layer: 0 })!, /Elevator Theory/);
  s = apply(s, { kind: "research", id: "orbital_logistics" });
  s = apply(s, { kind: "building", id: "spaceport", block: 0 });
  assert.deepEqual(orbitalCost(s, "solar", 0, 0), { alloys: Math.round(30 * 0.7) });
  assert.deepEqual(orbitalCost(s, "solar", 1, 0), { alloys: 30 });
});

test("observatory gains research with height", () => {
  const e = economy(planet(["plains/city/observatory/3", "plains/city/-/3", "plains/-/-/3", "plains/-/-/3", "plains/-/-/3", "plains/-/-/3"]));
  assert.equal(e.blocks[0].yield.research, 1 + 3);
});

test("random events are seeded, spaced out, and logged", () => {
  const run = () => {
    let s = planet(["plains/city", "plains/farm", "plains", "plains", "plains", "plains"]);
    s = { ...s, seed: 42, nextEvent: 5 };
    for (let t = 0; t < 200; t++) s = tick(s);
    return s;
  };
  const a = run(), b = run();
  assert.deepEqual(a.log, b.log);
  const events = a.log.filter((l) => l.kind !== "info");
  assert.ok(events.length >= 5 && events.length <= 9, `${events.length} events in 200 months`);
  assert.equal(events[0].tick, 5);
});

test("a fresh game is playable: a simple greedy player makes alloys on most planets", () => {
  for (const cls of PLANET_CLASSES) {
   let wins = 0;
   const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
   for (const seed of seeds) {
    let s = aiLand(newGame(seed, 12, cls.id));
    for (let t = 0; t < 600; t++) s = tick(aiMonth(s));
    if (s.stock.alloys > 0) wins++;
   }
   // a dumb bot (no digging, no replanning) gets boxed in by cliffs on some starts; at least half must still work.
   assert.ok(wins >= seeds.length * 0.5, `${cls.id}: only ${wins}/${seeds.length} seeds made alloys`);
  }
});

test("logistics: orbitals are paid from orbit, ground builds from the surface", () => {
  const s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 0 });
  s.orbitStock = { minerals: 0, energy: 0, food: 0, alloys: 0, research: 0 };
  s.stock.alloys = 500;
  s.stock.alloys = 20;
  assert.match(check(s, { kind: "orbital", id: "solar", block: 0, layer: 0 })!, /30 alloys in orbit or on the surface/);
  s.stock.alloys = 500;
  // surface goods count: an order waits for launches to bring them up
  let w = order(s, { kind: "orbital", id: "solar", block: 0, layer: 0 });
  assert.equal(w.queue[0].waiting!.alloys, 30);
  assert.equal(economy(w).launch.auto[0].why, "Solar Array");
  assert.equal(promised(w).alloys, 30, "the surface alloys are promised to orbit");
  for (let k = 0; k < 12 && w.queue.length; k++) w = tick(w);
  assert.equal(w.queue.length, 0, "lifted and built");
  s.orbitStock.alloys = 30;
  const t = apply(s, { kind: "orbital", id: "solar", block: 0, layer: 0 });
  assert.equal(t.orbitStock.alloys, 0);
  assert.equal(t.stock.alloys, 500);
  const u = apply(t, { kind: "district", id: "farm", block: 1 });
  assert.equal(u.stock.minerals, 1000 - DISTRICTS.find((d) => d.id === "farm")!.cost);
  assert.equal(u.orbitStock.minerals, s.orbitStock.minerals);
});

test("logistics: launches move goods within capacity; up costs energy, down is free", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 100 });
  s.orbitStock = { minerals: 0, energy: 0, food: 0, alloys: 0, research: 0 };
  const cap = launchCapacity(s).up;
  assert.equal(cap, LAUNCH.base);
  s = setLift(s, { resource: "alloys", amount: 50, up: true });
  const e = economy(s);
  assert.equal(e.launch.moved[0], cap, "capped by launch capacity");
  assert.equal(e.orbitNet.alloys, cap);
  const before = economy({ ...s, lifts: [], orbitStock: { ...s.orbitStock, ...AUTO_LIFT.buffer } }).net; // no buffer top-up
  assert.equal(e.net.alloys, before.alloys - cap);
  assert.equal(e.net.energy, before.energy - cap * LAUNCH.upEnergy);
  const t = tick(s);
  assert.equal(t.orbitStock.alloys, cap);
  // down: free, twice the capacity, never more than is up there
  let d = setLift(setLift(t, { resource: "alloys", amount: 0, up: true }), { resource: "alloys", amount: 50, up: false });
  assert.equal(d.lifts.length, 1, "amount 0 cancels an order");
  assert.equal(economy(d).launch.moved[0], -cap, "only what is in orbit comes down");
  d = { ...d, orbitStock: { ...d.orbitStock, alloys: 100 } };
  assert.equal(economy(d).launch.moved[0], -cap * LAUNCH.downMult);
  assert.throws(() => setLift(d, { resource: "research", amount: 5, up: true }));
});

test("logistics: spaceports and elevators raise launch capacity, and the elevator is the cheap way up", () => {
  const s = planet(["plains/city/spaceport", "plains/city", "plains/-", "plains/-"], { alloys: 1000, energy: 1000 }, ["elevator_theory"]);
  assert.equal(launchCapacity(s).up, LAUNCH.base + LAUNCH.spaceport);
  const t = apply(s, { kind: "orbital", id: "elevator", block: 1, layer: 0 });
  assert.equal(launchCapacity(t).up, LAUNCH.base + LAUNCH.spaceport + LAUNCH.elevator);
  assert.equal(launchCapacity(t).energyPerUnit, LAUNCH.elevatorEnergy);
  // cheapest capacity first: elevator, then spaceport, then shuttles
  const all = LAUNCH.elevator + LAUNCH.spaceport + LAUNCH.base;
  assert.equal(liftEnergy(launchCapacity(t).tiers, 0, all), LAUNCH.elevator * LAUNCH.elevatorEnergy + LAUNCH.spaceport * LAUNCH.spaceportEnergy + LAUNCH.base * LAUNCH.upEnergy);
  const lift = (x: typeof s) => economy(setLift({ ...x, orbitStock: { minerals: 40, energy: 30, food: 0, alloys: 0, research: 0 } }, { resource: "alloys", amount: 50, up: true })).launch;
  assert.ok(lift(t).energy / 50 < lift(s).energy / lift(s).usedUp / 4, "a unit up by elevator costs a fraction of the shuttle fare");
  assert.equal(lift(t).usedUp, 50);
  assert.equal(lift(s).usedUp, LAUNCH.base + LAUNCH.spaceport, "without one it is slow too");
});

test("build times: orders are paid up front, one builder works through the queue", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"]);
  s = order(s, { kind: "district", id: "farm", block: 1 });
  s = order(s, { kind: "district", id: "energy", block: 2 });
  assert.equal(s.queue.length, 2);
  assert.equal(s.blocks[1].district, null, "not built yet");
  assert.match(check(s, { kind: "district", id: "energy", block: 1 })!, /Under construction/);
  const m0 = s.stock.minerals;
  for (let k = 0; k < BUILD_TIME.district; k++) s = tick(s);
  assert.equal(s.blocks[1].district, "farm", "first order done");
  assert.equal(s.blocks[2].district, null, "second waits for the builder");
  assert.ok(s.stock.minerals >= m0, "nothing paid twice");
  for (let k = 0; k < BUILD_TIME.district; k++) s = tick(s);
  assert.equal(s.blocks[2].district, "energy");
  // cancelling refunds the cost
  const before = s.stock.minerals;
  const q = order(s, { kind: "district", id: "farm", block: 3 });
  assert.equal(cancelOrder(q, 0).stock.minerals, before);
  // instant actions stay instant
  assert.equal(order(s, { kind: "demolish", block: 1 }).blocks[1].district, null);
});

test("build times: higher orbit layers take longer, and the queue has a limit", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-", "plains/-", "plains/-", "plains/-", "plains/-"], { alloys: 5000, minerals: 5000 });
  s = order(s, { kind: "orbital", id: "solar", block: 0, layer: 2 });
  assert.equal(s.queue[0].total, BUILD_TIME.orbital + 2 * BUILD_TIME.orbitalPerLevel);
  assert.match(check(s, { kind: "orbital", id: "solar", block: 0, layer: 2 })!, /Already building/);
  for (let k = 1; k < 8 && s.queue.length < BUILD_TIME.queueMax; k++) s = order(s, { kind: "orbital", id: "solar", block: k, layer: 0 });
  assert.match(check(s, { kind: "district", id: "farm", block: 7 })!, /queue full/);
});

test("automatic launches: what orbit waits for goes up by itself, short of capacity is reported, spare capacity tops up a buffer", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 200, minerals: 1000, energy: 200 });
  s.orbitStock = { minerals: 0, energy: 0, food: 0, alloys: 0, research: 0 };
  s.lifts = [];
  // idle: the buffer fills from what the surface has beyond what it keeps, within capacity
  const idle = economy(s).launch;
  assert.ok(idle.auto.length && idle.auto.every((a) => a.why === "depot buffer"));
  assert.ok(idle.usedUp <= LAUNCH.base);
  const poor = economy({ ...s, stock: { ...s.stock, alloys: AUTO_LIFT.keepSurface } }).launch;
  assert.ok(!poor.auto.some((a) => a.resource === "alloys"), "the buffer never takes what the surface keeps");
  // a build that waits for 30 alloys and 100 minerals: shuttles bring 10 a month, the oldest build first
  s = order(s, { kind: "orbital", id: "solar", block: 0, layer: 0 });
  const eco = economy(s).launch;
  assert.equal(eco.auto[0].why, "Solar Array");
  assert.ok(Object.values(eco.short.capacity).some((v) => (v ?? 0) > 0), "the rest waits on launch capacity");
  assert.deepEqual(eco.short.surface, {});
  for (let k = 0; k < 20 && s.queue.length; k++) s = tick(s);
  assert.equal(s.queue.length, 0, "lifted over a few months and built");
});
