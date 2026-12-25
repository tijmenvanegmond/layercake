// Jumping without a gate (Tijmen 2026-12-24: "ship jumping a later game thing, for a special jumpfuel unit"). Pure.
//
// - Every ship flies (war.ts jumpShips), slowly where no gate stands. With the Jump Drive (JUMP.tech) ships in high orbit
//   can jump instead: they charge a month in their slot, where they can be shot and fight on, and then are at once over a
//   world of any charted system, however far, past everything in between.
// - A jump burns jump fuel for every lane between the two systems, gates or not: each ship its class's `fuel` a lane. It comes from
//   the depots of the side's colonies in the system the ships leave, or they can't jump.
// - Fuel is made by Fuel Refineries, lifted into a tank of its own in every depot, and hauled like any other good: a depot
//   with warships over it asks for some (logistics.ts asksOf).
// - Freighters keep to flying. Only one that carries food to troops who would starve before it got there jumps, if its
//   class can and its side lets it (Faction.jumpFreight; logistics.ts dispatch).
import { JUMP, SHIP_CLASSES } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { empireTechs, landed, r2 } from "./factions.ts";
import type { Colony, Empire } from "./factions.ts";
import { laneNeighbours, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { berth } from "./berths.ts";
import { members } from "./navy.ts";
import { anchorIn, flying, jumping, jumpShips, stayPut } from "./war.ts";
import type { Warship } from "./war.ts";

/** Lanes between two systems the shortest way, whether gates stand on them or not. */
export function lanesApart(g: Galaxy, a: number, b: number): number {
  let ring = [a], n = 0;
  for (const seen = new Set(ring); ring.length && !ring.includes(b); n++) {
    ring = [...new Set(ring.flatMap((s) => laneNeighbours(g, s)))].filter((s) => !seen.has(s));
    for (const s of ring) seen.add(s);
  }
  return n;
}
/** Fuel these ships burn to jump from one system to another. */
export const jumpFuel = (g: Galaxy, a: number, b: number, ships: readonly { cls?: ShipClass }[]) =>
  ships.reduce((t, w) => t + SHIP_CLASSES[w.cls ?? "frigate"].fuel, 0) * lanesApart(g, a, b);
const tanks = (cols: readonly Colony[], s: number) => cols.filter((c) => landed(c) && sysOf(c.planet) === s && !c.state.blockaded);
/** Fuel a side's depots in a system hold. */
export const fuelIn = (cols: readonly Colony[], s: number) => tanks(cols, s).reduce((t, c) => t + c.state.orbitStock.fuel, 0);
/** Take fuel out of the depots of a system, the fullest first. */
export function burnFuel(cols: readonly Colony[], s: number, n: number): Colony[] {
  const take = new Map<number, number>();
  for (const c of tanks(cols, s).sort((a, b) => b.state.orbitStock.fuel - a.state.orbitStock.fuel)) { const x = Math.min(n, c.state.orbitStock.fuel); n -= x; take.set(c.planet, x); }
  return cols.map((c) => (take.get(c.planet) ? { ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, fuel: r2(c.state.orbitStock.fuel - take.get(c.planet)!) } } } : c));
}
export const knowsJump = (f: Pick<Empire, "colonies">) => empireTechs(f).includes(JUMP.tech);
/** Can a side bring an army to one of these systems by jumping: it knows how, and has fuel in one system to take JUMP.army
 *  worth of ships (class fuel) from there? */
export const jumpReady = (g: Galaxy, colonies: Colony[], to: Iterable<number>) => knowsJump({ colonies })
  && [...new Set(colonies.filter(landed).map((c) => sysOf(c.planet)))].some((a) => fuelIn(colonies, a) >= JUMP.army * Math.min(...[...to].map((b) => lanesApart(g, a, b))));

/** Why a fleet can't jump to a system, or null. */
export const checkJump = (e: Empire, fleet: number, to: number): string | null => checkJumpOf(e, members(e.warships, fleet), to);
/** Why these ships (in orbit together) can't jump to a system, or null. */
export function checkJumpOf(e: Empire, ships: readonly Warship[], to: number): string | null {
  if (!ships.length) return "No such fleet";
  if (!knowsJump(e)) return "Research the Jump Drive first";
  if (!e.known.includes(to)) return "Survey that system first";
  if (ships.some(flying)) return "Under way: it can jump once it is in orbit";
  if (ships.some(jumping)) return "It is setting off: stop it first";
  const from = ships[0].at;
  if (from === to) return "It is there already: it flies inside a system";
  const need = jumpFuel(e.galaxy, from, to, ships), have = Math.floor(fuelIn(e.colonies, from));
  return have < need ? `Needs ${need} jump fuel in your depots at ${e.galaxy.systems[from].name}, there is ${have}` : null;
}
/** Jump a fleet to a system: it holds there, over `planet` (default: your colony there, else an enemy one). */
export function jumpFleet(e: Empire, fleet: number, to: number, planet?: number): Empire {
  const why = checkJump(e, fleet, to);
  if (why) throw new Error(why);
  const ships = members(e.warships, fleet), dest = planet ?? anchorIn(to, e.colonies, e.rivals.filter((r) => r.war).flatMap((r) => r.colonies));
  const navy = e.navy.map((f) => (f.id === fleet ? { ...f, order: { kind: "hold" as const }, repairing: false, route: undefined, aim: undefined } : f));
  return berth({ ...e, navy, ...charge(e, ships, dest, e.month, e.galaxy) });
}
/** A ship in no fleet (a mining ship, a drone) that set course for another system jumps there instead, if it can. */
export function jumpAlone(e: Empire, id: number): Empire {
  const w = e.warships.find((x) => x.id === id);
  if (!w || !jumping(w) || w.jump || w.to === w.at || w.dest === undefined) return e;
  const still = stayPut(w), why = checkJumpOf(e, [still], w.to!);
  if (why) throw new Error(why);
  return { ...e, ...charge({ colonies: e.colonies, warships: e.warships.map((x) => (x === w ? still : x)) }, [still], w.dest, e.month, e.galaxy) };
}
/** These ships (over one planet, with the fuel at hand) charge up and jump to `planet`: the side's ships and colonies after. */
export function charge(f: { colonies: Colony[]; warships: Warship[] }, ships: readonly Warship[], planet: number, month: number, g: Galaxy): { warships: Warship[]; colonies: Colony[] } {
  const ids = new Set(ships.map((w) => w.id)), from = ships[0].at, to = sysOf(planet);
  const warships = jumpShips(g, f.warships, ids, to, month, planet, 1).map((w) => (ids.has(w.id) && jumping(w) ? { ...w, jump: true as const, arrive: month + JUMP.charge, path: [from, to] } : w));
  return { warships, colonies: burnFuel(f.colonies, from, jumpFuel(g, from, to, ships)) };
}
