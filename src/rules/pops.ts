// Population across factions. Pure. The colony's own growth lives in engine.ts (popGrowth, run by tick), recruitment
// in ground.ts (raise drafts pops); this file is what moves pops between colonies.
//
// Migration on shared planets: every month, pops that have no home (over housing) or no job (more than POP.idle
// without one) look for a colony on the same ring with both a free home and a free job, whoever runs it. A share
// POP.migrate of the smaller of the two gaps moves. War doesn't stop it: refugees cross the front too.
import { POP } from "./data.ts";
import { economy } from "./engine.ts";
import type { View } from "./shared.ts";
import type { GameState } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
const tracked = (s: GameState) => s.phase === "colony" && s.pops !== undefined;

/** Pops that want to leave: homeless, or jobless beyond the idle allowance. */
export function push(s: GameState): number {
  if (!tracked(s)) return 0;
  const e = economy(s);
  return Math.max(0, e.pops - e.housing, e.pops - e.workersDemand - POP.idle);
}
/** Pops a colony can take in: a free home that also has a free job. */
export function pull(s: GameState): number {
  if (!tracked(s)) return 0;
  const e = economy(s);
  return Math.max(0, Math.min(e.housing - e.pops, e.workersDemand - e.pops));
}

export interface Move { from: string; to: string; pops: number }

/** One month of migration on one ring. Returns the new states (unchanged ones are the same objects) and the moves. */
export function migrate(views: View[]): { states: GameState[]; moves: Move[] } {
  const states = views.map((v) => v.state);
  const moves: Move[] = [];
  if (views.length < 2) return { states, moves };
  const out = views.map((v) => push(v.state)), room = views.map((v) => pull(v.state));
  for (let a = 0; a < views.length; a++) {
    for (let b = 0; b < views.length && out[a] > 0; b++) {
      if (a === b || room[b] <= 0) continue;
      const n = r2(POP.migrate * Math.min(out[a], room[b]));
      if (n < 0.01) continue;
      out[a] -= n; room[b] -= n;
      states[a] = { ...states[a], pops: r2(states[a].pops! - n) };
      states[b] = { ...states[b], pops: r2(states[b].pops! + n) };
      moves.push({ from: views[a].by, to: views[b].by, pops: n });
    }
  }
  return { states, moves };
}

/** How the colony's pops spread over its cities, by the housing each gives (null for blocks that house nobody). */
export function cityPops(s: GameState): (number | null)[] {
  const e = economy(s);
  return e.blocks.map((b, i) => {
    const home = b.yield.workers ?? 0;
    return home > 0 && !s.blocks[i].holder ? r2(e.housing > 0 ? (e.pops * home) / e.housing : 0) : null;
  });
}
