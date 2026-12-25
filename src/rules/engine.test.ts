// Rule tests. Run: npm test   (node --test, no extra packages)
import { aiLand, aiMonth } from "./ai.ts";
import { droneScans } from "./probes.ts";
import { flakShare, garrisonCap, stepCost } from "./ground.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildingsOn, districtName, isLandingSite, activeSynergies, linkChange, builders, buildEtas, moveOrder, popNews, batteryCapacity, promised, apply, setPower, checkPower, buildTime, cancelOrder, check, economy, defenceOf, focusMult, levelOf, rawYields, slotsOf, siteOf, ruinFind, scanOf, scansOf, goalReached, hoverOver, descended, newShip, launchCapacity, layerStacks, liftEnergy, newGame, order, orbitalCost, orbitLinkChange, preview, skyLinkChange, setLift, sprawl, techCost, tick, costOf } from "./engine.ts";
import { BASE_YIELD, LANDER, POP, POWER, EVENTS, AUTO_LIFT, BUILD_TIME, BUILDERS, CITY_FOCI, LEVELS, LAUNCH, REFUND, BUILDINGS, CITY, DEPOSITS, ORBIT_COST_STEP, TETHER, ORBIT_SYNERGIES, ORBITALS, FLIGHT, DIG, DISTRICTS, MAX_BLOCKS, MAX_HEIGHT, MIN_BLOCKS, PLANET_CLASSES, RUIN_FINDS, SPRAWL, SYNERGIES, TERRAIN, TERRAIN_ACTIONS, TERRAIN_BONUSES, TECHS } from "./data.ts";
import type { Block, GameState } from "./types.ts";

/** A hand-built planet: each entry is "terrain/district/building/height/deposit" with "-" for none.
 *  Height defaults to 1 and deposit to none, so tests don't trip over cliffs unless they mean to. */
function planet(spec: string[], stock: Partial<GameState["stock"]> = {}, techs: string[] = []): GameState {
  const blocks: Block[] = spec.map((s) => {
    const [terrain, d, b, h, dep] = s.split("/");
    return { terrain, height: h && h !== "-" ? Number(h) : 1, deposit: dep && dep !== "-" ? dep : "none",
      district: d && d !== "-" ? d : null, building: b && b !== "-" ? b : null, level: d === "city" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const };
  });
  return { seed: 0, planetClass: "barren", phase: "colony", blocks, techs, tick: 0, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [],
    stock: { minerals: 1000, food: 1000, alloys: 0, research: 0, fuel: 0, ...stock },
    orbitStock: { minerals: 1000, food: 1000, alloys: 0, research: 0, fuel: 0, ...stock } };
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
  for (const x of TERRAIN) for (const k of x.keep ?? []) if (k.tech) assert.ok(te.has(k.tech));
  // every blocker can be dealt with: cleared, or kept for a yield
  for (const x of TERRAIN.filter((x) => x.blocker)) {
    assert.ok(TERRAIN_ACTIONS.some((a) => a.from === x.id) || x.keep?.length, `${x.id} is a dead end`);
  }
});

test("features: blockers stop districts and landing, and are cleared, tapped or kept", () => {
  let s = planet(["plains/city", "jungle", "volcano/-/-/2", "ruins", "swamp/-/-/0", "ice"], { minerals: 2000 });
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
  assert.equal(c.stock.minerals, s.stock.minerals - 30 + 30, "costs 30 minerals, gives 30 of timber");
  assert.equal(check(c, { kind: "district", id: "farm", block: 1 }), null);
  // tap: a kept volcano yields once Magma Taps (energy) and Volcanic Drilling (minerals, research) are known
  assert.equal(economy(s).blocks[2].yield.energy ?? 0, 0);
  s = { ...s, techs: ["magma_taps"] };
  assert.equal(economy(s).blocks[2].yield.energy, 3);
  assert.equal(economy({ ...s, techs: ["magma_taps", "volcanic_drilling"] }).blocks[2].yield.minerals, 2);
  // swamp and ice kept as they are: gas and meltwater
  assert.equal(economy(s).blocks[4].yield.energy, 1);
  assert.equal(economy(s).blocks[5].yield.food, 1);
  // excavate: ruins pay out the find the seed fixed for that block, and become plains
  const f = ruinFind(s.seed, 3);
  assert.ok(RUIN_FINDS.includes(f));
  const x = apply(s, { kind: "terrain", id: "excavate", block: 3 });
  assert.equal(x.blocks[3].terrain, "plains");
  for (const [k, v] of Object.entries(f.gain)) assert.equal(x.stock[k as "minerals"], s.stock[k as "minerals"] - (k === "minerals" ? 30 : 0) + v!);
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
});

test("newGame is deterministic, even-sized, fogged, and waiting in orbit", () => {
  const a = newGame(42, 12, "continental"), b = newGame(42, 12, "continental");
  assert.deepEqual(a, b);
  assert.equal(a.blocks.length, 12);
  assert.equal(newGame(1, 13, "desert").blocks.length, 14);
  assert.equal(newGame(1, 3, "desert").blocks.length, MIN_BLOCKS);
  assert.equal(newGame(1, 999, "desert").blocks.length, MAX_BLOCKS);
  assert.equal(a.phase, "orbit");
  assert.deepEqual(a.ship, { at: 0, to: null, low: false, land: false, battery: FLIGHT.battery, charge: FLIGHT.charge });
  assert.ok(a.blocks.every((x) => !x.owned && x.vision === 0 && !x.district));
  const t = tick(a);
  assert.deepEqual([t.tick, t.stock, t.pops], [a.tick, a.stock, a.pops], "nothing happens on the ground before landing");
});

test("the colony ship flies round its orbit, sweeping the ground under it on battery, and lands where it flew to", () => {
  let s = newGame(3, 16, "continental");
  assert.equal(check(s, { kind: "fly", block: 0 }), "Already over this block");
  s = apply(s, { kind: "fly", block: 14 });
  assert.equal(s.ship!.to, 14);
  s = tick(s);
  // high orbit: the surface one block either side, 3 blocks a month the short way round (0 -> 15 -> 14 and on: there)
  assert.equal(s.ship!.at, 14);
  assert.equal(s.ship!.to, null, "holds once there");
  assert.deepEqual(s.blocks.map((b, i) => (b.vision ? i : -1)).filter((i) => i >= 0), [0, 1, 13, 14, 15]);
  assert.ok(s.blocks.every((b) => b.vision < 2), "a survey: surface only");
  assert.equal(s.ship!.battery, FLIGHT.battery - 5 * FLIGHT.cost[1], "a full battery doesn't charge; each new block costs");
  // low orbit: slower, deep, right under it
  s = apply(s, { kind: "altitude", low: true });
  s = tick(apply(s, { kind: "fly", block: 10 }));
  assert.equal(s.ship!.at, 12, "2 blocks a month down low");
  assert.deepEqual([13, 12].map((i) => s.blocks[i].vision), [2, 2]);
  assert.equal(s.blocks[11].vision, 0);
  // a flat battery: it flies on blind
  s = tick({ ...s, ship: { ...s.ship!, battery: 0, charge: 0 } });
  assert.deepEqual([s.ship!.at, s.blocks[11].vision, s.blocks[10].vision], [10, 0, 0]);
  // the sun recharges it, more near the star
  assert.ok(newShip(2).charge > newShip(1).charge && newShip(0.1).charge === FLIGHT.charge * FLIGHT.sunMin);
  // land: only over the block, or fly there to land; once there it comes down as the clock runs, then touches down
  s = { ...s, ship: { ...s.ship!, low: false, battery: FLIGHT.battery, charge: 1 } };
  const site = s.blocks.findIndex((b, i) => b.vision > 0 && i !== 10 && !check(hoverOver(s, i), { kind: "land", block: i }));
  assert.match(check(s, { kind: "land", block: site })!, /Fly the colony ship/);
  const wet = s.blocks.findIndex((b) => b.vision > 0 && b.terrain === "water");
  if (wet >= 0) assert.match(check(s, { kind: "fly", block: wet, land: true })!, /water/);
  s = apply(s, { kind: "fly", block: site, land: true });
  for (let m = 0; m < 8 && s.ship!.descent === undefined; m++) s = tick(s);
  assert.deepEqual([s.phase, s.ship!.at, s.ship!.descent, descended(s.ship!)], ["orbit", site, FLIGHT.descent[1], 0], "over the site: it starts down");
  assert.match(check(s, { kind: "altitude", low: true })!, /Coming down/);
  s = tick(s);
  assert.deepEqual([s.phase, s.ship!.descent, descended(s.ship!, 0.5)], ["orbit", 1, 0.75], "still on the way down: not landed yet");
  assert.ok(!s.blocks[site].lander);
  s = tick(s);
  assert.equal(s.phase, "colony");
  assert.equal(s.ship, undefined, "the ship stands on the ground now");
  assert.deepEqual([s.blocks[site].district, s.blocks[site].lander], ["city", true]);
});

