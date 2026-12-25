// Climate: sea level, temperature by height, the air (climate.ts). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, bombShare, check, economy, newGame, setPower, siteOf, tick, wound } from "./engine.ts";
import { bandAt, climateFor, keptClimate, sealOf, seaState, tempAt, worldTemp } from "./climate.ts";
import { CLIMATE } from "./data.ts";
import { generateSystem } from "./system.ts";
import type { Block, Climate, GameState } from "./types.ts";

/** "terrain/district/building@height" per block, all held and surveyed, with this climate. */
function world(spec: string[], climate: Climate | undefined, techs: string[] = []): GameState {
  const blocks: Block[] = spec.map((s) => {
    const [body, h] = s.split("@");
    const [terrain, d, b] = body.split("/");
    return { terrain, height: h === undefined ? 1 : Number(h), deposit: "none", district: d && d !== "-" ? d : null, building: b && b !== "-" ? b : null,
      level: d && d !== "-" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const };
  });
  return { seed: 3, planetClass: "continental", phase: "colony", blocks, techs, tick: 10, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [], ...(climate ? { climate } : {}),
    stock: { minerals: 5000, food: 5000, alloys: 500, research: 0, fuel: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 } };
}
const mild: Climate = { temp: 18, atmo: "normal", sea: 1 };

test("each height level is colder: a hot world's peaks are mild, a cold world's lowlands the warmest", () => {
  const hot: Climate = { temp: 60, atmo: "normal", sea: 0 };
  assert.equal(tempAt(hot, 3), 60 - 2 * CLIMATE.lapse);
  assert.equal(bandAt(hot, 1), "scorched");
  assert.equal(bandAt(hot, 3), "hot");
  assert.equal(bandAt({ temp: 45, atmo: "normal", sea: 0 }, 3), "mild");
  const cold: Climate = { temp: -12, atmo: "normal", sea: 1 };
  assert.equal(bandAt(cold, 0), "cold");
  assert.equal(bandAt(cold, 3), "frozen");
  assert.equal(bandAt(undefined, 3), "mild", "no climate: everything mild, as before");
});

test("temperature comes from the sunlight and the air; thick air is warmer, rings have no climate", () => {
  assert.ok(worldTemp("continental", "normal", 4) > worldTemp("continental", "normal", 1));
  assert.ok(worldTemp("continental", "thick", 1) > worldTemp("continental", "thin", 1));
  assert.equal(climateFor(1, "ring_habitat", 1), undefined);
  assert.equal(climateFor(1, "asteroid", 1), undefined);
  const sys = generateSystem(11);
  assert.ok(sys.planets.every((p) => typeof p.sun === "number" && p.sun > 0), "every body knows its sunlight");
});

test("the sea goes over new worlds: ocean worlds drown their lowlands, too hot boils it off, too cold freezes it", () => {
  const ocean = newGame(7, 24, "ocean", 1);
  assert.equal(ocean.climate!.sea, 2);
  assert.ok(ocean.blocks.every((b) => b.height >= 2 || b.terrain === "water" || b.terrain === "shelf" || b.terrain === "plains" || b.terrain === "fertile"));
  assert.ok(ocean.blocks.filter((b) => b.height < 2).every((b) => b.terrain === "water"), "everything under level 2 is sea");
  assert.ok(ocean.blocks.filter((b) => (b.terrain === "plains" || b.terrain === "fertile") && b.height >= 2).length >= CLIMATE.island, "an island to land on");
  const scorched = newGame(7, 24, "desert", 30);
  assert.equal(seaState(scorched.climate!), "steam");
  assert.equal(scorched.climate!.sea, 0);
  assert.ok(!scorched.blocks.some((b) => b.terrain === "water"), "no sea left: salt flats where it was");
  const frozen = newGame(7, 24, "arctic", 0.15);
  assert.equal(seaState(frozen.climate!), "ice");
  assert.ok(!frozen.blocks.some((b) => b.terrain === "water"));
  assert.ok(frozen.blocks.some((b) => b.terrain === "shelf"), "the sea is an ice shelf");
});

