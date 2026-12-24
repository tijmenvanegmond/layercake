// Ground war on a ring: several factions' colonies on one planet fight over it, block by block, using the rules
// borders follow. Pure. See shared.ts for how several factions share a ring.
//
// - Units: every city and military district raises GROUND.raise infantry a month per level for its colony's garrison,
//   up to GROUND.cap per city level (+ Barracks, military districts, a Military City); a new city or military district
//   (and a city's new level) musters its base garrison at once (actions.ts), drafting POP.infantry pops per unit
//   (POP.specialist per specialist), never below POP.reserve pops. A levy doubles the rate and keeps POP.levy.cap times
//   the garrison.
// - Recruiting (Tijmen 2026-12-18, 2026-12-24): a military district or Military City trains any kind of unit (TROOPS) its
//   planet has the building for (BuildingDef.unlocks); once trained they are drafted and stand on its block as a stack.
//   Transports carry them off the ring (armies.ts).
// - Mechs walk up cliffs, and with one in an attack the defender's cliff counts for nothing; artillery hits them hard.
// - Artillery shells enemy troops a block or two away every month, before anyone moves (shellsOf; GROUND.artillery).
// - The garrison defends: it fights for every block the colony holds and never attacks. Troops that land, or are
//   mustered out of the garrison, stand on the ring as stacks (Tijmen 2026-12-10: drop pods land on a tile and you move
//   them, instead of the old automatic front). A stack walks toward its order a block at a time (GROUND.walk months, +1
//   up a cliff, +1 over rough ground; engineers ignore both). Stepping onto a block an enemy holds, or where an enemy
//   stack stands, is a fight: both sides lose GROUND.attrition of the other's strength a month (the defender: its stacks
//   there, plus its garrison if the block is its own). The stronger side's push grows (armor: twice as fast); at the
//   block's stepCost (1, +1 across a cliff, + the city's level, + forts, +1 under a Shield Dome; engineers ignore
//   cliffs and forts) the block is taken (`taken`: yours even without a city in reach) and the defenders' stacks there
//   fall back. Cities taken raise units for the taker.
// - Troop ships carry infantry plus the specialists of the colony they leave from; one drop pod per unit. The
//   defender's cities and Flak Batteries shoot some down on the way in (flakLosses); commandos can't be hit.
// - A colony with no city and no strength left falls: its blocks go to the side that beat it.
import { sameWorld } from "./climate.ts";
import { BUILDINGS, CITY, CLIFF, DAMAGE, DISTRICTS, GROUND, LEVELS, POP, RECRUIT, TECHS, TROOPS } from "./data.ts";
import { buildingsOn, defenceOf, economy, FOCUS_BY_ID, focusMult, isMilitary, levelOf, logged, neighbours, ringDist, settle, structure, synergiesOf, techSum, TERRAIN_BY_ID, bombShare, wound } from "./engine.ts";
import type { Block, BuildingDef, DistrictDef, GameState, Stack, TroopId, TroopDef, Troops, UnitId } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
export const own = (b: Block) => b.owned && !b.holder;
const DISTRICT = Object.fromEntries(DISTRICTS.map((d) => [d.id, d])) as Record<string, DistrictDef>;
const BUILDING = Object.fromEntries(BUILDINGS.map((b) => [b.id, b])) as Record<string, BuildingDef>;
const SPECIALISTS: TroopId[] = ["artillery", "engineer", "commando", "armor", "mech"]; // the order they are lost in, after infantry (the guns are a soft target)
const HEAVY_FIRST = [...SPECIALISTS].reverse();
export const TROOP_BY_ID = Object.fromEntries(TROOPS.map((t) => [t.id, t])) as Record<UnitId, TroopDef>;
export const POWER = Object.fromEntries(TROOPS.map((t) => [t.id, t.power])) as Record<UnitId, number>;
const cityLevels = (s: GameState) => s.blocks.reduce((t, b) => t + (b.district === "city" && !b.holder ? b.level : 0), 0);
/** Levels of the districts that recruit: cities and military districts. */
const recruiters = (s: GameState) => s.blocks.reduce((t, b) => t + ((b.district === "city" || b.district === "military") && own(b) ? levelOf(b) : 0), 0);
/** The buildings standing on a colony's own blocks. */
const buildings = (s: GameState) => s.blocks.flatMap((b) => (own(b) ? buildingsOn(b).flatMap((x) => (BUILDING[x] ? [BUILDING[x]] : [])) : []));
/** City foci on a colony's own blocks (a Citadel), plus synergies that add garrison (a Citadel next to a military district). */
const foci = (s: GameState) => s.blocks.flatMap((b) => (own(b) && b.district === "city" && b.focus && FOCUS_BY_ID[b.focus] ? [{ f: FOCUS_BY_ID[b.focus], k: focusMult(b) }] : []));
const focusGarrison = (s: GameState) => foci(s).reduce((t, { f, k }) => t + (f.garrison ?? 0) * k, 0)
  + (s.phase === "colony" ? synergiesOf(s).reduce((t, x) => t + (x.synergy.garrison ?? 0), 0) : 0);
const focusFlak = (s: GameState) => foci(s).reduce((t, { f, k }) => t + (f.flak ?? 0) * k, 0);
/** Most infantry a colony's cities (and barracks) raise (troop ships can land more); a levy keeps more. */
/** Garrison room from districts (military districts) on blocks you hold. */
const districtGarrison = (s: GameState) => s.blocks.reduce((t, b) => t + (own(b) && b.district ? Math.round((DISTRICT[b.district]?.garrison ?? 0) * (b.district === "city" ? 1 : LEVELS.output[levelOf(b)] ?? 1)) : 0), 0);
export const garrisonCap = (s: GameState) => (cityLevels(s) * GROUND.cap + districtGarrison(s) + buildings(s).reduce((t, b) => t + (b.garrison ?? 0), 0) + focusGarrison(s)) * (s.levy ? POP.levy.cap : 1);
/** Pops a colony can draft: everything above the reserve (states without pops tracking draft freely). */
export const draftable = (s: GameState) => (s.pops === undefined ? Infinity : Math.max(0, s.pops - POP.reserve));
/** Take pops for recruits (no-op for states without pops tracking). */
export const draft = (s: GameState, pops: number): GameState => (s.pops === undefined || pops <= 0 ? s : { ...s, pops: r2(Math.max(0, s.pops - pops)) });
/** Pops a city of this level houses. */
const cityHousing = (level: number) => {
  const base = DISTRICTS.find((d) => d.id === "city")!.yield.workers ?? 0;
  return base + Math.max(0, level - 1) * (CITY.perLevel.workers ?? 0);
};
export const cities = (s: GameState) => s.blocks.filter((b) => b.district === "city" && !b.holder).length;
/** Fighting strength: infantry plus each specialist's power, less the damage on them. */
export const strength = (s: { units?: number; troops?: Troops; wear?: number }) =>
  Math.max(0, (s.units ?? 0) + SPECIALISTS.reduce((t, k) => t + (s.troops?.[k] ?? 0) * POWER[k], 0) - (s.wear ?? 0));
