// Ground war on one planet's ring: the front moves block by block, using the rules borders follow. Pure.
//
// - Units: every city raises GROUND.raise units a month per level for its side, up to GROUND.cap per level.
//   The planet's owner keeps its garrison in state.units; another faction's troops on the ring are state.front.
//   Troop ships add units to a front (landing on the enemy block farthest from the owner's cities).
// - Blocks the other faction holds carry block.holder: they yield nothing to the owner and aren't owned.
//   Cities it holds raise units for it, so a front can live on a planet by itself (a shared planet).
// - Each month at war, both sides lose GROUND.attrition of the other side's units. Then whoever has more units
//   works on the cheapest enemy block next to its own: 1 month, +1 across a cliff, + the level for a city.
// - The owner has no city left: the planet falls (the empire hands the colony over). No enemy block left: the front is gone.
import { CLIFF, GROUND } from "./data.ts";
import { neighbours, ringDist, settle } from "./engine.ts";
import type { Block, GameState } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
const cityLevels = (s: GameState, holder: string | undefined) => s.blocks.reduce((t, b) => t + (b.district === "city" && b.holder === holder ? b.level : 0), 0);
/** Most units each side's cities can raise (more can be landed). */
export const garrisonCap = (s: GameState, holder?: string) => cityLevels(s, holder) * GROUND.cap;
export const enemyBlocks = (s: GameState) => s.blocks.filter((b) => b.holder).length;
const ownerCities = (s: GameState) => s.blocks.filter((b) => b.district === "city" && !b.holder).length;

/** Cities raise their side's units (in peace too). */
export function raise(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  const units = s.units ?? 0, cap = garrisonCap(s);
  let next = s;
  if (units < cap) next = { ...next, units: r2(Math.min(cap, units + GROUND.raise * cityLevels(s, undefined))) };
  const f = s.front;
  if (f) {
    const fcap = garrisonCap(s, f.by);
    if (f.units < fcap) next = { ...next, front: { ...f, units: r2(Math.min(fcap, f.units + GROUND.raise * cityLevels(s, f.by))) } };
  }
  return next;
}

/** Months of winning it takes to take block j from next door i. */
export function stepCost(blocks: Block[], i: number, j: number) {
  const b = blocks[j];
  return 1 + (Math.abs(blocks[i].height - b.height) >= CLIFF ? GROUND.cliffExtra : 0) + (b.district === "city" ? b.level : 0);
}
/** The cheapest block `side` can take next: one of the other side's blocks next to one of its own. */
export function nextTarget(s: GameState, attacker: boolean): { block: number; cost: number } | null {
  const n = s.blocks.length, mine = (b: Block) => (attacker ? !!b.holder : !b.holder);
  let best: { block: number; cost: number } | null = null;
  s.blocks.forEach((b, j) => {
    if (mine(b) || (!attacker && !b.holder)) return;
    for (const i of neighbours(n, j)) {
      if (!mine(s.blocks[i])) continue;
      const cost = stepCost(s.blocks, i, j);
      if (!best || cost < best.cost) best = { block: j, cost };
    }
  });
  return best;
}

/** Troops land on this ring for `by`: onto the block farthest from the owner's cities (not a city), or reinforce. */
export function landTroops(s: GameState, by: string, units: number): GameState {
  if (s.front && s.front.by !== by) return s;
  if (s.front && enemyBlocks(s)) return { ...s, front: { ...s.front, units: r2(s.front.units + units) } };
  const n = s.blocks.length, cities = s.blocks.map((b, i) => (b.district === "city" && !b.holder ? i : -1)).filter((i) => i >= 0);
  const far = (i: number) => Math.min(...cities.map((c) => ringDist(n, i, c)), n);
  const site = s.blocks.map((_, i) => i).filter((i) => s.blocks[i].district !== "city" && s.blocks[i].terrain !== "water")
    .sort((a, b) => far(b) - far(a) || a - b)[0] ?? 0;
  const blocks = s.blocks.map((b, i) => (i === site ? { ...b, holder: by, vision: Math.max(b.vision, 1) as Block["vision"] } : b));
  return settle({ ...s, blocks, front: { by, units: r2((s.front?.units ?? 0) + units), progress: 0 } });
}

export interface GroundResult { state: GameState; fell: boolean; text: string[] }

/** One month on the ring: cities raise units; at war, the two sides fight and the front moves. */
export function groundMonth(s: GameState, atWar: boolean): GroundResult {
  s = raise(s);
  const f = s.front, text: string[] = [];
  if (!f || !atWar || s.phase !== "colony") return { state: s, fell: false, text };
  const a = f.units, d = s.units ?? 0;
  const ua = r2(Math.max(0, a - d * GROUND.attrition)), ud = r2(Math.max(0, d - a * GROUND.attrition));
  const dir = ua > ud ? 1 : ud > ua ? -1 : 0;
  let progress = dir === (f.push ?? 0) ? f.progress : 0;
  let blocks = s.blocks;
  if (dir) {
    progress += 1;
    const t = nextTarget({ ...s, blocks }, dir > 0);
    if (t && progress >= t.cost) {
      const b = blocks[t.block];
      blocks = blocks.map((x, i) => (i === t.block ? { ...x, holder: dir > 0 ? f.by : undefined } : x));
      progress = 0;
      text.push(dir > 0 ? `Enemy troops took ${b.district === "city" ? "the city on " : ""}block ${t.block + 1}` : `Your troops retook ${b.district === "city" ? "the city on " : ""}block ${t.block + 1}`);
    }
  }
  let next = settle({ ...s, blocks, units: ud, front: { ...f, units: ua, progress, push: dir } });
  if (!enemyBlocks(next)) {
    text.push("The invaders were driven off the planet");
    next = { ...next, front: undefined };
  }
  return { state: next, fell: !!next.front && ownerCities(next) === 0, text };
}

/** The planet falls to the front's side: its troops become the garrison, every block it held is plain land again. */
export function capture(s: GameState): GameState {
  const by = s.front!.by;
  const blocks = s.blocks.map((b) => (b.holder === by ? { ...b, holder: undefined } : b));
  return settle({ ...s, blocks, units: s.front!.units, front: undefined, queue: [], lifts: [], blockaded: false, nearby: undefined, wants: undefined });
}
