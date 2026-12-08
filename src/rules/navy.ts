// Fleets: named groups of warships with standing orders. Pure, like the rest of the rules.
//
// - Every warship belongs to a fleet (Warship.fleet). New ships join the nearest fleet set to take reinforcements
//   (they fly there on their own: `joining`), else they form a new fleet at their shipyard.
// - A fleet moves as one: its members (the ships not still joining) fly and park together.
// - Orders, carried out at the end of every month (after the battles):
//   * hold: stay put (the default; moving a fleet by hand sets it);
//   * patrol: fly a loop of systems, staying FLEET.patrolStay months at each, in high orbit (so it catches enemy
//     freight on the way);
//   * guard: sit at a post system and answer any enemy fleet at a colony system of yours within FLEET.guardRange
//     lanes, then come back;
//   * blockade: go to an enemy colony and sit in low orbit over it (the deepest blockade; troops can land);
//   * ai: a rival's fleet, moved by its war plans (war.ts rivalWar).
// - Stance: "hold" fights to the last ship; "withdraw" pulls back to the nearest safe colony system of its side when
//   the enemy over its planet outguns it (FLEET.withdrawOdds) or its hull runs low (FLEET.withdrawHull), repairs
//   there, and goes back to its orders at FLEET.repairedAt. Rivals' fleets withdraw too.
import { FLEET, WAR } from "./data.ts";
import { pathBetween, pid, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Colony, Empire, Rival } from "./empire.ts";
import type { Layer, LogEntry } from "./types.ts";
import { anchorIn, fleetTime, flying, maxHp, layerOf, over, overPlanet, platformsOf } from "./war.ts";
import type { Unit, Warship } from "./war.ts";

export type Stance = "hold" | "withdraw";
export type Order =
  | { kind: "hold" }
  | { kind: "patrol"; systems: number[]; leg: number; since?: number }
  | { kind: "guard"; system: number }
  | { kind: "blockade"; planet: number }
  | { kind: "ai" };
export interface Fleet {
  id: number;
  name: string;
  order: Order;
  stance: Stance;
  /** New warships of this side join this fleet (the nearest such fleet, if there are several). */
  reinforce?: boolean;
  /** Pulled back to repair: its orders wait until it is at FLEET.repairedAt again. */
  repairing?: boolean;
}
/** What fleets need from a side. */
interface NavySide { colonies: Colony[]; warships?: Warship[]; navy?: Fleet[] }