test("without research the climate keeps cities off scorched ground and fields off scorched or frozen ground", () => {
  const hot = world(["plains/city@1", "plains@1", "mountain@3"], { temp: 60, atmo: "normal", sea: 0 });
  assert.match(check(hot, { kind: "district", id: "city", block: 1 }) ?? "", /Needs Buried Cities: scorched ground \(60°\)/);
  assert.equal(check(hot, { kind: "district", id: "city", block: 2 }), null, "up on the peak it's only hot");
  assert.match(check(hot, { kind: "district", id: "farm", block: 1 }) ?? "", /nothing grows/);
  const cold = world(["plains/city@1", "plains@1", "plains@0"], { temp: -20, atmo: "normal", sea: 0 });
  assert.match(check(cold, { kind: "district", id: "farm", block: 1 }) ?? "", /Needs Cold Works: frozen ground/);
  assert.equal(check(cold, { kind: "district", id: "farm", block: 2 }), null, "lower down it's only cold");
  assert.equal(check(cold, { kind: "district", id: "city", block: 1 }), null, "cities can live in the cold");
});

test("Reclaim works on shallow sea only and brings the ground up to the waterline", () => {
  const sea2: Climate = { temp: 20, atmo: "normal", sea: 2 };
  const s = { ...world(["plains/city@2", "water@1", "water@0", "plains@2"], sea2, ["land_reclamation"]) };
  const shallow = { ...s, blocks: s.blocks.map((b, i) => (i === 1 ? { ...b, under: "plains" } : b)) };
  assert.match(check(shallow, { kind: "terrain", id: "reclaim", block: 2 }) ?? "", /Too deep to reclaim/);
  const done = apply(shallow, { kind: "terrain", id: "reclaim", block: 1 });
  assert.equal(done.blocks[1].height, 2);
  assert.equal(done.blocks[1].terrain, "plains", "the ground it covered comes back");
  assert.equal(done.blocks[1].under, undefined);
  // no climate (a ring, an old save): as before, fertile soil at height 1
  const ring = apply(world(["plains/city", "water@0"], undefined, ["land_reclamation"]), { kind: "terrain", id: "reclaim", block: 1 });
  assert.deepEqual([ring.blocks[1].terrain, ring.blocks[1].height], ["fertile", 1]);
});

test("digging below the sea floods the block", () => {
  const s = apply(world(["plains/city@1", "plains@1"], mild), { kind: "dig", block: 1 });
  assert.equal(s.blocks[1].terrain, "water");
  assert.equal(s.blocks[1].under, "plains");
});

test("wind goes with the air: none on an airless world, more in thick air", () => {
  const spec = ["plains/city@1", "plains/energy@2"];
  const airless = world(spec, { temp: 18, atmo: "none", sea: 1 });
  assert.match(check(airless, { kind: "building", id: "wind_turbine", block: 1 }) ?? "", /No air/);
  const power = (c: Climate | undefined) => {
    const s = apply({ ...world(spec, c), climate: undefined }, { kind: "building", id: "wind_turbine", block: 1 });
    return economy({ ...s, ...(c ? { climate: c } : {}) }).blocks[1].yield.energy ?? 0;
  };
  const normal = power(mild), thick = power({ ...mild, atmo: "thick" }), base = power(undefined);
  assert.equal(normal, base, "breathable air: as before");
  assert.ok(thick > normal, `thick air turns them faster (${thick} vs ${normal})`);
});

test("a Tidal Generator needs a shore and makes more with land on both sides", () => {
  const t = ["ocean_platforms"];
  const open = world(["plains/city", "water", "water/energy", "water"], mild, t);
  assert.match(check(open, { kind: "building", id: "tidal", block: 2 }) ?? "", /needs a shore/);
  const one = apply(world(["plains/city", "water/energy", "water"], mild, t), { kind: "building", id: "tidal", block: 1 });
  const two = apply(world(["plains/city", "water/energy", "plains"], mild, t), { kind: "building", id: "tidal", block: 1 });
  assert.equal((economy(two).blocks[1].yield.energy ?? 0) - (economy(one).blocks[1].yield.energy ?? 0), 2);
});