test("landing: survey satellites (on the ship's battery) reveal terrain, then land on seen dry ground", () => {
  let s = newGame(3, 16, "continental");
  assert.match(check(s, { kind: "land", block: 5 })!, /Scan/);
  assert.match(check(s, { kind: "district", id: "city", block: 5 })!, /Land/);
  s = apply(s, { kind: "scan", block: 5 });
  assert.deepEqual(s.blocks.map((b) => b.vision), [0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], "a survey: wide, surface only");
  assert.equal(s.ship!.battery, FLIGHT.battery - FLIGHT.satellite);
  assert.match(check(s, { kind: "scan", block: 6 })!, /Already surveyed/, "no survey over ground already seen");
  s = apply({ ...s, techs: ["wide_field"] }, { kind: "scan", block: 12 });
  assert.deepEqual(s.blocks.map((b, i) => (b.vision ? i : -1)).filter((i) => i >= 0), [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], "Wide-Field Optics: radius 4");
  s = apply(s, { kind: "scan", block: 1 });
  assert.match(check(s, { kind: "scan", block: 1 })!, /battery/);
  const site = s.blocks.findIndex((b) => b.vision > 0 && b.terrain !== "water");
  const wet = s.blocks.findIndex((b) => b.vision > 0 && b.terrain === "water");
  if (wet >= 0) assert.match(check(hoverOver(s, wet), { kind: "land", block: wet })!, /water/);
  s = apply(hoverOver(s, site), { kind: "land", block: site });
  assert.equal(s.phase, "colony");
  assert.deepEqual([s.blocks[site].owned, s.blocks[site].district, s.blocks[site].vision], [true, "city", 2]);
  assert.equal(s.blocks[site].level, 1);
  assert.ok(s.blocks.filter((b) => b.owned).length >= 1, "the landing city claims its neighbours unless a cliff is in the way");
});

test("a landed colony ship is a Landing Site: the ship's kit, then one cheap upgrade unpacks it into a city of level 2", () => {
  let o = newGame(3, 16, "continental");
  o = apply(o, { kind: "scan", block: 5 });
  const site = o.blocks.findIndex((_, i) => !check(hoverOver(o, i), { kind: "land", block: i }));
  const landed = apply(hoverOver(o, site), { kind: "land", block: site });
  assert.equal(landed.blocks[site].lander, true);
  assert.equal(districtName(landed.blocks[site]), LANDER.name);
  // its kit: reactor and hydroponics on the block, the hull a month on the fort
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  const city = planet(spec, { minerals: 5000, alloys: 500 });
  let s = { ...city, blocks: city.blocks.map((b, i) => (i ? b : { ...b, lander: true })) };
  const y = (x: GameState) => rawYields(x.blocks)[0].add;
  assert.equal((y(s).food ?? 0) - (y(city).food ?? 0), LANDER.effect.add.food);
  assert.equal((y(s).energy ?? 0) - (y(city).energy ?? 0), LANDER.effect.add.energy);
  assert.equal(defenceOf(s.blocks[0]).fort - defenceOf(city.blocks[0]).fort, LANDER.fort);
  // one upgrade: to level 2, cheaper and quicker than an ordinary level 2
  assert.deepEqual(costOf(s, { kind: "upgrade", block: 0 }).surface, { minerals: LANDER.unpackCost });
  assert.ok(LANDER.unpackCost < CITY.upgradeCost[2]);
  assert.equal(buildTime(s, { kind: "upgrade", block: 0 }), LANDER.unpackMonths);
  assert.ok(LANDER.unpackMonths < buildTime(city, { kind: "upgrade", block: 0 }));
  assert.match(check(s, { kind: "focus", id: CITY_FOCI[0].id, block: 0 })!, /level 3/);
  s = apply(s, { kind: "upgrade", block: 0 });
  assert.deepEqual([s.blocks[0].level, isLandingSite(s.blocks[0]), districtName(s.blocks[0]), slotsOf(s.blocks[0]), s.blocks[0].border], [LANDER.unpackTo, false, "City", 1, LANDER.unpackTo + CITY.baseReach]);
  assert.equal(s.stock.minerals, 5000 - LANDER.unpackCost);
  assert.equal(check(s, { kind: "upgrade", block: 0, focus: CITY_FOCI[0].id }), null);
  // the city keeps the reactor and hydroponics; the hull (its fort) is cut up for it; the next level is an ordinary one
  const grown = apply(city, { kind: "upgrade", block: 0 });
  assert.equal((y(s).food ?? 0) - (y(grown).food ?? 0), LANDER.effect.add.food);
  assert.equal(defenceOf(s.blocks[0]).fort, defenceOf(grown.blocks[0]).fort);
  assert.deepEqual(costOf(s, { kind: "upgrade", block: 0 }).surface, costOf(grown, { kind: "upgrade", block: 0 }).surface);
});

test("cities claim land: reach = level + 2, a cliff costs two steps, upgrades widen it", () => {
  // 12 blocks, city on block 0; block 3 sits up on a cliff (height 3 next to height 1 on both sides)
  const spec = Array(12).fill("plains"); spec[0] = "plains/city"; spec[3] = "plains/-/-/3";
  let s = planet(spec, { minerals: 5000, alloys: 500 });
  const owned = () => s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0);
  assert.equal(CITY.baseReach, 2);
  s = apply(s, { kind: "upgrade", block: 0 }); // any action re-derives ownership; now level 2, reach 4
  assert.equal(s.stock.minerals, 5000 - CITY.upgradeCost[2]);
  assert.deepEqual(owned(), [0, 1, 2, 3, 8, 9, 10, 11], "right: the cliff up to block 3 costs 2 steps (4 in all)");
  assert.match(check(s, { kind: "district", id: "farm", block: 4 })!, /borders/);
  assert.match(check(s, { kind: "upgrade", block: 1 })!, /district you hold/);
  s = apply(s, { kind: "upgrade", block: 0, focus: "mining" }); // reach 5: down the cliff from 3 to 4 costs 2 more, only 1 left
  assert.deepEqual(owned(), [0, 1, 2, 3, 7, 8, 9, 10, 11]);
  s = apply(s, { kind: "upgrade", block: 0 }); // reach 6
  assert.deepEqual(owned(), [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11]);
  assert.match(check(s, { kind: "upgrade", block: 0 })!, /Dense Zoning/, "level 5 needs the tech");
  assert.equal(economy(s).blocks[0].yield.workers, 4 + 3 * CITY.perLevel.workers);
  s = apply({ ...s, techs: [LEVELS.tech] }, { kind: "upgrade", block: 0 });
  assert.match(check(s, { kind: "upgrade", block: 0 })!, /biggest/);
});

test("one scan rule: a city scans one block past its reach, so its border never waits on fog", () => {
  const spec = Array(16).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 5000 });
  s.blocks.forEach((b, i) => { if (i >= 2 && i <= 14) { b.vision = 0; b.owned = false; } });
  s = apply(s, { kind: "district", id: "farm", block: 1 }); // any action settles: level 1 reach 3, scan radius 4
  const seen = () => s.blocks.map((b, i) => (b.vision ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(seen(), [0, 1, 2, 3, 4, 12, 13, 14, 15]);
  assert.deepEqual(s.blocks.map((b, i) => (b.vision === 2 ? i : -1)).filter((i) => i >= 0), [0, 1, 2, 3, 13, 14, 15], "surface beyond the border, deep on held land");
  assert.deepEqual(scansOf(s), [{ block: 0, radius: 4, depth: 1, by: "city" }]);
  s = apply(s, { kind: "upgrade", block: 0 });
  assert.deepEqual(seen(), [0, 1, 2, 3, 4, 5, 11, 12, 13, 14, 15], "a bigger city scans further");
  assert.ok(s.blocks[4].owned && s.blocks[12].owned, "and grows into what it saw");
  // an outpost city on land the scan showed scans round itself too
  assert.equal(check(s, { kind: "district", id: "city", block: 5 }), null);
  assert.deepEqual(scanOf(s, { kind: "district", id: "city", block: 5 }), { block: 5, radius: 4, depth: 1, by: "city" });
  s = apply(s, { kind: "district", id: "city", block: 5 });
  assert.deepEqual(seen(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15]);
});

test("a new city's border starts 1 step out and grows month by month up to its reach", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 2000, food: 1000 });
  s.blocks[0].border = 1; s.blocks[0].level = 1; // fresh landing city: reach 3, border 1
  s = apply(s, { kind: "district", id: "city", block: 4 });
  const owned = () => s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(owned(), [0, 1, 3, 4, 5, 11]);
  for (let t = 0; t < CITY.growMonths - 1; t++) s = tick(s);
  assert.deepEqual(owned(), [0, 1, 3, 4, 5, 11], "not yet");
  assert.equal(s.blocks[4].growth, CITY.growMonths - 1);
  s = tick(s);
  assert.deepEqual(owned(), [0, 1, 2, 3, 4, 5, 6, 10, 11], "both borders grew to 2");
  for (let t = 0; t < 80; t++) s = tick(s);
  assert.equal(s.blocks[4].border, 3, "stops at reach (level 1 + 2)");
  s = apply(s, { kind: "upgrade", block: 4 });
  assert.equal(s.blocks[4].border, 4, "an upgrade claims its new reach at once (Tijmen 2026-12-11)");
  assert.ok(s.blocks[8].owned);
});

