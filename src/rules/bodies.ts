// Bodies that aren't planets: moons (small worlds settled like any planet), asteroid belts (not settled and not
// entered: mining ships built at a shipyard are assigned to a belt and ship its ore to a depot in that system every
// month; a belt has a few berths shared by everyone) and ring habitats (built at a shipyard, lived in from the
// inside, extended two segments at a time). Pure.
import { BELT, RING } from "./data.ts";
import { apply, check, newGame, rng, settle } from "./engine.ts";
import { planetOf, pid, sysOf, travelTime } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { RESOURCES } from "./types.ts";
import type { GameState, Resource, Stock, SystemPlanet } from "./types.ts";

/** A mining ship. `at`: where it is (a planet or belt id); `belt`: the belt it works, reached at month `arrive`
 *  (absent: idle at `at`, waiting for orders). */
export interface Miner { id: number; at: number; belt?: number; arrive?: number }
type Colonyish = { planet: number; state: GameState };
type Side = { id: string; colonies: Colonyish[]; miners?: Miner[] };

/** What kind of rock a belt is (by its seed): its extra per ship on top of BELT.yield. */
export const beltKind = (p: SystemPlanet) => BELT.extras[p.seed % BELT.extras.length];
/** What one ship working this belt ships every month. */
export function beltYield(p: SystemPlanet): Partial<Stock> {
  const out: Partial<Stock> = { ...BELT.yield };
  for (const [k, v] of Object.entries(beltKind(p).give) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** Every side's ships assigned to this belt (arrived or on the way), by side ("player" or a rival id). */
export function minersOn(sides: Side[], belt: number): { by: string; n: number }[] {
  return sides.map((s) => ({ by: s.id, n: (s.miners ?? []).filter((m) => m.belt === belt).length })).filter((x) => x.n > 0);
}
/** Berths left on a belt. */
export const berthsLeft = (g: Galaxy, sides: Side[], belt: number) => (planetOf(g, belt)?.size ?? 0) - minersOn(sides, belt).reduce((t, x) => t + x.n, 0);

/** The depot a side's miners in this system ship to: its landed colony there with the most in orbit. */
export function beltDepot(side: Side, system: number): Colonyish | null {
  const here = side.colonies.filter((c) => sysOf(c.planet) === system && c.state.phase === "colony");
  if (!here.length) return null;
  const load = (c: Colonyish) => RESOURCES.reduce((t, k) => t + Math.max(0, c.state.orbitStock[k]), 0);
  return here.reduce((a, b) => (load(b) > load(a) ? b : a));
}

/** Why `side` can't send a mining ship to this belt, or null. */
export function checkAssign(g: Galaxy, sides: Side[], side: Side, known: number[], belt: number): string | null {
  const p = planetOf(g, belt);
  if (!p || p.kind !== "belt") return "Not an asteroid belt";
  if (!known.includes(sysOf(belt))) return "Survey this system first";
  if (!beltDepot(side, sysOf(belt))) return "Needs a colony in this system (its depot takes the ore)";
  if (berthsLeft(g, sides, belt) <= 0) return "No berths left on this belt";
  if (!(side.miners ?? []).some((m) => m.belt === undefined)) return "No idle mining ship: build one at a shipyard";
  return null;
}
/** Send the nearest idle mining ship to the belt; it starts work when it arrives. */
export function assignMiner(g: Galaxy, side: Side, belt: number, month: number, avoid: readonly number[] = []): Miner[] {
  const idle = (side.miners ?? []).filter((m) => m.belt === undefined);
  const time = (m: Miner) => (m.at === belt ? 0 : travelTime(g, m.at, belt, avoid));
  const m = idle.reduce((a, b) => (time(b) < time(a) ? b : a));
  return (side.miners ?? []).map((x) => (x === m ? { ...x, belt, arrive: month + time(m) } : x));
}
/** Take one ship off this belt (the one that got there last, or is still on its way): it waits there, idle. */
export function recallMiner(side: Side, belt: number): Miner[] {
  const on = (side.miners ?? []).filter((m) => m.belt === belt);
  if (!on.length) return side.miners ?? [];
  const m = on.reduce((a, b) => ((b.arrive ?? 0) >= (a.arrive ?? 0) ? b : a));
  return (side.miners ?? []).map((x) => (x === m ? { id: x.id, at: belt } : x));
}

/** A month of mining: each ship at its belt ships the belt's yield to the side's depot in that system (research goes
 *  down to the surface). Ships still on their way, or with no landed (or an blockaded) colony in the system, ship nothing. */
export function mineMonth(g: Galaxy, side: Side, month: number): Colonyish[] {
  let colonies = side.colonies;
  for (const m of side.miners ?? []) {
    if (m.belt === undefined || (m.arrive ?? 0) > month) continue;
    const p = planetOf(g, m.belt);
    if (!p) continue;
    const depot = beltDepot({ ...side, colonies }, sysOf(m.belt));
    if (!depot || depot.state.blockaded) continue;
    const stock = { ...depot.state.stock }, orbitStock = { ...depot.state.orbitStock };
    for (const [k, v] of Object.entries(beltYield(p)) as [Resource, number][]) (k === "research" ? stock : orbitStock)[k] += v;
    colonies = colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, stock, orbitStock } } : c));
  }
  return colonies;
}
/** Monthly yield of a side's working ships (on one belt, or all), summed (for the panels). */
export function minerIncome(g: Galaxy, miners: Miner[], month: number, belt?: number): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const m of miners) {
    if (m.belt === undefined || (belt !== undefined && m.belt !== belt) || (m.arrive ?? 0) > month) continue;
    const p = planetOf(g, m.belt);
    if (!p) continue;
    for (const [k, v] of Object.entries(beltYield(p)) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

/** A rival's mining: every BELT.aiEvery months it buys a ship (from its depot there) for a belt in a system it holds,
 *  up to BELT.aiMiners per belt. Its ships fly in from its colony there. */
export function aiMiners(g: Galaxy, sides: Side[], side: Side, known: number[], month: number, turn: number, nextId: number): { colonies: Colonyish[]; miners: Miner[] } | null {
  if ((month + turn) % BELT.aiEvery) return null;
  const systems = new Set(side.colonies.map((c) => sysOf(c.planet)));
  for (const s of systems) {
    const sys = g.systems[s];
    for (let k = 0; k < sys.planets.length; k++) {
      const p = sys.planets[k], belt = pid(s, k);
      if (p.kind !== "belt" || !known.includes(s) || (side.miners ?? []).filter((m) => m.belt === belt).length >= BELT.aiMiners || berthsLeft(g, sides, belt) <= 0) continue;
      const depot = beltDepot(side, s);
      if (!depot || (Object.entries(BELT.miner) as [Resource, number][]).some(([r, v]) => depot.state.orbitStock[r] < v)) continue;
      const orbitStock = { ...depot.state.orbitStock };
      for (const [r, v] of Object.entries(BELT.miner) as [Resource, number][]) orbitStock[r] -= v;
      return { colonies: side.colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, orbitStock } } : c)),
        miners: [...(side.miners ?? []), { id: nextId, at: depot.planet, belt, arrive: month + travelTime(g, depot.planet, belt) }] };
    }
  }
  return null;
}

