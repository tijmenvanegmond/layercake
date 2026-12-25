// Fleet cover and formations (2026-12-17). Pure, like the rest of the rules.
//
// - Cover: a warship covers the blocks within its class's cover (SHIP_CLASSES[..].cover, narrower in low orbit than in
//   high) either side of its slot (not the opposite block's lane: Tijmen 2026-12-17). A blockade holds only on covered blocks the defenders
//   don't cover back (war.ts sieges): it takes hold of a colony once the ring is sealed, and gaps let freighters and
//   drop pods through. A platform covers FORM.platformCover either side of its block.
// - Fire: a unit only shoots enemies within its cover of its own slot, so spread-out
//   fleets meet at their edges and only the ships there trade fire (war.ts battle).
// - Low orbit is the siege (berths.ts): one ship a slot, over aimed or enemy blocks. High orbit has one behaviour,
//   Auto, for you and every rival, and a fleet there is always one stack (Tijmen 2026-12-17): it comes in as a stack
//   where the lane comes in, closes on the enemy's heaviest stack until it is in reach, and once nothing is left to
//   fight goes to meet the strongest enemy fleet coming in. A fleet on the Blockade stance spreads evenly round the
//   ring instead and holds there. Ships move speedOf(n) slots a month.
import { FORM, SIGHT } from "./data.ts";
import type { Layer } from "./types.ts";
import { ringDist } from "./engine.ts";
import type { Empire } from "./factions.ts";
import { atWarWith, factionOf, shipsOf, sideOf, sides } from "./factions.ts";
import { idxOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { jumpAngle } from "./nav.ts";
import { classOf, isColonyShip, isWorker, jumping, layerOf, overPlanet, platformsOf, unitAttack } from "./war.ts";
import type { Unit, Warship } from "./war.ts";
import { fleetPower } from "./navy.ts";
import { ringSize, slotOf } from "./berths.ts";

/** Blocks a unit covers (and slots it fires across) either side of its slot. */
export const coverRange = (u: Unit): number => (u.platform ? FORM.platformCover : classOf(u).cover[layerOf(u)]);
/** Does a unit over `slot` with cover `r` cover block i of a ring of n? */
export const covers = (n: number, slot: number, r: number, i: number) => ringDist(n, slot, i) <= r;
/** Which blocks of a ring of n these units (all over that planet) cover. A unit not yet given a slot covers them all. */
export function coverMask(units: readonly Unit[], n: number): boolean[] {
  const out: boolean[] = Array(n).fill(false);
  for (const u of units) {
    const s = slotOf(u), r = coverRange(u);
    for (let i = 0; i < n; i++) if (!out[i] && (s === undefined || covers(n, s, r, i))) out[i] = true;
  }
  return out;
}
/** Blocks either side of its slot a unit sees on a ring of n (Tijmen 2026-12-19): the half of the planet facing it
 *  from high orbit, a narrow strip from low orbit. */
export const sightOf = (n: number, layer: Layer) => (layer === 1 ? Math.max(1, Math.floor(n * SIGHT.high)) : SIGHT.low);
/** Which slots of a ring of n these units (all over that planet) see. A unit not yet given a slot sees them all. */
export function sightMask(units: readonly Unit[], n: number): boolean[] {
  const out: boolean[] = Array(n).fill(false);
  for (const u of units) {
    const s = slotOf(u), r = sightOf(n, layerOf(u));
    for (let i = 0; i < n; i++) if (!out[i] && (s === undefined || covers(n, s, r, i))) out[i] = true;
  }
  return out;
}
/** Can unit a fire at unit b (both over one planet with a ring of n)? Within a's reach of its slot (its cover, and no
 *  further than it sees); a unit without a slot is in reach of everything. */
export const inRange = (n: number, a: Unit, b: Unit) => {
  const x = slotOf(a), y = slotOf(b);
  return x === undefined || y === undefined || n <= 0 || ringDist(n, x, y) <= Math.min(coverRange(a), sightOf(n, layerOf(a)));
};

/** Signed shortest step from slot a to slot b on a ring of n (-n/2, n/2]. */
export const offset = (n: number, a: number, b: number) => { const d = (((b - a) % n) + n) % n; return d > n / 2 ? d - n : d; };
const wrap = (n: number, i: number) => ((Math.round(i) % n) + n) % n;
/** Slots a ship moves in a month on a ring of n. */
export const speedOf = (n: number) => Math.max(FORM.minSpeed, Math.round(n / FORM.speed));
/** One month's move from slot `from` toward `to`, the short way round. */
export const stepToward = (n: number, from: number, to: number, speed = speedOf(n)) => {
  const d = offset(n, from, to);
  return wrap(n, from + Math.sign(d) * Math.min(Math.abs(d), speed));
};
/** The block facing direction `a` (radians, map axes; the planet view draws block i at angle pi + 2 pi i / n). */
export const slotFacing = (n: number, a: number) => wrap(n, ((a - Math.PI) / (2 * Math.PI)) * n);
/** Where a ship comes in over `planet` (ring of n): the side facing the jump point of the system it came from, or
 *  (`came` -1 - planet, from a planet of the same system) the side toward the star or away from it. */
export function entrySlot(g: Galaxy, n: number, planet: number, came: number): number {
  if (came >= 0) return slotFacing(n, jumpAngle(g, sysOf(planet), came));
  const from = -1 - came;
  return slotFacing(n, idxOf(from) < idxOf(planet) ? -Math.PI / 2 : Math.PI / 2);
}
/** Where a ship on a trip comes from, for entrySlot: the last system before its target, else the planet it left. */
export function cameFrom(w: Warship): number | undefined {
  const p = w.path;
  if (p && p.length >= 2) return p[p.length - 2];
  const from = w.from ?? w.planet;
  return from !== undefined ? -1 - from : undefined;
}

/** Enemy fleets of `by`'s foes due over `planet` within FORM.warn months: where they come in, and the ships. */
export function incoming(e: Empire, by: string, planet: number): { side: string; slot: number; arrive: number; ships: Warship[] }[] {
  const n = ringSize(e, planet);
  if (!n) return [];
  const out = new Map<string, { side: string; slot: number; arrive: number; ships: Warship[] }>();
  for (const id of sides(e)) {
    if (id === by || !atWarWith(e, by, id)) continue;
    for (const w of shipsOf(e, id)) {
      if (!jumping(w) || isWorker(w) || w.dest !== planet || (w.arrive ?? 0) - e.month > FORM.warn) continue;
      const c = cameFrom(w);
      if (c === undefined) continue;
      const slot = entrySlot(e.galaxy, n, planet, c), k = `${id}:${slot}`;
      const g = out.get(k) ?? { side: id, slot, arrive: w.arrive ?? e.month, ships: [] };
      g.ships.push(w); g.arrive = Math.min(g.arrive, w.arrive ?? e.month);
      out.set(k, g);
    }
  }
  return [...out.values()].sort((a, b) => fleetPower(b.ships) - fleetPower(a.ships) || a.slot - b.slot);
}

/** The slot of the heaviest enemy stack (most attack within one slot of it); ties: nearest to `near`. */
function heaviest(foes: readonly Unit[], n: number, near: number): number {
  let best = -1, score = -1;
  const slots = [...new Set(foes.map((u) => slotOf(u)!))].sort((a, b) => a - b);
  for (const s of slots) {
    const w = foes.reduce((t, u) => t + (ringDist(n, slotOf(u)!, s) <= 1 ? unitAttack(u) : 0), 0);
    if (w > score || (w === score && ringDist(n, near, s) < ringDist(n, near, best))) { best = s; score = w; }
  }
  return best;
}

/** What a fleet in high orbit is doing: its stack closing on an enemy stack, meeting a fleet coming in, or holding; or
 *  (Blockade stance) spread evenly round the ring. */
export type Role = "engage" | "intercept" | "hold" | "blockade";
/** A ship's post in high orbit this month: where it is, where it heads, and why. */
export interface Post { side: string; id: number; fleet?: number; from: number; to: number; role: Role }

/** Evenly round the ring from the slot a0 the first ship holds (it stays put, so the spread doesn't drift); the others
 *  take the posts in their order clockwise from it, and each goes the short way, so a stack fans out both ways. */
function spread(n: number, ships: readonly Warship[], a0: number): { w: Warship; to: number }[] {
  const k = ships.length, cw = (w: Warship) => (((w.slot! - a0) % n) + n) % n;
  return [...ships].sort((a, b) => cw(a) - cw(b) || a.id - b.id).map((w, j) => ({ w, to: wrap(n, a0 + (j * n) / k) }));
}

/** Where every ship in high orbit over `planet` heads this month (Auto; berths.ts moves them there
 *  a step at a time; the planet view draws the moves). Ships without a slot yet are left out,
 *  and so are mining ships and drones, which stay where they work. */
export function highPosts(e: Empire, planet: number): Post[] {
  const n = ringSize(e, planet);
  if (!n) return [];
  const out: Post[] = [];
  for (const id of sides(e)) {
    const ws = shipsOf(e, id).filter((w) => overPlanet(w) === planet && layerOf(w) === 1 && !isWorker(w) && w.slot !== undefined && w.slot < n);
    if (!ws.length) continue;
    const sideAt = new Map<number, string>();
    const foes: Unit[] = sides(e).filter((o) => o !== id && atWarWith(e, id, o))
      .flatMap((o): Unit[] => [...shipsOf(e, o), ...platformsOf(sideOf(e, o))].filter((u) => overPlanet(u) === planet && slotOf(u) !== undefined && slotOf(u)! < n)
        .map((u) => { if (!sideAt.has(slotOf(u)!)) sideAt.set(slotOf(u)!, o); return u; }));
    const groups = new Map<number, Warship[]>();
    for (const w of ws) groups.set(w.fleet ?? -1, [...(groups.get(w.fleet ?? -1) ?? []), w]);
    let comers: ReturnType<typeof incoming> | null = null;
    for (const [fid, gs] of [...groups].sort((a, b) => a[0] - b[0])) {
      // a fleet in high orbit is always one stack (Tijmen 2026-12-17): it moves as one, on its first ship's slot
      const ships = [...gs].sort((a, b) => a.id - b.id), lead = ships[0].slot!;
      if (fid >= 0 && factionOf(e, id)?.navy.find((f) => f.id === fid)?.stance === "blockade") {
        // Blockade stance: spread evenly round the ring and hold there, covering as much of it as the ships can
        out.push(...spread(n, ships, lead).map(({ w, to }) => ({ side: id, id: w.id, fleet: w.fleet, from: w.slot!, to, role: "blockade" as const })));
        continue;
      }
      // aimed at a tile in high orbit (aimFleet): the stack goes to the slot over it and holds there
      const aim = fid >= 0 ? factionOf(e, id)?.navy.find((f) => f.id === fid)?.aim : undefined;
      if (aim?.high && aim.planet === planet && aim.block < n) {
        out.push(...ships.map((w) => ({ side: id, id: w.id, fleet: w.fleet, from: w.slot!, to: aim.block, role: "hold" as const })));
        continue;
      }
      if (ships.every(isColonyShip)) continue; // it waits where it is (or flies round its world, settlers.ts)
      const reach = Math.max(1, Math.min(...ships.map(coverRange)));
      const c = foes.length ? heaviest(foes, n, lead) : undefined;
      let to = lead, role: Role = "hold";
      if (c !== undefined) {
        // close on the enemy's heaviest stack from the side it is on, until every ship reaches it
        // (right across the ring, the two sides go opposite ways round, so they meet rather than chase)
        let d = offset(n, c, lead);
        if (d * 2 === n) d = id < (sideAt.get(c) ?? "") ? d : -d;
        to = Math.abs(d) <= reach ? lead : c + (d < 0 ? -reach : reach);
        role = "engage";
      } else {
        // won (or nobody here): go and meet the strongest fleet coming in, where it comes in
        comers ??= incoming(e, id, planet);
        if (comers.length) { to = comers[0].slot; role = "intercept"; }
      }
      const posts: Post[] = ships.map((w) => ({ side: id, id: w.id, fleet: w.fleet, from: w.slot!, to: wrap(n, to), role }));
      out.push(...posts.map((p) => ({ ...p, side: id })));
    }
  }
  return out;
}