/** A stack of mechs alone: it walks over cliffs and rough ground (engineers get a whole army over). */
const mechsOnly = (x: { units: number; troops: Troops }) => (x.troops.mech ?? 0) > 0 && x.units < 1 && SPECIALISTS.every((k) => k === "mech" || !x.troops[k]);
/** Does this stack walk over cliffs and rough ground? */
export const climbs = (x: { units: number; troops: Troops }) => (x.troops.engineer ?? 0) > 0 || mechsOnly(x);
/** A colony that can't fight on: no city to raise units and none left, or no land left to stand on (its troops are
 *  overrun with the last block; they don't linger off the ring). */
export const beaten = (s: GameState) => s.phase === "colony" && ((cities(s) === 0 && armyStrength(s) < 1) || !s.blocks.some(own));
/** A colony's whole ground strength: the garrison plus every stack on the ring. */
export const armyStrength = (s: GameState) => strength(s) + (s.stacks ?? []).reduce((t, x) => t + strength(x), 0);

/** The share of a landing the defender's cities and Flak Batteries shoot down. */
export function flakShare(defender: GameState) {
  const batteries = buildings(defender).reduce((t, b) => t + (b.flak ?? 0), 0) + focusFlak(defender);
  return Math.min(batteries ? GROUND.flakMaxBatteries : GROUND.flakMax, GROUND.flak * cityLevels(defender) + batteries);
}

/** What a landing loses to the defender's flak (one unit is one drop pod; infantry is hit first, commandos never). */
export function flakLosses(defender: GameState, infantry: number, troops: Troops = {}, share = flakShare(defender)): { lost: number; infantry: number; troops: Troops } {
  const exposed = infantry + (troops.engineer ?? 0) + (troops.armor ?? 0) + (troops.artillery ?? 0) + (troops.mech ?? 0);
  let left = Math.min(exposed, Math.round(exposed * share));
  const lost = left, hit: Troops = {};
  const inf = Math.min(infantry, left); left -= inf;
  for (const k of ["artillery", "engineer", "armor", "mech"] as const) { const n = Math.min(troops[k] ?? 0, left); if (n) hit[k] = n; left -= n; }
  return { lost, infantry: inf, troops: hit };
}

/** A rival's rule for going down: what lands after flak (counted half again, pods hit on the way also scatter) must
 *  match GROUND.aiOdds of the defenders. Until then its troop ships gather in high orbit. */
export const strongEnough = (defender: GameState, force: { units: number; troops: Troops }, share = flakShare(defender)) =>
  strength(force) - flakLosses(defender, force.units, force.troops, share).lost * 1.5 >= armyStrength(defender) * GROUND.aiOdds;

/** How much your warships in low orbit (their summed attack) cut the share of a drop that gets shot down. */
export const coverOf = (attack: number) => Math.min(GROUND.coverMax, (attack / 10) * GROUND.cover);
/** The share of a drop shot down: the ground's flak, plus every enemy warship or platform in low orbit the pods
 *  fall past (`passing`), less the cover of your own warships in low orbit (`coverAttack`). Staging in high orbit is
 *  out of reach of all of it. */
export const dropShare = (defender: GameState, passing: number, coverAttack: number) =>
  Math.min(GROUND.dropMax, flakShare(defender) + passing * GROUND.orbitFlak) * (1 - coverOf(coverAttack));

/** Cities raise infantry, recruits train, and damaged tanks and mechs are mended (in peace too). Every recruit is drafted from the pops
 *  (POP.infantry per unit, POP.specialist per specialist), never below POP.reserve. */
export function raise(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  s = mendWear(train(s));
  const units = s.units ?? 0, cap = garrisonCap(s);
  // no recruits while the colony's food runs out within half a year: drafting its last farmers deepens the famine
  const food = economy(s).net.food;
  if (units < cap && !(food < 0 && s.stock.food + food * 6 < 0)) {
    const want = Math.min(cap - units, GROUND.raise * recruiters(s) * (s.levy ? POP.levy.raise : 1));
    const n = r2(Math.min(want, draftable(s) / POP.infantry));
    if (n > 0) s = draft({ ...s, units: r2(units + n) }, n * POP.infantry);
  }
  return s;
}

/** A month of repairs on damaged tanks and mechs, garrison and field. */
function mendWear(s: GameState): GameState {
  const less = (w: number) => (w > GROUND.mend ? r2(w - GROUND.mend) : undefined);
  if (s.wear) s = { ...s, wear: less(s.wear) };
  return s.stacks?.some((x) => x.wear) ? { ...s, stacks: s.stacks.map((x) => (x.wear ? { ...x, wear: less(x.wear) } : x)) } : s;
}

/** How many of `unit` one order on block `b` brings: infantry grow with a military district's level output and Ground Forces. */
export const recruitSize = (s: GameState, b: Block, unit: UnitId = "infantry") => {
  const n = TROOP_BY_ID[unit].recruit.size;
  return unit !== "infantry" ? n : Math.round(n * (b.district === "military" ? LEVELS.output[levelOf(b)] ?? 1 : 1)) + techSum(s.techs, "troopUnits");
};
/** Pops one order on block `b` drafts. */
export const recruitPops = (s: GameState, b: Block, unit: UnitId) => r2(recruitSize(s, b, unit) * (unit === "infantry" ? POP.infantry : POP.specialist));
/** The orders in training on block `block`, the one under way first. */
export const trainingOn = (s: GameState, block: number) => (s.training ?? []).filter((t) => t.block === block);
/** The building that unlocks `unit` (none for infantry). */
export const unlockedBy = (unit: UnitId) => BUILDINGS.find((b) => unit !== "infantry" && b.unlocks?.includes(unit));
/** What stands in the way of recruiting `unit` anywhere on this colony (its building, its tech), or null. */
export function unitLock(s: GameState, unit: UnitId): string | null {
  const by = unlockedBy(unit), tech = TROOP_BY_ID[unit].recruit.tech;
  if (tech && !s.techs.includes(tech)) return `Research ${TECHS.find((t) => t.id === tech)?.name ?? tech}`;
  return by && !buildings(s).includes(by) ? `Build a ${by.name}` : null;
}
/** Why block `block` can't recruit `unit` now, or null. */
export function checkRecruit(s: GameState, block: number, unit: UnitId = "infantry"): string | null {
  const b = s.blocks[block];
  if (s.phase !== "colony" || !b || !own(b)) return "Only on your own land";
  if (!isMilitary(b)) return "Troops are recruited at a military district or a Military City";
  const lock = unitLock(s, unit);
  if (lock) return lock;
  if (trainingOn(s, block).length >= RECRUIT.queue) return "Training queue full";
  if ((b.damage ?? 0) >= DAMAGE.noBuild) return "Too damaged: repair it first";
  const pops = recruitPops(s, b, unit);
  if (draftable(s) < pops) return `Needs ${pops} pops to spare (keeps ${POP.reserve})`;
  for (const [k, v] of Object.entries(TROOP_BY_ID[unit].recruit.cost)) if (s.stock[k as keyof typeof s.stock] < (v ?? 0)) return `Needs ${v} ${k}`;
  return null;
}
/** Where the colony trains its next order soonest: the military district or Military City with the shortest line (then
 *  the highest level), or -1 with none. */
