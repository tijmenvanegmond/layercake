// The galaxy: star systems spaced around a ring (rings all the way down), each joined to its ring
// neighbours by FTL lanes, plus a few long lanes across. Pure and seeded, like the rest of the rules.
import { GALAXY, GATE, TRAVEL } from "./data.ts";
import { rng } from "./engine.ts";
import { generateSystem } from "./system.ts";
import type { StarSystem } from "./types.ts";

export interface Galaxy {
  seed: number;
  systems: StarSystem[];
  /** Where each system sits on the galaxy ring, as an angle in radians and a radius 0..1. */
  pos: { a: number; r: number }[];
  lanes: [number, number][];
  /** Jump gates: one at the jump point in system `sys` toward `toward`, built by side `by`. Anyone's gate jumps every
   *  ship from `sys` to `toward` at once, for free; coming back takes a gate at the other end. Tijmen 2026-12-24: "gate
   *  allows for lowcost jumps form system to system otherwise they travel very slowly". */
  gates: Gate[];
}
/** A jump gate at the jump point in `sys` that leads to `toward`. */
export interface Gate { sys: number; toward: number; by: string }

/** Planets are addressed galaxy-wide as system * 100 + index. */
export const pid = (system: number, planet: number) => system * 100 + planet;
export const sysOf = (id: number) => Math.floor(id / 100);
export const idxOf = (id: number) => id % 100;
export const planetOf = (g: Galaxy, id: number) => g.systems[sysOf(id)]?.planets[idxOf(id)];

export function generateGalaxy(seed: number): Galaxy {
  const r = rng(seed * 131 + 7);
  const n = GALAXY.systems;
  const systems: StarSystem[] = [];
  const names = new Set<string>();
  for (let i = 0; systems.length < n; i++) {
    const s = generateSystem(seed * 1000 + i);
    if (names.has(s.name)) continue; // names stay unique so lanes and toasts read clearly
    names.add(s.name);
    systems.push(s);
  }
  const pos = systems.map((_, i) => ({ a: Math.PI + (2 * Math.PI * (i + (r() - 0.5) * 0.4)) / n, r: 0.72 + r() * 0.24 }));
  const lanes: [number, number][] = systems.map((_, i) => [i, (i + 1) % n] as [number, number]);
  const has = (a: number, b: number) => lanes.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (let tries = 0, made = 0; made < GALAXY.chords && tries < 100; tries++) {
    const a = Math.floor(r() * n), b = Math.floor(r() * n);
    const gap = Math.min(Math.abs(a - b), n - Math.abs(a - b));
    if (gap < GALAXY.minChordGap || has(a, b)) continue;
    lanes.push([a, b]); made++;
  }
  return { seed, systems, pos, lanes, gates: [] };
}

export const laneNeighbours = (g: Galaxy, s: number) => g.lanes.flatMap(([a, b]) => (a === s ? [b] : b === s ? [a] : []));

// ------------------------------------------------------------------ travel
/** The gate at the jump point in `sys` toward `toward`, if one is built. */
export const gateAt = (g: Galaxy, sys: number, toward: number) => g.gates.find((x) => x.sys === sys && x.toward === toward);
/** Whether ships can jump from a to b: a gate stands in a toward b (gates are one-way, Tijmen 2026-12-19: the way
 *  back needs a gate of its own at the far end). */
export const gated = (g: Galaxy, a: number, b: number) => !!gateAt(g, a, b);
/** Months a lane takes a ship that flies one in `perHop`: through a jump gate everyone is across in GATE.lane, without
 *  one it crawls between the stars (TRAVEL.slow times as long). */
export const laneMonths = (g: Galaxy, a: number, b: number, perHop: number) => (gated(g, a, b) ? GATE.lane : perHop * TRAVEL.slow);
const paths = new WeakMap<Galaxy, Map<string, number[]>>();
/** The systems on the quickest way between two systems for a ship of this pace (`perHop`), both ends included (empty if
 *  none). Every lane can be flown; civilian ships (freight, colony and survey ships) won't enter a system whose orbit an
 *  enemy fleet holds (`avoid`, see war.ts; warships pass `[]`). Don't change the array: it is remembered per galaxy. */
export function pathBetween(g: Galaxy, a: number, b: number, avoid: readonly number[] = [], perHop = TRAVEL.perHop): number[] {
  if (a === b) return [a];
  let known = paths.get(g);
  if (!known) paths.set(g, (known = new Map()));
  const key = `${a}>${b}@${perHop}!${avoid.join()}`, hit = known.get(key);
  if (hit) return hit;
  const at = new Map<number, number>([[a, 0]]), prev = new Map<number, number>(), done = new Set<number>();
  for (;;) {
    let s = -1;
    for (const [k, t] of at) if (!done.has(k) && (s < 0 || t < at.get(s)!)) s = k;
    if (s < 0 || s === b) break;
    done.add(s);
    for (const t of laneNeighbours(g, s)) {
      const m = at.get(s)! + laneMonths(g, s, t, perHop);
      if (!avoid.includes(t) && m < (at.get(t) ?? Infinity)) { at.set(t, m); prev.set(t, s); }
    }
  }
  const path = prev.has(b) ? [b] : [];
  while (path.length && path[0] !== a) path.unshift(prev.get(path[0])!);
  known.set(key, path);
  return path;
}
/** The shortest way that has a jump gate on every lane (empty if none): a road worth marching a war fleet down. */
export function gateRoad(g: Galaxy, a: number, b: number): number[] {
  const path = pathBetween(g, a, b);
  return gatesAlong(g, path) ? path : [];
}
/** Whether every lane of a path has its gate. */
export const gatesAlong = (g: Galaxy, path: readonly number[]) => path.every((s, i) => i === 0 || gated(g, path[i - 1], s));
/** Lane hops on the quickest way between two systems (Infinity if there is none). */
export const hops = (g: Galaxy, a: number, b: number, avoid: readonly number[] = []) => { const p = pathBetween(g, a, b, avoid); return p.length ? p.length - 1 : Infinity; };
/** Months to fly between two planets: across a system, or out to the jump point, along the lanes, and in again. `perHop`:
 *  the ship's pace on a lane (faster freighter classes, HULLS). Infinity if every way is held against it (`avoid`). */
export function travelTime(g: Galaxy, from: number, to: number, avoid: readonly number[] = [], perHop = TRAVEL.perHop): number {
  const a = planetOf(g, from)!, b = planetOf(g, to)!;
  const au = sysOf(from) === sysOf(to) ? Math.abs(a.orbit - b.orbit) : a.orbit + b.orbit;
  const path = pathBetween(g, sysOf(from), sysOf(to), avoid, perHop);
  if (!path.length) return Infinity;
  const lanes = path.reduce((t, s, i) => (i ? t + laneMonths(g, path[i - 1], s, perHop) : 0), 0);
  return Math.max(1, Math.round(TRAVEL.base + TRAVEL.perAU * au + lanes));
}