// ------------------------------------------------------------------ ring habitats
/** A new ring habitat's body, in orbit round planet `at` (its moons' neighbour). */
export function ringBody(g: Galaxy, at: number, seed: number): SystemPlanet {
  const host = planetOf(g, at)!, sys = g.systems[sysOf(at)];
  const k = sys.planets.filter((p) => p.kind === "ring" && p.parent === at % 100).length;
  return { name: `${host.name} Ring${k ? ` ${k + 1}` : ""}`, orbit: host.orbit, zone: host.zone, kind: "ring", planetClass: "ring_habitat", size: 6, seed, parent: at % 100 };
}
/** The ring's colony, ready to live in: fully charted (you built it) and settled on its best ground with RING.pops. */
export function ringColony(p: SystemPlanet, techs: string[]): GameState {
  const g = newGame(p.seed, p.size, p.planetClass);
  let s: GameState = { ...g, techs, blocks: g.blocks.map((b) => ({ ...b, vision: 2 as const })), scansLeft: 0 };
  const r = rng(p.seed);
  const sites = s.blocks.map((_, i) => i).filter((i) => !check(s, { kind: "land", block: i }));
  const at = sites.length ? sites[Math.floor(r() * sites.length)] : 0;
  if (!sites.length) s = { ...s, blocks: s.blocks.map((b, i) => (i === at ? { ...b, terrain: "plains", height: 1 } : b)) };
  s = apply(s, { kind: "land", block: at });
  return settle({ ...s, pops: RING.pops, log: [] });
}