export function recruitSite(s: GameState): number {
  const wait = (i: number) => trainingOn(s, i).reduce((t, x) => t + x.left, 0);
  return s.blocks.map((b, i) => (own(b) && isMilitary(b) && (b.damage ?? 0) < DAMAGE.noBuild ? i : -1)).filter((i) => i >= 0)
    .sort((a, b) => wait(a) - wait(b) || levelOf(s.blocks[b]) - levelOf(s.blocks[a]) || a - b)[0] ?? -1;
}
/** Order `unit` on block `block`: paid now, drafted when they are ready. */
export function recruit(s: GameState, block: number, unit: UnitId = "infantry"): GameState {
  const why = checkRecruit(s, block, unit);
  if (why) throw new Error(why);
  const stock = { ...s.stock }, { cost, months } = TROOP_BY_ID[unit].recruit;
  for (const [k, v] of Object.entries(cost)) stock[k as keyof typeof stock] = r2(stock[k as keyof typeof stock] - (v ?? 0));
  return { ...s, stock, training: [...(s.training ?? []), { block, unit, left: months }] };
}
/** Call off the `k`th order on block `block`: its goods come back in full (nobody was drafted yet). */
export function cancelRecruit(s: GameState, block: number, k: number): GameState {
  const t = trainingOn(s, block)[k];
  if (!t) return s;
  const stock = { ...s.stock }, rest = s.training!.filter((x) => x !== t);
  for (const [r, v] of Object.entries(TROOP_BY_ID[t.unit].recruit.cost)) stock[r as keyof typeof stock] = r2(stock[r as keyof typeof stock] + (v ?? 0));
  return { ...s, stock, training: rest.length ? rest : undefined };
}
/** A month of training: the first order on each block moves on; when it is ready its troops are drafted and stand on the
 *  block. One whose block is lost or no longer military is called off; one short of pops waits. */
function train(s: GameState): GameState {
  if (!s.training?.length) return s;
  const left: NonNullable<GameState["training"]> = [], busy = new Set<number>();
  for (const t of s.training) {
    const b = s.blocks[t.block];
    if (!b || !own(b) || !isMilitary(b)) continue;
    if (busy.has(t.block)) { left.push(t); continue; }
    busy.add(t.block);
    if (t.left > 1) { left.push({ ...t, left: t.left - 1 }); continue; }
    const n = recruitSize(s, b, t.unit), pops = recruitPops(s, b, t.unit);
    if (draftable(s) < pops) { left.push({ ...t, left: 0 }); continue; }
    s = addStack(draft(s, pops), t.block, t.unit === "infantry" ? n : 0, t.unit === "infantry" ? {} : { [t.unit]: n });
    s = logged(s, { tick: s.tick, text: `${n} ${TROOP_BY_ID[t.unit].name.toLowerCase()} ready on block ${t.block + 1}`, kind: "good" });
  }
  return { ...s, training: left.length ? left : undefined };
}

/** Turn the levy on (cities draft faster and keep more) or off (the extra infantry go back to work). */
export const setLevy = (s: GameState, on: boolean): GameState => (on ? { ...s, levy: true } : demobilise(s));

/** Levy off: infantry over the normal cap go home and work again (back to the pops). */
export function demobilise(s: GameState): GameState {
  const cap = garrisonCap({ ...s, levy: false }), units = s.units ?? 0;
  if (units <= cap) return { ...s, levy: false };
  return { ...s, levy: false, units: r2(cap), ...(s.pops !== undefined ? { pops: r2(s.pops + (units - cap) * POP.infantry) } : {}) };
}

/** Shield range of block k in view `v`: -1 with no dome, or while the block is dark (switched off by hand or shed in a
 *  brownout: Tijmen 2026-12-12, a dome needs its district's power). Another side's block (holder) is taken as lit: its
 *  grid is in its own view. A bare block list (tests) has no grid: every dome is up. */
export function shieldOf(v: GameState | Block[], k: number): number {
  const bs = Array.isArray(v) ? v : v.blocks, b = bs[k], r = defenceOf(b).shield;
  return r >= 0 && !b.holder && !Array.isArray(v) && economy(v).power.dark.includes(k) ? -1 : r;
}
/** Months of winning it takes to take block j from next door i (engineers ignore cliffs and forts, mechs cliffs). */
export function stepCost(v: GameState | Block[], i: number, j: number, engineers = false, mechs = false) {
  const blocks = Array.isArray(v) ? v : v.blocks, b = blocks[j], n = blocks.length;
  const fort = defenceOf(b).fort + (b.district ? DISTRICT[b.district]?.fort ?? 0 : 0);
  const shielded = blocks.some((x, k) => shieldOf(v, k) >= ringDist(n, k, j) && x.holder === b.holder);
  return 1 + (!engineers && !mechs && Math.abs(blocks[i].height - b.height) >= CLIFF ? GROUND.cliffExtra : 0) + (b.district === "city" ? b.level : 0)
    + (engineers ? 0 : fort) + (shielded ? 1 : 0);
}
/** The cheapest of `enemy`'s blocks next to one of yours (in your view), or null if you share no border. */
export function nextTarget(s: GameState, enemy: string): { block: number; cost: number } | null {
  const n = s.blocks.length;
  let best: { block: number; cost: number } | null = null;
  s.blocks.forEach((b, j) => {
    if (b.holder !== enemy) return;
    for (const i of neighbours(n, j)) {
      if (!own(s.blocks[i])) continue;
      const cost = stepCost(s, i, j, (s.troops?.engineer ?? 0) > 0);
      if (!best || cost < best.cost) best = { block: j, cost };
    }
  });
  return best;
}
export const fronts = (s: GameState, enemy: string) => nextTarget(s, enemy) !== null;

