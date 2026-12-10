// Ground war on a ring: two factions' colonies on one planet fight over their border, block by block, using the rules
// borders follow. Pure. See shared.ts for how several factions share a ring.
//
// - Units: every city raises GROUND.raise infantry a month per level for its colony, up to GROUND.cap per level
//   (+ Barracks), drafting POP.infantry pops per unit (POP.specialist per specialist), never below POP.reserve pops.
//   A levy doubles the rate and keeps POP.levy.cap times the garrison. Buildings with `trains` add armor, engineers and commandos (TROOPS). Troop ships carry infantry plus
//   the specialists of the colony they leave from, and land them (or a beachhead colony on a planet where their side
//   has none). The defender's cities and Flak Batteries shoot some down on the way in (flakLosses); commandos can't be hit.
// - Each month two colonies at war that share a border both lose GROUND.attrition of the other's strength (infantry
//   first). Then whoever is stronger works on the cheapest enemy block next to its own: 1 month, +1 across a cliff,
//   + the city's level for a city, + a Bunker's fort, +1 under a Shield Dome (engineers ignore cliffs and forts);
//   armor makes each won month count twice. A block taken in war is `taken`: yours even without a city in reach.
//   Cities taken raise units for the taker.
// - A colony with no city and no strength left falls: its blocks go to the side that beat it.
import { BUILDINGS, CITY, CLIFF, DISTRICTS, GROUND, POP, TROOPS } from "./data.ts";
import { buildingsOn, defenceOf, economy, FOCUS_BY_ID, neighbours, ringDist, settle, structure, TERRAIN_BY_ID } from "./engine.ts";
import type { Block, BuildingDef, DistrictDef, GameState, TroopId, Troops } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
const own = (b: Block) => b.owned && !b.holder;
const DISTRICT = Object.fromEntries(DISTRICTS.map((d) => [d.id, d])) as Record<string, DistrictDef>;
const BUILDING = Object.fromEntries(BUILDINGS.map((b) => [b.id, b])) as Record<string, BuildingDef>;
const SPECIALISTS: TroopId[] = ["engineer", "commando", "armor"]; // the order they are lost in, after infantry
export const POWER = Object.fromEntries(TROOPS.map((t) => [t.id, t.power])) as Record<TroopId | "infantry", number>;
const cityLevels = (s: GameState) => s.blocks.reduce((t, b) => t + (b.district === "city" && !b.holder ? b.level : 0), 0);
/** The buildings standing on a colony's own blocks. */
const buildings = (s: GameState) => s.blocks.flatMap((b) => (own(b) ? buildingsOn(b).flatMap((x) => (BUILDING[x] ? [BUILDING[x]] : [])) : []));
/** City foci on a colony's own blocks (a Citadel), plus synergies that add garrison (a Citadel next to a military district). */
const foci = (s: GameState) => s.blocks.flatMap((b) => (own(b) && b.district === "city" && b.focus && FOCUS_BY_ID[b.focus] ? [FOCUS_BY_ID[b.focus]] : []));
const focusGarrison = (s: GameState) => foci(s).reduce((t, f) => t + (f.garrison ?? 0), 0)
  + (s.phase === "colony" ? economy(s).synergies.reduce((t, x) => t + (x.synergy.garrison ?? 0), 0) : 0);
const focusFlak = (s: GameState) => foci(s).reduce((t, f) => t + (f.flak ?? 0), 0);
/** Most infantry a colony's cities (and barracks) raise (troop ships can land more); a levy keeps more. */
/** Garrison room from districts (military districts) on blocks you hold. */
const districtGarrison = (s: GameState) => s.blocks.reduce((t, b) => t + (own(b) && b.district ? DISTRICT[b.district]?.garrison ?? 0 : 0), 0);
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
/** Fighting strength: infantry plus each specialist's power. */
export const strength = (s: { units?: number; troops?: Troops }) => (s.units ?? 0) + SPECIALISTS.reduce((t, k) => t + (s.troops?.[k] ?? 0) * POWER[k], 0);
/** A colony that can't fight on: no city to raise units and none left, or no land left to stand on (its troops are
 *  overrun with the last block; they don't linger off the ring). */
export const beaten = (s: GameState) => s.phase === "colony" && ((cities(s) === 0 && strength(s) < 1) || !s.blocks.some(own));

/** The share of a landing the defender's cities and Flak Batteries shoot down. */
export function flakShare(defender: GameState) {
  const batteries = buildings(defender).reduce((t, b) => t + (b.flak ?? 0), 0) + focusFlak(defender);
  return Math.min(batteries ? GROUND.flakMaxBatteries : GROUND.flakMax, GROUND.flak * cityLevels(defender) + batteries);
}

