// Climate: sea level, temperature by height, the air (climate.ts). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, check, economy, newGame, tick, wound } from "./engine.ts";
import { bandAt, climateFor, keptClimate, seaState, tempAt, worldTemp } from "./climate.ts";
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
  return { seed: 3, planetClass: "continental", phase: "colony", scansLeft: 0, blocks, techs, tick: 10, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [], ...(climate ? { climate } : {}),
    stock: { minerals: 5000, food: 5000, alloys: 500, research: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0 } };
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

test("the climate keeps cities off scorched ground and fields off scorched or frozen ground", () => {
  const hot = world(["plains/city@1", "plains@1", "mountain@3"], { temp: 60, atmo: "normal", sea: 0 });
  assert.match(check(hot, { kind: "district", id: "city", block: 1 }) ?? "", /Scorched ground \(60°\): too hot for a city/);
  assert.equal(check(hot, { kind: "district", id: "city", block: 2 }), null, "up on the peak it's only hot");
  assert.match(check(hot, { kind: "district", id: "farm", block: 1 }) ?? "", /nothing grows/);
  const cold = world(["plains/city@1", "plains@1", "plains@0"], { temp: -20, atmo: "normal", sea: 0 });
  assert.match(check(cold, { kind: "district", id: "farm", block: 1 }) ?? "", /Frozen ground/);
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