test("pop news: one line when a whole pop is gained or lost, not every month a count hovers round a whole number", () => {
  // a count rocking round 5 (growth, then a levy or a migrant out, then growth again) is news only the first time
  let shown: number | undefined, news = 0;
  for (const [was, now] of [[4.9, 5.02], [5.02, 4.97], [4.97, 5.03], [5.03, 4.99], [4.99, 5.01]]) {
    const n = popNews(shown, was, now); shown = n.shown; news += Math.abs(n.dir);
  }
  assert.equal(news, 1);
  assert.deepEqual(popNews(5, 5.01, 4), { dir: -1, shown: 4 }, "a whole pop down is news");
  assert.deepEqual(popNews(5, 6.2, 6.1), { dir: 1, shown: 6 });
  // tick keeps the count it last reported
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  const x = tick({ ...planet(spec, { food: 500 }), pops: 2.5, log: [] });
  assert.equal(x.popsShown, 2);
});

test("new cities can be founded on any scanned land outside the borders", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city"; spec[3] = "water/-/-/0";
  let s = planet(spec, { minerals: 2000 });
  s.blocks[0].border = 1;
  s.blocks.forEach((b, i) => { if (i >= 2 && i <= 10) { b.vision = 1; b.owned = false; } });
  s.blocks[6].vision = 0;
  assert.equal(s.blocks[2].owned, false, "border 1 doesn't reach it yet");
  assert.match(check(s, { kind: "district", id: "farm", block: 2 })!, /only a new city/);
  assert.match(check(s, { kind: "district", id: "city", block: 6 })!, /unscanned/);
  assert.match(check(s, { kind: "district", id: "city", block: 3 })!, /Ocean Platforms/, "still has to suit a city");
  assert.equal(check(s, { kind: "district", id: "city", block: 8 }), null, "far away is fine once scanned");
  s = apply(s, { kind: "district", id: "city", block: 2 });
  assert.deepEqual(s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0), [0, 1, 2, 3, 11], "the new city's border takes in its seen neighbour");
});

test("demolishing a city gives up land without districts", () => {
  const spec = Array(12).fill("plains"); spec[0] = "plains/city";
  let s = planet(spec, { minerals: 2000 });
  s = apply(s, { kind: "district", id: "city", block: 3 });
  s = apply(s, { kind: "district", id: "farm", block: 4 });
  s = apply(s, { kind: "demolish", block: 3 });
  assert.deepEqual(s.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0), [0, 1, 2, 3, 4, 9, 10, 11], "block 4 keeps its farm");
});

test("orbit: two layers (low, high) with one slot per block each; a block and its opposite share a lane", () => {
  const s = planet(["mountain/mine", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 2000, minerals: 1000 });
  s.blocks[1].owned = false;
  s.blocks[4].owned = false;
  assert.match(check(s, { kind: "orbital", id: "solar", block: 1, layer: 1 })!, /opposite/, "neither 1 nor its opposite 4 is held");
  s.blocks[4].owned = true;
  assert.equal(check(s, { kind: "orbital", id: "solar", block: 1, layer: 1 }), null, "holding the opposite block is enough");
  s.blocks[1].holder = "veyl";
  assert.match(check(s, { kind: "orbital", id: "solar", block: 1, layer: 1 })!, /Another faction/, "but not over a block someone else holds");
  let t = s;
  for (const layer of [0, 1] as const) t = apply(t, { kind: "orbital", id: "solar", block: 2, layer });
  assert.deepEqual(t.orbit[2], ["solar", "solar"]);
  assert.match(check(t, { kind: "orbital", id: "solar", block: 2, layer: 1 })!, /taken/, "one slot per layer: orbit is finite");
  assert.deepEqual(orbitalCost(t, "solar", 2, 1), { alloys: Math.round(30 * (1 + ORBIT_COST_STEP)) }, "higher costs more");
  assert.equal(check(t, { kind: "orbital", id: "solar", block: 2, layer: 2 as never }), "No such slot", "no mid orbit any more");
  assert.equal(economy(t).power.supply - economy(s).power.supply, 4 + 4 + 2, "solar power feeds the colony's grid (+1 each: stacked arrays link)");
  // each structure has its layers
  assert.match(check({ ...t, techs: [...t.techs, "elevator_theory"] }, { kind: "orbital", id: "elevator", block: 3, layer: 1 })!, /low orbit/);
  assert.equal(check(t, { kind: "orbital", id: "shipyard", block: 3, layer: 0 }), null);
  assert.equal(check(t, { kind: "orbital", id: "shipyard", block: 3, layer: 1 }), null);
  // scrapping frees the slot and returns half the orbital cost
  const u = apply(t, { kind: "deorbit", block: 2, layer: 1 });
  assert.equal(u.orbit[2][1], null);
  assert.equal(u.orbitStock.alloys, t.orbitStock.alloys + Math.floor(Math.round(30 * 1.5) * REFUND));
});

test("orbit: the elevator is tethered to the block below, boosts it, and orbit links join neighbours (side by side or stacked)", () => {
  const s = planet(["mountain/mine", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 2000, minerals: 1000 }, ["elevator_theory", "orbital_logistics"]);
  const before = economy(s).blocks[0].yield.minerals!;
  assert.match(check(s, { kind: "orbital", id: "elevator", block: 0, layer: 1 })!, /low orbit/);
  assert.match(check({ ...s, blocks: s.blocks.map((b, i) => (i === 3 ? { ...b, owned: false } : b)) }, { kind: "orbital", id: "elevator", block: 3, layer: 0 })!,
    /stands on the block below/, "over block 3 when only block 0 opposite it is held");
  let t = apply(s, { kind: "orbital", id: "elevator", block: 0, layer: 0 });
  assert.equal(t.stock.minerals, 1000 - ORBITALS.find((o) => o.id === "elevator")!.groundCost!.minerals!, "its foot is paid from the surface");
  assert.equal(economy(t).blocks[0].yield.minerals, before * 1.5);
  assert.match(check(t, { kind: "building", id: "refinery", block: 0 })!, /foot/, "it takes the building slot below");
  t = apply(t, { kind: "orbital", id: "zero_g", block: 3, layer: 1 }); // opposite block 0: the lane no longer links
  assert.equal(economy(t).orbitSynergies.length, 0, "the far side of the planet is not a neighbour");
  t = apply(t, { kind: "orbital", id: "zero_g", block: 0, layer: 1 }); // right above the elevator: stacked
  let e = economy(t);
  assert.deepEqual(e.orbitSynergies.map((x) => x.synergy.id), ["freight"]);
  assert.equal(e.orbit[0][1]!.yield.alloys, 4 + 2, "freight line straight up the tether");
  t = apply(t, { kind: "orbital", id: "zero_g", block: 5, layer: 0 }); // beside it in low orbit, wrapping round the ring
  e = economy(t);
  assert.equal(e.orbit[5][0]!.yield.alloys, 4 + 2, "freight line along low orbit");
  assert.deepEqual(orbitLinkChange(t.orbit, 1, 0, "solar").made.map((x) => x.synergy.id), [], "block 1 low touches only the elevator: no link");
  assert.deepEqual(orbitLinkChange(t.orbit, 5, 1, "habitat").made.map((x) => x.synergy.id).sort(), ["microgravity_lab", "microgravity_lab"], "above one foundry, beside the other");
  // building off the end of the elevator: beside it in low orbit, or right above it, costs less
  assert.equal(orbitalCost(t, "solar", 1, 0).alloys, Math.round(30 * (1 - TETHER.discount)), "beside the elevator");
  assert.equal(orbitalCost(t, "solar", 2, 0).alloys, 30, "two blocks away: full price");
  assert.equal(orbitalCost(s, "solar", 0, 1).alloys, Math.round(30 * (1 + ORBIT_COST_STEP)), "no elevator yet: full price");
  const two = apply(apply(t, { kind: "orbital", id: "solar", block: 1, layer: 1 }), { kind: "orbital", id: "solar", block: 2, layer: 1 });
  assert.equal(economy(two).orbitSynergies.filter((x) => x.synergy.id === "solar_field").length, 2, "a pair of the same kind links both ways round");
});

test("supply chain: elevator -> depot -> forge and shipyard; the depot must be fed by the elevator", () => {
  const s = planet(["mountain/mine", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 3000, minerals: 3000 }, ["elevator_theory", "orbital_logistics"]);
  let t = apply(s, { kind: "orbital", id: "depot", block: 1, layer: 0 });
  t = apply(t, { kind: "orbital", id: "zero_g", block: 2, layer: 0 });
  t = apply(t, { kind: "orbital", id: "shipyard", block: 1, layer: 1 });
  assert.deepEqual(economy(t).orbitSynergies.map((x) => x.synergy.id), [], "no elevator: no chain");
  const made = orbitLinkChange(t.orbit, 0, 0, "elevator").made.map((x) => x.synergy.id).sort();
  assert.deepEqual(made, ["cargo_hub", "supply_forge", "supply_yard"], "the elevator lights the whole chain, two slots away too");
  const u = apply(t, { kind: "orbital", id: "elevator", block: 0, layer: 0 });
  assert.equal(economy(u).orbit[2][0]!.yield.alloys! - economy(t).orbit[2][0]!.yield.alloys!, 3);
  assert.equal(economy(u).orbit[1][1]!.yield.alloys, 2);
  // a depot next to a hub is a hub too: the chain runs on down a line of depots
  let v = s;
  for (const k of [1, 2, 3]) v = apply(v, { kind: "orbital", id: "depot", block: k, layer: 0 });
  v = apply(v, { kind: "orbital", id: "zero_g", block: 4, layer: 0 });
  const w = apply(v, { kind: "orbital", id: "elevator", block: 0, layer: 0 });
  assert.equal(economy(w).orbit[4][0]!.yield.alloys! - economy(v).orbit[4][0]!.yield.alloys!, 3, "fed through two relay depots");
});

