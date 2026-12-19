// The colony ship's flight before it lands (Tijmen 2026-12-18: "a real colony ship phase, it flies around and scans, you
// can move it"; "scans cost battery energy?"). The ship flies along its orbit, sweeping the ground under it, and every
// block it shows for the first time draws on its battery, which the sun recharges. It lands on the block under it.
import { FLIGHT } from "./data.ts";
import { ringDist, scanRadius, see } from "./ring.ts";
import type { Block, ColonyShip, GameState } from "./types.ts";

/** The ship as it comes into orbit over a world with this sunlight (1 = Earth's), battery full. */
export const newShip = (sun?: number): ColonyShip => ({
  at: 0, to: null, low: false, land: false, battery: FLIGHT.battery,
  charge: Math.round(FLIGHT.charge * Math.min(FLIGHT.sunMax, Math.max(FLIGHT.sunMin, sun ?? 1)) * 10) / 10,
});

const layerOf = (sh: ColonyShip) => (sh.low ? 0 : 1);
/** Blocks either side of the ship its sweep reaches, and how deep it sees (1 surface, 2 deposits too). */
export function sweepOf(techs: string[], sh: ColonyShip): { radius: number; depth: 1 | 2 } {
  return sh.low ? { radius: FLIGHT.sweep[0] + scanRadius(techs, 2) - scanRadius([], 2), depth: 2 }
    : { radius: FLIGHT.sweep[1] + scanRadius(techs, 1) - scanRadius([], 1), depth: 1 };
}
/** Blocks a month the ship flies at its height. */
export const speedOf = (sh: ColonyShip) => FLIGHT.speed[layerOf(sh)];
/** Battery a block draws the first time the ship's sweep shows it. */
export const sweepCost = (sh: ColonyShip) => FLIGHT.cost[layerOf(sh)];
/** +1 or -1: the short way round from a to b on a ring of n (clockwise on a tie). */
export const wayRound = (n: number, a: number, b: number) => (((b - a + n) % n) <= n / 2 ? 1 : -1);

/** The ship sweeps the ground under it at `at`: each block it shows for the first time costs battery, nearest first,
 *  until the battery runs flat. Mutates `blocks` (already copied); returns the battery left. */
function sweep(blocks: Block[], techs: string[], sh: ColonyShip, at: number): number {
  const n = blocks.length, { radius, depth } = sweepOf(techs, sh), cost = sweepCost(sh);
  let battery = sh.battery;
  const near = blocks.map((_, i) => i).filter((i) => ringDist(n, i, at) <= radius && blocks[i].vision < depth)
    .sort((a, b) => ringDist(n, a, at) - ringDist(n, b, at));
  for (const i of near) {
    if (battery < cost) break;
    see(blocks, i, depth); battery -= cost;
  }
  return Math.round(battery * 10) / 10;
}

/** Why the ship can't fly there, or null. */
export function checkFly(s: GameState, block: number, land = false): string | null {
  if (s.phase !== "orbit" || !s.ship) return "No colony ship in orbit";
  if (!s.blocks[block]) return "No such block";
  if (!land && s.ship.at === block && s.ship.to === null) return "Already over this block";
  if (land && s.ship.descent !== undefined && s.ship.at === block) return "Already coming down here";
  return null;
}
/** The ship back in its orbit, no longer coming down. */
export function aloft(sh: ColonyShip): ColonyShip {
  const out = { ...sh };
  delete out.descent;
  return out;
}
/** Fly to a block (and land there): a ship coming down climbs back and goes. */
export const fly = (s: GameState, block: number, land = false): GameState =>
  ({ ...s, ship: { ...aloft(s.ship!), to: block === s.ship!.at && !land ? null : block, land } });
export const altitude = (s: GameState, low: boolean): GameState => ({ ...s, ship: { ...s.ship!, low } });
/** How far down the ship is, 0 (in its orbit) to 1 (on the ground), `phase` (0-1) into the month. */
export function descended(sh: ColonyShip, phase = 0): number {
  if (sh.descent === undefined) return 0;
  const months = FLIGHT.descent[layerOf(sh)];
  return Math.min(1, Math.max(0, (months - sh.descent + phase) / months));
}

/** The ship over block k at once (rivals and built ring habitats land where they like, without the flight). */
export const hoverOver = (s: GameState, k: number): GameState => (s.ship ? { ...s, ship: { ...s.ship, at: k, to: null } } : s);

/** A month in orbit: the battery recharges, the ship sweeps where it is, then flies up to its speed toward its target,
 *  sweeping each block it passes over. Arrived with `land` set, it starts coming down (FLIGHT.descent months, no
 *  sweeping on the way), and once down `touchdown` lands it (actions.ts, passed in so this module needs nothing of the
 *  build rules). */
export function flightMonth(s: GameState, touchdown: (s: GameState, block: number) => GameState): GameState {
  const n = s.blocks.length, blocks = s.blocks.map((b) => ({ ...b }));
  let sh: ColonyShip = { ...s.ship!, battery: Math.min(FLIGHT.battery, s.ship!.battery + s.ship!.charge) };
  if (sh.descent !== undefined) {
    const down: GameState = { ...s, ship: { ...sh, descent: sh.descent - 1 } };
    return sh.descent <= 1 ? touchdown(down, sh.at) : down;
  }
  sh = { ...sh, battery: sweep(blocks, s.techs, sh, sh.at) };
  for (let k = 0; k < speedOf(sh) && sh.to !== null && sh.at !== sh.to; k++) {
    const at = (sh.at + wayRound(n, sh.at, sh.to) + n) % n;
    sh = { ...sh, at };
    sh = { ...sh, battery: sweep(blocks, s.techs, sh, at) };
  }
  const there = sh.to !== null && sh.at === sh.to;
  return { ...s, blocks, ship: there ? { ...sh, to: null, ...(sh.land ? { descent: FLIGHT.descent[layerOf(sh)] } : {}) } : sh };
}