test("generators on scorched ground run on the heat", () => {
  const spec = ["plains/city@3", "plains/energy@1"];
  const hot = economy(world(spec, { temp: 60, atmo: "normal", sea: 0 })).blocks[1].yield.energy ?? 0;
  const ok = economy(world(spec, { temp: 20, atmo: "normal", sea: 0 })).blocks[1].yield.energy ?? 0;
  assert.equal(hot - ok, CLIMATE.thermal);
});

test("a save from before climate keeps its sea where it was and liquid", () => {
  const c = keptClimate(5, "arctic", 0.05)!;
  assert.equal(c.sea, 1);
  assert.equal(seaState(c), "sea");
  assert.equal(keptClimate(5, "ring_habitat", 1), undefined);
});

test("empty ground takes no devastation, and ground cleared of everything sheds what it had", () => {
  const s = world(["plains/city", "plains", "plains/farm"], undefined);
  assert.equal(wound(s, 1, 80).s, s, "nothing built: nothing to wreck");
  const hit = wound(s, 2, 30).s;
  assert.equal(hit.blocks[2].damage, 30);
  const cleared = apply(hit, { kind: "demolish", block: 2 });
  assert.equal(cleared.blocks[2].district, null);
  assert.equal(tick(cleared).blocks[2].damage, undefined, "the next month the ground is clean");
});

// ------------------------------------------------------------------ warming
import { climateMonth, monthsTo, nextShift, relay, sharedWarm, warmLoad } from "./climate.ts";
import { syncRing } from "./shared.ts";

test("industry, power plants and taps warm the world; thick air holds more, and it settles at load / cool", () => {
  const spec = ["plains/city@2", "plains/industry@2", "plains/energy/power_plant@2"];
  const s = { ...world(spec, mild), blocks: world(spec, mild).blocks.map((b, i) => (i === 1 ? { ...b, level: 2 } : b)) };
  const load = warmLoad(s);
  assert.equal(load, 2 * CLIMATE.load.industry + CLIMATE.load.power_plant);
  assert.ok(warmLoad({ ...s, climate: { ...mild, atmo: "thick" } }) > load);
  assert.equal(warmLoad(s, new Set([1, 2])), 0, "dark blocks put out nothing");
  let x = s;
  for (let m = 0; m < 12; m++) x = climateMonth(x);
  assert.ok(x.climate!.warm! > 0 && x.climate!.warm! < 12 * load + 1e-9);
  assert.equal(monthsTo({ ...mild, warm: 0 }, load, load / CLIMATE.cool + 1), null, "never past where it settles");
});

test("a warming sea rises a level past each mark: low land floods, districts drown, Reclaim brings them back", () => {
  const s = world(["plains/city@2", "plains/farm@1", "water@0", "plains@1"], { ...mild, warm: CLIMATE.rise[0] + 0.5 }, ["land_reclamation"]);
  const up = climateMonth(s);
  assert.equal(up.climate!.sea, 2);
  assert.equal(up.climate!.risen, 1);
  assert.deepEqual([up.blocks[1].terrain, up.blocks[1].under, up.blocks[1].drowned], ["water", "plains", true]);
  assert.equal(up.blocks[3].terrain, "water");
  assert.equal(up.blocks[3].drowned, undefined, "empty land just floods");
  assert.equal(economy(up).blocks[1].yield.food ?? 0, 0, "a drowned farm gives nothing");
  assert.ok(up.log.some((l) => /sea rose to level 2/.test(l.text)));
  assert.match(check(up, { kind: "building", id: "hydroponics", block: 1 }) ?? "", /Drowned/);
  const back = apply(up, { kind: "terrain", id: "reclaim", block: 1 });
  assert.deepEqual([back.blocks[1].terrain, back.blocks[1].height, back.blocks[1].district, back.blocks[1].drowned], ["plains", 2, "farm", undefined]);
  assert.equal(back.blocks[1].damage, CLIMATE.drownDamage, "it comes back battered");
  // with Ocean Platforms a district that can stand on water floats instead
  const floaty = climateMonth({ ...s, techs: ["ocean_platforms"] });
  assert.equal(floaty.blocks[1].drowned, undefined);
  // cooled well below the mark, the sea falls back and the land comes up again
  const cooled = relay({ ...up, climate: { ...up.climate!, warm: 0, sea: 1, risen: 0 } });
  assert.deepEqual([cooled.blocks[1].terrain, cooled.blocks[1].drowned], ["plains", undefined]);
  assert.equal(cooled.blocks[2].terrain, "water", "the old sea stays sea");
});