test("sky links: a Solar Array in low orbit right over a Generator feeds it, over a farm it shades the fields", () => {
  const s = planet(["plains/energy", "fertile/farm", "plains/city", "plains/city", "plains/city", "plains/city"], { alloys: 2000, minerals: 1000 });
  const gen = economy(s).blocks[0].yield.energy!, food = economy(s).blocks[1].yield.food!;
  assert.deepEqual(economy(apply(s, { kind: "orbital", id: "solar", block: 0, layer: 1 })).skyLinks, [], "only from low orbit");
  let t = apply(s, { kind: "orbital", id: "solar", block: 0, layer: 0 });
  assert.deepEqual(economy(t).skyLinks.map((x) => x.link.id), ["power_feed"]);
  assert.equal(economy(t).blocks[0].yield.energy, gen + 2);
  assert.deepEqual(skyLinkChange(t, { kind: "orbital", id: "solar", block: 1, layer: 0 }).made.map((x) => x.link.id), ["sun_shade"]);
  t = apply(t, { kind: "orbital", id: "solar", block: 1, layer: 0 });
  assert.ok(economy(t).blocks[1].yield.food! < food, "less food under the array");
});

test("Survey Drones are no longer built in an orbit slot; one queued in an older save still goes up and scans", () => {
  const s = planet(Array(16).fill("plains"), { minerals: 1000 });
  s.blocks.forEach((b) => (b.vision = 0));
  const seen = (t: GameState, v: number) => t.blocks.map((b, i) => (b.vision >= v ? i : -1)).filter((i) => i >= 0);
  assert.match(check(s, { kind: "orbital", id: "satellite", block: 8, layer: 1 })!, /Yard/);
  const t: GameState = { ...s, drones: [{ block: 8, low: false }, { block: 3, low: true }] };
  // a rival's drones scan where they go up, as the satellites did: wide surface from high orbit, narrow and deep from low
  const r = droneScans(t);
  assert.equal(r.drones, undefined);
  assert.deepEqual(seen(r, 1), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepEqual(seen(r, 2), [2, 3, 4]);
});

test("goal: every block held and a structure in every lane", () => {
  const s = planet(Array(6).fill("plains"));
  const o = (...ids: (string | null)[][]) => ids.map((x) => [...x, null, null].slice(0, 2));
  assert.equal(goalReached(s), false);
  assert.equal(goalReached({ ...s, orbit: o(["solar"], [], [], [], [null, "solar"], ["solar"]) }), true, "lanes 0, 1 (via block 4), 2 (via 5)");
  assert.equal(goalReached({ ...s, orbit: o(["solar"], [], [], ["solar"], [], ["solar"]) }), false, "lane 1 empty");
});

test("old saves: stacks fit into the layers, the most constrained first; what can't fit is dropped", () => {
  const { orbit, dropped } = layerStacks([["solar", "elevator", "habitat", "zero_g"], [], ["depot"]]);
  assert.deepEqual(orbit[0], ["elevator", "solar"]);
  assert.deepEqual(dropped, ["habitat", "zero_g"]);
  assert.deepEqual(orbit[1], [null, null]);
  assert.deepEqual(orbit[2], ["depot", null]);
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
  const s2 = apply(s, { kind: "building", id: "park", block: 0 });
  assert.equal(s2.blocks[0].building, "park");
  assert.equal(s2.stock.minerals, 60);
  assert.equal(s.blocks[0].building, null, "apply must not mutate");
  assert.match(check(s2, { kind: "district", id: "farm", block: 2 })!, /minerals/);
});

test("ring wraps: last and first blocks are neighbours", () => {
  const s = planet(["mountain/mine", "plains", "plains", "plains", "plains", "plains/city"]);
  const syn = activeSynergies(s.blocks);
  assert.deepEqual(syn.map((x) => [x.synergy.id, x.a, x.b]), [["dust", 0, 5]]);
});

test("Lateral Drilling: mines draw on the deposits next door, both ways round, only with the tech", () => {
  const spec = ["mountain/mine/-/3/minerals", "mountain/mine/-/3/minerals", "plains/-/-/2/crystals", "plains", "plains", "plains"];
  assert.ok(!activeSynergies(planet(spec).blocks).some((x) => x.synergy.tech), "no tech, no lateral links");
  const s = planet(spec, {}, ["lateral_drilling"]), syn = activeSynergies(s.blocks, s.techs);
  // two mines on deposits feed each other; the crystals under block 3 feed the mine on block 2
  assert.deepEqual(syn.filter((x) => x.synergy.id === "side_seam").map((x) => x.b).sort(), [0, 1]);
  assert.ok(syn.some((x) => x.synergy.id === "side_crystals" && x.b === 1));
  assert.equal(rawYields(s.blocks, s.orbit, s.techs)[0].add.minerals! - rawYields(s.blocks)[0].add.minerals!, 1);
});

test("linkChange: the links an order makes and breaks", () => {
  const s = planet(["water", "plains/energy", "plains/city", "plains", "plains", "plains"]);
  const made = linkChange(s, { kind: "building", id: "power_plant", block: 1 }).made.map((x) => x.synergy.id);
  assert.ok(made.includes("cooling"), "a Power Plant next to water is cooled");
  const lost = linkChange(planet(["mountain/mine", "plains/city", "plains", "plains", "plains", "plains"]), { kind: "demolish", block: 0 }).lost;
  assert.deepEqual(lost.map((x) => x.synergy.id), ["dust"]);
  assert.deepEqual(linkChange(s, { kind: "research", id: "prospecting" }), { made: [], lost: [] });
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
  const s = planet(["plains/city", "plains/industry", "plains/industry", "plains", "plains", "plains"], { minerals: 0 });
  const e = economy(s);
  assert.deepEqual(e.shortages, ["minerals"]);
  assert.equal(e.blocks[1].efficiency, 0.5);
});

test("tick adds net yield and never goes below zero", () => {
  const t = tick(planet(["plains/city", "plains/farm", "plains", "plains", "plains", "plains"], { food: 0 }));
  assert.equal(t.tick, 1);
  assert.equal(t.stock.food, Math.round((4 + BASE_YIELD.food - 4 * POP.food) * 100) / 100, "farm 4 + colony base - 4 pops eating");
  const u = tick(planet(["plains/city", "plains/city", "plains/industry", "plains/industry", "plains/industry", "plains/industry"], { minerals: 0.2 }));
  assert.equal(u.stock.minerals, 0);
});

test("power: one grid per colony, generators supply it and everything else draws on it", () => {
  const s = planet(["plains/city", "plains/energy", "plains/industry", "mountain/mine", "plains/city", "plains"]);
  const p = economy(s).power;
  assert.equal(p.supply, BASE_YIELD.energy + 4, "colony base + one generator");
  assert.equal(p.load, 2 + 1 + 1, "two cities, industry, mine");
  assert.deepEqual(p.dark, []);
  assert.equal(p.capacity, POWER.baseBattery);
  assert.equal(p.charge, POWER.baseBattery, "a fresh colony lands with full cells; spare power past them is sold");
  assert.equal(p.sold, (p.supply - p.load) * POWER.creditsPerSpare);
  assert.equal(economy(s).net.minerals === undefined, false);
  assert.equal("energy" in s.stock, false, "energy is not a stockpile");
});

test("power: batteries cover a shortfall, then the lowest priority goes dark (cities last)", () => {
  // load 2 cities + 4 industry = 6, supply 2 (the colony's base): short 4 a month
  let s = planet(["plains/city", "plains/city", "plains/industry", "plains/industry", "plains/industry", "plains/industry"], {});
  s = { ...s, charge: 8, pops: 8 };
  let e = economy(s);
  assert.equal(e.power.supply, BASE_YIELD.energy);
  assert.deepEqual(e.power.dark, [], "8 in the batteries covers this month");
  assert.equal(e.power.charge, 4);
  s = { ...s, charge: 0 };
  e = economy(s);
  assert.deepEqual(e.power.shed, [2, 3, 4, 5], "industry goes before cities");
  assert.ok(e.blocks[2].dark && e.blocks[2].efficiency === 0);
  assert.deepEqual(e.blocks[2].yield, {}, "a dark block makes nothing and draws nothing");
  assert.equal(e.power.load, 2);
  assert.equal(e.power.demand, 6);
  // three cities on the base alone: one goes dark and houses half
  e = economy({ ...s, blocks: s.blocks.map((b, i) => (i === 2 ? { ...b, district: "city", level: 1 } : i > 2 ? { ...b, district: null } : b)), pops: 12 });
  assert.deepEqual(e.power.shed, [0], "one city's draw is shed, the others fit");
  assert.equal(e.blocks[0].yield.workers, 2, "a dark city houses half");
  assert.equal(e.housing, 10);
  // a brownout is logged once, and once again when power comes back
  let t = tick(s);
  assert.equal(t.log.filter((l) => /Power short/.test(l.text)).length, 1);
  t = tick(t);
  assert.equal(t.log.filter((l) => /Power short/.test(l.text)).length, 1, "not every month");
  t = tick({ ...t, blocks: t.blocks.map((b, i) => (i === 5 ? { ...b, district: "energy" } : b)) });
  assert.match(t.log.at(-1)!.text, /Power restored/);
});

test("power: switch a block off by hand to keep the rest lit", () => {
  // load: 2 cities + 3 industry + mine + the purifier = 7, supply 6: the grid sheds an industry by itself
  let s = planet(["plains/city", "plains/city", "plains/energy", "plains/industry", "plains/industry", "plains/industry", "plains/farm/purifier", "mountain/mine", "plains", "plains"]);
  s = { ...s, charge: 0, pops: 12 }; // fully staffed
  assert.deepEqual(economy(s).power.shed, [3]);
  assert.match(checkPower(s, 8)!, /Nothing/);
  // you'd rather keep the industry: switch the farm off instead
  const off = setPower(s, 6, false);
  const e = economy(off);
  assert.deepEqual(e.power.shed, []);
  assert.deepEqual(e.power.dark, [6]);
  assert.equal(e.blocks[6].yield.food ?? 0, 0, "switched off: it does nothing");
  assert.deepEqual(setPower(off, 6, true).off, []);
});

test("power: Battery Banks store more, spare power is sold once they are full, launches draw power", () => {
  const s = { ...planet(["plains/city", "plains/energy/battery", "plains/energy", "plains", "plains", "plains"], { alloys: 100 }), orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 } };
  assert.equal(batteryCapacity(s), POWER.baseBattery + 40);
  const low = economy({ ...s, charge: 10 }).power;
  assert.equal(low.sold, 0, "spare charges the batteries first");
  assert.equal(low.charge, 10 + low.net);
  // a launch of 10 by shuttle draws 10 x upEnergy
  const up = economy(setLift({ ...s, shares: { minerals: 0, food: 0, alloys: 0 } }, { resource: "alloys", amount: 10, up: true })).power;
  assert.equal(up.launch, 10 * LAUNCH.upEnergy);
  // no spare power and empty batteries: nothing goes up
  const dry = { ...s, charge: 0, blocks: s.blocks.map((b) => (b.district === "energy" ? { ...b, district: "industry", building: null } : b)) };
  const d = economy(setLift(dry, { resource: "alloys", amount: 10, up: true }));
  assert.equal(d.launch.moved[0], 0, "launches need power");
});