/** Block i changes hands: the winner's view takes it (by force), the loser's view marks it as the winner's.
 *  A city's people come with it; `deaths` of them die (a revolt: none). The block takes damage either way. */
export function flip(winner: GameState, loser: GameState, wBy: string, i: number, deaths = POP.cityDeaths): [GameState, GameState] {
  const src = loser.blocks[i];
  const w = winner.blocks.map((b, k) => (k === i ? { ...b, ...structure(src), holder: undefined, taken: true, takenAt: winner.tick } : b));
  const l = loser.blocks.map((b, k) => (k === i ? { ...b, holder: wBy, owned: false, taken: undefined, takenAt: undefined, border: 0, growth: 0 } : b));
  // a city taken: the people it housed (its share of the loser's pops) are caught in it; some die or flee, the rest join
  // the taker. Its share of the loser's food store comes with it (Tijmen 2026-12-18: a taken city starved, then emptied)
  if (src.district === "city") {
    const housed = loser.blocks.reduce((t, b) => t + (b.district === "city" && !b.holder ? cityHousing(b.level) : 0), 0);
    const share = housed > 0 ? cityHousing(src.level) / housed : 0;
    const food = r2(Math.max(0, loser.stock.food) * share);
    if (food > 0) { loser = { ...loser, stock: { ...loser.stock, food: r2(loser.stock.food - food) } }; winner = { ...winner, stock: { ...winner.stock, food: r2(winner.stock.food + food) } }; }
    if (loser.pops !== undefined) {
      const caught = r2(loser.pops * share), joined = r2(caught * (1 - deaths));
      loser = { ...loser, pops: r2(loser.pops - caught) };
      if (winner.pops !== undefined) winner = { ...winner, pops: r2(winner.pops + joined) };
    }
  }
  // fighting over it (or a city rising) leaves scars on the block (damage.ts)
  const won = wound({ ...winner, blocks: w }, i, deaths > 0 ? DAMAGE.taken : DAMAGE.revolt).s;
  return [settle(won), settle({ ...loser, blocks: l })];
}

/** Lose this much strength: infantry first, then guns, engineers, commandos, tanks and mechs, whole units each; what
 *  is left over stays as damage on the heaviest (wear). */
export function takeLosses<T extends { units?: number; troops?: Troops; wear?: number }>(s: T, power: number): T {
  const inf = Math.min(s.units ?? 0, power);
  let left = power - inf;
  const troops = { ...s.troops }, heavy = HEAVY_FIRST.find((k) => (troops[k] ?? 0) > 0);
  for (const k of SPECIALISTS) {
    if (k === heavy) left += s.wear ?? 0;
    const n = Math.min(troops[k] ?? 0, Math.floor((left + 1e-6) / POWER[k]));
    if (n > 0) { troops[k] = (troops[k] ?? 0) - n; left -= n * POWER[k]; }
  }
  const wear = r2(left);
  return { ...s, units: r2(Math.max(0, (s.units ?? 0) - inf)), troops, wear: wear > 0 && heavy && troops[heavy]! > 0 ? wear : undefined };
}

/** Where troops land on a ring: the enemy block farthest from the enemy's cities (not a city, not water, not under a
 *  Shield Dome), or -1 if there is nowhere. */
export function landingSite(enemyView: GameState, breach = false): number {
  const n = enemyView.blocks.length, bs = enemyView.blocks;
  const cs = bs.map((b, i) => (b.district === "city" && own(b) ? i : -1)).filter((i) => i >= 0);
  const far = (i: number) => Math.min(...cs.map((c) => ringDist(n, i, c)), n);
  return [...dropSites(enemyView, breach)].sort((a, b) => far(b) - far(a) || a - b)[0] ?? -1;
}
/** Enemy blocks troops can drop onto: theirs, not a city, not open water (an ocean platform takes pods), not under a
 *  Shield Dome (unless `breach`: warships in low orbit hold the domes down). */
export function dropSites(enemyView: GameState, breach = false): number[] {
  const bs = enemyView.blocks, shielded = breach ? () => false : shieldedBy(enemyView);
  // open water takes no pods, but an ocean platform (a district on water) does: else a city ringed by sea can't be reached
  const guarded = new Set((enemyView.stacks ?? []).map((x) => x.block)); // pods don't come down on top of a stack
  return bs.map((_, i) => i).filter((i) => own(bs[i]) && bs[i].district !== "city" && (bs[i].terrain !== "water" || !!bs[i].district) && !shielded(i) && !guarded.has(i));
}
const shieldedBy = (view: GameState) => {
  const n = view.blocks.length, bs = view.blocks;
  return (i: number) => bs.some((x, k) => own(x) && shieldOf(view, k) >= ringDist(n, k, i));
};
/** Free land troops can also drop onto (Tijmen 2026-12-10): nobody's block, not water, not a feature that takes no
 *  landing, not under the defender's Shield Dome. A force there sits out of the fighting until the fronts meet. */
export function freeSites(enemyView: GameState, breach = false): number[] {
  const bs = enemyView.blocks, shielded = breach ? () => false : shieldedBy(enemyView);
  const guarded = new Set((enemyView.stacks ?? []).map((x) => x.block));
  return bs.map((_, i) => i).filter((i) => !bs[i].owned && !bs[i].holder && bs[i].terrain !== "water" && !TERRAIN_BY_ID[bs[i].terrain]?.blocker && !shielded(i) && !guarded.has(i));
}

/** A beachhead: a new colony view of the ring for the invader, holding only the landing block, its troops standing
 *  on it as one stack (no garrison: nothing raises one until it takes a city). */
export function beachhead(fresh0: GameState, enemyView: GameState, enemyBy: string, block: number, units: number, techs: string[], troops: Troops = {}): GameState {
  const fresh = sameWorld(fresh0, enemyView);
  const blocks = fresh.blocks.map((b, i) => {
    const e = enemyView.blocks[i];
    const seen = { ...b, terrain: e.terrain, height: e.height, vision: Math.max(b.vision, 1) as Block["vision"] };
    if (i === block) return { ...seen, ...structure(e), taken: true, takenAt: fresh.tick };
    return own(e) ? { ...seen, ...structure(e), holder: enemyBy, owned: false } : seen;
  });
  const zero = { minerals: 0, food: 0, alloys: 0, research: 0 };
  const { ship: _none, ...ground } = fresh;
  return settle({ ...ground, phase: "colony", blocks, units: 0, troops: {}, stacks: [{ id: 1, block, units, troops }], beachhead: true, techs, stock: { ...zero }, orbitStock: { ...zero } });
}