/** What a landing loses to the defender's flak (one unit is one drop pod; infantry is hit first, commandos never). */
export function flakLosses(defender: GameState, infantry: number, troops: Troops = {}, share = flakShare(defender)): { lost: number; infantry: number; troops: Troops } {
  const exposed = infantry + (troops.engineer ?? 0) + (troops.armor ?? 0);
  let left = Math.min(exposed, Math.round(exposed * share));
  const lost = left, hit: Troops = {};
  const inf = Math.min(infantry, left); left -= inf;
  for (const k of ["engineer", "armor"] as const) { const n = Math.min(troops[k] ?? 0, left); if (n) hit[k] = n; left -= n; }
  return { lost, infantry: inf, troops: hit };
}

/** How much your warships in low orbit (their summed attack) cut the share of a drop that gets shot down. */
export const coverOf = (attack: number) => Math.min(GROUND.coverMax, (attack / 10) * GROUND.cover);
/** The share of a drop shot down: the ground's flak, plus every enemy warship or platform in mid or low orbit the pods
 *  fall past (`passing`), less the cover of your own warships in low orbit (`coverAttack`). Staging in high orbit is
 *  out of reach of all of it. */
export const dropShare = (defender: GameState, passing: number, coverAttack: number) =>
  Math.min(GROUND.dropMax, flakShare(defender) + passing * GROUND.orbitFlak) * (1 - coverOf(coverAttack));

/** Cities raise infantry, and buildings train specialists (in peace too). Every recruit is drafted from the pops
 *  (POP.infantry per unit, POP.specialist per specialist), never below POP.reserve. */
export function raise(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  const units = s.units ?? 0, cap = garrisonCap(s);
  // no recruits while the colony's food runs out within half a year: drafting its last farmers deepens the famine
  const food = economy(s).net.food;
  if (units < cap && !(food < 0 && s.stock.food + food * 6 < 0)) {
    const want = Math.min(cap - units, GROUND.raise * cityLevels(s) * (s.levy ? POP.levy.raise : 1));
    const n = r2(Math.min(want, draftable(s) / POP.infantry));
    if (n > 0) s = draft({ ...s, units: r2(units + n) }, n * POP.infantry);
  }
  for (const k of SPECIALISTS) {
    const by = buildings(s).filter((b) => b.trains?.troop === k);
    if (!by.length || s.tick % by[0].trains!.every !== 0) continue;
    const have = s.troops?.[k] ?? 0, max = by.reduce((t, b) => t + b.trains!.max, 0);
    if (have < max && draftable(s) >= POP.specialist) s = draft({ ...s, troops: { ...s.troops, [k]: have + 1 } }, POP.specialist);
  }
  return s;
}

/** Turn the levy on (cities draft faster and keep more) or off (the extra infantry go back to work). */
export const setLevy = (s: GameState, on: boolean): GameState => (on ? { ...s, levy: true } : demobilise(s));

/** Levy off: infantry over the normal cap go home and work again (back to the pops). */
export function demobilise(s: GameState): GameState {
  const cap = garrisonCap({ ...s, levy: false }), units = s.units ?? 0;
  if (units <= cap) return { ...s, levy: false };
  return { ...s, levy: false, units: r2(cap), ...(s.pops !== undefined ? { pops: r2(s.pops + (units - cap) * POP.infantry) } : {}) };
}

/** Months of winning it takes to take block j from next door i (engineers ignore cliffs and forts). */
export function stepCost(blocks: Block[], i: number, j: number, engineers = false) {
  const b = blocks[j], n = blocks.length;
  const fort = defenceOf(b).fort + (b.district ? DISTRICT[b.district]?.fort ?? 0 : 0);
  const shielded = blocks.some((x, k) => defenceOf(x).shield >= ringDist(n, k, j) && x.holder === b.holder);
  return 1 + (!engineers && Math.abs(blocks[i].height - b.height) >= CLIFF ? GROUND.cliffExtra : 0) + (b.district === "city" ? b.level : 0)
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
      const cost = stepCost(s.blocks, i, j, (s.troops?.engineer ?? 0) > 0);
      if (!best || cost < best.cost) best = { block: j, cost };
    }
  });
  return best;
}
export const fronts = (s: GameState, enemy: string) => nextTarget(s, enemy) !== null;

/** Block i changes hands: the winner's view takes it (by force), the loser's view marks it as the winner's. */
function flip(winner: GameState, loser: GameState, wBy: string, i: number): [GameState, GameState] {
  const src = loser.blocks[i];
  const w = winner.blocks.map((b, k) => (k === i ? { ...b, ...structure(src), holder: undefined, taken: true } : b));
  const l = loser.blocks.map((b, k) => (k === i ? { ...b, holder: wBy, owned: false, taken: undefined, border: 0, growth: 0 } : b));
  // a city taken: the people it housed (its share of the loser's pops) are caught in it; some die, the rest join the taker
  if (src.district === "city" && loser.pops !== undefined) {
    const housed = loser.blocks.reduce((t, b) => t + (b.district === "city" && !b.holder ? cityHousing(b.level) : 0), 0);
    const caught = housed > 0 ? r2(loser.pops * cityHousing(src.level) / housed) : 0;
    const joined = r2(caught * (1 - POP.cityDeaths));
    loser = { ...loser, pops: r2(loser.pops - caught) };
    if (winner.pops !== undefined) winner = { ...winner, pops: r2(winner.pops + joined) };
  }
  return [settle({ ...winner, blocks: w }), settle({ ...loser, blocks: l })];
}

