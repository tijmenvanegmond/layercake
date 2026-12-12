// Population across factions. Pure. The colony's own growth lives in engine.ts (popGrowth, run by tick), recruitment
// in ground.ts (raise drafts pops); this file is how pops feel and what moves them between colonies.
//
// Happiness (0..100) is worked out from the colony as it stands: homes, jobs, comfort, food, power, war and policy.
// Below HAPPY.unrestBelow it breeds unrest (an occupier's troops hold that line lower: HAPPY.order), which slows every job (economy.ts) and, at full unrest on a shared
// planet, makes a city defect to a happier neighbour.
//
// Migration: every month, pops that have no home (over housing) or no job (more than POP.idle without one) look for a
// colony with both a free home and a free job, whoever runs it; content pops go too when a neighbour is more than
// HAPPY.drift happier. A share POP.migrate of the gap moves: across a border on one ring first, then (slower) to the
// other planets of the system. War doesn't stop it: refugees cross the front too.
import { HAPPY, POP } from "./data.ts";
import { BUILDING_BY_ID, buildingsOn, economy, FOCUS_BY_ID } from "./engine.ts";
import { own, strength } from "./ground.ts";
import type { View } from "./shared.ts";
import type { GameState } from "./types.ts";

const r2 = (x: number) => Math.round(x * 100) / 100;
const tracked = (s: GameState) => s.phase === "colony" && s.pops !== undefined;

export interface Mood {
  /** 0..100: how the pops feel now (GameState.mood), easing toward `target`. */
  value: number;
  /** What the colony as it stands gives (the breakdown in `why` adds up to it). */
  target: number;
  /** What adds and what takes away, in points (only the ones that count this month). */
  why: { what: string; pts: number }[];
  /** Occupation: points the troops on the colony's own land hold unrest down by (0 unless it holds conquered cities). */
  order: number;
}
const moodMemo = new WeakMap<GameState, Mood>();

/** How the colony's pops feel this month (memoised per state, like economy()). */
export function happiness(s: GameState): Mood {
  let m = moodMemo.get(s);
  if (!m) { m = moodOf(s); moodMemo.set(s, m); }
  return m;
}
function moodOf(s: GameState): Mood {
  const why: Mood["why"] = [];
  const add = (what: string, pts: number) => { if (Math.abs(pts) >= 0.5) why.push({ what, pts: Math.round(pts) }); };
  if (s.phase !== "colony") return { value: HAPPY.base, target: HAPPY.base, why, order: 0 };
  const e = economy(s), pops = e.pops;
  if (pops > 0) {
    add("Homeless", -HAPPY.homeless * Math.max(0, pops - e.housing) / pops);
    add("Jobless", -HAPPY.jobless * Math.max(0, pops - e.workersDemand - POP.idle) / pops);
  }
  if (s.tick < HAPPY.pioneer.months) add("Pioneer spirit", HAPPY.pioneer.pts * (1 - s.tick / HAPPY.pioneer.months));
  let comfort = 0, amenities = 0, occupied = 0;
  const dark = new Set(e.power.dark);
  s.blocks.forEach((b, i) => {
    if (b.holder || b.district !== "city") return;
    if (b.taken) occupied += Math.max(0, 1 - (s.tick - (b.takenAt ?? s.tick)) / HAPPY.occupiedFade);
    if (dark.has(i)) return;
    comfort += Math.max(0, b.level - 1) * HAPPY.comfort;
    for (const id of buildingsOn(b)) amenities += BUILDING_BY_ID[id]?.happy ?? 0;
    if (b.focus) amenities += FOCUS_BY_ID[b.focus]?.happy ?? 0;
  });
  add("City comfort", Math.min(HAPPY.comfortCap, comfort));
  add("Parks and markets", Math.min(HAPPY.cap, amenities));
  if (e.shortages.includes("food")) add("Starving", -HAPPY.starving);
  else if (e.net.food > 0) add("Food to spare", HAPPY.fed);
  if (e.power.shed.length) add("Brownouts", -HAPPY.brownout);
  if (s.blockaded) add("Blockade", -HAPPY.blockade[s.siege ?? 0]);
  if (s.scars) add("War on the planet", -Math.min(HAPPY.scarCap, s.scars * HAPPY.scar));
  add("Conquered cities", -Math.min(HAPPY.occupiedCap, occupied * HAPPY.occupied));
  if (s.levy && !s.scars) add("Levy", -HAPPY.levy); // with war on the planet, people rally to it
  const target = Math.max(0, Math.min(100, Math.round(HAPPY.base + why.reduce((t, w) => t + w.pts, 0))));
  return { value: Math.round(s.mood ?? target), target, why, order: occupied > 0 ? orderOf(s) : 0 };
}