// ------------------------------------------------------------------ ground stacks
const addT = (a: Troops, b: Troops): Troops => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b) as [TroopId, number][]) if (v) o[k] = (o[k] ?? 0) + v;
  return o;
};
const addWear = (a: { wear?: number }, b: { wear?: number }) => r2((a.wear ?? 0) + (b.wear ?? 0)) || undefined;
/** Whole soldiers in a stack: infantry rounded down, plus specialists. */
const whole = (x: { units: number; troops: Troops }) => Math.floor(x.units + 1e-9) + Object.values(x.troops).reduce((t: number, v) => t + (v ?? 0), 0);
const nextId = (s: GameState) => (s.stacks ?? []).reduce((m, x) => Math.max(m, x.id), 0) + 1;
/** Drop empty stacks and merge a side's stacks standing on one block with the same order. */
function tidy(s: GameState): GameState {
  const out: Stack[] = [];
  for (const x of s.stacks ?? []) {
    if (whole(x) < 1) continue; // less than one whole soldier left: the stack is gone (no "0" chips lingering)
    const same = !x.apart && out.find((y) => !y.apart && y.block === x.block && y.to === x.to);
    if (same) Object.assign(same, { units: r2(same.units + x.units), troops: addT(same.troops, x.troops), push: Math.max(same.push ?? 0, x.push ?? 0) || undefined, wear: addWear(same, x) });
    else out.push({ ...x });
  }
  return { ...s, stacks: out.length ? out : undefined };
}
export const stacksOf = (s: GameState) => s.stacks ?? [];
export const stackAt = (s: GameState, block: number) => stacksOf(s).filter((x) => x.block === block);
/** Troops come down (or out of the garrison) onto a block: they join a stack standing there with no orders, or form one. */
export function addStack(s: GameState, block: number, units: number, troops: Troops = {}): GameState {
  const idle = stacksOf(s).find((x) => x.block === block && x.to === undefined);
  const stacks = idle ? stacksOf(s).map((x) => (x === idle ? { ...x, units: r2(x.units + units), troops: addT(x.troops, troops) } : x))
    : [...stacksOf(s), { id: nextId(s), block, units: r2(units), troops: { ...troops } }];
  return { ...s, stacks };
}
/** Which way round the ring from block i to j is shorter (1: up the block numbers, -1: down). */
export const dirOf = (n: number, i: number, j: number): 1 | -1 => ((j - i + n) % n <= n / 2 ? 1 : -1);
/** Can troops form up or come down on block i (not open water, unless a district is built on it)? */
export const passable = (b: Block) => b.terrain !== "water" || !!b.district;
/** Months to walk from block i onto j next door (open sea is slow going for everyone); `engineers`: the stack climbs. */
export function walkCost(blocks: Block[], i: number, j: number, engineers = false) {
  const b = blocks[j];
  return GROUND.walk + (passable(b) ? 0 : GROUND.water)
    + (engineers ? 0 : (Math.abs(blocks[i].height - b.height) >= CLIFF ? GROUND.cliffExtra : 0) + (TERRAIN_BY_ID[b.terrain]?.blocker && !b.district ? GROUND.rough : 0));
}
/** The blocks a stack walks from `from` to `to`: whichever way round is quicker (ties: the shorter, then clockwise). */
export function routeOf(blocks: Block[], from: number, to: number): number[] | null {
  const n = blocks.length;
  if (from === to) return [];
  const go = (dir: 1 | -1) => { const out: number[] = []; for (let i = from; i !== to;) { i = (i + dir + n) % n; out.push(i); } return out; };
  const cost = (p: number[]) => p.reduce((t, j, k) => t + walkCost(blocks, k ? p[k - 1] : from, j), 0);
  const a = go(1), b = go(-1), ca = cost(a), cb = cost(b);
  return cb < ca || (cb === ca && b.length < a.length) ? b : a;
}
/** Why `s` can't send stack `id` to `to` (null: it can). */
export function checkMove(s: GameState, id: number, to: number): string | null {
  const x = stacksOf(s).find((y) => y.id === id);
  if (!x) return "No such troops";
  if (to < 0 || to >= s.blocks.length) return "Off the ring";
  return null;
}
/** Send stack `id` toward `to` (its own block: stop where it stands). */
export function orderMove(s: GameState, id: number, to: number): GameState {
  const x = stacksOf(s).find((y) => y.id === id);
  if (!x) return s;
  if (to === x.block) return tidy({ ...s, stacks: stacksOf(s).map((y) => (y.id === id ? { ...y, to: undefined, push: undefined, embark: undefined } : y)) });
  const why = checkMove(s, id, to);
  if (why) throw new Error(why);
  return { ...s, stacks: stacksOf(s).map((y) => (y.id === id ? { ...y, to, push: y.to === to ? y.push : undefined, embark: undefined } : y)) };
}
/** Where a muster from the garrison forms: your city nearest an enemy (or any of your blocks). */
export function musterSite(s: GameState): number {
  const n = s.blocks.length, foes = s.blocks.map((b, i) => (b.holder ? i : -1)).filter((i) => i >= 0);
  const mine = s.blocks.map((b, i) => (own(b) && passable(b) ? i : -1)).filter((i) => i >= 0);
  const near = (i: number) => (foes.length ? Math.min(...foes.map((j) => ringDist(n, i, j))) : 0);
  const city = mine.filter((i) => s.blocks[i].district === "city");
  return [...(city.length ? city : mine)].sort((a, b) => near(a) - near(b) || a - b)[0] ?? -1;
}
export function checkMuster(s: GameState, units: number, block = musterSite(s)): string | null {
  if (s.phase !== "colony") return "No colony here";
  if (block < 0 || !own(s.blocks[block]) || !passable(s.blocks[block])) return "Troops form up on your own land";
  if (units <= 0 || Math.floor(s.units ?? 0) < units) return "Not enough infantry in the garrison";
  return null;
}
/** Take `units` infantry (and the garrison's specialists, if `specialists`) out of the garrison as a stack on `block`. */
export function muster(s: GameState, units: number, specialists = true, block = musterSite(s)): GameState {
  const why = checkMuster(s, units, block);
  if (why) throw new Error(why);
  const troops = specialists ? { ...(s.troops ?? {}) } : {};
  const out = addStack({ ...s, units: r2((s.units ?? 0) - units), troops: specialists ? {} : s.troops, wear: specialists ? undefined : s.wear }, block, units, troops);
  return specialists && s.wear ? { ...out, stacks: out.stacks!.map((x, k) => (x.block === block && x.to === undefined && out.stacks!.findIndex((y) => y.block === block && y.to === undefined) === k ? { ...x, wear: addWear(x, s) } : x)) } : out;
}
/** What splitting stack x by `how` takes away: half of everything ("half", whole units), or its guns with a quarter of
 *  its infantry as their escort ("guns"), or its mechs alone, free to climb ("mechs"). Null if that leaves either side empty. */
