// Population: growth, staffing, recruitment, war losses and migration. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { DISTRICTS, FLIGHT, GROUND, POP } from "./data.ts";
import { apply, check, economy, hoverOver, newGame, popGrowth, settle, tick } from "./engine.ts";
import { buildShip, checkBuildShip, colonyOn, tickEmpire, withColony } from "./empire.ts";
import { checkRecruit, demobilise, garrisonCap, march, raise, recruit, TROOP_BY_ID } from "./ground.ts";
import { migrate, pull, push } from "./pops.ts";
import { syncRing } from "./shared.ts";
import type { Block, GameState } from "./types.ts";
import { richColony, withMilitary } from "./testkit.ts";

/** A hand-built colony: "district" or "-" per block, all plains, all owned; pops as given. */
function colony(spec: string[], pops: number | undefined, food = 500): GameState {
  const blocks: Block[] = spec.map((d) => ({ terrain: "plains", height: 1, deposit: "none", district: d === "-" ? null : d, building: null,
    level: d === "city" ? 1 : 0, border: d === "city" ? 9 : 0, growth: 0, owned: true, vision: 2 as const }));
  return { seed: 0, planetClass: "barren", phase: "colony", blocks, techs: [], tick: 0, log: [], nextEvent: 1e9,
    orbit: blocks.map(() => [null, null]), lifts: [], queue: [], pops,
    stock: { minerals: 500, food, alloys: 0, research: 0, fuel: 0 }, orbitStock: { minerals: 0, food: 0, alloys: 0, research: 0, fuel: 0 } };
}

const INFANTRY = TROOP_BY_ID.infantry.recruit;
test("pops: a new game has none, landing sets down the colonists", () => {
  const s = newGame(5, 12, "continental");
  assert.equal(s.pops, 0);
  let o = s;
  for (let i = 0; i < 12 && o.ship!.battery >= FLIGHT.satellite; i += 4) o = apply(o, { kind: "scan", block: i });
  const site = o.blocks.findIndex((_, i) => !check(hoverOver(o, i), { kind: "land", block: i }));
  assert.equal(apply(hoverOver(o, site), { kind: "land", block: site }).pops, POP.landing);
});

test("pops staff the jobs: too few pops and job blocks run at pops / jobs", () => {
  const s = colony(["city", "farm", "farm", "-"], 2); // housing 4, jobs 4
  const e = economy(s);
  assert.equal(e.housing, 4);
  assert.equal(e.workersDemand, 4);
  assert.equal(e.staffing, 0.5);
  assert.equal(economy({ ...s, pops: undefined }).staffing, 1, "untracked states count as fully housed (old tests, hand-built states)");
});

test("pops grow into free housing, eating food; full housing stops growth, and joblessness and hunger slow it", () => {
  let s = colony(["city", "farm", "farm", "-"], 2);
  const g = popGrowth(s);
  assert.ok(g.change > 0 && g.food === Math.round(g.change * POP.foodPerPop * 100) / 100);
  const food0 = s.stock.food + economy(s).net.food;
  s = tick(s);
  assert.equal(s.pops, 2 + g.change);
  assert.equal(s.stock.food, Math.round((food0 - g.food) * 100) / 100, "growth eats food from the store");
  for (let m = 0; m < 200; m++) s = tick(s);
  assert.equal(s.pops, economy(s).housing, "grows until housing is full");
  assert.equal(popGrowth(s).change, 0);
  // jobless pops (no districts to work) grow slower
  const busy = popGrowth(colony(["city", "farm", "farm", "-"], 1)).change, idle = popGrowth(colony(["city", "-", "-", "-"], 3)).change;
  const busy3 = popGrowth(colony(["city", "farm", "farm", "-"], 3)).change;
  assert.ok(idle < busy3, `jobless ${idle} < employed ${busy3}`);
  assert.ok(busy > 0);
  // no food in store: growth only as far as this month's spare food feeds new pops
  const poor = colony(["city", "-", "-", "-"], 2, 0);
  assert.ok(popGrowth(poor).change <= economy(poor).net.food / POP.foodPerPop + 0.005, "rounded to hundredths");
});

