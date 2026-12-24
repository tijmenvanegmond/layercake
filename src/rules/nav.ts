// System navigation: where ships are inside a system, and how long it takes to get through one. Pure.
//
// Each system is drawn (and flown) as a disc: planets orbit NAV.orbitMin..orbitMax out from the star, on a log scale of
// their AU, and every FTL lane ends at a jump point on the rim (NAV.jumpR), in the direction of the system it leads to.
// A trip between systems is a chain of segments: out from the planet to the jump point, along the lane, across every
// system on the way (jump point to jump point), and in from the last jump point to the planet. A trip inside a system
// goes straight from orbit to orbit. A lane without a jump gate is a long flight between the stars; one with a gate has no flight
// at all: the ship goes from the orbit outside the gate ring to the middle of it, and out from the middle of the ring at the
// far end, half the lane's month each (galaxy.ts laneMonths). Times are in months; warships use them (rounded up), civilian ships keep their own
// travel times and only borrow the shape to be drawn.
import { NAV, SHIP_CLASSES } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { gated, idxOf, laneMonths, pathBetween, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";

/** Log of the innermost and outermost orbits in a system (moons, belts and a ringworld come after the planets in the list). */
export function orbitSpan(ps: readonly { orbit: number }[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const p of ps) { const l = Math.log(p.orbit); if (l < lo) lo = l; if (l > hi) hi = l; }
  return [lo, hi];
}
/** A planet's distance from its star on the system map. */
export function orbitRadius(g: Galaxy, planet: number): number {
  const ps = g.systems[sysOf(planet)]?.planets ?? [];
  const p = ps[idxOf(planet)];
  if (!p) return NAV.typicalR;
  const [lo, hi] = orbitSpan(ps);
  return NAV.orbitMin + (hi > lo ? (Math.log(p.orbit) - lo) / (hi - lo) : 0.5) * (NAV.orbitMax - NAV.orbitMin);
}
/** The direction (radians, map axes) of the jump point in system `s` that leads to system `n`. */
export function jumpAngle(g: Galaxy, s: number, n: number): number {
  const a = g.pos[s], b = g.pos[n];
  return Math.atan2(Math.sin(b.a) * b.r - Math.sin(a.a) * a.r, Math.cos(b.a) * b.r - Math.cos(a.a) * a.r);
}

/** Where a ship can be inside a system: over a planet (unknown: somewhere typical), or at a jump point. */
export type NavPoint = { kind: "planet"; planet?: number } | { kind: "jump"; toward: number };
/** One stretch of a trip: inside system `sys` from a to b, or along the lane between two systems (`sys` null). `gate`: through
 *  the ring at the jump point a (= b) of `sys`, "in" from its outside orbit to the middle or "out" the other way. */
export interface Seg { sys: number | null; lane?: [number, number]; gate?: "in" | "out"; a: NavPoint; b: NavPoint; t0: number; t1: number }

/** How much slower than a frigate these ships go (they keep together, at the slowest one's pace). */
export const paceOf = (ships: readonly { cls?: ShipClass }[] = []) =>
  Math.max(SHIP_CLASSES.frigate.perHop, ...ships.map((w) => SHIP_CLASSES[w.cls ?? "frigate"].perHop)) / SHIP_CLASSES.frigate.perHop;
const perUnit = NAV.cross / (2 * NAV.jumpR);
const radius = (g: Galaxy, p?: number) => (p === undefined ? NAV.typicalR : orbitRadius(g, p));
const angleGap = (a: number, b: number) => { const d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; };

/** The segments of a trip along `path` (systems, both ends included), from planet `from` to planet `to` (either may be
 *  unknown), for these ships. `lane` overrides their pace along a lane (civilian ships). */
export function navSegs(g: Galaxy, path: readonly number[], from?: number, to?: number, ships: readonly { cls?: ShipClass }[] = [], lane?: number): { segs: Seg[]; total: number } {
  const segs: Seg[] = [];
  if (!path.length) return { segs, total: 0 };
  const k = paceOf(ships), hop = lane ?? SHIP_CLASSES.frigate.perHop * k; // months a lane, before gates
  let t = 0;
  const push = (s: Omit<Seg, "t0" | "t1">, dt: number) => { segs.push({ ...s, t0: t, t1: t + dt }); t += dt; };
  if (path.length === 1) {
    push({ sys: path[0], a: { kind: "planet", planet: from }, b: { kind: "planet", planet: to } }, Math.abs(radius(g, from) - radius(g, to)) * perUnit * k);
    return { segs, total: t };
  }
  const n = path.length;
  push({ sys: path[0], a: { kind: "planet", planet: from }, b: { kind: "jump", toward: path[1] } }, (NAV.jumpR - radius(g, from)) * perUnit * k);
  for (let i = 0; i < n - 1; i++) {
    const here: NavPoint = { kind: "jump", toward: path[i + 1] }, there: NavPoint = { kind: "jump", toward: path[i] }, months = laneMonths(g, path[i], path[i + 1], hop);
    if (gated(g, path[i], path[i + 1])) {
      push({ sys: path[i], gate: "in", a: here, b: here }, months / 2);
      push({ sys: path[i + 1], gate: "out", a: there, b: there }, months / 2);
    } else push({ sys: null, lane: [path[i], path[i + 1]], a: here, b: there }, months);
    if (i + 1 < n - 1) {
      const s = path[i + 1], chord = 2 * NAV.jumpR * Math.sin(angleGap(jumpAngle(g, s, path[i]), jumpAngle(g, s, path[i + 2])) / 2);
      push({ sys: s, a: { kind: "jump", toward: path[i] }, b: { kind: "jump", toward: path[i + 2] } }, chord * perUnit * k);
    }
  }
  push({ sys: path[n - 1], a: { kind: "jump", toward: path[n - 2] }, b: { kind: "planet", planet: to } }, (NAV.jumpR - radius(g, to)) * perUnit * k);
  return { segs, total: t };
}

/** Whole months a warship trip takes: 0 for a short hop inside a system (instant), else at least one. */
export function navMonths(total: number, sameSystem: boolean): number {
  if (sameSystem && total < NAV.instant) return 0;
  return Math.max(1, Math.ceil(total - 0.15));
}

/** Where a trip stands `elapsed` months after it left, when the whole trip takes `months` (the segments are stretched
 *  to fit): the segment, and how far along it (0..1). */
export function navAt(plan: { segs: Seg[]; total: number }, elapsed: number, months: number): { seg: Seg; f: number } | null {
  if (!plan.segs.length) return null;
  const t = Math.max(0, Math.min(1, elapsed / Math.max(1e-9, months))) * plan.total;
  const seg = plan.segs.find((s) => t <= s.t1 + 1e-9) ?? plan.segs[plan.segs.length - 1];
  return { seg, f: seg.t1 > seg.t0 ? Math.min(1, Math.max(0, (t - seg.t0) / (seg.t1 - seg.t0))) : 1 };
}

/** A trip already under way: where it set off, when, and the systems it goes through. */
export interface Trip { path: readonly number[]; from?: number; dest?: number; depart: number; arrive: number }
/** A new course for ships `month - depart` months into a trip: from where they are now, to planet `dest` in system `to`,
 *  on or back along the lane they are in, whichever is quicker. `depart` of the new trip lies so far back that they
 *  carry on from the spot they are at. */
export function reroute(g: Galaxy, was: Trip, to: number, dest: number | undefined, ships: readonly { cls?: ShipClass }[], month: number): Trip {
  const perHop = SHIP_CLASSES.frigate.perHop * paceOf(ships), plan = navSegs(g, was.path, was.from, was.dest, ships);
  const here = navAt(plan, month - was.depart, was.arrive - was.depart)!, now = here.seg.t0 + here.f * (here.seg.t1 - here.seg.t0);
  const trip = (path: number[], from: number | undefined, spent: (p: { segs: Seg[]; total: number }) => number): Trip => {
    const next = navSegs(g, path, from, dest, ships), t = Math.min(spent(next), next.total);
    return { path, from, dest, depart: month - t, arrive: Math.max(month + 1, Math.ceil(month - t + next.total - 0.15)) };
  };
  const lane = here.seg.lane, on = was.path.indexOf(lane ? lane[1] : here.seg.sys!);
  const ahead = trip([...was.path.slice(0, on), ...pathBetween(g, was.path[on], to, [], perHop)], was.from, () => now);
  if (!lane) return ahead;
  const back = trip([lane[1], ...pathBetween(g, lane[0], to, [], perHop)], undefined, (p) => p.segs[1].t0 + (1 - here.f) * laneMonths(g, lane[1], lane[0], perHop));
  return back.arrive < ahead.arrive ? back : ahead;
}