test("an ice shelf melts when the world warms past freezing, and seas boil off past boiling", () => {
  const ice: Climate = { temp: -16, atmo: "normal", sea: 1 };
  const s = world(["plains/city@1", "shelf/industry@0", "shelf@0"], ice);
  assert.equal(seaState(ice), "ice");
  assert.equal(nextShift(ice)!.what, "the ice shelf melts");
  const melted = relay({ ...s, climate: { ...ice, warm: 10 } });
  assert.deepEqual([melted.blocks[1].terrain, melted.blocks[1].drowned, melted.blocks[2].terrain], ["water", true, "water"]);
  const hot: Climate = { temp: 70, atmo: "normal", sea: 1 };
  const boiled = relay({ ...world(["plains/city@3", "water/farm@0", "water@0"], hot, ["ocean_platforms"]), climate: { ...hot, warm: 10 } });
  assert.deepEqual(boiled.blocks.slice(1).map((b) => b.terrain), ["salt_flat", "salt_flat"]);
  assert.equal(boiled.blocks[1].district, "farm", "aground, still standing");
});

test("a shared world warms as one: every side's load adds up, every side's sea rises", () => {
  const mine = world(["plains/city@2", "plains/industry@2", "plains@2", "plains@2"], { ...mild, warm: 1 });
  const theirs = world(["plains@2", "plains@2", "plains/city@2", "plains/industry@2"], { ...mild, warm: 1 });
  const a = climateMonth(mine), b = climateMonth(theirs);
  const warm = sharedWarm([a, b])!;
  assert.equal(warm, Math.round((1 * (1 - CLIMATE.cool) + a.warmAdd! + b.warmAdd!) * 10000) / 10000);
  const [x, y] = syncRing([{ by: "player", state: a }, { by: "veyl", state: b }]);
  assert.equal(x.climate!.warm, warm);
  assert.equal(y.climate!.warm, warm);
  assert.equal(x.warmAdd, undefined);
});

// ------------------------------------------------------------------ building on scorched and frozen land
const HOT: Climate = { temp: 60, atmo: "normal", sea: 0 }, COLD: Climate = { temp: -20, atmo: "normal", sea: 0 };
const EXTREME = ["buried_cities", "cold_works"];
const power = (s: GameState, i: number) => economy(s).blocks[i].yield.energy ?? 0;

test("Buried Cities: a city on scorched ground is dug in, lives on cooling and shrugs off half of the bombs", () => {
  const s = apply(world(["plains/city@3", "plains@1", "plains/energy@1", "plains/energy@1"], HOT, EXTREME), { kind: "district", id: "city", block: 1 });
  assert.deepEqual([sealOf(s.blocks, 1, HOT)!.kind, sealOf(s.blocks, 0, HOT)], ["buried", null]);
  assert.equal(power(s, 1), power(s, 0) - CLIMATE.seal.power);
  assert.deepEqual([bombShare(s, 1), bombShare(s, 0)], [CLIMATE.seal.bombs, 1]);
  assert.match(check(s, { kind: "district", id: "farm", block: 1 }) ?? "", /already/);
  const ship = { ...s, blocks: s.blocks.map((b, i) => (i === 1 ? { ...b, lander: true } : b)) };
  assert.equal(sealOf(ship.blocks, 1, HOT), null, "the colony ship's hull is sealed already");
});

