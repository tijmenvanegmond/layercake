// Devastation and auto repair (damage.ts). Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { check, damageStage, economy, repairPlan, tick, wound } from "./engine.ts";
import { flip } from "./ground.ts";
import { DAMAGE } from "./data.ts";
import type { Block, GameState } from "./types.ts";

/** "terrain/district/building" per block, all held and surveyed; plenty in store. */
function planet(spec: string[], minerals = 5000): GameState {
  const blocks: Block[] = spec.map((s) => {
    const [terrain, d, b] = s.split("/");
    return { terrain, height: 1, deposit: "none", district: d && d !== "-" ? d : null, building: b && b !== "-" ? b : null,
      level: d && d !== "-" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const };
  });
  return { seed: 3, planetClass: "continental", phase: "colony", blocks, techs: [], tick: 10, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [],
    stock: { minerals, food: 5000, alloys: 500, research: 0, fuel: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 } };
}
const at = (s: GameState, i: number, b: Partial<Block>) => ({ ...s, blocks: s.blocks.map((x, k) => (k === i ? { ...x, ...b } : x)) });

test("damage tops out by knocking structures down one at a time; a level-1 district stands in ruins", () => {
  let s = at(planet(["plains/city", "plains/industry/foundry", "plains", "plains"]), 1, { level: 2 });
  let r = wound(s, 1, 40);
  assert.equal(r.fell.length, 0);
  assert.equal(r.s.blocks[1].damage, 40);
  assert.equal(damageStage(r.s.blocks[1]), "wrecked");
  r = wound(r.s, 1, 70); // 110: the foundry falls, 60 + 10 left
  assert.deepEqual(r.fell, [{ kind: "building", id: "foundry" }]);
  assert.equal(r.s.blocks[1].damage, DAMAGE.afterFall + 10);
  r = wound(r.s, 1, 30); // the level goes
  assert.equal(r.s.blocks[1].level, 1);
  r = wound(r.s, 1, 500);
  assert.equal(r.s.blocks[1].district, "industry", "level 1 never falls");
  assert.equal(r.s.blocks[1].damage, DAMAGE.ruin);
  assert.equal(damageStage(r.s.blocks[1]), "ruined");
  // wild land and land someone else holds take no damage
  s = at(s, 3, { owned: false });
  assert.equal(wound(s, 3, 50).s.blocks[3].damage, undefined);
});

test("a damaged block gives that much less, a ruin nothing, and nothing new goes up on it", () => {
  const s = planet(["plains/city", "fertile/farm", "plains", "plains"]);
  const food = (x: GameState) => economy(x).blocks[1].yield.food ?? 0;
  const whole = food(s);
  assert.ok(whole > 0);
  assert.ok(Math.abs(food(at(s, 1, { damage: 50 })) - whole / 2) < 0.01);
  assert.equal(food(at(s, 1, { damage: DAMAGE.ruin })), 0);
  assert.match(check(at(s, 1, { damage: DAMAGE.noBuild }), { kind: "upgrade", block: 1 })!, /Too damaged/);
  assert.match(check(at(s, 2, { damage: 80 }), { kind: "district", id: "industry", block: 2 })!, /Too damaged/);
  assert.equal(check(at(s, 2, { damage: DAMAGE.noBuild - 1 }), { kind: "district", id: "industry", block: 2 }), null);
});

test("auto repair waits for calm, mends faster beside a city, costs minerals, and can be switched off", () => {
  const s = at(at(planet(["plains/city", "fertile/farm", "plains", "plains/industry", "plains", "plains"]), 1, { damage: 30, hitAt: 10 }), 3, { damage: 30, hitAt: 10 });
  // just hit: nothing yet
  assert.deepEqual(repairPlan(s, 1000).points, {});
  const calm = { ...s, tick: 10 + DAMAGE.calm };
  const p = repairPlan(calm, 1000);
  assert.equal(p.points[1], DAMAGE.repair + DAMAGE.nearCity, "beside the city");
  assert.equal(p.points[3], DAMAGE.repair);
  assert.equal(p.minerals, (p.points[1] + p.points[3]) * DAMAGE.minerals);
  assert.equal(repairPlan({ ...calm, techs: [DAMAGE.drones] }, 1000).points[3], DAMAGE.repair * DAMAGE.droneMult);
  // short of minerals: only what it can pay for, the worst first
  const poor = repairPlan(calm, 2);
  assert.equal(poor.minerals, 2);
  assert.deepEqual(repairPlan({ ...calm, noRepair: true }, 1000).points, {});
  // the month's tick mends it and the economy paid
  const next = tick(calm);
  assert.equal(next.blocks[1].damage, 30 - DAMAGE.repair - DAMAGE.nearCity);
  assert.equal(economy(calm).repair.minerals, p.minerals);
  // mended all the way: the marks are gone
  let x: GameState = calm;
  for (let m = 0; m < 20; m++) x = tick(x);
  assert.equal(x.blocks[1].damage, undefined);
  assert.equal(x.blocks[1].hitAt, undefined);
});

test("a block taken by force or by a revolt carries scars", () => {
  const a = planet(["plains/city", "plains/industry", "plains/city", "plains"]);
  const b = at(at(at(planet(["plains/city", "plains/industry", "plains/city", "plains"]), 0, { holder: "r1", owned: false }), 1, { holder: "r1", owned: false }), 2, { holder: "r1", owned: false });
  const [won] = flip(b, a, "player", 1);
  assert.equal(won.blocks[1].damage, DAMAGE.taken);
  const [rose] = flip(b, a, "player", 2, 0);
  assert.equal(rose.blocks[2].damage, DAMAGE.revolt);
});