const landedIn = (cols: readonly Colony[]) => cols.filter((c) => c.state.phase === "colony");
const ORD = ["th", "st", "nd", "rd"];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ORD[n % 10] ?? "th"}`;
/** A name not yet taken: "1st Fleet", "2nd Fleet", ... */
export function fleetName(navy: readonly Fleet[]): string {
  const taken = new Set(navy.map((f) => f.name));
  for (let n = 1; ; n++) if (!taken.has(`${ordinal(n)} Fleet`)) return `${ordinal(n)} Fleet`;
}
const nextFleetId = (navy: readonly Fleet[]) => navy.reduce((m, f) => Math.max(m, f.id), 0) + 1;

/** Every ship of a fleet, joining ones included. */
export const shipsOf = (ws: readonly Warship[], id: number) => ws.filter((w) => w.fleet === id);
/** The ships that move as the fleet (not those still on their way to join it). */
export const members = (ws: readonly Warship[], id: number) => ws.filter((w) => w.fleet === id && !w.joining);
/** Where the fleet is: its first member. */
export const leadOf = (ws: readonly Warship[], id: number): Warship | undefined => members(ws, id)[0] ?? shipsOf(ws, id)[0];
/** Share of full hull, 0..1. */
export const hullShare = (ws: readonly Warship[]) => (ws.length ? ws.reduce((t, w) => t + w.hp, 0) / ws.reduce((t, w) => t + maxHp(w), 0) : 0);
const isParked = (ws: readonly Warship[]) => ws.length > 0 && ws.every((w) => !flying(w));

/** Send ships (all parked in one system) to another system, to park over `dest` in `layer`; inside a system it is instant. */
export function sendShips(g: Galaxy, ws: Warship[], ids: Set<number>, to: number, month: number, dest?: number, layer: Layer = 2): Warship[] {
  const group = ws.filter((w) => ids.has(w.id) && !flying(w));
  return ws.map((w) => {
    if (!ids.has(w.id) || flying(w)) return w;
    if (w.at === to) return { ...w, planet: dest ?? w.planet ?? anchorFallback(to), layer };
    const { planet: _p, layer: _l, ...rest } = w;
    const out: Warship = { ...rest, to, depart: month, arrive: month + fleetTime(g, w.at, to, group), path: pathBetween(g, w.at, to), destLayer: layer };
    if (dest !== undefined) out.dest = dest;
    return out;
  });
}
const anchorFallback = (s: number) => pid(s, 0);

// ------------------------------------------------------------------ your orders (the UI calls these)
const fleetIn = (e: Empire, id: number) => (e.navy ?? []).find((f) => f.id === id);
const patch = (e: Empire, id: number, p: Partial<Fleet>): Empire => ({ ...e, navy: (e.navy ?? []).map((f) => (f.id === id ? { ...f, ...p } : f)) });

export function renameFleet(e: Empire, id: number, name: string): Empire {
  const n = name.trim().slice(0, FLEET.nameMax);
  return n && fleetIn(e, id) ? patch(e, id, { name: n }) : e;
}
export const setStance = (e: Empire, id: number, stance: Stance): Empire => patch(e, id, { stance });
/** New warships join the nearest fleet that takes reinforcements (with none, each forms a fleet of its own). */
export const setReinforce = (e: Empire, id: number, on: boolean): Empire => patch(e, id, { reinforce: on });

/** Why a fleet can't take an order now, or null. */
export function checkOrder(e: Empire, id: number, order: Order): string | null {
  const f = fleetIn(e, id);
  if (!f || !shipsOf(e.warships ?? [], id).length) return "No such fleet";
  if (order.kind === "ai") return "Not for your fleets";
  const lead = leadOf(e.warships ?? [], id)!;
  const reach = (s: number) => e.known.includes(s) && (s === lead.at || pathBetween(e.galaxy, lead.at, s).length > 0);
  if (order.kind === "patrol") {
    if (order.systems.length < 2 || new Set(order.systems).size < 2) return "A patrol needs two systems or more";
    if (!order.systems.every(reach)) return "Survey every stop first";
  }
  if (order.kind === "guard" && !reach(order.system)) return "Survey that system first";
  if (order.kind === "blockade") {
    if (!planetOf(e.galaxy, order.planet) || !reach(sysOf(order.planet))) return "Survey that system first";
    if (!e.rivals.some((r) => landedIn(r.colonies).some((c) => c.planet === order.planet))) return "Only over another faction's colony";
  }
  return null;
}
/** Give a fleet a standing order; it starts carrying it out at once (a repairing fleet first finishes its repairs). */
export function orderFleet(e: Empire, id: number, order: Order): Empire {
  const why = checkOrder(e, id, order);
  if (why) throw new Error(why);
  const out = patch(e, id, { order });
  const f = fleetIn(out, id)!;
  if (f.repairing) return out;
  return { ...out, warships: steer(out.galaxy, out.warships ?? [], f, out.colonies, enemyColonies(out), enemyShips(out), out.month).ws };
}

/** Why a fleet can't fly to a system (or a planet and layer in it), or null. */
export function checkSendFleet(e: Empire, id: number, to: number): string | null {
  const ms = members(e.warships ?? [], id);
  if (!ms.length) return "No such fleet";
  if (!isParked(ms)) return "It is under way: wait until it arrives";
  if (!e.known.includes(to)) return "Survey that system first";
  if (ms[0].at !== to && !pathBetween(e.galaxy, ms[0].at, to).length) return "No lane leads there";
  return null;
}
/** Fly a fleet to a system (to park over `planet`, default your colony there, in `layer`): it then holds there.
 *  Inside its own system the move is instant. Cancels repairs (your call). */
export function sendFleet(e: Empire, id: number, to: number, planet?: number, layer: Layer = 2): Empire {
  const why = checkSendFleet(e, id, to);
  if (why) throw new Error(why);
  const ws = e.warships ?? [], ids = new Set(members(ws, id).map((w) => w.id));
  const dest = planet ?? anchorIn(to, e.colonies, enemyColonies(e));
  return { ...patch(e, id, { order: { kind: "hold" }, repairing: false }), warships: sendShips(e.galaxy, ws, ids, to, e.month, dest, layer) };
}

/** Why two fleets can't merge, or null. They merge anywhere: ships elsewhere fly to join. */
export function checkMerge(e: Empire, into: number, from: number): string | null {
  if (into === from) return "Same fleet";
  if (!fleetIn(e, into) || !fleetIn(e, from)) return "No such fleet";
  return null;
}
/** Put every ship of `from` into `into`; ships not parked with it fly over to join. */
export function mergeFleets(e: Empire, into: number, from: number): Empire {
  const why = checkMerge(e, into, from);
  if (why) throw new Error(why);
  const ws = e.warships ?? [], lead = leadOf(ws, into);
  const together = (w: Warship) => !!lead && !flying(lead) && !flying(w) && w.at === lead.at;
  const warships = ws.map((w) => (w.fleet !== from ? w
    : together(w) ? { ...w, fleet: into, joining: undefined, planet: overPlanet(lead!), layer: layerOf(lead!) } : { ...w, fleet: into, joining: true }))
    .map(clean);
  return { ...e, navy: (e.navy ?? []).filter((f) => f.id !== from), warships };
}
/** Why a fleet can't split, or null. */
export function checkSplit(e: Empire, id: number): string | null {
  const ms = members(e.warships ?? [], id);
  if (ms.length < 2) return "It needs two ships or more";
  if (!isParked(ms)) return "It is under way: wait until it arrives";
  return null;
}
/** Split off the most damaged half of a fleet as a new fleet, holding where it is (to send home, say). */
export function splitFleet(e: Empire, id: number): Empire {
  const why = checkSplit(e, id);
  if (why) throw new Error(why);
  const ws = e.warships ?? [], ms = members(ws, id), navy = e.navy ?? [];
  const off = new Set([...ms].sort((a, b) => a.hp - b.hp || b.id - a.id).slice(0, Math.floor(ms.length / 2)).map((w) => w.id));
  const f = fleetIn(e, id)!, nid = nextFleetId(navy);
  return { ...e, navy: [...navy, { id: nid, name: fleetName(navy), order: { kind: "hold" }, stance: f.stance }], warships: ws.map((w) => (off.has(w.id) ? { ...w, fleet: nid } : w)) };
}
const clean = (w: Warship): Warship => { if (w.joining) return w; const { joining: _j, ...rest } = w; return rest; };

// ------------------------------------------------------------------ the month
const enemyColonies = (e: Empire) => e.rivals.filter((r) => r.war).flatMap((r) => r.colonies);
const enemyShips = (e: Empire) => e.rivals.filter((r) => r.war).flatMap((r) => r.warships ?? []);

/** Ships with no fleet join one: the nearest fleet taking reinforcements, else (for rivals) a fleet parked with
 *  them, else a new fleet where they are. Empty fleets are struck off. */
function organise(g: Galaxy, side: NavySide, ai: boolean, stance: Stance): NavySide {
  let navy = [...(side.navy ?? [])];
  let ws = [...(side.warships ?? [])];
  const hopsTo = (a: number, b: number) => (a === b ? 0 : pathBetween(g, a, b).length - 1 || Infinity);
  const fresh = new Map<string, number>();
  for (let k = 0; k < ws.length; k++) {
    const w = ws[k];
    if (w.fleet !== undefined && navy.some((f) => f.id === w.fleet)) continue;
    // ships found together stay together
    const key = `${w.at}-${flying(w) ? `f${w.to}-${w.arrive}` : `${w.planet ?? ""}-${layerOf(w)}`}`;
    const mate = fresh.get(key);
    if (mate !== undefined) { ws[k] = { ...w, fleet: mate }; continue; }
    const take = navy.filter((f) => f.reinforce && members(ws, f.id).length)
      .map((f) => ({ f, d: hopsTo(w.at, leadOf(ws, f.id)!.at) })).filter((x) => x.d < Infinity).sort((a, b) => a.d - b.d || a.f.id - b.f.id)[0];
    if (take) { ws[k] = { ...w, fleet: take.f.id, joining: true }; continue; }
    // a rival's ship joins its fleet parked in the same system
    const here = ai && !flying(w) ? navy.find((f) => f.order.kind === "ai" && !f.repairing && members(ws, f.id).some((m) => !flying(m) && m.at === w.at)) : undefined;
    if (here) { ws[k] = { ...w, fleet: here.id }; continue; }
    const id = nextFleetId(navy);
    // your first fleet takes the reinforcements (until you pick another)
    const first = !ai && !navy.some((f) => f.reinforce);
    navy = [...navy, { id, name: fleetName(navy), order: ai ? { kind: "ai" } : { kind: "hold" }, stance, ...(first ? { reinforce: true } : {}) }];
    fresh.set(key, id);
    ws[k] = { ...w, fleet: id };
  }
  if (ai) {
    // a rival's fleets parked in one system become one (its war plans move whole stacks anyway)
    for (const f of [...navy]) {
      if (f.order.kind !== "ai" || f.repairing) continue;
      const ms = members(ws, f.id);
      if (!isParked(ms)) continue;
      const other = navy.find((o) => o.id < f.id && o.order.kind === "ai" && !o.repairing && isParked(members(ws, o.id)) && members(ws, o.id)[0].at === ms[0].at);
      if (other) { ws = ws.map((w) => (w.fleet === f.id ? { ...w, fleet: other.id } : w)); navy = navy.filter((x) => x.id !== f.id); }
    }
  }
  navy = navy.filter((f) => ws.some((w) => w.fleet === f.id));
  return { ...side, navy, warships: ws };
}

/** Ships still joining their fleet: once parked in its system they take its place, else they head for it. */
function join(g: Galaxy, ws: Warship[], month: number): Warship[] {
  let out = ws;
  for (const w of ws) {
    if (!w.joining || flying(w)) continue;
    const lead = members(out, w.fleet!)[0];
    if (!lead) { out = out.map((x) => (x.id === w.id ? clean({ ...x, joining: undefined }) : x)); continue; }
    if (!flying(lead) && lead.at === w.at) { out = out.map((x) => (x.id === w.id ? clean({ ...x, joining: undefined, planet: overPlanet(lead), layer: layerOf(lead) }) : x)); continue; }
    const target = flying(lead) ? lead.to! : lead.at;
    if (target !== w.at && pathBetween(g, w.at, target).length) out = sendShips(g, out, new Set([w.id]), target, month);
  }
  return out;
}

/** Where a fleet should go to carry out its order: [system, planet, layer], or null to stay. */
function steer(g: Galaxy, ws: Warship[], f: Fleet, own: readonly Colony[], enemyCols: readonly Colony[], enemy: readonly Warship[], month: number): { ws: Warship[]; order: Order } {
  const ms = members(ws, f.id);
  if (!isParked(ms) || f.repairing) return { ws, order: f.order };
  const at = ms[0].at, ids = new Set(ms.map((w) => w.id));
  const go = (s: number, planet: number, layer: Layer) => {
    if (s === at && ms.every((w) => overPlanet(w) === planet && layerOf(w) === layer)) return ws;
    if (s !== at && !pathBetween(g, at, s).length) return ws;
    return sendShips(g, ws, ids, s, month, planet, layer);
  };
  const o = f.order;
  if (o.kind === "blockade") return { ws: go(sysOf(o.planet), o.planet, 0), order: o };
  if (o.kind === "patrol") {
    const stop = o.systems[o.leg % o.systems.length];
    if (at !== stop) return { ws: go(stop, anchorIn(stop, own, enemyCols), 2), order: { ...o, since: undefined } };
    if (o.since === undefined) return { ws: go(stop, anchorIn(stop, own, enemyCols), 2), order: { ...o, since: month } };
    if (month - o.since < FLEET.patrolStay) return { ws, order: o };
    const leg = (o.leg + 1) % o.systems.length, next = o.systems[leg];
    return { ws: go(next, anchorIn(next, own, enemyCols), 2), order: { ...o, leg, since: undefined } };
  }
  if (o.kind === "guard") {
    const homes = new Set(landedIn(own).map((c) => sysOf(c.planet)));
    const dist = (a: number, b: number) => (a === b ? 0 : pathBetween(g, a, b).length - 1);
    const threats = [...new Set(enemy.filter((w) => !flying(w) && homes.has(w.at)).map((w) => w.at))]
      .filter((s) => dist(o.system, s) >= 0 && dist(o.system, s) <= FLEET.guardRange && (s === o.system || pathBetween(g, o.system, s).length))
      .sort((a, b) => dist(at, a) - dist(at, b) || a - b);
    if (threats.length) {
      const s = threats[0];
      // over the colony of yours that the enemy sits over (else your first one there), in high orbit
      const cs = landedIn(own).filter((c) => sysOf(c.planet) === s);
      const p = (cs.find((c) => over(enemy, c.planet).length) ?? cs[0]).planet;
      return { ws: go(s, p, 2), order: o };
    }
    if (at !== o.system) return { ws: go(o.system, anchorIn(o.system, own, enemyCols), 2), order: o };
    return { ws, order: o };
  }
  return { ws, order: o };
}

/** A fleet set to withdraw that is outgunned over its planet, or worn down away from a home system, pulls back to
 *  the nearest safe colony system of its side (no enemy fleet there, not blockaded). Returns the new ships, or null. */
function withdraw(g: Galaxy, ws: Warship[], f: Fleet, own: readonly Colony[], ownUnits: readonly Unit[], enemyUnits: readonly Unit[], enemyHomes: Set<number>, enemy: readonly Warship[], month: number): Warship[] | null {
  if (f.stance !== "withdraw") return null;
  const ms = members(ws, f.id);
  if (!isParked(ms)) return null;
  const at = ms[0].at, p = overPlanet(ms[0]);
  const safe = landedIn(own).filter((c) => !c.state.blockaded && !enemy.some((w) => !flying(w) && w.at === sysOf(c.planet)));
  const homes = new Set(safe.map((c) => sysOf(c.planet)));
  const myHome = new Set(landedIn(own).map((c) => c.planet));
  const str = (us: readonly Unit[], home: boolean) => us.filter((u) => !flying(u) && overPlanet(u) === p).reduce((t, u) => t + u.hp, 0) * (home ? 1 + WAR.defence : 1);
  const theirs = str(enemyUnits, enemyHomes.has(p)), mine = str(ownUnits, myHome.has(p));
  const outgunned = theirs > 0 && theirs > mine * FLEET.withdrawOdds;
  const worn = hullShare(ms) < FLEET.withdrawHull && !homes.has(at);
  if (!outgunned && !worn) return null;
  const dist = (s: number) => pathBetween(g, at, s).length - 1;
  const to = safe.filter((c) => sysOf(c.planet) !== at && pathBetween(g, at, sysOf(c.planet)).length).sort((a, b) => dist(sysOf(a.planet)) - dist(sysOf(b.planet)) || a.planet - b.planet)[0];
  if (!to) return null;
  // ships joining from the same spot go too
  const ids = new Set(shipsOf(ws, f.id).filter((w) => !flying(w) && w.at === at).map((w) => w.id));
  return sendShips(g, ws, ids, sysOf(to.planet), month, to.planet, 2);
}

/** One side's fleets for a month: organise new ships, bring joiners in, pull back fleets that withdraw, finish
 *  repairs, and carry out standing orders. */
function sideNavy<S extends NavySide>(g: Galaxy, side: S, ai: boolean, enemyCols: readonly Colony[], enemy: readonly Warship[], month: number, news: LogEntry[] | null): S {
  const org = organise(g, side, ai, "withdraw");
  let ws = join(g, org.warships ?? [], month);
  const ownUnits: Unit[] = [...ws, ...platformsOf(side.colonies)], enemyUnits: Unit[] = [...enemy, ...platformsOf(enemyCols)];
  const enemyHomes = new Set(landedIn(enemyCols).map((c) => c.planet));
  const homes = new Set(landedIn(side.colonies).filter((c) => !c.state.blockaded).map((c) => sysOf(c.planet)));
  const navy = (org.navy ?? []).map((f) => {
    const ms = members(ws, f.id);
    // a fleet that pulled back is mended once it is home and nearly whole again
    if (f.repairing && isParked(ms) && homes.has(ms[0].at) && hullShare(ms) >= FLEET.repairedAt) {
      f = { ...f, repairing: false };
      if (news) news.push({ tick: month, text: `${f.name} is repaired${f.order.kind === "hold" || f.order.kind === "ai" ? "" : " and back on its orders"}`, kind: "info" });
    }
    const back = withdraw(g, ws, f, side.colonies, ownUnits, enemyUnits, enemyHomes, enemy, month);
    if (back) {
      ws = back;
      const where = members(ws, f.id)[0];
      if (news) news.push({ tick: month, text: `${f.name} pulls back to ${g.systems[where?.to ?? where?.at ?? 0]?.name ?? "home"} to repair`, kind: "bad" });
      return { ...f, repairing: true };
    }
    const r = steer(g, ws, f, side.colonies, enemyCols, enemy, month);
    ws = r.ws;
    return r.order === f.order ? f : { ...f, order: r.order };
  });
  return { ...side, navy, warships: ws };
}

/** The month for every side's fleets (run after the battles). Rivals' fleets only withdraw and regroup; their war
 *  plans move them. */
export function navyMonth(e: Empire, news: LogEntry[]): Empire {
  if (!(e.warships ?? []).length && !(e.navy ?? []).length && !e.rivals.some((r) => (r.warships ?? []).length || (r.navy ?? []).length)) return e;
  const me = sideNavy(e.galaxy, e, false, enemyColonies(e), enemyShips(e), e.month, news);
  const rivals = e.rivals.map((r) => (!(r.warships ?? []).length && !(r.navy ?? []).length ? r
    : sideNavy(e.galaxy, r, true, r.war ? e.colonies : [], r.war ? me.warships ?? [] : [], e.month, null)));
  return { ...me, rivals };
}

/** Run a rival's war plans (which move whole stacks) without touching its fleets that are repairing. */
export function besidesRepairs(r: Rival, plan: (r: Rival) => Rival): Rival {
  const resting = new Set((r.navy ?? []).filter((f) => f.repairing).map((f) => f.id));
  if (!resting.size) return plan(r);
  const aside = (r.warships ?? []).filter((w) => w.fleet !== undefined && resting.has(w.fleet));
  const out = plan({ ...r, warships: (r.warships ?? []).filter((w) => !aside.includes(w)) });
  return { ...out, warships: [...(out.warships ?? []), ...aside] };
}

/** Group loose ships into fleets by where they are (for old saves and hand-built states). */
export function groupLoose<S extends NavySide>(g: Galaxy, side: S, ai: boolean): S {
  return organise(g, side, ai, "withdraw") as S;
}