/** Standing-army oppression: soldiers on the colony's own land (the garrison and its stacks there) per pop. */
function orderOf(s: GameState): number {
  const home = (s.stacks ?? []).filter((x) => own(s.blocks[x.block]));
  const soldiers = strength(s) + home.reduce((t, x) => t + strength(x), 0), pops = Math.max(1, s.pops ?? economy(s).pops);
  return Math.min(HAPPY.order.cap, Math.round(HAPPY.order.pts * soldiers / pops));
}
/** Unrest builds below this: HAPPY.unrestBelow, less what the occupying troops hold down. */
export const unrestLine = (m: Mood) => HAPPY.unrestBelow - m.order;

/** A month of mood: happiness eases toward its target (HAPPY.ease a month), unrest builds below HAPPY.unrestBelow (less
 *  the occupying troops' order) and fades above it; war scars fade. Same object if nothing moved. */
export function moodMonth(s: GameState): GameState {
  if (!tracked(s)) return s;
  const scars = Math.max(0, (s.scars ?? 0) - 1), faded = scars === (s.scars ?? 0) ? s : { ...s, scars };
  const h = happiness(faded), { target } = h, was = s.mood ?? target, line = unrestLine(h);
  const mood = r2(was + Math.max(-HAPPY.ease, Math.min(HAPPY.ease, target - was))), u = s.unrest ?? 0;
  const unrest = r2(mood < line ? Math.min(1, u + (line - mood) / HAPPY.unrestRate) : Math.max(0, u - HAPPY.calm));
  return unrest === u && mood === s.mood ? faded : { ...faded, mood, unrest };
}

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

/** One month of migration between these colonies (one ring, or a system's planets at `rate`; `linked` says which pairs
 *  may trade people). Returns the new states (unchanged ones are the same objects) and the moves. */
export function migrate(views: View[], rate = 1, linked: (a: number, b: number) => boolean = () => true): { states: GameState[]; moves: Move[] } {
  const states = views.map((v) => v.state);
  const moves: Move[] = [];
  if (views.length < 2) return { states, moves };
  const mood = views.map((v) => happiness(v.state).value);
  const out = views.map((v) => push(v.state)), room = views.map((v) => pull(v.state));
  // the happiest place with room is where people go first
  const best = views.map((_, i) => i).sort((a, b) => mood[b] - mood[a] || a - b);
  for (let a = 0; a < views.length; a++) {
    if (!tracked(views[a].state)) continue;
    let drifted = 0;
    for (const b of best) {
      if (a === b || room[b] <= 0 || !linked(a, b)) continue;
      const gap = mood[b] - mood[a];
      // the homeless and jobless take any home and job that isn't much worse; content pops only go somewhere happier
      const need = gap > -HAPPY.drift ? out[a] : 0;
      const content = gap > HAPPY.drift ? Math.max(0, views[a].state.pops! * HAPPY.driftShare * (gap - HAPPY.drift) - drifted) : 0;
      const n = Math.min(r2(POP.migrate * rate * Math.min(need + content, room[b])), states[a].pops!);
      if (n < 0.01) continue;
      const d = Math.min(need, n);
      out[a] -= d; drifted += n - d; room[b] -= n;
      states[a] = { ...states[a], pops: r2(states[a].pops! - n) };
      states[b] = { ...states[b], pops: r2(states[b].pops! + n) };
      moves.push({ from: views[a].by, to: views[b].by, pops: n });
    }
  }
  return { states, moves };
}

/** Full unrest on a shared ring: the city that will defect (nearest to the neighbour it goes to) and that neighbour,
 *  or null. A colony keeps its last city (it only strikes), and goes only to a neighbour clearly happier. */
export function revolt(views: View[], k: number): { block: number; to: number } | null {
  const s = views[k].state;
  if (!tracked(s) || (s.unrest ?? 0) < 1) return null;
  const n = s.blocks.length;
  const cities = s.blocks.map((b, i) => i).filter((i) => !s.blocks[i].holder && s.blocks[i].district === "city");
  if (cities.length < 2) return null;
  const h = happiness(s).value;
  const to = views.map((_, j) => j).filter((j) => j !== k && views[j].state.phase === "colony" && happiness(views[j].state).value >= h + HAPPY.drift)
    .sort((a, b) => happiness(views[b].state).value - happiness(views[a].state).value || a - b)[0];
  if (to === undefined) return null;
  const theirs = s.blocks.map((b, i) => i).filter((i) => s.blocks[i].holder === views[to].by);
  const dist = (i: number) => Math.min(n, ...theirs.map((j) => { const d = Math.abs(i - j); return Math.min(d, n - d); }));
  const block = [...cities].sort((a, b) => dist(a) - dist(b) || a - b)[0];
  return { block, to };
}

/** How the colony's pops spread over its cities, by the housing each gives (null for blocks that house nobody). */
export function cityPops(s: GameState): (number | null)[] {
  const e = economy(s);
  return e.blocks.map((b, i) => {
    const home = b.yield.workers ?? 0;
    return home > 0 && !s.blocks[i].holder ? r2(e.housing > 0 ? (e.pops * home) / e.housing : 0) : null;
  });
}