test("Cold Works: greenhouses on frozen ground need heating, unless a generator next door warms them", () => {
  const s = world(["plains/city@0", "plains@1", "plains@1", "plains/energy@1", "plains@1"], COLD, EXTREME);
  const lone = apply(s, { kind: "district", id: "farm", block: 1 }), warm = apply(s, { kind: "district", id: "farm", block: 2 });
  assert.equal(power(lone, 1), -CLIMATE.seal.power);
  assert.equal(power(warm, 2), 0);
  assert.ok(sealOf(warm.blocks, 2, COLD)!.warm);
  // the world warms: the glass stays up but needs no heat
  assert.equal(sealOf(lone.blocks, 1, { ...COLD, warm: 30 }), null);
});

test("ice sheets and ice shelves can be mined for ore and meltwater, and a shelf farmed under glass", () => {
  const spec = ["plains/city@0", "ice@1", "shelf@0"];
  const before = world(spec, COLD);
  assert.match(siteOf(before, 1)!.why, /research Cold Works/);
  assert.match(check(before, { kind: "district", id: "mine", block: 2 }) ?? "", /Needs Cold Works/);
  const s = world(spec, COLD, EXTREME);
  for (const k of [1, 2]) {
    const y = economy({ ...apply(s, { kind: "district", id: "mine", block: k }), pops: 50 }).blocks[k].yield;
    assert.deepEqual([y.minerals, y.food], [2, 3]);
  }
  assert.equal(check(s, { kind: "district", id: "farm", block: 2 }), null);
  assert.ok(check(s, { kind: "district", id: "city", block: 1 }), "a glacier still takes nothing but a mine");
});

test("a sealed district without power takes damage, up to a point, and says so once", () => {
  let s = setPower(world(["plains/city@0", "plains/farm@1", "plains", "plains/farm@1", "plains/energy@1"], COLD, EXTREME), 1, false);
  s = setPower(s, 3, false);
  for (let k = 0; k < 20; k++) s = tick(s);
  assert.equal(s.blocks[1].damage, CLIMATE.seal.harmCap);
  assert.equal(s.blocks[3].damage, undefined, "kept warm by the generator next door");
  assert.equal(s.log.filter((l) => /freezing/.test(l.text)).length, 1);
});

test("Sun Mirrors like open scorched ground beside them; band buildings only go on their band and halve off it", () => {
  const spec = ["plains/city@3", "plains@1", "plains/energy@1", "plains@1"];
  const s = world(spec, HOT, EXTREME), m = apply(s, { kind: "building", id: "sun_mirrors", block: 2 });
  assert.equal(power(m, 2) - power(s, 2), 2 + 2 * CLIMATE.mirror);
  const full = apply(m, { kind: "district", id: "energy", block: 1 });
  assert.equal(power(m, 2) - power(full, 2), CLIMATE.mirror, "building on it takes the mirrors' ground");
  assert.match(check(world(spec, COLD, EXTREME), { kind: "building", id: "sun_mirrors", block: 2 }) ?? "", /only goes on scorched ground/);
  // the strong ones wait for their specialized city; Sun Mirrors (above) don't
  assert.equal(check(world(["plains/city@3", "plains/industry@1"], HOT, EXTREME), { kind: "building", id: "solar_furnace", block: 1 }), "Needs a Foundry City");
  const town = world(["plains/city@1", "plains", "plains/city@1", "plains"], COLD, EXTREME), build = { kind: "building", id: "cryo_lab", block: 0 } as const;
  assert.equal(check(town, build), "Needs a Science City");
  const lab = apply({ ...town, blocks: town.blocks.map((x, i) => (i === 2 ? { ...x, level: 3, focus: "science" } : x)) }, build);
  const research = (c: Climate) => economy({ ...lab, climate: c, pops: 50 }).blocks[0].yield.research;
  assert.deepEqual([research(COLD), research({ ...COLD, warm: 30 })], [5, 2.5]);
});
