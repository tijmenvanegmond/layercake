// Survey drones (Tijmen 2026-12-18: "survey satellites should just be little spaceships, and move between planets").
// A drone is a small ship: over a planet it flies round its orbit and sweeps the ground under it on its battery, just
// like the colony ship before it lands (flight.ts); it can fly on to any planet in a system you know. What it sees of a
// world you hold goes on that colony's blocks; of any other world, on your chart of it, which a colony ship arriving
// there starts from. Colony ships carry DRONE.carried of them; a Survey Drone built in an orbit slot launches one there.
import { BODIES, DRONE } from "./data.ts";
import { flightMonth, newShip } from "./flight.ts";
import { bodyOfClass, newGame, satelliteScan, scanWith, settle } from "./engine.ts";
import { colonyOn, withColony } from "./factions.ts";
import type { Empire } from "./factions.ts";
import { pathBetween, planetOf, sysOf, travelTime } from "./galaxy.ts";
import type { ColonyShip, GameState, LogEntry, Vision } from "./types.ts";

export interface Probe {
  id: number;
  /** The planet it is over (or, on a trip, left). */
  planet: number;
  /** Round that planet: where it is, where it flies to, its height and its battery (flight.ts; it never lands). */
  ship: ColonyShip;
  /** Flying on to another planet. */
  trip?: { to: number; depart: number; arrive: number; path: number[] };
}

/** A new drone over block `at` of planet p (low: in low orbit), battery full, charging in p's sunlight. */
export function newProbe(e: Empire, id: number, p: number, at = 0, low = false): Probe {
  return { id, planet: p, ship: { ...newShip(planetOf(e.galaxy, p)?.sun), at, low, battery: DRONE.battery } };
}

/** Planet p as a fresh world (every block unseen), the same each time: what drones over a world you don't hold sweep. */
const worlds = new Map<string, GameState>();
function worldOf(e: Empire, p: number): GameState {
  const pl = planetOf(e.galaxy, p)!, key = `${pl.seed}:${pl.size}:${pl.planetClass}:${pl.sun}`;
  let s = worlds.get(key);
  if (!s) { s = newGame(pl.seed, pl.size, pl.planetClass, pl.sun); worlds.set(key, s); }
  return s;
}
/** World p as your chart shows it: fresh, with what your drones (or a colony ship that flew on) have seen of it. */
export function charted(e: Empire, p: number, s: GameState = worldOf(e, p)): GameState {
  const seen = e.charts[p];
  if (!seen || seen.length !== s.blocks.length) return s;
  return { ...s, blocks: s.blocks.map((b, i) => (seen[i] > b.vision ? { ...b, vision: seen[i] } : b)) };
}
/** Your chart of p with what this state shows of it added. */
export const chartFrom = (e: Empire, p: number, s: GameState): Empire =>
  ({ ...e, charts: { ...e.charts, [p]: s.blocks.map((b, i) => Math.max(b.vision, e.charts[p]?.[i] ?? 0) as Vision) } });

