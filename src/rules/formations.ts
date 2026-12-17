// Fleet cover and formations (2026-12-17). Pure, like the rest of the rules.
//
// - Cover: a warship covers the blocks within its class's cover (SHIP_CLASSES[..].cover, narrower in low orbit than in
//   high) either side of its slot and of its slot's lane partner. A blockade holds only on covered blocks the defenders
//   don't cover back (war.ts sieges): it takes hold of a colony once the ring is sealed, and gaps let freighters and
//   drop pods through. A platform covers FORM.platformCover either side of its block.
// - Fire: a unit only shoots enemies within its cover of its own slot (ring distance, no lane partner), so spread-out
//   fleets meet at their edges and only the ships there trade fire (war.ts battle).
// - Low orbit is the siege (berths.ts): one ship a slot, over aimed or enemy blocks. In high orbit each fleet keeps a
//   formation (Fleet.formation): Stack (one slot, every gun on the target), Line (side by side), Blockade (spread
//   evenly round the ring), or Auto (the default, and what rivals fly): arrive as a stack where the lane comes in, fan
//   out to pincer the heaviest enemy stack from both flanks, and once nothing is left to fight spread out to blockade,
//   sending groups to meet enemy fleets coming in. Ships move FORM speed slots a month toward their post, so a change
//   of formation takes about a month.
import { FORM } from "./data.ts";
import { mateOf, ringDist } from "./engine.ts";
import type { Empire } from "./factions.ts";
import { atWarWith, factionOf, shipsOf, sideOf, sides } from "./factions.ts";
import { idxOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { jumpAngle } from "./nav.ts";
import { classOf, flying, layerOf, overPlanet, platformsOf, unitAttack } from "./war.ts";
import type { Unit, Warship } from "./war.ts";
import { fleetPower } from "./navy.ts";
import { ringSize, slotOf } from "./berths.ts";

export type Formation = "auto" | "stack" | "line" | "blockade";
export const FORMATIONS: Formation[] = ["auto", "stack", "line", "blockade"];
/** A fleet's formation in high orbit (default Auto). */
export const formationOf = (f: { formation?: Formation } | undefined): Formation => f?.formation ?? "auto";

/** Blocks a unit covers (and slots it fires across) either side of its slot. */
export const coverRange = (u: Unit): number => (u.platform ? FORM.platformCover : classOf(u).cover[layerOf(u)]);
/** Does a unit over `slot` with cover `r` cover block i of a ring of n? Near the slot, or near its lane partner. */
export const covers = (n: number, slot: number, r: number, i: number) => ringDist(n, slot, i) <= r || ringDist(n, mateOf(n, slot), i) <= r;
/** Which blocks of a ring of n these units (all over that planet) cover. A unit not yet given a slot covers them all. */
export function coverMask(units: readonly Unit[], n: number): boolean[] {
  const out: boolean[] = Array(n).fill(false);
  for (const u of units) {
    const s = slotOf(u), r = coverRange(u);
    for (let i = 0; i < n; i++) if (!out[i] && (s === undefined || covers(n, s, r, i))) out[i] = true;
  }
  return out;
}
/** Can unit a fire at unit b (both over one planet with a ring of n)? Within a's cover of its slot; a unit without a
 *  slot is in reach of everything. */
export const inRange = (n: number, a: Unit, b: Unit) => {
  const x = slotOf(a), y = slotOf(b);
  return x === undefined || y === undefined || n <= 0 || ringDist(n, x, y) <= coverRange(a);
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
/** Where a flying ship comes from, for entrySlot: the last system before its target, else the planet it left. */
export function cameFrom(w: Warship): number | undefined {
  const p = w.path;
  if (p && p.length >= 2) return p[p.length - 2];
  return w.from !== undefined ? -1 - w.from : undefined;
}

/** Enemy fleets of `by`'s foes due over `planet` within FORM.warn months: where they come in, and the ships. */
export function incoming(e: Empire, by: string, planet: number): { side: string; slot: number; arrive: number; ships: Warship[] }[] {
  const n = ringSize(e, planet);
  if (!n) return [];
  const out = new Map<string, { side: string; slot: number; arrive: number; ships: Warship[] }>();
  for (const id of sides(e)) {
    if (id === by || !atWarWith(e, by, id)) continue;
    for (const w of shipsOf(e, id)) {
      if (!flying(w) || w.dest !== planet || (w.arrive ?? 0) - e.month > FORM.warn) continue;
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

/** What a ship in high orbit is doing: holding its formation, pincering an enemy stack, meeting a fleet coming in,
 *  or spread out to blockade. */
export type Role = "stack" | "line" | "blockade" | "pincer" | "intercept" | "spread";
/** A ship's post in high orbit this month: where it is, where it heads, and why. */
export interface Post { side: string; id: number; fleet?: number; from: number; to: number; role: Role }

/** Evenly round the ring from the slot a0 the first ship holds (it stays put, so the spread doesn't drift); the others
 *  take the posts in their order clockwise from it, and each goes the short way, so a stack fans out both ways. */
function spread(n: number, ships: readonly Warship[], a0: number, role: Role): Post[] {
  const k = ships.length, cw = (w: Warship) => (((w.slot! - a0) % n) + n) % n;
  const order = [...ships].sort((a, b) => cw(a) - cw(b) || a.id - b.id);
  return order.map((w, j) => ({ side: "", id: w.id, fleet: w.fleet, from: w.slot!, to: wrap(n, a0 + (j * n) / k), role }));
}

/** Where every ship in high orbit over `planet` heads this month, by its fleet's formation (berths.ts moves them there
 *  a step at a time; the planet view draws the moves). Ships without a slot yet are left out. */
export function highPosts(e: Empire, planet: number): Post[] {
  const n = ringSize(e, planet);
  if (!n) return [];
  const out: Post[] = [];
  for (const id of sides(e)) {
    const ws = shipsOf(e, id).filter((w) => !flying(w) && overPlanet(w) === planet && layerOf(w) === 1 && w.slot !== undefined && w.slot < n);
    if (!ws.length) continue;
    const foes: Unit[] = sides(e).filter((o) => o !== id && atWarWith(e, id, o))
      .flatMap((o): Unit[] => [...shipsOf(e, o), ...platformsOf(sideOf(e, o))])
      .filter((u) => !flying(u) && overPlanet(u) === planet && slotOf(u) !== undefined && slotOf(u)! < n);
    const navy = factionOf(e, id)?.navy ?? [];
    const groups = new Map<number, Warship[]>();
    for (const w of ws) groups.set(w.fleet ?? -1, [...(groups.get(w.fleet ?? -1) ?? []), w]);
    let comers: ReturnType<typeof incoming> | null = null;
    for (const [fid, gs] of [...groups].sort((a, b) => a[0] - b[0])) {
      const form = formationOf(navy.find((f) => f.id === fid));
      const ships = [...gs].sort((a, b) => a.id - b.id), lead = ships[0].slot!;
      const c = foes.length ? heaviest(foes, n, lead) : undefined;
      const posts: Post[] = [];
      const at = (w: Warship, to: number, role: Role) => posts.push({ side: id, id: w.id, fleet: w.fleet, from: w.slot!, to: wrap(n, to), role });
      if (form === "stack") for (const w of ships) at(w, c ?? lead, "stack");
      else if (form === "line") {
        const mid = c ?? lead, order = [...ships].sort((a, b) => offset(n, mid, a.slot!) - offset(n, mid, b.slot!) || a.id - b.id);
        order.forEach((w, j) => at(w, mid + j - Math.floor((order.length - 1) / 2), "line"));
      } else if (form === "blockade") posts.push(...spread(n, ships, lead, "blockade"));
      else if (c !== undefined) {
        // pincer: half the fleet to each flank of the enemy's heaviest stack, just within reach of it
        const order = [...ships].sort((a, b) => offset(n, c, a.slot!) - offset(n, c, b.slot!) || a.id - b.id);
        const left = order.length === 1 ? (offset(n, c, order[0].slot!) < 0 ? 1 : 0) : Math.floor(order.length / 2);
        order.forEach((w, j) => at(w, c + (j < left ? -1 : 1) * Math.max(1, coverRange(w)), "pincer"));
      } else {
        // won (or nobody here): meet each fleet coming in with enough ships, spread the rest round the ring
        comers ??= incoming(e, id, planet);
        let free = ships;
        for (const g of comers) {
          if (!free.length) break;
          const need = fleetPower(g.ships) * FORM.odds, near = [...free].sort((a, b) => ringDist(n, a.slot!, g.slot) - ringDist(n, b.slot!, g.slot) || a.id - b.id);
          const pick: Warship[] = [];
          for (const w of near) { if (fleetPower(pick) >= need) break; pick.push(w); }
          for (const w of pick) at(w, g.slot, "intercept");
          free = free.filter((w) => !pick.includes(w));
        }
        if (free.length) posts.push(...spread(n, free, free[0].slot!, "spread"));
      }
      out.push(...posts.map((p) => ({ ...p, side: id })));
    }
  }
  return out;
}