test("pops and soldiers eat food per head: a fresh colony stays just positive, a big army strains it", () => {
  const fresh = colony(["city", "-", "-", "-"], POP.landing);
  const e = economy(fresh);
  assert.equal(e.upkeep.pops, Math.round(POP.landing * POP.food * 100) / 100);
  assert.ok(e.net.food > 0, `a fresh landing feeds itself (${e.net.food})`);
  const armed = { ...fresh, units: 20, troops: { armor: 2 } };
  const a = economy(armed);
  assert.equal(a.upkeep.troops, Math.round((20 * POP.infantry + 2 * POP.specialist) * POP.food * 100) / 100);
  assert.ok(a.net.food < e.net.food && a.net.food < 0, "a big garrison eats the colony into a shortage");
  // more pops eat more: a full level-4 city needs farms
  const big = colony(["city", "-", "-", "-"], 10);
  big.blocks[0].level = 4;
  assert.ok(economy(big).net.food < 0);
});

test("pops starve when food runs out, and drift away when there are more than housing", () => {
  const hungry = colony(["city", "city", "-", "-"], 8, 0); // 8 pops eat more than the base yield, and nothing grows food
  assert.ok(economy(hungry).shortages.includes("food"));
  const g = popGrowth(hungry);
  assert.equal(g.why, "starving");
  assert.ok(tick(hungry).pops! < 8);
  const crowded = colony(["city", "farm", "-", "-"], 8);
  const c = popGrowth(crowded);
  assert.equal(c.why, "not enough housing");
  assert.ok(c.change < 0 && 8 + c.change >= economy(crowded).housing);
});

test("recruitment drafts pops: infantry and specialists cost pops, never below the reserve; a levy raises more", () => {
  let s = colony(["city", "farm", "-", "-"], 4);
  s = raise(s);
  const units = GROUND.raise; // one level-1 city
  assert.equal(s.units, units);
  assert.equal(s.pops, Math.round((4 - units * POP.infantry) * 100) / 100);
  // nobody to spare: nothing raised
  const few = raise(colony(["city", "farm", "-", "-"], POP.reserve));
  assert.equal(few.units ?? 0, 0);
  // a levy raises faster and keeps more, and standing it down sends the extra back to work
  const base = colony(["city", "farm", "-", "-"], 4);
  const lev = { ...base, levy: true };
  assert.equal(raise(lev).units, GROUND.raise * POP.levy.raise);
  assert.equal(garrisonCap(lev), garrisonCap(base) * POP.levy.cap);
  const full = { ...lev, units: garrisonCap(lev) };
  const back = demobilise(full);
  assert.equal(back.units, garrisonCap(base));
  assert.equal(back.levy, false);
  assert.ok(back.pops! > full.pops!, "the extra infantry go back to the pops");
  // specialists cost a whole pop each, once trained
  const c = colony(["city", "farm", "-", "-"], 9), rich = { minerals: 500, food: 500, alloys: 500, research: 0, fuel: 0 };
  let b: GameState = { ...c, stock: rich, units: 99, blocks: c.blocks.map((x, i) => (i === 0 ? { ...x, level: 2, focus: "citadel", building: "barracks" } : x)) };
  b = recruit(b, 0, "engineer");
  for (let m = 0; m < TROOP_BY_ID.engineer.recruit.months; m++) b = raise({ ...b, tick: m });
  assert.equal(b.stacks?.[0].troops.engineer, TROOP_BY_ID.engineer.recruit.size);
  assert.equal(b.pops, 9 - TROOP_BY_ID.engineer.recruit.size * POP.specialist);
});

test("taking a city in ground war kills some of its people; the rest join the taker", () => {
  const ring = (city: number, pops: number) => {
    const s = colony(Array.from({ length: 6 }, (_, i) => (i === city ? "city" : "-")), pops);
    return settle({ ...s, blocks: s.blocks.map((b) => ({ ...b, owned: false, border: 1 })) });
  };
  let [a, b] = syncRing([{ by: "player", state: { ...ring(0, 4), stacks: [{ id: 1, block: 0, units: 200, troops: {}, to: 3 }] } }, { by: "veyl", state: { ...ring(3, 4), units: 0 } }]);
  let took = false;
  for (let m = 0; m < 30 && !took; m++) {
    const f = march([{ by: "player", state: a }, { by: "veyl", state: b }], () => true);
    a = f.views[0].state; b = f.views[1].state;
    if (f.events.some((x) => x.took && x.city)) took = true;
    [a, b] = syncRing([{ by: "player", state: a }, { by: "veyl", state: b }]);
  }
  assert.ok(took, "the city fell");
  assert.equal(b.pops, 0, "their only city: every pop was caught in it");
  assert.equal(a.pops, 4 + 4 * (1 - POP.cityDeaths), "half died, half joined you");
});

