// Bodies that aren't planets: moons (small worlds settled like any planet), asteroid belts (mined, not settled: a
// mining rig on a chunk ships its rock to a depot in the system every month, and any faction can rig any free chunk)
// and ring habitats (built at a shipyard, lived in from the inside, extended two segments at a time). Pure.
import { BELT, RING } from "./data.ts";
import { apply, check, newGame, rng, settle } from "./engine.ts";
import { pid, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { RESOURCES } from "./types.ts";
import type { Block, GameState, Resource, Stock, SystemPlanet } from "./types.ts";

/** A mining rig on one chunk of an asteroid belt (a planet id of kind "belt"). */
export interface Rig { belt: number; chunk: number }
type Colonyish = { planet: number; state: GameState };
type Side = { id: string; colonies: Colonyish[]; rigs?: Rig[] };

const beltMemo = new Map<string, GameState>();
/** The belt's chunks, as a ring of blocks (fixed by its seed, fully charted: rock and what is inside both show). */
export function beltState(p: SystemPlanet): GameState {
  const key = `${p.seed}:${p.size}`;
  let s = beltMemo.get(key);
  if (!s) {
    const g = newGame(p.seed, p.size, p.planetClass);
    s = { ...g, blocks: g.blocks.map((b) => ({ ...b, vision: 2 as const })), scansLeft: 0 };
    beltMemo.set(key, s);
  }
  return s;
}

/** What a chunk ships every month while rigged: by its rock, plus what is inside it. */
export function chunkYield(b: Block): Partial<Stock> {
  const out: Partial<Stock> = { ...(BELT.yield[b.terrain] ?? BELT.yield.rock) };
  for (const [k, v] of Object.entries(BELT.deposit[b.deposit] ?? {}) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
export const yieldWorth = (y: Partial<Stock>) => Object.values(y).reduce((t, v) => t + (v ?? 0), 0);

/** Every rig on this belt, by side ("player" or a rival id). */
export function rigsOn(sides: Side[], belt: number): { by: string; chunk: number }[] {
  return sides.flatMap((s) => (s.rigs ?? []).filter((r) => r.belt === belt).map((r) => ({ by: s.id, chunk: r.chunk })));
}
/** The depot a side's rigs in this system ship to (and are paid from): its landed colony there with the most in orbit. */
export function rigDepot(side: Side, system: number): Colonyish | null {
  const here = side.colonies.filter((c) => sysOf(c.planet) === system && c.state.phase === "colony");
  if (!here.length) return null;
  const load = (c: Colonyish) => RESOURCES.reduce((t, k) => t + Math.max(0, c.state.orbitStock[k]), 0);
  return here.reduce((a, b) => (load(b) > load(a) ? b : a));
}

/** Why `side` can't put a rig on this chunk, or null. `known`: the systems it has charted. */
export function checkRig(g: Galaxy, sides: Side[], side: Side, known: number[], belt: number, chunk: number): string | null {
  const p = planetOf(g, belt);
  if (!p || p.kind !== "belt") return "Not an asteroid belt";
  if (!known.includes(sysOf(belt))) return "Survey this system first";
  if (chunk < 0 || chunk >= p.size) return "No such chunk";
  const on = rigsOn(sides, belt).find((r) => r.chunk === chunk);
  if (on) return on.by === side.id ? "Your rig is already on it" : "Someone else's rig is on it";
  const depot = rigDepot(side, sysOf(belt));
  if (!depot) return "Needs a colony in this system (its depot runs the rigs)";
  if (depot.state.blockaded) return "Blockaded: no freighters can reach the belt";
  const short = (Object.entries(BELT.rig) as [Resource, number][]).find(([k, v]) => depot.state.orbitStock[k] < v);
  return short ? `Needs ${short[1]} ${short[0]} in orbit at ${planetOf(g, depot.planet)?.name ?? "the depot"}` : null;
}
/** Put a rig on a chunk: paid from the system's depot. Returns the side's new colonies and rigs. */
export function addRig(side: Side, belt: number, chunk: number): { colonies: Colonyish[]; rigs: Rig[] } {
  const depot = rigDepot(side, sysOf(belt))!;
  const orbitStock = { ...depot.state.orbitStock };
  for (const [k, v] of Object.entries(BELT.rig) as [Resource, number][]) orbitStock[k] -= v;
  return { colonies: side.colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, orbitStock } } : c)), rigs: [...(side.rigs ?? []), { belt, chunk }] };
}
export const dropRig = (side: Side, belt: number, chunk: number): Rig[] => (side.rigs ?? []).filter((r) => r.belt !== belt || r.chunk !== chunk);

/** A month of mining: each rig ships its chunk's yield to the side's depot in that system (research goes down to the
 *  surface). A rig with no landed colony left in the system, or a blockaded one, ships nothing. */
export function mineMonth(g: Galaxy, side: Side): Colonyish[] {
  let colonies = side.colonies;
  for (const r of side.rigs ?? []) {
    const p = planetOf(g, r.belt);
    if (!p) continue;
    const depot = rigDepot({ ...side, colonies }, sysOf(r.belt));
    if (!depot || depot.state.blockaded) continue;
    const y = chunkYield(beltState(p).blocks[r.chunk]);
    const stock = { ...depot.state.stock }, orbitStock = { ...depot.state.orbitStock };
    for (const [k, v] of Object.entries(y) as [Resource, number][]) (k === "research" ? stock : orbitStock)[k] += v;
    colonies = colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, stock, orbitStock } } : c));
  }
  return colonies;
}
/** Monthly yield of a side's rigs, summed (for the panels). */
export function rigIncome(g: Galaxy, rigs: Rig[], belt?: number): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const r of rigs) {
    if (belt !== undefined && r.belt !== belt) continue;
    const p = planetOf(g, r.belt);
    if (!p) continue;
    for (const [k, v] of Object.entries(chunkYield(beltState(p).blocks[r.chunk])) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  }
  return out;
}

/** A rival's rigs: every BELT.aiEvery months it rigs the richest free chunk of a belt in a system it holds, up to BELT.aiRigs per belt. */
export function aiRigs(g: Galaxy, sides: Side[], side: Side, known: number[], month: number, turn: number): { colonies: Colonyish[]; rigs: Rig[] } | null {
  if ((month + turn) % BELT.aiEvery) return null;
  const systems = new Set(side.colonies.map((c) => sysOf(c.planet)));
  for (const s of systems) {
    const sys = g.systems[s];
    for (let k = 0; k < sys.planets.length; k++) {
      const p = sys.planets[k], belt = pid(s, k);
      if (p.kind !== "belt" || (side.rigs ?? []).filter((r) => r.belt === belt).length >= BELT.aiRigs) continue;
      const blocks = beltState(p).blocks;
      const free = blocks.map((_, i) => i).filter((i) => !checkRig(g, sides, side, known, belt, i));
      if (!free.length) continue;
      const best = free.reduce((a, b) => (yieldWorth(chunkYield(blocks[b])) > yieldWorth(chunkYield(blocks[a])) ? b : a));
      return addRig(side, belt, best);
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
