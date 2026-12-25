// Survey drones (Tijmen 2026-12-18: "survey satellites should just be little spaceships, and move between planets").
// A drone is a small ship: over a planet it flies round its orbit and sweeps the ground under it on its battery, just
// like the colony ship before it lands (flight.ts); it can fly on to any planet in a system you know. What it sees of a
// world you hold goes on that colony's blocks; of any other world, on your chart of it, which a colony ship arriving
// there starts from. It is a ship like the rest (war.ts, SHIP_CLASSES.probe; Tijmen 2026-12-25), so it takes the gates,
// can jump, be escorted and be shot down; what a Probe adds is its flight round the world, which places the ship in its
// slot and orbit. Colony ships carry DRONE.carried of them; a Survey Drone built in an orbit slot launches one there.
import { BODIES, DRONE } from "./data.ts";
import { flightMonth, newShip } from "./flight.ts";
import { bodyOfClass, newGame, satelliteScan, scanWith, settle } from "./engine.ts";
import { colonyOn, withColony } from "./factions.ts";
import type { Empire, Faction } from "./factions.ts";
import { planetOf, sysOf } from "./galaxy.ts";
import { headedFor } from "./bodies.ts";
import { jumpAlone } from "./jump.ts";
import type { ColonyShip, GameState, Layer, LogEntry, Vision } from "./types.ts";
import { jumping, layerOf, newWarship, overPlanet, steerShips } from "./war.ts";

export interface Probe {
  /** Its ship's, in your `warships`. */
  id: number;
  /** The planet it flies round (or, on a trip, flew round last). */
  planet: number;
  /** Round that planet: where it is, where it flies to, its height and its battery (flight.ts; it never lands). */
  ship: ColonyShip;
}

/** A drone's flight as it starts round planet p, over block `at` (low: in low orbit), battery full, charging in p's sunlight. */
const flightOver = (e: Empire, p: number, at = 0, low = false): ColonyShip => ({ ...newShip(planetOf(e.galaxy, p)?.sun), at, low, battery: DRONE.battery });
/** A new drone of yours goes up over block `at` of planet p. */
export function launch(e: Empire, p: number, at = 0, low = false): Empire {
  const id = e.nextId;
  return { ...e, nextId: id + 1, probes: [...e.probes, { id, planet: p, ship: flightOver(e, p, at, low) }], warships: [...e.warships, { ...newWarship(id, sysOf(p), p, low ? 0 : 1, "probe"), slot: at }] };
}
/** A drone's ship. */
export const droneShip = (e: Pick<Empire, "warships">, d: Pick<Probe, "id">) => e.warships.find((w) => w.id === d.id);
/** Drones sit in the slot and orbit their flight has them in (once they are where they go). */
export function seatDrones<F extends Pick<Faction, "probes" | "warships">>(f: F): F {
  if (!f.probes.length) return f;
  const at = new Map(f.probes.map((d) => [d.id, d]));
  let changed = false;
  const warships = f.warships.map((w) => {
    const d = w.cls === "probe" && !jumping(w) ? at.get(w.id) : undefined, layer: Layer = d?.ship.low ? 0 : 1;
    if (!d || overPlanet(w) !== d.planet || (w.slot === d.ship.at && layerOf(w) === layer)) return w;
    changed = true;
    return { ...w, slot: d.ship.at, layer };
  });
  return changed ? { ...f, warships } : f;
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
  const w = droneShip(e, d);
  if (w && headedFor(w) === p) return "Already there";
  return null;
}
/** Send a drone on to planet p, from where it is (also one under way); it comes in like any ship.
 *  `jump`: it jumps there on fuel (jump.ts). */
export function sendProbe(e: Empire, id: number, p: number, jump = false): Empire {
  const why = checkProbeTo(e, id, p);
  if (why) throw new Error(why);
  const next = { ...patch(e, id, (d) => ({ ...d, ship: { ...d.ship, to: null } })), warships: steerShips(e.galaxy, e.warships, new Set([id]), sysOf(p), e.month, p) };
  return jump ? jumpAlone(next, id) : next;
}
/** Why a drone can't fly to block k of the planet it is over, or null. */
export function checkProbeFly(e: Empire, id: number, k: number): string | null {
  const d = e.probes.find((x) => x.id === id);
  if (!d) return "No such drone";
  const w = droneShip(e, d);
  if (w && jumping(w)) return "On its way to another world";
  if (k < 0 || k >= charted(e, d.planet, colonyOn(e, d.planet)?.state).blocks.length) return "No such block";
  if (d.ship.at === k && d.ship.to === null) return "Already over this block";
  return null;
}
const patch = (e: Empire, id: number, fn: (d: Probe) => Probe): Empire => ({ ...e, probes: e.probes.map((d) => (d.id === id ? fn(d) : d)) });
export const flyProbe = (e: Empire, id: number, k: number): Empire => patch(e, id, (d) => ({ ...d, ship: { ...d.ship, to: d.ship.at === k ? null : k } }));
export const probeHeight = (e: Empire, id: number, low: boolean): Empire => seatDrones(patch(e, id, (d) => ({ ...d, ship: { ...d.ship, low } })));

/** Your drones' month: launches from your orbit slots join them; drones on a trip arrive; the rest fly round their
 *  world and sweep it (onto your colony there, else onto your chart). Rivals don't fly drones: theirs scan at once. */
export function probesMonth(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  // drones built in orbit slots (a Survey Drone order finishing) go up where they were built
  for (const c of e.colonies) if (c.state.drones?.length) {
    const { drones, ...st } = c.state;
    next = withColony(next, c.planet, st);
    for (const x of drones) next = launch(next, c.planet, x.block, x.low);
  }
  if (!next.probes.length) return next;
  const probes: Probe[] = [];
  for (const d0 of next.probes) {
    const w = droneShip(next, d0);
    if (!w) continue; // shot down
    if (jumping(w)) { probes.push(d0); continue; }
    let d = d0;
    if (overPlanet(w) !== d.planet) {
      const planet = overPlanet(w), at = w.slot !== undefined && w.slot >= 0 && w.slot < planetOf(next.galaxy, planet)!.size ? w.slot : 0;
      d = { ...d, planet, ship: { ...flightOver(next, planet, at, d.ship.low), battery: d.ship.battery } };
      news.push({ tick: next.month, text: `Survey drone ${d.id} reached ${planetOf(next.galaxy, planet)?.name ?? "its world"}`, kind: "info" });
      // a drone sent to a system you didn't know charts it (what survey ships did)
      const s = sysOf(planet);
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
  return seatDrones({ ...next, probes });
}

/** A rival's drones don't fly: each scans at once where it goes up, like the satellites they were (wide from high
 *  orbit, deep from low). */
export function droneScans(s: GameState): GameState {
  const blocks = s.blocks.map((b) => ({ ...b }));
  for (const x of s.drones ?? []) scanWith(blocks, satelliteScan(s.techs, x.block, x.low ? 0 : 1));
  const { drones: _up, ...st } = s;
  return settle({ ...st, blocks });
}