test("migration: jobless or homeless pops move to a neighbour on the ring with homes and jobs to spare", () => {
  const left = colony(["city", "-", "-", "-", "-", "-"], 4); // 4 pops, no jobs
  const right = colony(["-", "-", "-", "city", "farm", "farm"], 1); // housing 4, jobs 4, 1 pop
  assert.ok(push(left) > 0);
  assert.ok(pull(right) > 0);
  assert.equal(pull(left), 0);
  const { states, moves } = migrate([{ by: "player", state: left }, { by: "veyl", state: right }]);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].from, "player");
  assert.ok(states[0].pops! < 4 && states[1].pops! > 1);
  assert.equal(Math.round((states[0].pops! + states[1].pops!) * 100) / 100, 5, "nobody is lost on the way");
  // nobody wants to move when everyone has a home and a job
  const calm = migrate([{ by: "player", state: colony(["city", "farm", "farm", "-"], 4) }, { by: "veyl", state: right }]);
  assert.equal(calm.moves.length, 0);
});

test("colony ships take colonists, and armies take recruits: drafted from the pops", () => {
  let { e, a } = richColony();
  const s = colonyOn(e, a)!.state;
  // too few pops: no colony ship
  const thin = withColony(e, a, { ...s, pops: POP.reserve + POP.colonists - 0.5 });
  assert.match(checkBuildShip(thin, a)!, /pops to spare/);
  assert.equal(checkBuildShip(e, a), null);
  const before = s.pops!;
  e = buildShip(e, a);
  assert.equal(colonyOn(e, a)!.state.pops, before - POP.colonists);
  // an army is recruited on a military district: paid when ordered, drafted from the pops when it is ready
  const m = withMilitary({ ...s, pops: POP.reserve + 1 });
  assert.match(checkRecruit(m.s, m.k)!, /pops to spare/);
  const rich = withMilitary({ ...s, pops: 10 });
  let t = recruit(rich.s, rich.k);
  assert.equal(t.stock.minerals, rich.s.stock.minerals - (INFANTRY.cost.minerals ?? 0), "paid at once");
  assert.equal(t.pops, 10, "nobody drafted yet");
  for (let k = 0; k < INFANTRY.months; k++) t = raise({ ...t, tick: t.tick + 1 });
  assert.ok((t.stacks ?? []).some((x) => x.block === rich.k && x.units === INFANTRY.size), "the army stands on the district");
  assert.ok((t.pops ?? 0) <= 10 - INFANTRY.size * POP.infantry + 1e-9, "its infantry were drafted from the pops");
});

test("rivals manage it too: a levy while at war, stood down in peace", () => {
  let { e } = richColony();
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 } } : r)) };
  for (let m = 0; m < 3; m++) e = tickEmpire(e);
  assert.ok(e.rivals[0].colonies.filter((c) => c.state.phase === "colony").every((c) => c.state.levy), "at war: levy");
  assert.ok(e.rivals[1].colonies.every((c) => !c.state.levy), "at peace: no levy");
  assert.ok(e.rivals.every((r) => r.colonies.every((c) => c.state.phase !== "colony" || typeof c.state.pops === "number")));
});

test("a military district comes with its base garrison, drafted from the pops, and raises infantry like a city", () => {
  const { e, a } = richColony(), c = colonyOn(e, a)!.state;
  const i = c.blocks.findIndex((b) => b.owned && b.district !== "city");
  const s = settle({ ...c, blocks: c.blocks.map((b, k) => (k === i ? { ...b, terrain: "plains", district: null, building: null, level: 0 } : b)) });
  const units = s.units ?? 0, pops = s.pops!;
  assert.equal(check(s, { kind: "district", id: "military", block: i }), null);
  const m = apply(s, { kind: "district", id: "military", block: i });
  const base = DISTRICTS.find((d) => d.id === "military")!.garrison!;
  assert.equal(m.units, units + base, "its garrison is there at once");
  assert.ok(Math.abs(m.pops! - (pops - base * POP.infantry)) < 0.01, "drafted from the pops");
  // and it recruits: with room to spare, a month raises more than the cities alone would
  const empty = { ...m, units: 0 }, cities = { ...s, units: 0 };
  assert.ok(raise(empty).units! > raise(cities).units!, "a military district recruits too");
});