export type SplitHow = "half" | "guns" | "mechs";
export function splitPart(x: Stack, how: SplitHow): { units: number; troops: Troops } | null {
  const troops: Troops = {};
  let units: number;
  if (how === "guns") {
    if (!(x.troops.artillery ?? 0)) return null;
    troops.artillery = x.troops.artillery;
    units = Math.floor(x.units / 4);
  } else if (how === "mechs") {
    if (!(x.troops.mech ?? 0)) return null;
    troops.mech = x.troops.mech;
    units = 0;
  } else {
    units = Math.floor(x.units / 2);
    for (const [k, v] of Object.entries(x.troops) as [TroopId, number][]) if (Math.floor(v / 2)) troops[k] = Math.floor(v / 2);
  }
  const part = { units, troops }, rest = { units: r2(x.units - units), troops: Object.fromEntries(Object.entries(x.troops).map(([k, v]) => [k, (v ?? 0) - (troops[k as TroopId] ?? 0)])) as Troops };
  return whole(part) >= 1 && whole(rest) >= 1 ? part : null;
}
/** Split stack `id` in two on its block (Tijmen 2026-12-13, "allowing splitting forces"): the part goes off as a new
 *  stack, standing still; both stay apart (no merging back) until mergeStacks. */
export function splitStack(s: GameState, id: number, how: SplitHow): GameState {
  const x = stacksOf(s).find((y) => y.id === id), part = x && splitPart(x, how);
  if (!x || !part) return s;
  const rest = { ...x, units: r2(x.units - part.units), troops: Object.fromEntries(Object.entries(x.troops).map(([k, v]) => [k, (v ?? 0) - (part.troops[k as TroopId] ?? 0)]).filter(([, v]) => v)) as Troops, apart: true };
  // the damage goes with the heaviest: the mechs (or the tanks, with no mechs)
  const heavy = HEAVY_FIRST.find((k) => (x.troops[k] ?? 0) > 0), goes = !!x.wear && !!heavy && !(rest.troops[heavy] ?? 0);
  return { ...s, stacks: [...stacksOf(s).map((y) => (y.id === id ? { ...rest, wear: goes ? undefined : x.wear } : y)), { id: nextId(s), block: x.block, units: part.units, troops: part.troops, apart: true, ...(goes ? { wear: x.wear } : {}) }] };
}
/** Your stacks standing on `block` become one again (the first one's order holds). */
export function mergeStacks(s: GameState, block: number): GameState {
  const here = stackAt(s, block);
  if (here.length < 2) return s;
  const one: Stack = { ...here[0], units: r2(here.reduce((t, y) => t + y.units, 0)), troops: here.slice(1).reduce((t, y) => addT(t, y.troops), here[0].troops), apart: undefined, wear: here.reduce((t, y) => t + (y.wear ?? 0), 0) || undefined };
  return { ...s, stacks: [...stacksOf(s).filter((y) => y.block !== block), one] };
}

/** A stack on your own land goes back into the garrison. */
export function standDown(s: GameState, id: number): GameState {
  const x = stacksOf(s).find((y) => y.id === id);
  if (!x || !own(s.blocks[x.block])) return s;
  const rest = stacksOf(s).filter((y) => y.id !== id);
  return { ...s, units: r2((s.units ?? 0) + x.units), troops: addT(s.troops ?? {}, x.troops), wear: addWear(s, x), stacks: rest.length ? rest : undefined };
}
/** Hit a colony's troops for `power`: the garrison first, then its stacks (bombardment). */
export function hitArmy(s: GameState, power: number): GameState {
  const before = strength(s);
  s = takeLosses(s, power);
  let left = power - (before - strength(s));
  const stacks = stacksOf(s).map((x) => {
    if (left <= 0.001) return x;
    const b = strength(x), y = takeLosses(x, left);
    left -= b - strength(y);
    return y;
  });
  return tidy({ ...s, stacks });
}

/** Terrain in a fight for block `to`, attacked from block `from` next door: multipliers on each side's strength, and
 *  what makes them (for the tooltip). `home`: the defender holds the block (its forts, dome and city count). */
export function fightMods(v: GameState | Block[], from: number, to: number, home: boolean, engineers = false, mechs = false): { atk: number; def: number; why: { what: string; side: "atk" | "def"; pct: number }[] } {
  const blocks = Array.isArray(v) ? v : v.blocks, T = GROUND.terrain, a = blocks[from], b = blocks[to], n = blocks.length, why: { what: string; side: "atk" | "def"; pct: number }[] = [];
  if (home) {
    const fort = defenceOf(b).fort + (b.district ? DISTRICT[b.district]?.fort ?? 0 : 0);
    if (fort) why.push({ what: engineers ? "Fortified (engineers breach half)" : "Fortified", side: "def", pct: fort * T.fort * (engineers ? 0.5 : 1) });
    if (blocks.some((x, k) => shieldOf(v, k) >= ringDist(n, k, to) && x.holder === b.holder && x.owned === b.owned)) why.push({ what: "Under a Shield Dome", side: "def", pct: T.dome });
    if (b.district === "city" && b.level) why.push({ what: "Street fighting", side: "def", pct: b.level * T.city });
  }
  const d = b.height - a.height;
  if (d) why.push({ what: d > 0 ? "Holding the high ground" : "Attacking downhill", side: d > 0 ? "def" : "atk", pct: Math.min(T.heightMax, Math.abs(d) * T.height) });
  if (d >= CLIFF && !engineers && !mechs) why.push({ what: "Up a cliff", side: "def", pct: T.cliff });
  if (!passable(a)) why.push({ what: "Attacking from the sea", side: "atk", pct: T.water - 1 });
  const mul = (side: "atk" | "def") => why.filter((w) => w.side === side).reduce((m, w) => m * (1 + w.pct), 1);
  return { atk: mul("atk"), def: mul("def"), why };
}

/** One faction's view of a planet, as the empire hands them to march(). */
export interface GroundView { by: string; state: GameState }
/** A fight or a capture this month, for the news and the effects (blocks are ring indices). */
export interface GroundEvent { by: string; foe: string; from: number; block: number; took?: boolean; city?: boolean; lost?: number }
/** Who holds block k, seen from `v`: v.by for its own, the holder for others', null for free land. */
const holderIn = (v: GroundView, k: number) => (own(v.state.blocks[k]) ? v.by : v.state.blocks[k].holder ?? null);
/** Share losses among stacks in proportion to their strength. */
function spread(stacks: Stack[], power: number): Stack[] {
  const total = stacks.reduce((t, x) => t + strength(x), 0);
  return total <= 0 ? stacks : stacks.map((x) => takeLosses(x, (power * strength(x)) / total));
}