test("power: a dark spaceport lifts nothing, and a solar flare halves generators for a while", () => {
  const s = planet(["plains/city/spaceport", "plains/energy", "plains/industry", "plains/industry", "plains/industry", "plains"], {}, ["orbital_logistics"]);
  const e = economy({ ...s, charge: 0 });
  assert.ok(e.power.shed.length > 0);
  assert.equal(launchCapacity(s, e.power).up, LAUNCH.base + LAUNCH.spaceport, "industry is shed first: the spaceport stays lit");
  const dark = economy({ ...s, charge: 0, off: [0] });
  assert.equal(launchCapacity(s, dark.power).up, LAUNCH.base, "switched off: no spaceport capacity");
  const g = planet(["plains/city", "plains/energy", "plains", "plains", "plains", "plains"]);
  assert.equal(economy({ ...g, flare: 2 }).power.supply, (BASE_YIELD.energy + 4) * POWER.flare);
  const flare = EVENTS.find((x) => x.id === "flare")!;
  assert.ok(flare.flare && !flare.stock, "the flare hits the grid, not a stockpile");
  const t = tick({ ...g, flare: 2 });
  assert.equal(t.flare, 1);
  assert.equal(tick(t).flare, undefined);
});

test("dig lowers a block, digs out its deposit, and peaks need Deep Excavation", () => {
  let s = planet(["ore/-/-/2/minerals", "mountain/-/-/3/crystals", "plains/city", "water/-/-/0"], { minerals: 2 * DIG.cost, research: 100, fuel: 0 });
  s.blocks[2].level = 4; // big enough to reach every block, cliffs included
  s = apply(s, { kind: "dig", block: 0 });
  assert.deepEqual([s.blocks[0].terrain, s.blocks[0].height, s.blocks[0].deposit], ["plains", 1, "none"]);
  assert.equal(s.stock.minerals, DIG.cost + DIG.minerals + 200);
  assert.match(check(s, { kind: "dig", block: 1 })!, /Deep Excavation/);
  assert.match(check(s, { kind: "dig", block: 2 })!, /Clear the block/);
  assert.match(check(s, { kind: "dig", block: 3 })!, /sea level/);
  assert.match(check(s, { kind: "research", id: "deep_excavation" })!, /Needs Prospecting first/, "the tree has prerequisites");
  s = { ...s, techs: ["prospecting"] };
  s = apply(s, { kind: "research", id: "deep_excavation" });
  assert.equal(s.stock.research, 100 - techCost(["prospecting"], "deep_excavation"), "a known tech makes the next dearer");
  s = apply(s, { kind: "dig", block: 1 });
  assert.deepEqual([s.blocks[1].terrain, s.blocks[1].height], ["plains", 2]);
  assert.equal(s.stock.research, 100 - techCost(["prospecting"], "deep_excavation") + 60, "crystals pay out research");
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

test("oil: wells make power, pipelines feed industry, digging it out pays alloys", () => {
  const s = planet(["plains/mine/-/1/oil", "plains/industry", "plains/city", "plains/city", "plains/-/-/1/oil", "plains/city"], {});
  const e = economy(s);
  assert.equal(e.blocks[0].yield.energy, -1 + 5 + 0, "oil well: +5 energy on top of the mine's -1");
  assert.equal(e.blocks[0].yield.minerals, 1, "little ore");
  assert.ok(e.synergies.some((x) => x.synergy.id === "pipeline"));
  const t = apply(s, { kind: "dig", block: 4 });
  assert.equal(t.stock.minerals, s.stock.minerals - DIG.cost + DIG.minerals);
  assert.equal(t.stock.alloys, s.stock.alloys + 60);
});

test("Oil Rig and Crystal Harvester: only on their own deposit, behind a Mining City, and they feed the block next door", () => {
  const lots = { minerals: 5000, food: 500 }, on = (id: string, block: number) => ({ kind: "building", id, block }) as const;
  let s = planet(["plains/mine/-/1/oil", "plains/industry", "plains/city", "plains/city/lab", "mountain/mine/-/3/crystals", "plains/mine/-/1/minerals"], lots);
  assert.match(check(s, on("oil_rig", 0))!, /Mining City/);
  s = { ...s, blocks: s.blocks.map((b, i) => (i === 2 ? { ...b, level: 3, focus: "mining" } : i === 4 ? { ...b, height: 1 } : b)) };
  assert.equal(check(s, on("oil_rig", 0)), null);
  assert.equal(check(s, on("crystal_harvester", 4)), null);
  assert.match(check(s, on("oil_rig", 4))!, /oil field underneath/);
  assert.match(check(s, on("crystal_harvester", 5))!, /rare crystals underneath/);
  const unseen = { ...s, blocks: s.blocks.map((b, i) => (i === 0 ? { ...b, vision: 1 as const } : b)) };
  assert.match(check(unseen, on("oil_rig", 0))!, /Deep scan/, "it doesn't give away what lies there");
  const before = rawYields(s.blocks), rig = apply(s, on("oil_rig", 0)), cut = apply(s, on("crystal_harvester", 4));
  assert.equal(rawYields(rig.blocks)[0].add.energy! - before[0].add.energy!, 6);
  assert.equal(rawYields(rig.blocks)[1].add.alloys! - before[1].add.alloys!, 1, "petrochemicals next door");
  assert.equal(rawYields(cut.blocks)[4].add.research! - before[4].add.research!, 3);
  assert.equal(rawYields(cut.blocks)[3].add.research! - before[3].add.research!, 2, "lens works next door");
  const lit = { ...cut, blocks: cut.blocks.map((b, i) => (i === 0 ? { ...b, building: "oil_rig" } : b)) };
  assert.equal(economy(lit).credits, 2, "crystals sell");
});

test("research unlocks: arcology, spaceport (cheaper orbit), zero-g foundry, elevator", () => {
  let s = planet(["plains/city", "plains/city", "plains", "plains", "plains", "plains"], { minerals: 2000, alloys: 500, research: 500, fuel: 0 });
  assert.match(check(s, { kind: "building", id: "arcology", block: 0 })!, /Arcology Project/);
  assert.match(check(s, { kind: "orbital", id: "zero_g", block: 0, layer: 0 })!, /Orbital Logistics/);
  assert.match(check(s, { kind: "orbital", id: "elevator", block: 0, layer: 0 })!, /Elevator Theory/);
  s = apply(s, { kind: "research", id: "orbital_logistics" });
  s = { ...s, blocks: s.blocks.map((b, i) => (i === 1 ? { ...b, focus: "market" } : b)) };
  s = apply(s, { kind: "building", id: "spaceport", block: 0 });
  assert.deepEqual(orbitalCost(s, "solar", 0, 0), { alloys: Math.round(30 * 0.7) });
  assert.deepEqual(orbitalCost(s, "solar", 1, 0), { alloys: 30 });
});

test("observatory gains research with height", () => {
  const e = economy(planet(["plains/city/observatory/3", "plains/city/-/3", "plains/-/-/3", "plains/-/-/3", "plains/-/-/3", "plains/-/-/3"]));
  assert.equal(e.blocks[0].yield.research, 1 + 3);
});

test("a wind turbine makes more power the higher it stands, on generators and farms alike", () => {
  const at = (h: number, d = "energy") => economy(planet(["plains/city", `plains/${d}/wind_turbine/${h}`, "plains", "plains", "plains", "plains"])).blocks[1].yield.energy ?? 0;
  const bare = (h: number, d = "energy") => economy(planet(["plains/city", `plains/${d}/-/${h}`, "plains", "plains", "plains", "plains"])).blocks[1].yield.energy ?? 0;
  assert.deepEqual([0, 1, 2, 3].map((h) => at(h) - bare(h)), [1, 2, 3, 4], "+1, +1 per height level");
  assert.deepEqual([1, 3].map((h) => at(h, "farm") - bare(h, "farm")), [2, 4]);
  // on a peak it beats a Power Plant; low down it doesn't
  const plant = (h: number) => economy(planet(["plains/city", `plains/energy/power_plant/${h}`, "plains", "plains", "plains", "plains"])).blocks[1].yield.energy ?? 0;
  assert.ok(at(3) > plant(3) && at(0) < plant(0));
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

test("sprawl: past a few of one kind, each more costs more; orbitals by family; techs get dearer as you know more", () => {
  const farms = (k: number) => planet(["plains/city", ...Array.from({ length: k }, () => "plains/farm"), "plains/-"]);
  const cost = (s: GameState) => costOf(s, { kind: "district", id: "farm", block: s.blocks.length - 1 }).surface.minerals!;
  const base = DISTRICTS.find((d) => d.id === "farm")!.cost;
  for (let k = 0; k < SPRAWL.free; k++) assert.equal(cost(farms(k)), base, `farm ${k + 1} is at base price`);
  assert.equal(cost(farms(SPRAWL.free)), Math.round(base * (1 + SPRAWL.step)));
  assert.equal(cost(farms(SPRAWL.free + 3)), Math.round(base * (1 + 4 * SPRAWL.step)));
  assert.equal(sprawl(0), 1);
  // queued ones count too
  let q = farms(SPRAWL.free - 1);
  q = { ...q, blocks: [...q.blocks, { ...q.blocks[q.blocks.length - 1] }] };
  q = order(q, { kind: "district", id: "farm", block: q.blocks.length - 2 });
  assert.equal(cost(q), Math.round(base * (1 + SPRAWL.step)));
  // orbitals: level-1 structures of one family, upgrades at the step's price
  const sol = planet(Array.from({ length: 8 }, () => "plains/city"), { alloys: 1000 });
  sol.orbit = sol.orbit.map((o, i) => (i < SPRAWL.orbitalFree ? ["solar", null, null] : o));
  const solar = ORBITALS.find((o) => o.id === "solar")!.cost.alloys!;
  assert.equal(costOf(sol, { kind: "orbital", id: "solar", block: 6, layer: 0 }).orbit.alloys, Math.round(solar * (1 + SPRAWL.orbitalStep)));
  assert.equal(costOf(sol, { kind: "orbital", id: "solar2", block: 0, layer: 0 }).orbit.alloys, ORBITALS.find((o) => o.id === "solar2")!.cost.alloys);
  // research
  const t = TECHS.find((x) => x.id === "prospecting")!;
  assert.equal(techCost([], t.id), t.cost);
  assert.equal(techCost(["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"], t.id), Math.round(t.cost * (1 + 10 * SPRAWL.tech)));
});

test("new blockers: cleared only with their research, each one pays or leaves something", () => {
  const s = planet(["plains/city", "toxic_marsh/-/-/1", "crystal_spires/-/-/3", "chasm/-/-/0", "wreck", "plains"], { minerals: 1000, research: 0, fuel: 0 });
  assert.match(check(s, { kind: "district", id: "farm", block: 1 })!, /toxic marsh/i, "a blocker takes no district");
  const jobs: [string, number, string][] = [["detox", 1, "bioremediation"], ["harvest_spires", 2, "resonance_cutting"], ["fill_chasm", 3, "deep_excavation"], ["salvage", 4, "salvage_rigs"]];
  for (const [id, block, tech] of jobs) {
    assert.match(check(s, { kind: "terrain", id, block })!, /^Needs /, `${id} needs research`);
    assert.equal(check({ ...s, techs: [tech] }, { kind: "terrain", id, block }), null, `${id} with ${tech}`);
  }
  const k = { ...s, techs: jobs.map((j) => j[2]) };
  const marsh = apply(k, { kind: "terrain", id: "detox", block: 1 });
  assert.deepEqual([marsh.blocks[1].terrain, marsh.blocks[1].height], ["fertile", 1]);
  const spires = apply(k, { kind: "terrain", id: "harvest_spires", block: 2 });
  assert.deepEqual([spires.blocks[2].terrain, spires.blocks[2].deposit, spires.stock.research], ["plains", "crystals", 150]);
  const wreck = apply(k, { kind: "terrain", id: "salvage", block: 4 });
  assert.deepEqual([wreck.blocks[4].terrain, wreck.stock.alloys, wreck.stock.research], ["plains", 100, 50]);
  // kept, they give something (spires: research; marsh: research, energy with Bioremediation); fumes hurt a city next door
  const kept = economy(s), detoxed = economy(apply(k, { kind: "terrain", id: "detox", block: 1 }));
  assert.ok(kept.net.research > economy(spires).net.research, "kept spires make research");
  assert.ok(activeSynergies(s.blocks).some((x) => x.synergy.id === "fumes"), "fumes reach the city");
  assert.ok(!activeSynergies(apply(k, { kind: "terrain", id: "detox", block: 1 }).blocks).some((x) => x.synergy.id === "fumes"));
  assert.ok(detoxed);
  // every new blocker shows up on some planet class
  for (const t of ["toxic_marsh", "crystal_spires", "chasm", "wreck"]) assert.ok(PLANET_CLASSES.some((c) => (c.weights[t] ?? 0) > 0), t);
});

test("district levels: output grows, level 3 opens a second slot and makes a hub, pops gate it, 3 is the top", () => {
  let s = planet(["plains/city", "plains/industry/foundry", "plains/industry/foundry", "mountain/mine"], { minerals: 5000, alloys: 500 });
  s = { ...s, pops: 30 };
  const ind = DISTRICTS.find((d) => d.id === "industry")!;
  assert.equal(costOf(s, { kind: "upgrade", block: 1 }).surface.minerals, Math.round(ind.cost * LEVELS.mult[2]));
  assert.match(check(s, { kind: "building", id: "recycler", block: 1 })!, /upgrade the district for more/);
  // level 2: the district's own yield (jobs too) x1.5
  const before = economy(s).blocks[1].yield, raw = rawYields(s.blocks)[1].add;
  s = apply(s, { kind: "upgrade", block: 1 });
  assert.equal(s.blocks[1].level, 2);
  assert.equal(rawYields(s.blocks)[1].add.workers, (raw.workers ?? 0) + (ind.yield.workers ?? 0) * 0.5);
  assert.ok(economy(s).blocks[1].yield.alloys! > before.alloys!, "more alloys");
  // pops gate level 3 on non-city districts
  assert.match(check({ ...s, pops: 2 }, { kind: "upgrade", block: 1 })!, /pops/);
  s = apply(s, { kind: "upgrade", block: 1 });
  assert.equal(slotsOf(s.blocks[1]), 2);
  assert.match(check(s, { kind: "building", id: "foundry", block: 1 })!, /Already has/);
  const was = economy(s).net.minerals;
  s = apply(s, { kind: "building", id: "recycler", block: 1 });
  assert.equal(s.blocks[1].building, "foundry"); assert.equal(s.blocks[1].building2, "recycler");
  assert.ok(economy(s).net.minerals > was, "the second building yields");
  assert.match(check(s, { kind: "building", id: "foundry", block: 1 })!, /All 2 building slots are taken/);
  // level 3 is a hub: a month longer to take; and the top for districts
  assert.equal(defenceOf(s.blocks[1]).fort, defenceOf(s.blocks[2]).fort + LEVELS.hubFort);
  assert.equal(rawYields(s.blocks)[1].sources[0], "Industrial district L3");
  assert.match(check({ ...s, techs: [LEVELS.tech] }, { kind: "upgrade", block: 1 })!, /top level/);
  // demolish takes the second building, then the first, then the district (and its level)
  s = apply(s, { kind: "demolish", block: 1 });
  assert.equal(s.blocks[1].building2, null); assert.equal(s.blocks[1].building, "foundry");
  s = apply(apply(s, { kind: "demolish", block: 1 }), { kind: "demolish", block: 1 });
  assert.equal(s.blocks[1].district, null); assert.equal(s.blocks[1].level, 0);
  // a new district starts at level 1
  assert.equal(apply(s, { kind: "district", id: "farm", block: 1 }).blocks[1].level, 1);
});

test("a military district gets a building slot per level (Tijmen 2026-12-13): 1, 2, 3", () => {
  let s = planet(["plains/city", "plains/military/bunker", "plains/farm", "plains"], { minerals: 5000, alloys: 500 });
  s = { ...s, pops: 30 };
  assert.equal(slotsOf(s.blocks[1]), 1);
  assert.match(check(s, { kind: "building", id: "barracks", block: 1 })!, /upgrade the district for more/);
  s = apply(s, { kind: "upgrade", block: 1 });
  assert.equal(slotsOf(s.blocks[1]), 2);
  s = apply(s, { kind: "building", id: "barracks", block: 1 });
  assert.equal(s.blocks[1].building2, "barracks");
  s = apply(s, { kind: "upgrade", block: 1 });
  assert.equal(slotsOf(s.blocks[1]), 3);
  s = apply(s, { kind: "building", id: "artillery_park", block: 1 });
  assert.deepEqual(buildingsOn(s.blocks[1]), ["bunker", "barracks", "artillery_park"]);
  assert.match(check(s, { kind: "building", id: "flak_battery", block: 1 })!, /All 3 building slots are taken/);
  assert.equal(defenceOf(s.blocks[1]).garrison, 3, "the barracks in the second slot counts");
  // demolish takes the last first
  s = apply(s, { kind: "demolish", block: 1 });
  assert.deepEqual(buildingsOn(s.blocks[1]), ["bunker", "barracks"]);
  // other districts keep 1 slot, 2 from level 3
  assert.equal(slotsOf({ ...s.blocks[1], district: "industry", level: 2 }), 1);
});

test("a hub (district level 3) takes half again from the synergies that land on it", () => {
  // a mine next to a Foundry feeds it (ore feed, +2 alloys); at level 3 the industry takes +3 (its own output is x1.5 at both)
  let s = planet(["mountain/mine", "plains/industry/foundry", "plains/-", "plains/-"], { minerals: 5000, alloys: 500 });
  s = { ...s, pops: 30 };
  const l2 = apply(s, { kind: "upgrade", block: 1 });
  assert.ok(activeSynergies(l2.blocks).some((x) => x.synergy.id === "ore_feed" && x.b === 1));
  const l3 = apply(l2, { kind: "upgrade", block: 1 });
  assert.equal(levelOf(l3.blocks[1]), 3);
  assert.equal(rawYields(l3.blocks)[1].add.alloys! - rawYields(l2.blocks)[1].add.alloys!, 2 * LEVELS.hubBoost);
});

test("a city's level 3 is a choice of specialization (Tijmen 2026-12-24): each pays, has a neighbour synergy, and level 5 doubles it", () => {
  const base = (left: string) => apply(planet([left, "plains/city", "plains/-", "plains/-"], { minerals: 5000 }), { kind: "upgrade", block: 1 });
  const s = base("plains/industry");
  assert.match(check(s, { kind: "upgrade", block: 1 })!, /pick a specialization/);
  assert.match(check(s, { kind: "upgrade", block: 1, focus: "forge" })!, /No specialization/);
  assert.match(check(s, { kind: "focus", id: "foundry", block: 1 })!, /level 3/, "not before level 3");
  assert.match(check(s, { kind: "upgrade", block: 0, focus: "foundry" })!, /No specialization/, "only cities");
  const up = (x: GameState, focus: string) => apply(x, { kind: "upgrade", block: 1, focus });
  // the same city at level 3 with none, to measure against
  const plain = (x: GameState): GameState => { const u = up(x, "science"); return { ...u, blocks: u.blocks.map((b, i) => (i === 1 ? { ...b, focus: undefined } : b)) }; };
  const forge = up(s, "foundry");
  assert.deepEqual([forge.blocks[1].level, forge.blocks[1].focus], [3, "foundry"]);
  assert.ok(economy(forge).net.alloys > economy(plain(s)).net.alloys + 2, "foundry city + factory town beat its own yield alone");
  assert.ok(economy(forge).synergies.some((x) => x.synergy.id === "factory_town"));
  // the next level is an ordinary one
  assert.equal(check({ ...forge, stock: { ...forge.stock, alloys: 500 } }, { kind: "upgrade", block: 1 }), null);
  // science next to a mine, mining next to a mine
  const m = base("mountain/mine");
  assert.equal(economy(up(m, "science")).net.research, economy(plain(m)).net.research + 5);
  assert.ok(economy(up(m, "mining")).net.minerals > economy(plain(m)).net.minerals + 3);
  assert.ok(economy(up(m, "mining")).synergies.some((x) => x.synergy.id === "pit_town"));
  // next to a farm: a Farm City grows more, a Market City sells
  const fa = base("plains/farm");
  assert.ok(economy(up(fa, "farming")).net.food > economy(plain(fa)).net.food + 3);
  let mk = up(fa, "market");
  const credits = CITY_FOCI.find((f) => f.id === "market")!.credits!;
  assert.equal(economy(mk).credits, credits + 2);
  // level 5: it counts double (the synergy does not)
  const top = { ...mk, blocks: mk.blocks.map((b, i) => (i === 1 ? { ...b, level: LEVELS.perk } : b)) };
  assert.equal(focusMult(top.blocks[1]), LEVELS.perkFocus);
  assert.equal(economy(top).credits, credits * LEVELS.perkFocus + 2);
  // changing it costs minerals; a level 3 city without one (an old save) picks free
  assert.match(check(mk, { kind: "focus", id: "market", block: 1 })!, /Already/);
  assert.deepEqual(costOf(mk, { kind: "focus", id: "science", block: 1 }).surface, { minerals: LEVELS.focusCost });
  assert.deepEqual(costOf(plain(m), { kind: "focus", id: "science", block: 1 }).surface, {});
  // demolishing the district clears it
  mk = { ...mk, blocks: mk.blocks.map((b, i) => (i === 1 ? { ...b, building: null } : b)) };
  assert.equal(apply(mk, { kind: "demolish", block: 1 }).blocks[1].focus, undefined);
});

test("a specialization unlocks its buildings across its colony; what stands outlives it, and a level 2 city's school gives the first research", () => {
  let s = planet(["mountain/mine", "plains/city", "plains/city", "plains/farm"], { minerals: 9000 });
  const lab = { kind: "building", id: "lab", block: 2 } as const;
  assert.match(check(s, lab)!, /Needs a Science City/);
  assert.match(check(s, { kind: "building", id: "refinery", block: 0 })!, /Needs a Mining City/);
  assert.equal(check(s, { kind: "building", id: "purifier", block: 3 }), null, "the basics stay open");
  const before = economy(s).net.research;
  s = apply(s, { kind: "upgrade", block: 1 });
  assert.equal(economy(s).net.research, before + CITY.school);
  s = apply(s, { kind: "upgrade", block: 1, focus: "science" });
  s = apply(s, lab); // the other, level 1 city takes it
  assert.match(check(s, { kind: "building", id: "refinery", block: 0 })!, /Needs a Mining City/);
  s = apply(s, { kind: "focus", id: "mining", block: 1 });
  assert.equal(s.blocks[2].building, "lab");
  assert.ok(economy(s).blocks[2].yield.research! >= 3, "it works on");
  assert.equal(check(s, { kind: "building", id: "refinery", block: 0 }), null);
  // an enemy holding the city shuts it
  const lost = { ...s, blocks: s.blocks.map((b, i) => (i === 1 ? { ...b, holder: "x", owned: false } : b)) };
  assert.match(check(lost, { kind: "building", id: "refinery", block: 0 })!, /Needs a Mining City/);
  // every specialization unlocks something, and only cities' specializations are asked for
  for (const f of CITY_FOCI) assert.ok(BUILDINGS.some((x) => x.spec === f.id), f.id);
  assert.ok(BUILDINGS.every((x) => !x.spec || CITY_FOCI.some((f) => f.id === x.spec)));
});

test("citadel: a fortress city holds more infantry, shoots down landings and is slower to take, more so next to a military district", () => {
  let s = planet(["plains/military", "plains/city", "plains/-", "plains/-"], { minerals: 5000 });
  s = { ...s, blocks: s.blocks.map((b, i) => (i === 1 ? { ...b, level: 3 } : b)) };
  const cap = garrisonCap(s), flak = flakShare(s), step = stepCost(s.blocks, 2, 1);
  const c = apply(s, { kind: "focus", id: "citadel", block: 1 });
  const f = CITY_FOCI.find((x) => x.id === "citadel")!;
  assert.equal(garrisonCap(c), cap + f.garrison! + 2, "focus + bastion");
  assert.ok(flakShare(c) > flak);
  assert.equal(stepCost(c.blocks, 2, 1), step + f.fort!);
});

test("the AI fills free building slots, levels up districts and specializes its grown cities", () => {
  let levelled = 0, foci = 0;
  for (const seed of [2, 4, 5]) {
    let s = newGame(seed, 24, "barren");
    for (let m = 0; m < 700; m++) s = tick(aiMonth(s));
    levelled += s.blocks.filter((b) => b.district && b.district !== "city" && levelOf(b) > 1).length;
    foci += s.blocks.filter((b) => b.focus).length;
    assert.ok(s.blocks.filter((b) => b.building).length >= 8, `seed ${seed} builds buildings`);
  }
  assert.ok(levelled >= 3, `levels ${levelled}`);
  assert.ok(foci >= 1, `foci ${foci}`);
});

test("a fresh game is playable: a simple greedy player makes alloys on most planets, small rings to big", () => {
  for (const cls of PLANET_CLASSES.filter((c) => c.body !== "belt")) { // belts are mined, not settled
   let wins = 0;
   const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
   for (const seed of seeds) {
    let s = aiLand(newGame(seed, 12 + (seed % 3) * 10, cls.id)); // small, mid and big rings
    for (let t = 0; t < 600; t++) s = tick(aiMonth(s));
    if (s.stock.alloys > 0) wins++;
   }
   // a dumb bot (no digging, no replanning) gets boxed in by cliffs on some starts; at least half must still work.
   assert.ok(wins >= seeds.length * 0.5, `${cls.id}: only ${wins}/${seeds.length} seeds made alloys`);
  }
});

test("logistics: orbitals are paid from orbit, ground builds from the surface", () => {
  const s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 0 });
  s.orbitStock = { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 };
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

test("logistics: launches move goods within capacity; up draws power, down is free", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 100 });
  s.orbitStock = { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 };
  const cap = launchCapacity(s).up;
  assert.equal(cap, LAUNCH.base);
  s = setLift(s, { resource: "alloys", amount: 50, up: true });
  const e = economy(s);
  assert.equal(e.launch.moved[0], cap, "capped by launch capacity");
  assert.equal(e.orbitNet.alloys, cap);
  const before = economy({ ...s, lifts: [], shares: { minerals: 0, food: 0, alloys: 0 } }).net; // no depot share to feed
  assert.equal(e.net.alloys, before.alloys - cap);
  assert.equal(e.power.launch, cap * LAUNCH.upEnergy);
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
  const s = planet(["plains/city/spaceport", "plains/city", "plains/-", "plains/-"], { alloys: 1000 }, ["elevator_theory"]);
  assert.equal(launchCapacity(s).up, LAUNCH.base + LAUNCH.spaceport);
  const t = apply(s, { kind: "orbital", id: "elevator", block: 1, layer: 0 });
  assert.equal(launchCapacity(t).up, LAUNCH.base + LAUNCH.spaceport + LAUNCH.elevator);
  assert.equal(launchCapacity(t).energyPerUnit, LAUNCH.elevatorEnergy);
  // cheapest capacity first: elevator, then spaceport, then shuttles
  const all = LAUNCH.elevator + LAUNCH.spaceport + LAUNCH.base;
  assert.equal(liftEnergy(launchCapacity(t).tiers, 0, all), LAUNCH.elevator * LAUNCH.elevatorEnergy + LAUNCH.spaceport * LAUNCH.spaceportEnergy + LAUNCH.base * LAUNCH.upEnergy);
  const lift = (x: typeof s) => economy(setLift({ ...x, shares: { minerals: 0, food: 0, alloys: 0 }, orbitStock: { minerals: 40, food: 0, alloys: 0, research: 0, fuel: 0 } }, { resource: "alloys", amount: 50, up: true })).launch;
  assert.ok(lift(t).energy / 50 < lift(s).energy / lift(s).usedUp / 3, "a unit up by elevator costs a fraction of the shuttle fare");
  assert.equal(lift(t).usedUp, 50);
  assert.equal(lift(s).usedUp, LAUNCH.base + LAUNCH.spaceport, "without one it is slow too");
});

test("build times: orders are paid up front, one builder works through the queue in order", () => {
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
  s = order(s, { kind: "orbital", id: "solar", block: 0, layer: 1 });
  assert.equal(s.queue[0].total, BUILD_TIME.orbital + BUILD_TIME.orbitalPerLevel);
  assert.match(check(s, { kind: "orbital", id: "solar", block: 0, layer: 1 })!, /Already building/);
  for (let k = 1; k < 8 && s.queue.length < BUILD_TIME.queueMax; k++) s = order(s, { kind: "orbital", id: "solar", block: k, layer: 0 });
  assert.match(check(s, { kind: "district", id: "farm", block: 7 })!, /queue full/);
});

test("parallel builds: a level-3 city adds a builder (Construction Drones another), each works its own order", () => {
  const spec = ["plains/city", "plains/-", "plains/-", "plains/-", "plains/-", "plains/-"];
  const small = planet(spec);
  assert.equal(builders(small), BUILDERS.base, "one builder to start");
  const big = { ...small, blocks: small.blocks.map((b, i) => (i === 0 ? { ...b, level: BUILDERS.cityLevel } : b)) };
  assert.equal(builders(big), BUILDERS.base + 1);
  assert.equal(builders({ ...big, techs: ["construction_drones"] }), BUILDERS.base + 2);
  let s = order(order(order(big, { kind: "district", id: "farm", block: 1 }), { kind: "district", id: "energy", block: 2 }), { kind: "district", id: "farm", block: 3 });
  assert.deepEqual(buildEtas(s), { done: [BUILD_TIME.district, BUILD_TIME.district, 2 * BUILD_TIME.district], next: BUILD_TIME.district });
  for (let k = 0; k < BUILD_TIME.district; k++) s = tick(s);
  assert.equal(s.blocks[1].district, "farm");
  assert.equal(s.blocks[2].district, "energy", "built side by side");
  assert.equal(s.blocks[3].district, null, "the third waits for a free builder");
  assert.equal(s.queue[0].left, BUILD_TIME.district);
});

test("buildable ground: open land lists what can go on it, blocked land says why, and it matches check", () => {
  const s = planet(["plains/city", "plains", "water", "jungle", "ore", "plains"], {}, []);
  const wild = { ...s, blocks: s.blocks.map((b, i) => (i === 5 ? { ...b, owned: false } : b)) };
  assert.equal(siteOf(wild, 0), null, "built: not a site");
  assert.equal(siteOf(wild, 5), null, "outside your borders: not a site");
  assert.deepEqual(siteOf(wild, 1)!.open, ["city", "industry", "farm", "energy", "military"]);
  assert.deepEqual(siteOf(wild, 2)!.open, [], "water before Ocean Platforms");
  assert.equal(siteOf(wild, 2)!.why, "Water: reclaim (Land Reclamation) or research Ocean Platforms first");
  assert.deepEqual(siteOf({ ...wild, techs: ["ocean_platforms"] }, 2)!.open, ["city", "industry", "farm", "energy"]);
  assert.equal(siteOf(wild, 3)!.why, "Jungle: clear jungle first", "a feature says what opens it up");
  const poor = { ...wild, stock: { ...wild.stock, minerals: 0 } }, rich = { ...wild, stock: { ...wild.stock, minerals: 1e6 } };
  for (let i = 1; i < 5; i++) for (const d of DISTRICTS) {
    const why = check(rich, { kind: "district", id: d.id, block: i });
    assert.equal(siteOf(poor, i)!.open.includes(d.id), why === null, `${d.id} on block ${i} (cost aside): ${why}`);
  }
  const queued = order(wild, { kind: "district", id: "farm", block: 1 });
  assert.equal(siteOf(queued, 1), null, "an order on it: not open any more");
});

test("build queue: orders move up and down, and one waiting for goods doesn't hold up the builder", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 0 });
  s = { ...s, orbitStock: { ...s.orbitStock, alloys: 0 }, stock: { ...s.stock, alloys: 100 } };
  s = order(s, { kind: "orbital", id: "solar", block: 0, layer: 0 });
  assert.ok(s.queue[0].waiting?.alloys, "waits for alloys from the surface");
  s = order(s, { kind: "district", id: "farm", block: 1 });
  s = { ...s, stock: { ...s.stock, alloys: 0 } }; // nothing to lift: the solar array waits
  s = tick(s);
  assert.equal(s.queue[1].left, BUILD_TIME.district - 1, "the farm is worked on meanwhile");
  const moved = moveOrder(s, 1, -1);
  assert.equal(moved.queue[0].action.kind, "district");
  assert.equal(moveOrder(s, 0, -1), s, "nothing above the top");
});

test("automatic launches: what orbit waits for goes up by itself, short of capacity is reported, spare capacity tops up a buffer", () => {
  let s = planet(["plains/city", "plains/-", "plains/-", "plains/-"], { alloys: 200, minerals: 1000 });
  s.orbitStock = { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 };
  s.lifts = [];
  // idle: the buffer fills from what the surface has beyond what it keeps, within capacity
  const idle = economy(s).launch;
  assert.ok(idle.auto.length && idle.auto.every((a) => a.why === "feeds the depot"));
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