export interface Fight { a: GameState; b: GameState; text: string[]; took?: { by: string; block: number; city: boolean } }

/** A month of fighting between two colonies on one ring (a and b are each one's own view). Nothing if they share no border. */
export function fight(a: GameState, aBy: string, b: GameState, bBy: string): Fight {
  if (a.phase !== "colony" || b.phase !== "colony" || !fronts(a, bBy)) return { a, b, text: [] };
  const sa = strength(a), sb = strength(b);
  a = takeLosses(a, sb * GROUND.attrition); b = takeLosses(b, sa * GROUND.attrition);
  const na = r2(strength(a)), nb = r2(strength(b));
  if (na === nb) return { a: { ...a, push: { ...a.push, [bBy]: 0 } }, b: { ...b, push: { ...b.push, [aBy]: 0 } }, text: [] };
  const aWins = na > nb;
  let [w, l, wBy, lBy] = aWins ? [a, b, aBy, bBy] : [b, a, bBy, aBy];
  const progress = (w.push?.[lBy] ?? 0) + ((w.troops?.armor ?? 0) > 0 ? 2 : 1);
  l = { ...l, push: { ...l.push, [wBy]: 0 } };
  const t = nextTarget(w, lBy);
  let took: Fight["took"];
  if (t && progress >= t.cost) {
    took = { by: wBy, block: t.block, city: w.blocks[t.block].district === "city" };
    [w, l] = flip(w, l, wBy, t.block);
    w = { ...w, push: { ...w.push, [lBy]: 0 } };
  } else w = { ...w, push: { ...w.push, [lBy]: progress } };
  return aWins ? { a: w, b: l, text: [], took } : { a: l, b: w, text: [], took };
}

/** Lose this much strength: infantry first, then engineers, commandos and armor (whole units). */
export function takeLosses<T extends { units?: number; troops?: Troops }>(s: T, power: number): T {
  const inf = Math.min(s.units ?? 0, power);
  let left = power - inf;
  const troops = { ...s.troops };
  for (const k of SPECIALISTS) {
    const n = Math.min(troops[k] ?? 0, Math.round(left / POWER[k]));
    if (n > 0) { troops[k] = (troops[k] ?? 0) - n; left -= n * POWER[k]; }
  }
  return { ...s, units: r2(Math.max(0, (s.units ?? 0) - inf)), troops };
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
  return bs.map((_, i) => i).filter((i) => own(bs[i]) && bs[i].district !== "city" && (bs[i].terrain !== "water" || !!bs[i].district) && !shielded(i));
}
const shieldedBy = (view: GameState) => {
  const n = view.blocks.length, bs = view.blocks;
  return (i: number) => bs.some((x, k) => own(x) && defenceOf(x).shield >= ringDist(n, k, i));
};
/** Free land troops can also drop onto (Tijmen 2026-12-10): nobody's block, not water, not a feature that takes no
 *  landing, not under the defender's Shield Dome. A force there sits out of the fighting until the fronts meet. */
export function freeSites(enemyView: GameState, breach = false): number[] {
  const bs = enemyView.blocks, shielded = breach ? () => false : shieldedBy(enemyView);
  return bs.map((_, i) => i).filter((i) => !bs[i].owned && !bs[i].holder && bs[i].terrain !== "water" && !TERRAIN_BY_ID[bs[i].terrain]?.blocker && !shielded(i));
}

/** A beachhead: a new colony view of the ring for the invader, holding only the landing block, with its troops. */
export function beachhead(fresh: GameState, enemyView: GameState, enemyBy: string, block: number, units: number, techs: string[], troops: Troops = {}): GameState {
  const blocks = fresh.blocks.map((b, i) => {
    const e = enemyView.blocks[i];
    const seen = { ...b, terrain: e.terrain, height: e.height, vision: Math.max(b.vision, 1) as Block["vision"] };
    if (i === block) return { ...seen, ...structure(e), taken: true };
    return own(e) ? { ...seen, ...structure(e), holder: enemyBy, owned: false } : seen;
  });
  const zero = { minerals: 0, food: 0, alloys: 0, research: 0 };
  return settle({ ...fresh, phase: "colony", scansLeft: 0, blocks, units, troops, beachhead: true, techs, stock: { ...zero }, orbitStock: { ...zero } });
}