/** A month of ground war on one planet: every stack with an order takes its step. Walking onto free or friendly land
 *  takes walkCost months; stepping where an enemy at war holds the block or stands is a fight (see the top of the
 *  file). Land of a side you are at peace with stops the stack. Pure: returns the views after and what happened. */
export function march(views: GroundView[], atWar: (a: string, b: string) => boolean): { views: GroundView[]; events: GroundEvent[] } {
  const vs = views.map((v) => ({ ...v }));
  const events: GroundEvent[] = [];
  const set = (by: string, st: GameState) => { const v = vs.find((x) => x.by === by)!; v.state = st; };
  const get = (by: string) => vs.find((x) => x.by === by)!;
  for (const X of views.map((v) => v.by)) {
    // this side's stacks under way, grouped by the block they step onto next (those meeting there fight as one)
    const groups = new Map<number, number[]>();
    for (const x of stacksOf(get(X).state)) {
      if (x.to === undefined || x.to === x.block) continue;
      const path = routeOf(get(X).state.blocks, x.block, x.to);
      if (!path || !path.length) { set(X, { ...get(X).state, stacks: stacksOf(get(X).state).map((y) => (y.id === x.id ? { ...y, to: undefined, push: undefined } : y)) }); continue; }
      groups.set(path[0], [...(groups.get(path[0]) ?? []), x.id]);
    }
    for (const [k, ids] of groups) {
      let sx = get(X).state;
      const movers = stacksOf(sx).filter((y) => ids.includes(y.id));
      if (!movers.length) continue;
      const h = holderIn(get(X), k);
      const update = (st: GameState, fn: (y: Stack) => Stack) => ({ ...st, stacks: stacksOf(st).map((y) => (ids.includes(y.id) ? fn(y) : y)) });
      if (h && h !== X && !atWar(X, h)) { set(X, update(sx, (y) => ({ ...y, to: undefined, push: undefined }))); continue; }
      const foe = vs.find((v) => v.by !== X && atWar(X, v.by) && (h === v.by || stackAt(v.state, k).length > 0));
      const eng = movers.some((y) => (y.troops.engineer ?? 0) > 0), mech = movers.some((y) => (y.troops.mech ?? 0) > 0), from = movers[0].block;
      if (!foe) {
        // walking: each stack on its own clock
        set(X, update(sx, (y) => {
          const p = (y.push ?? 0) + 1;
          if (p < walkCost(sx.blocks, y.block, k, climbs(y))) return { ...y, push: p };
          return { ...y, block: k, face: dirOf(sx.blocks.length, y.block, k), push: undefined, to: y.to === k ? undefined : y.to };
        }));
        continue;
      }
      // a fight for block k: X's movers against Y's stacks there and, on Y's own block, Y's garrison
      const Y = foe.by;
      let sy = foe.state;
      const guard = stackAt(sy, k), home = h === Y;
      const A = movers.reduce((t, y) => t + strength(y), 0);
      const D = guard.reduce((t, y) => t + strength(y), 0) + (home ? strength(sy) : 0);
      // terrain: each side hits (and holds) as hard as its strength times its multiplier
      const m = fightMods(sx, from, k, home, eng, mech);
      const hitA = spread(movers, D * m.def * GROUND.attrition);
      let left = A * m.atk * GROUND.attrition;
      const gp = guard.reduce((t, y) => t + strength(y), 0);
      const hitG = spread(guard, Math.min(left, gp)); left -= Math.min(left, gp);
      if (home && left > 0) sy = takeLosses(sy, left);
      const after = (l: Stack[], id: number) => l.find((y) => y.id === id)!;
      sx = update(sx, (y) => after(hitA, y.id));
      sy = { ...sy, stacks: stacksOf(sy).map((y) => (y.block === k ? after(hitG, y.id) : y)) };
      const a2 = hitA.reduce((t, y) => t + strength(y), 0), d2 = hitG.reduce((t, y) => t + strength(y), 0) + (home ? strength(sy) : 0);
      const ev: GroundEvent = { by: X, foe: Y, from, block: k, lost: r2(A - a2 + D - d2) };
      if (a2 * m.atk > d2 * m.def && a2 >= 1) {
        const p = Math.max(...movers.map((y) => y.push ?? 0)) + (movers.some((y) => (y.troops.armor ?? 0) > 0) ? 2 : 1);
        const cost = home ? stepCost(sx, from, k, eng, mech) : walkCost(sx.blocks, from, k, eng || mech);
        if (p >= cost) {
          // taken: Y's stacks there fall back onto Y's land next door, or are lost
          const n = sx.blocks.length, back = neighbours(n, k).find((j) => holderIn({ by: Y, state: sy }, j) === Y && j !== k);
          sy = { ...sy, stacks: stacksOf(sy).flatMap((y) => (y.block !== k ? [y] : back === undefined ? [] : [{ ...y, block: back, to: undefined, push: undefined }])) };
          if (home) {
            ev.city = sy.blocks[k].district === "city";
            [sx, sy] = flip(sx, sy, X, k);
          }
          sx = update(sx, (y) => ({ ...y, block: k, face: dirOf(sx.blocks.length, y.block, k), push: undefined, to: y.to === k ? undefined : y.to }));
          ev.took = true;
        } else sx = update(sx, (y) => ({ ...y, push: p }));
      } else sx = update(sx, (y) => ({ ...y, push: undefined }));
      set(X, tidy(sx)); set(Y, tidy(sy));
      events.push(ev);
    }
  }
  return { views: vs.map((v) => ({ ...v, state: tidy(v.state) })), events };
}

// ------------------------------------------------------------------ artillery
/** A gun crew's fire this month: `by`'s guns standing on `from` (a stack, or the garrison on its own land) hit `foe`'s
 *  stack `stack` on `block`, or, with no stack given, `foe`'s garrison holding `block`. */
export interface Shell { by: string; foe: string; from: number; block: number; guns: number; power: number; stack?: number }
/** Blocks a side's artillery reaches (Ground Forces: one more). */
export const artilleryRange = (s: GameState) => GROUND.artillery.range + (s.techs?.includes(GROUND.artillery.rangeTech) ? 1 : 0);
/** How hard a shell from block i lands on block j: half as hard up a cliff, harder from above. */
export function shellMod(blocks: Block[], i: number, j: number) {
  const d = blocks[j].height - blocks[i].height, A = GROUND.artillery;
  return d >= CLIFF ? A.cliff : d < 0 ? 1 + A.high : 1;
}
/** Shells find tall targets: how much harder they hit these troops, by the mechs' share of their strength. */
export const mechTarget = (x: { units?: number; troops?: Troops }) => 1 + (GROUND.artillery.mech - 1) * ((x.troops?.mech ?? 0) * POWER.mech) / Math.max(1, strength({ units: x.units, troops: x.troops }));
/** Every side's artillery fire on one planet this month (worked out together, before any of it lands): each stack's
 *  guns hit the strongest enemy stack in reach, else the garrison of the nearest enemy block in reach; the garrison's
 *  guns hit the strongest enemy stack in reach of its own land. Pure: the rules and the planet view both use it. */
