// Ground war on a ring: two factions' colonies on one planet fight over their border, block by block, using the rules
// borders follow. Pure. See shared.ts for how several factions share a ring.
//
// - Units: every city raises GROUND.raise units a month per level for its colony, up to GROUND.cap per level.
//   Troop ships add units (or land a beachhead colony on a planet where their side has none). The defender's cities
//   shoot some down on the way in (flakLosses).
// - Each month two colonies at war that share a border both lose GROUND.attrition of the other's units. Then whoever
//   has more works on the cheapest enemy block next to its own: 1 month, +1 across a cliff, + the city's level for a
//   city. A block taken in war is `taken`: yours even without a city in reach. Cities taken raise units for the taker.
// - A colony with no city and no units left falls: its blocks go to the side that beat it.
import { CLIFF, GROUND } from "./data.ts";
import { neighbours, ringDist, settle } from "./engine.ts";
import type { Block, GameState } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
const own = (b: Block) => b.owned && !b.holder;
const cityLevels = (s: GameState) => s.blocks.reduce((t, b) => t + (b.district === "city" && !b.holder ? b.level : 0), 0);
/** Most units a colony's cities raise (troop ships can land more). */
export const garrisonCap = (s: GameState) => cityLevels(s) * GROUND.cap;
export const cities = (s: GameState) => s.blocks.filter((b) => b.district === "city" && !b.holder).length;
/** A colony that can't fight on: no city to raise units and none left. */
export const beaten = (s: GameState) => s.phase === "colony" && cities(s) === 0 && (s.units ?? 0) < 1;

/** Troops a landing loses to the defender's city defences (whole units: one unit is one drop pod). */
export function flakLosses(defender: GameState, units: number): number {
  return Math.min(units, Math.round(units * Math.min(GROUND.flakMax, GROUND.flak * cityLevels(defender))));
}

/** Cities raise units (in peace too). */
export function raise(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  const units = s.units ?? 0, cap = garrisonCap(s);
  return units < cap ? { ...s, units: r2(Math.min(cap, units + GROUND.raise * cityLevels(s))) } : s;
}

/** Months of winning it takes to take block j from next door i. */
export function stepCost(blocks: Block[], i: number, j: number) {
  const b = blocks[j];
  return 1 + (Math.abs(blocks[i].height - b.height) >= CLIFF ? GROUND.cliffExtra : 0) + (b.district === "city" ? b.level : 0);
}
/** The cheapest of `enemy`'s blocks next to one of yours (in your view), or null if you share no border. */
export function nextTarget(s: GameState, enemy: string): { block: number; cost: number } | null {
  const n = s.blocks.length;
  let best: { block: number; cost: number } | null = null;
  s.blocks.forEach((b, j) => {
    if (b.holder !== enemy) return;
    for (const i of neighbours(n, j)) {
      if (!own(s.blocks[i])) continue;
      const cost = stepCost(s.blocks, i, j);
      if (!best || cost < best.cost) best = { block: j, cost };
    }
  });
  return best;
}
export const fronts = (s: GameState, enemy: string) => nextTarget(s, enemy) !== null;

/** Block i changes hands: the winner's view takes it (by force), the loser's view marks it as the winner's. */
function flip(winner: GameState, loser: GameState, wBy: string, i: number): [GameState, GameState] {
  const src = loser.blocks[i];
  const w = winner.blocks.map((b, k) => (k === i ? { ...b, district: src.district, building: src.building, small: src.small ?? null, level: src.level, holder: undefined, taken: true } : b));
  const l = loser.blocks.map((b, k) => (k === i ? { ...b, holder: wBy, owned: false, taken: undefined, border: 0, growth: 0 } : b));
  return [settle({ ...winner, blocks: w }), settle({ ...loser, blocks: l })];
}

export interface Fight { a: GameState; b: GameState; text: string[]; took?: { by: string; block: number; city: boolean } }

/** A month of fighting between two colonies on one ring (a and b are each one's own view). Nothing if they share no border. */
export function fight(a: GameState, aBy: string, b: GameState, bBy: string): Fight {
  if (a.phase !== "colony" || b.phase !== "colony" || !fronts(a, bBy)) return { a, b, text: [] };
  const ua = a.units ?? 0, ub = b.units ?? 0;
  const na = r2(Math.max(0, ua - ub * GROUND.attrition)), nb = r2(Math.max(0, ub - ua * GROUND.attrition));
  a = { ...a, units: na }; b = { ...b, units: nb };
  if (na === nb) return { a: { ...a, push: { ...a.push, [bBy]: 0 } }, b: { ...b, push: { ...b.push, [aBy]: 0 } }, text: [] };
  const aWins = na > nb;
  let [w, l, wBy, lBy] = aWins ? [a, b, aBy, bBy] : [b, a, bBy, aBy];
  const progress = (w.push?.[lBy] ?? 0) + 1;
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

/** Where troops land on a ring: the enemy block farthest from the enemy's cities (not a city, not water). */
export function landingSite(enemyView: GameState): number {
  const n = enemyView.blocks.length;
  const cs = enemyView.blocks.map((b, i) => (b.district === "city" && own(b) ? i : -1)).filter((i) => i >= 0);
  const far = (i: number) => Math.min(...cs.map((c) => ringDist(n, i, c)), n);
  const ok = enemyView.blocks.map((_, i) => i).filter((i) => own(enemyView.blocks[i]) && enemyView.blocks[i].district !== "city" && enemyView.blocks[i].terrain !== "water");
  return [...ok].sort((a, b) => far(b) - far(a) || a - b)[0] ?? -1;
}

/** A beachhead: a new colony view of the ring for the invader, holding only the landing block, with its troops. */
export function beachhead(fresh: GameState, enemyView: GameState, enemyBy: string, block: number, units: number, techs: string[]): GameState {
  const blocks = fresh.blocks.map((b, i) => {
    const e = enemyView.blocks[i];
    const seen = { ...b, terrain: e.terrain, height: e.height, vision: Math.max(b.vision, 1) as Block["vision"] };
    if (i === block) return { ...seen, district: e.district, building: e.building, small: e.small ?? null, level: e.level, taken: true };
    return own(e) ? { ...seen, district: e.district, building: e.building, small: e.small ?? null, level: e.level, holder: enemyBy, owned: false } : seen;
  });
  const zero = { minerals: 0, energy: 0, food: 0, alloys: 0, research: 0 };
  return settle({ ...fresh, phase: "colony", scansLeft: 0, blocks, units, techs, stock: { ...zero }, orbitStock: { ...zero } });
}