/** Why a drone can't go to planet p, or null. */
export function checkProbeTo(e: Empire, id: number, p: number): string | null {
  const d = e.probes.find((x) => x.id === id), pl = planetOf(e.galaxy, p);
  if (!d) return "No such drone";
  if (!pl) return "No such planet";
  if (!e.known.includes(sysOf(p))) return "Survey this system first";
  if (pl.kind === "gas") return "Gas giants have no surface to scan";
  if (BODIES[bodyOfClass(pl.planetClass)].settle) return "Nothing there to scan";
  if (d.trip ? d.trip.to === p : d.planet === p) return "Already there";
  if (!pathBetween(e.galaxy, sysOf(d.trip ? d.trip.to : d.planet), sysOf(p)).length) return "No jump gate on the way there";
  return null;
}
/** Send a drone on to planet p: it arrives in high orbit over block 0. */
export function sendProbe(e: Empire, id: number, p: number): Empire {
  const why = checkProbeTo(e, id, p);
  if (why) throw new Error(why);
  return { ...e, probes: e.probes.map((d) => {
    if (d.id !== id) return d;
    const from = d.trip ? d.trip.to : d.planet;
    return { ...d, planet: from, ship: { ...d.ship, to: null }, trip: { to: p, depart: e.month, arrive: e.month + travelTime(e.galaxy, from, p), path: pathBetween(e.galaxy, sysOf(from), sysOf(p)) } };
  }) };
}
/** Why a drone can't fly to block k of the planet it is over, or null. */
export function checkProbeFly(e: Empire, id: number, k: number): string | null {
  const d = e.probes.find((x) => x.id === id);
  if (!d) return "No such drone";
  if (d.trip) return "On its way to another world";
  if (k < 0 || k >= charted(e, d.planet, colonyOn(e, d.planet)?.state).blocks.length) return "No such block";
  if (d.ship.at === k && d.ship.to === null) return "Already over this block";
  return null;
}
const patch = (e: Empire, id: number, fn: (d: Probe) => Probe): Empire => ({ ...e, probes: e.probes.map((d) => (d.id === id ? fn(d) : d)) });
export const flyProbe = (e: Empire, id: number, k: number): Empire => patch(e, id, (d) => ({ ...d, ship: { ...d.ship, to: d.ship.at === k ? null : k } }));
export const probeHeight = (e: Empire, id: number, low: boolean): Empire => patch(e, id, (d) => ({ ...d, ship: { ...d.ship, low } }));

/** Your drones' month: launches from your orbit slots join them; drones on a trip arrive; the rest fly round their
 *  world and sweep it (onto your colony there, else onto your chart). Rivals don't fly drones: theirs scan at once. */
export function probesMonth(e: Empire, news: LogEntry[]): Empire {
  let next = e, id = e.nextId;
  // drones built in orbit slots (a Survey Drone order finishing) go up where they were built
  const launched: Probe[] = [];
  for (const c of e.colonies) if (c.state.drones?.length) {
    for (const x of c.state.drones) launched.push(newProbe(e, id++, c.planet, x.block, x.low));
    const { drones: _up, ...st } = c.state;
    next = withColony(next, c.planet, st);
  }
  next = { ...next, nextId: id, probes: [...next.probes, ...launched] };
  const probes: Probe[] = [];
  for (const d0 of next.probes) {
    let d = d0;
    if (d.trip) {
      if (d.trip.arrive > next.month) { probes.push(d); continue; }
      const fresh = newProbe(next, d.id, d.trip.to, 0, d.ship.low);
      d = { ...fresh, ship: { ...fresh.ship, battery: d.ship.battery } };
      news.push({ tick: next.month, text: `Survey drone ${d.id} reached ${planetOf(next.galaxy, d.planet)?.name ?? "its world"}`, kind: "info" });
      // a drone sent to a system you didn't know charts it (what survey ships did)
      const s = sysOf(d.planet);
      if (!next.known.includes(s)) {
        next = { ...next, known: [...next.known, s] };
        news.push({ tick: next.month, text: `Survey drone charted ${next.galaxy.systems[s].name}: ${next.galaxy.systems[s].planets.length} planets`, kind: "good" });
      }
    }
    const mine = colonyOn(next, d.planet);
    const base = mine ? mine.state : charted(next, d.planet);
    const flown = flightMonth({ ...base, ship: d.ship }, (s) => s);
    if (mine) next = withColony(next, d.planet, { ...mine.state, blocks: flown.blocks });
    else if (flown.blocks.some((b, i) => b.vision !== base.blocks[i].vision)) next = chartFrom(next, d.planet, flown);
    probes.push({ ...d, ship: flown.ship! });
  }
  return { ...next, probes };
}

/** A rival's drones don't fly: each scans at once where it goes up, like the satellites they were (wide from high
 *  orbit, deep from low). */
export function droneScans(s: GameState): GameState {
  const blocks = s.blocks.map((b) => ({ ...b }));
  for (const x of s.drones ?? []) scanWith(blocks, satelliteScan(s.techs, x.block, x.low ? 0 : 1));
  const { drones: _up, ...st } = s;
  return settle({ ...st, blocks });
}