export function shellsOf(views: GroundView[], atWar: (a: string, b: string) => boolean): Shell[] {
  const out: Shell[] = [];
  for (const v of views) {
    const s = v.state, garrisonGuns = s.troops?.artillery ?? 0;
    if (s.phase !== "colony") continue;
    const shooters = stacksOf(s).filter((x) => (x.troops.artillery ?? 0) > 0);
    if (!shooters.length && !garrisonGuns) continue;
    const foes = views.filter((f) => f.by !== v.by && f.state.phase === "colony" && atWar(v.by, f.by));
    if (!foes.length) continue;
    const n = s.blocks.length, range = artilleryRange(s);
    const domed = new Map(foes.map((f) => [f.by, shieldedBy(f.state)]));
    // the strongest enemy stack within range of any of `froms` (and the nearest of those blocks to fire from)
    const stackIn = (froms: number[], min: number) => {
      let best: { f: GroundView; y: Stack; from: number } | null = null;
      for (const f of foes) for (const y of stacksOf(f.state)) {
        if (domed.get(f.by)!(y.block)) continue;
        const from = [...froms].sort((a, b) => ringDist(n, a, y.block) - ringDist(n, b, y.block) || a - b)[0], d = ringDist(n, from, y.block);
        if (d < min || d > range) continue;
        if (!best || strength(y) > strength(best.y)) best = { f, y, from };
      }
      return best;
    };
    const fire = (from: number, block: number, foe: string, guns: number, at: { units?: number; troops?: Troops }, stack?: number) =>
      out.push({ by: v.by, foe, from, block, guns, power: r2(guns * GROUND.artillery.shell * shellMod(s.blocks, from, block) * mechTarget(at)), ...(stack !== undefined ? { stack } : {}) });
    for (const x of shooters) {
      const guns = x.troops.artillery!, hit = stackIn([x.block], 1);
      if (hit) { fire(x.block, hit.y.block, hit.f.by, guns, hit.y, hit.y.id); continue; }
      // no troops in reach: the nearest enemy block in reach whose garrison still stands
      const near = s.blocks.map((_, k) => k).filter((k) => { const d = ringDist(n, x.block, k); return d >= 1 && d <= range; })
        .sort((a, b) => ringDist(n, x.block, a) - ringDist(n, x.block, b) || a - b);
      for (const k of near) {
        const f = foes.find((g) => holderIn(v, k) === g.by);
        if (f && strength(f.state) >= 1 && !domed.get(f.by)!(k)) { fire(x.block, k, f.by, guns, f.state); break; }
      }
    }
    if (garrisonGuns) {
      const mine = s.blocks.map((b, k) => (own(b) ? k : -1)).filter((k) => k >= 0);
      const hit = mine.length ? stackIn(mine, 0) : null;
      if (hit) fire(hit.from, hit.y.block, hit.f.by, garrisonGuns, hit.y, hit.y.id);
    }
  }
  return out;
}
/** A month of artillery on one planet: every shell in shellsOf lands (stacks lose strength, infantry first; a garrison
 *  hit loses it from the garrison). */
export function shell(views: GroundView[], atWar: (a: string, b: string) => boolean): { views: GroundView[]; shells: Shell[] } {
  const shells = shellsOf(views, atWar);
  if (!shells.length) return { views, shells };
  const vs = views.map((v) => ({ ...v }));
  for (const sh of shells) {
    const f = vs.find((v) => v.by === sh.foe)!;
    f.state = sh.stack !== undefined ? { ...f.state, stacks: stacksOf(f.state).map((y) => (y.id === sh.stack ? takeLosses(y, sh.power) : y)) } : takeLosses(f.state, sh.power);
    // the shells land on somebody's ground: that block takes damage (damage.ts)
    const land = vs.find((v) => { const b = v.state.blocks[sh.block]; return !!b && !b.holder && (b.owned || !!b.taken); });
    if (land) land.state = wound(land.state, sh.block, sh.power * DAMAGE.shell * bombShare(land.state, sh.block)).s;
  }
  return { views: vs.map((v) => ({ ...v, state: tidy(v.state) })), shells };
}

/** Rivals' ground orders on one planet (and the tests' stand-in for a player): muster part of a big enough garrison
 *  at the front, send idle stacks at the nearest enemy block they outmatch, and hold the rest until more come. */
export function groundOrders(views: GroundView[], by: string, atWar: (a: string, b: string) => boolean): GameState {
  const me = views.find((v) => v.by === by)!;
  let s = me.state;
  const foes = views.filter((v) => v.by !== by && atWar(by, v.by));
  if (s.phase !== "colony" || !foes.length) return s;
  const enemyAt = (k: number) => { const h = holderIn(me, k); return foes.find((f) => f.by === h || stackAt(f.state, k).length > 0); };
  const targets = s.blocks.map((_, k) => k).filter((k) => passable(s.blocks[k]) && enemyAt(k));
  if (!targets.length) return s;
  if ((s.units ?? 0) >= GROUND.aiMuster && musterSite(s) >= 0) s = muster(s, Math.floor((s.units ?? 0) * GROUND.aiShare));
  const defence = (k: number) => {
    const f = enemyAt(k)!, h = holderIn(me, k);
    return stackAt(f.state, k).reduce((t, y) => t + strength(y), 0) + (h === f.by ? strength(f.state) : 0);
  };
  const edge = (x: Stack, k: number) => { const md = fightMods(s, x.block, k, holderIn(me, k) !== null, (x.troops.engineer ?? 0) > 0, (x.troops.mech ?? 0) > 0); return strength(x) * md.atk >= defence(k) * md.def * GROUND.aiEdge; };
  for (const x of stacksOf(s)) {
    if (x.to !== undefined) continue;
    const reach = targets.map((k) => ({ k, path: routeOf(s.blocks, x.block, k) })).filter((t) => t.path).sort((a, b) => a.path!.length - b.path!.length || a.k - b.k);
    const t = reach[0];
    if (!t) continue;
    // next door: only go in with the edge; further off: close in (the march stops at the fight, not before)
    if (t.path!.length > 1 || edge(x, t.k)) s = orderMove(s, x.id, t.path!.length > 1 ? t.path![t.path!.length - 2] : t.k);
  }
  return s;
}
