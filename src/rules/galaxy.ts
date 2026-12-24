// The galaxy: star systems spaced around a ring (rings all the way down), each joined to its ring
// neighbours by FTL lanes, plus a few long lanes across. Pure and seeded, like the rest of the rules.
import { GALAXY, TRAVEL } from "./data.ts";
import { rng } from "./engine.ts";
import { generateSystem } from "./system.ts";
import type { StarSystem } from "./types.ts";

export interface Galaxy {
  seed: number;
  systems: StarSystem[];
  /** Where each system sits on the galaxy ring, as an angle in radians and a radius 0..1. */
  pos: { a: number; r: number }[];
  lanes: [number, number][];
  /** Jump gates (Tijmen 2026-12-19: "we have to build jump gate at jump points to allow jumping to the next system"):
   *  one at the jump point in system `sys` toward `toward`, built by side `by`. Ships jump from `sys` to `toward` only
   *  through a gate there (anyone's); coming back takes a gate at the other end. */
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
/** Whether a lane can be flown right now: only through a jump gate out of a (`gated`), and civilian ships (freight, colony and
 *  survey ships) won't enter a system whose orbit an enemy fleet holds (`avoid`, see war.ts; warships pass `[]`). */
export const laneOpen = (g: Galaxy, a: number, b: number, avoid: readonly number[] = []) => gated(g, a, b) && !avoid.includes(b);
/** The systems on the shortest open path between two systems, both ends included (empty if none). */
export function pathBetween(g: Galaxy, a: number, b: number, avoid: readonly number[] = []): number[] {
  const prev = new Map<number, number>([[a, a]]), todo = [a];
  while (todo.length && !prev.has(b)) {
    const s = todo.shift()!;
    for (const t of laneNeighbours(g, s)) if (!prev.has(t) && laneOpen(g, s, t, avoid)) { prev.set(t, s); todo.push(t); }
  }
  if (!prev.has(b)) return [];
  const path = [b];
  while (path[0] !== a) path.unshift(prev.get(path[0])!);
  return path;
}
/** FTL lane hops between two systems (Infinity if no open path). */
export const hops = (g: Galaxy, a: number, b: number, avoid: readonly number[] = []) => { const p = pathBetween(g, a, b, avoid); return p.length ? p.length - 1 : Infinity; };
/** Months to fly between two planets: across a system, or out to the jump point, along the lanes, and in again. `perHop`:
 *  months per lane (faster freighter classes, HULLS). */
export function travelTime(g: Galaxy, from: number, to: number, avoid: readonly number[] = [], perHop = TRAVEL.perHop): number {
  const a = planetOf(g, from)!, b = planetOf(g, to)!;
  const au = sysOf(from) === sysOf(to) ? Math.abs(a.orbit - b.orbit) : a.orbit + b.orbit;
  return Math.max(1, Math.round(TRAVEL.base + TRAVEL.perAU * au + perHop * hops(g, sysOf(from), sysOf(to), avoid)));
}
