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
//   * attack: follow one enemy fleet (to where it sits, or to where it is flying) until it is gone;
//   * ai: a rival's fleet, moved by its war plans (war.ts rivalWar).
// - Moves can be queued (Fleet.route): a fleet flies to each stop in turn, then holds. Giving a fleet that is under
//   way a move replaces what comes after its current leg.
// - Stance: "aggressive" fights to the last ship and goes for enemy fleets in its system; "evasive" pulls back to the
//   nearest safe colony system of its side when the enemy over its planet outguns it (FLEET.withdrawOdds) or its hull
//   runs low (FLEET.withdrawHull); "passive" pulls back from any armed enemy; "blockade" (Tijmen 2026-12-17) spreads its ships evenly round high orbit
//   instead of keeping one stack (formations.ts) and holds there, pulling back like evasive. A fleet that pulled back repairs there
//   and goes back to its orders at FLEET.repairedAt. Rivals' fleets are evasive.
// - Transports (Tijmen 2026-12-18: troop ships are real ships) are ships of the fleet like any other: an army flies
//   with whatever fleet its transports are in (armies.ts). New transports form a fleet of their own where they are
//   built (they don't join the fleet taking reinforcements).
import { FLEET, WAR } from "./data.ts";
import { pathBetween, pid, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Colony, Empire, Faction, Rival } from "./empire.ts";
import type { Layer, LogEntry } from "./types.ts";
import { aboard, anchorIn, classOf, isTransport, shiftLayer, fleetTime, flying, maxHp, layerOf, over, overPlanet, platformsOf } from "./war.ts";
import type { Unit, Warship } from "./war.ts";
import { berth } from "./berths.ts";
import type { Bombard } from "./berths.ts";

export type Stance = "aggressive" | "evasive" | "passive" | "blockade";
export const STANCES: Stance[] = ["aggressive", "evasive", "passive", "blockade"];
export type Order =
  | { kind: "hold" }
  | { kind: "patrol"; systems: number[]; leg: number; since?: number }
  | { kind: "guard"; system: number }
  | { kind: "blockade"; planet: number }
  | { kind: "attack"; side: string; fleet: number }
  | { kind: "ai" };
/** A queued move: a system, and where to park in it (default: your colony there, high orbit). */
export interface Stop { system: number; planet?: number; layer?: Layer }
export interface Fleet {
  id: number;
  name: string;
  order: Order;
  stance: Stance;
  /** New warships of this side join this fleet (the nearest such fleet, if there are several). */
  reinforce?: boolean;
  /** Pulled back to repair: its orders wait until it is at FLEET.repairedAt again. */
  repairing?: boolean;
  /** Moves still to make after the current one, in order. */
  route?: Stop[];
  /** The tile its ships centre on (berths.ts): in low orbit they take the free slots nearest to it; with `high` the
   *  stack goes to the high-orbit slot over it and holds there (formations.ts). Set by aimFleet, cleared by the next move. */
  aim?: { planet: number; block: number; high?: boolean };
  /** What its ships in low orbit bomb (berths.ts; default military targets). */
  bombard?: Bombard;
}
/** A fleet's stance (saves before v19 said "hold" for aggressive and "withdraw" for evasive). */
export function stanceOf(f: Fleet): Stance {
  const s = f.stance as string;
  return s === "hold" ? "aggressive" : s === "withdraw" ? "evasive" : (f.stance ?? "evasive");
}
/** What fleets need from a side. */
type NavySide = Pick<Faction, "colonies" | "warships" | "navy">;

const landedIn = (cols: readonly Colony[]) => cols.filter((c) => c.state.phase === "colony");
const ORD = ["th", "st", "nd", "rd"];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ORD[n % 10] ?? "th"}`;
/** A name not yet taken: "1st Fleet", "2nd Fleet", ... */
export function fleetName(navy: readonly Fleet[], kind = "Fleet"): string {
  const taken = new Set(navy.map((f) => f.name));
  for (let n = 1; ; n++) if (!taken.has(`${ordinal(n)} ${kind}`)) return `${ordinal(n)} ${kind}`;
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
/** Fighting strength: each ship counts sqrt(attack x hull left), so damage shows. */
export const fleetPower = (ws: readonly Warship[]) => Math.round(ws.reduce((t, w) => t + Math.sqrt(classOf(w).attack * Math.max(0, w.hp)), 0));
/** Alloys a month the ships cost to keep. */
export const fleetUpkeep = (ws: readonly Warship[]) => Math.round(ws.reduce((t, w) => t + (classOf(w).upkeep.alloys ?? 0), 0) * 100) / 100;
/** Ships by class: [["frigate", 3], ["cruiser", 1]]. */
export const fleetMix = (ws: readonly Warship[]) => {
  const m = new Map<string, number>();
  for (const w of ws) m.set(w.cls ?? "frigate", (m.get(w.cls ?? "frigate") ?? 0) + 1);
  return [...m];
};

/** Send ships (all parked in one system) to another system, to park over `dest` in `layer`; inside a system it is instant. */
export function sendShips(g: Galaxy, ws: Warship[], ids: Set<number>, to: number, month: number, dest?: number, layer: Layer = 1): Warship[] {
  const group = ws.filter((w) => ids.has(w.id) && !flying(w));
  // the whole group sets off at the pace of its slowest ship and the distance its first ship has to go
  const lead = group[0], start = lead ? overPlanet(lead) : undefined, target = dest ?? (lead && lead.at === to ? lead.planet ?? anchorFallback(to) : undefined);
  const months = lead ? fleetTime(g, lead.at, to, group, start, target) : 0;
  return ws.map((w) => {
    if (!ids.has(w.id) || flying(w)) return w;
    // inside the system: a short hop (or a layer change) is instant, a long one flies across
    if (w.at === to && (months === 0 || overPlanet(w) === target)) return shiftLayer(w, target ?? overPlanet(w), layer);
    const { planet: _p, layer: _l, slot: _s, goal: _g, ...rest } = w;
    const out: Warship = { ...rest, to, depart: month, arrive: month + months, path: w.at === to ? [to] : pathBetween(g, w.at, to), destLayer: layer, from: overPlanet(w) };
    if (target !== undefined) out.dest = target;
    return out;
  });
}
const anchorFallback = (s: number) => pid(s, 0);

// ------------------------------------------------------------------ your orders (the UI calls these)
const fleetIn = (e: Empire, id: number) => e.navy.find((f) => f.id === id);
const patch = (e: Empire, id: number, p: Partial<Fleet>): Empire => ({ ...e, navy: e.navy.map((f) => (f.id === id ? { ...f, ...p } : f)) });

export function renameFleet(e: Empire, id: number, name: string): Empire {
  const n = name.trim().slice(0, FLEET.nameMax);
  return n && fleetIn(e, id) ? patch(e, id, { name: n }) : e;
}
export const setStance = (e: Empire, id: number, stance: Stance): Empire => patch(e, id, { stance });
/** Where a fleet will be once its current leg is over (its system, or where it is flying to). */
const headedTo = (ws: readonly Warship[], id: number) => { const l = leadOf(ws, id); return l ? (l.to ?? l.at) : -1; };
/** Where the fleet will be after its current leg and every queued move. */
export const endOf = (e: Empire, id: number) => { const r = fleetIn(e, id)?.route ?? []; return r.length ? r[r.length - 1].system : headedTo(e.warships, id); };
/** New warships join the nearest fleet that takes reinforcements (with none, each forms a fleet of its own). */
export const setReinforce = (e: Empire, id: number, on: boolean): Empire => patch(e, id, { reinforce: on });

/** Set what a fleet's ships in low orbit bomb: nothing, military targets, or everything (berths.ts). */
export function setBombard(e: Empire, id: number, mode: Bombard): Empire {
  return patch(e, id, { bombard: mode });
}
/** Why a fleet can't take an order now, or null. */
export function checkOrder(e: Empire, id: number, order: Order): string | null {
  const f = fleetIn(e, id);
  if (!f || !shipsOf(e.warships, id).length) return "No such fleet";
  if (order.kind === "ai") return "Not for your fleets";
  const lead = leadOf(e.warships, id)!;
  const reach = (s: number) => e.known.includes(s) && (s === lead.at || pathBetween(e.galaxy, lead.at, s).length > 0);
  if (order.kind === "patrol") {
    if (order.systems.length < 2 || new Set(order.systems).size < 2) return "A patrol needs two systems or more";
    if (!order.systems.every(reach)) return "Survey every stop first";
  }
  if (order.kind === "guard" && !reach(order.system)) return "Survey that system first";
  if (order.kind === "attack") {
    const r = e.rivals.find((x) => x.id === order.side);
    if (!r) return "No such faction";
    if (!r.war) return "You aren't at war with them";
    const them = members(r.warships, order.fleet);
    if (!them.length) return "That fleet is gone";
    if (!e.known.includes(them[0].at) && !(them[0].to !== undefined && e.known.includes(them[0].to))) return "You can't see that fleet";
    const there = them[0].to ?? them[0].at, from = headedTo(e.warships, id);
    if (there !== from && !pathBetween(e.galaxy, from, there).length) return "No lane leads there";
  }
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
  const out = patch(e, id, { order, route: undefined });
  const f = fleetIn(out, id)!;
  if (f.repairing) return out;
  return { ...out, warships: steer(out.galaxy, out.warships, f, out.colonies, enemyColonies(out), enemyShips(out), out.month, targetsOf(out)).ws };
}

/** Why a fleet can't fly to a system (or a planet and layer in it), or null. With `queue`, from the end of its queued
 *  moves; else from where it is (or, under way, from where its current leg ends). */
export function checkSendFleet(e: Empire, id: number, to: number, queue = false): string | null {
  const ms = members(e.warships, id);
  if (!ms.length) return "No such fleet";
  if (!e.known.includes(to)) return "Survey that system first";
  const from = queue ? endOf(e, id) : headedTo(e.warships, id);
  if (from !== to && !pathBetween(e.galaxy, from, to).length) return "No lane leads there";
  return null;
}
/** Fly a fleet to a system (to park over `planet`, default your colony there, in `layer`): it then holds there.
 *  Inside its own system the move is instant. A fleet under way finishes its current leg first. Clears its queued
 *  moves and standing order, and cancels repairs (your call). */
export function sendFleet(e: Empire, id: number, to: number, planet?: number, layer: Layer = 1): Empire {
  const why = checkSendFleet(e, id, to);
  if (why) throw new Error(why);
  const ws = e.warships, ms = members(ws, id), ids = new Set(ms.map((w) => w.id));
  if (!isParked(ms)) return patch(e, id, { order: { kind: "hold" }, repairing: false, aim: undefined, route: [{ system: to, ...(planet !== undefined ? { planet } : {}), layer }] });
  const dest = planet ?? anchorIn(to, e.colonies, enemyColonies(e));
  return berth({ ...patch(e, id, { order: { kind: "hold" }, repairing: false, route: undefined, aim: undefined }), warships: sendShips(e.galaxy, ws, ids, to, e.month, dest, layer) });
}
/** Send a fleet into low orbit over one tile of `planet` (Tijmen 2026-12-11): its ships take the free low slots
 *  nearest to `block`, the first right above it. From another system it flies there first. */
export function aimFleet(e: Empire, id: number, planet: number, block: number, layer: Layer = 0): Empire {
  const why = checkSendFleet(e, id, sysOf(planet));
  if (why) throw new Error(why);
  // high orbit (Tijmen 2026-12-18): the stack goes to the slot over the tile, a few slots a month, and holds there
  if (layer === 1) return berth(patch(sendFleet(e, id, sysOf(planet), planet, 1), id, { aim: { planet, block, high: true } }));
  // then pick new slots round the tile, and walk there along the orbit
  const sent = sendFleet(e, id, sysOf(planet), planet, 0), ids = new Set(shipsOf(sent.warships, id).map((w) => w.id));
  const loose: Empire = { ...sent, warships: sent.warships.map((w) => (ids.has(w.id) && !flying(w) ? { ...w, goal: -1 } : w)) };
  return berth(patch(loose, id, { aim: { planet, block } }));
}
/** Queue a move after the fleet's other moves (shift-click). A parked fleet with nothing queued goes at once. */
export function queueFleet(e: Empire, id: number, to: number, planet?: number, layer: Layer = 1): Empire {
  const why = checkSendFleet(e, id, to, true);
  if (why) throw new Error(why);
  const f = fleetIn(e, id)!, ms = members(e.warships, id);
  if (isParked(ms) && !(f.route ?? []).length) return sendFleet(e, id, to, planet, layer);
  return patch(e, id, { order: { kind: "hold" }, repairing: false, route: [...(f.route ?? []), { system: to, ...(planet !== undefined ? { planet } : {}), layer }] });
}
/** One leg of a fleet's plan: the systems it flies through and the month it gets there. */
export interface Leg { from: number; to: number; path: number[]; arrive: number }
/** The legs ahead of a fleet: its current flight, then each queued move. */
export function plannedLegs(e: Empire, id: number): Leg[] {
  const ms = members(e.warships, id), f = fleetIn(e, id);
  if (!ms.length || !f) return [];
  const lead = ms[0], legs: Leg[] = [];
  let at = lead.to ?? lead.at, month = flying(lead) ? Math.max(e.month, lead.arrive ?? e.month) : e.month;
  if (flying(lead)) legs.push({ from: lead.at, to: lead.to!, path: lead.path ?? [lead.at, lead.to!], arrive: month });
  for (const st of f.route ?? []) {
    if (st.system === at) continue;
    const path = pathBetween(e.galaxy, at, st.system);
    if (!path.length) break;
    month += fleetTime(e.galaxy, at, st.system, ms);
    legs.push({ from: at, to: st.system, path, arrive: month });
    at = st.system;
  }
  return legs;
}
/** Months for a fleet to reach a system: after its current leg (or its queued moves, with `queue`). */
export function etaTo(e: Empire, id: number, to: number, queue = false): number {
  const ms = members(e.warships, id);
  if (!ms.length) return 0;
  const legs = plannedLegs(e, id), lead = ms[0];
  const start = queue && legs.length ? legs[legs.length - 1].arrive : flying(lead) ? lead.arrive ?? e.month : e.month;
  const from = queue ? endOf(e, id) : lead.to ?? lead.at;
  return Math.max(0, start - e.month) + fleetTime(e.galaxy, from, to, ms);
}

/** The nearest system with a landed colony of yours that is not blockaded (where fleets repair). */
export function homeBase(e: Empire, id: number): number | null {
  const at = headedTo(e.warships, id);
  if (at < 0) return null;
  const homes = [...new Set(landedIn(e.colonies).filter((c) => !c.state.blockaded).map((c) => sysOf(c.planet)))];
  const d = (s: number) => (s === at ? 0 : pathBetween(e.galaxy, at, s).length - 1 || Infinity);
  return homes.filter((s) => d(s) < Infinity).sort((a, b) => d(a) - d(b) || a - b)[0] ?? null;
}
export function checkReturn(e: Empire, id: number): string | null {
  const ms = members(e.warships, id);
  if (!ms.length) return "No such fleet";
  const home = homeBase(e, id);
  if (home === null) return "No colony of yours to go back to";
  if (isParked(ms) && ms[0].at === home && !(fleetIn(e, id)?.route ?? []).length) return "Already at a home system";
  return null;
}
/** Send a fleet back to the nearest home system, to repair and resupply; it holds there. */
export function returnToBase(e: Empire, id: number): Empire {
  const why = checkReturn(e, id);
  if (why) throw new Error(why);
  const home = homeBase(e, id)!;
  return sendFleet(e, id, home, landedIn(e.colonies).find((c) => sysOf(c.planet) === home)!.planet, 1);
}
/** Other fleets of yours parked in the same system as this one. */
export function fleetsBeside(e: Empire, id: number): Fleet[] {
  const ms = members(e.warships, id);
  if (!isParked(ms)) return [];
  return e.navy.filter((f) => f.id !== id && (() => { const o = members(e.warships, f.id); return isParked(o) && o[0].at === ms[0].at; })());
}
/** Merge every fleet parked beside this one into it. */
export function mergeHere(e: Empire, id: number): Empire {
  let out = e;
  for (const f of fleetsBeside(e, id)) out = mergeFleets(out, id, f.id);
  return out;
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
  const ws = e.warships, lead = leadOf(ws, into);
  const together = (w: Warship) => !!lead && !flying(lead) && !flying(w) && w.at === lead.at;
  const warships = ws.map((w) => (w.fleet !== from ? w
    : together(w) ? { ...w, fleet: into, joining: undefined, planet: overPlanet(lead!), layer: layerOf(lead!) } : { ...w, fleet: into, joining: true }))
    .map(clean);
  return { ...e, navy: e.navy.filter((f) => f.id !== from), warships };
}
/** Why a fleet can't split, or null. */
export function checkSplit(e: Empire, id: number): string | null {
  const ms = members(e.warships, id);
  if (ms.length < 2) return "It needs two ships or more";
  if (!isParked(ms)) return "It is under way: wait until it arrives";
  return null;
}
/** Split off the most damaged half of a fleet as a new fleet, holding where it is (to send home, say). */
export function splitFleet(e: Empire, id: number): Empire {
  const why = checkSplit(e, id);
  if (why) throw new Error(why);
  const ws = e.warships, ms = members(ws, id), navy = e.navy;
  const off = new Set([...ms].sort((a, b) => a.hp - b.hp || b.id - a.id).slice(0, Math.floor(ms.length / 2)).map((w) => w.id));
  const f = fleetIn(e, id)!, nid = nextFleetId(navy);
  return { ...e, navy: [...navy, { id: nid, name: fleetName(navy), order: { kind: "hold" }, stance: f.stance }], warships: ws.map((w) => (off.has(w.id) ? { ...w, fleet: nid } : w)) };
}
const clean = (w: Warship): Warship => { if (w.joining) return w; const { joining: _j, ...rest } = w; return rest; };

// ------------------------------------------------------------------ one ship (the ship menu)
const shipIn = (e: Empire, id: number) => e.warships.find((w) => w.id === id);
/** A ship's name in menus: its class and hull number ("Cruiser 14"). */
export const shipName = (w: Warship) => `${classOf(w).name} ${w.id}`;
/** Why a ship can't leave its fleet to form one of its own, or null. */
export function checkDetach(e: Empire, ship: number): string | null {
  const w = shipIn(e, ship);
  if (!w) return "No such ship";
  if (flying(w)) return "It is under way: wait until it arrives";
  if (w.fleet === undefined || shipsOf(e.warships, w.fleet).length < 2) return "It is a fleet on its own already";
  return null;
}
/** One ship leaves its fleet and forms a new fleet of one, holding where it is (same stance as the old fleet). */
export function detachShip(e: Empire, ship: number): Empire {
  const why = checkDetach(e, ship);
  if (why) throw new Error(why);
  const w = shipIn(e, ship)!, f = fleetIn(e, w.fleet!), nid = nextFleetId(e.navy);
  return { ...e, navy: [...e.navy, { id: nid, name: fleetName(e.navy), order: { kind: "hold" }, stance: f ? stanceOf(f) : "evasive" }],
    warships: e.warships.map((x) => (x.id === ship ? clean({ ...x, fleet: nid, joining: undefined }) : x)) };
}
/** Fleets a parked ship can move into: your other fleets parked in its system. */
export function fleetsForShip(e: Empire, ship: number): Fleet[] {
  const w = shipIn(e, ship);
  if (!w || flying(w)) return [];
  return e.navy.filter((f) => f.id !== w.fleet && (() => { const o = members(e.warships, f.id); return isParked(o) && o[0].at === w.at; })());
}
/** Why a ship can't move into fleet `into`, or null. */
export function checkTransfer(e: Empire, ship: number, into: number): string | null {
  const w = shipIn(e, ship);
  if (!w) return "No such ship";
  if (w.fleet === into) return "It is in that fleet already";
  if (!fleetsForShip(e, ship).some((f) => f.id === into)) return "That fleet isn't parked in this system";
  return null;
}
/** A parked ship moves into another fleet parked in the same system: it takes that fleet's orbit spot. */
export function transferShip(e: Empire, ship: number, into: number): Empire {
  const why = checkTransfer(e, ship, into);
  if (why) throw new Error(why);
  const lead = leadOf(e.warships, into)!, from = shipIn(e, ship)!.fleet;
  const warships = e.warships.map((x) => (x.id === ship ? clean({ ...x, fleet: into, joining: undefined, planet: overPlanet(lead), layer: layerOf(lead), slot: layerOf(lead) === 1 ? lead.slot : undefined }) : x));
  return { ...e, warships, navy: dropIfEmpty(e.navy, warships, from) };
}
/** Why a ship can't be scrapped, or null. */
export function checkScrap(e: Empire, ship: number): string | null {
  const w = shipIn(e, ship);
  if (!w) return "No such ship";
  if (aboard(w) > 0) return "Troops are aboard: unload them first";
  return null;
}
/** Scrap a ship: it is gone, and so is its upkeep (no refund). A fleet left with no ships is struck off. */
export function scrapShip(e: Empire, ship: number): Empire {
  const why = checkScrap(e, ship);
  if (why) throw new Error(why);
  const warships = e.warships.filter((x) => x.id !== ship);
  return { ...e, warships, navy: dropIfEmpty(e.navy, warships, shipIn(e, ship)!.fleet) };
}
/** Strike fleet `id` off when no ship is left in it. */
const dropIfEmpty = (navy: Fleet[], ws: readonly Warship[], id: number | undefined) => (id === undefined || ws.some((w) => w.fleet === id) ? navy : navy.filter((f) => f.id !== id));

// ------------------------------------------------------------------ the month
const enemyColonies = (e: Empire) => e.rivals.filter((r) => r.war).flatMap((r) => r.colonies);
const enemyShips = (e: Empire) => e.rivals.filter((r) => r.war).flatMap((r) => r.warships);
/** The ships of an enemy fleet (for attack orders): side id and fleet id. */
type Targets = (side: string, fleet: number) => Warship[];
const targetsOf = (e: Empire): Targets => (side, fleet) => members(e.rivals.find((r) => r.id === side && r.war)?.warships ?? [], fleet);
const noTargets: Targets = () => [];

/** Ships with no fleet join one: the nearest fleet taking reinforcements, else (for rivals) a fleet parked with
 *  them, else a new fleet where they are. Empty fleets are struck off. */
function organise(g: Galaxy, side: NavySide, ai: boolean, stance: Stance): NavySide {
  let navy = [...side.navy];
  let ws = [...side.warships];
  const hopsTo = (a: number, b: number) => (a === b ? 0 : pathBetween(g, a, b).length - 1 || Infinity);
  const fresh = new Map<string, number>();
  for (let k = 0; k < ws.length; k++) {
    const w = ws[k];
    // a rival's transports run their own errands (rivals.ts): never in a fleet
    if (ai && isTransport(w)) { if (w.fleet !== undefined) { const { fleet: _f, joining: _j, ...rest } = w; ws[k] = rest; } continue; }
    if (w.fleet !== undefined && navy.some((f) => f.id === w.fleet)) continue;
    // ships found together stay together
    const key = `${w.at}-${flying(w) ? `f${w.to}-${w.arrive}` : `${w.planet ?? ""}-${layerOf(w)}`}`;
    const mate = fresh.get(key);
    if (mate !== undefined) { ws[k] = { ...w, fleet: mate }; continue; }
    // transports don't go off to the war fleet taking reinforcements: they stay where they were built, for the troops
    const take = isTransport(w) ? undefined : navy.filter((f) => f.reinforce && members(ws, f.id).length)
      .map((f) => ({ f, d: hopsTo(w.at, leadOf(ws, f.id)!.at) })).filter((x) => x.d < Infinity).sort((a, b) => a.d - b.d || a.f.id - b.f.id)[0];
    if (take) { ws[k] = { ...w, fleet: take.f.id, joining: true }; continue; }
    // a new transport joins the transports parked where it is
    const pool = isTransport(w) && !flying(w) ? navy.find((f) => { const ms = members(ws, f.id); return ms.length > 0 && ms.every((m) => isTransport(m) && !flying(m) && m.at === w.at && overPlanet(m) === overPlanet(w)); }) : undefined;
    if (pool) { ws[k] = { ...w, fleet: pool.id }; continue; }
    // a rival's ship joins its fleet parked in the same system
    const here = ai && !flying(w) ? navy.find((f) => f.order.kind === "ai" && !f.repairing && members(ws, f.id).some((m) => !flying(m) && m.at === w.at)) : undefined;
    if (here) { ws[k] = { ...w, fleet: here.id }; continue; }
    const id = nextFleetId(navy);
    // your first fleet takes the reinforcements (until you pick another)
    const first = !ai && !navy.some((f) => f.reinforce) && !isTransport(w);
    navy = [...navy, { id, name: fleetName(navy, isTransport(w) ? "Transports" : "Fleet"), order: ai ? { kind: "ai" } : { kind: "hold" }, stance, ...(first ? { reinforce: true } : {}) }];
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

/** Move a fleet to carry out its queued moves, else its order. Returns the ships, and the order and queue after. */
function steer(g: Galaxy, ws: Warship[], f: Fleet, own: readonly Colony[], enemyCols: readonly Colony[], enemy: readonly Warship[], month: number, targets: Targets): { ws: Warship[]; order: Order; route?: Stop[] } {
  const ms = members(ws, f.id);
  if (!isParked(ms) || f.repairing) return { ws, order: f.order, route: f.route };
  const at = ms[0].at, ids = new Set(ms.map((w) => w.id));
  const go = (s: number, planet: number, layer: Layer) => {
    if (s === at && ms.every((w) => overPlanet(w) === planet && layerOf(w) === layer)) return ws;
    if (s !== at && !pathBetween(g, at, s).length) return ws;
    return sendShips(g, ws, ids, s, month, planet, layer);
  };
  // queued moves first: stops in this system are instant, the first one elsewhere starts a flight
  const route = [...(f.route ?? [])];
  if (route.length) {
    let out = ws;
    while (route.length) {
      const st = route.shift()!;
      const planet = st.planet ?? anchorIn(st.system, own, enemyCols), layer = st.layer ?? 1;
      if (st.system !== at && !pathBetween(g, at, st.system).length) continue;
      out = sendShips(g, out, ids, st.system, month, planet, layer);
      if (st.system !== at) break;
    }
    return { ws: out, order: f.order, route: route.length ? route : undefined };
  }
  const o = f.order;
  if (o.kind === "attack") {
    const them = targets(o.side, o.fleet);
    if (!them.length) return { ws, order: { kind: "hold" } };
    const t = them[0];
    if (flying(t)) return { ws: t.to === at ? ws : go(t.to!, t.dest ?? anchorIn(t.to!, own, enemyCols), 1), order: o };
    return { ws: go(t.at, overPlanet(t), layerOf(t)), order: o };
  }
  // an aggressive fleet goes for enemy warships parked elsewhere in its system (not off a blockade)
  if (stanceOf(f) === "aggressive" && o.kind !== "blockade" && !over(enemy, overPlanet(ms[0])).length) {
    const prey = enemy.filter((w) => !flying(w) && w.at === at).sort((a, b) => overPlanet(a) - overPlanet(b))[0];
    if (prey) return { ws: go(at, overPlanet(prey), 1), order: o };
  }
  if (o.kind === "blockade") return { ws: go(sysOf(o.planet), o.planet, 0), order: o };
  if (o.kind === "patrol") {
    const stop = o.systems[o.leg % o.systems.length];
    if (at !== stop) return { ws: go(stop, anchorIn(stop, own, enemyCols), 1), order: { ...o, since: undefined } };
    if (o.since === undefined) return { ws: go(stop, anchorIn(stop, own, enemyCols), 1), order: { ...o, since: month } };
    if (month - o.since < FLEET.patrolStay) return { ws, order: o };
    const leg = (o.leg + 1) % o.systems.length, next = o.systems[leg];
    return { ws: go(next, anchorIn(next, own, enemyCols), 1), order: { ...o, leg, since: undefined } };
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
      return { ws: go(s, p, 1), order: o };
    }
    if (at !== o.system) return { ws: go(o.system, anchorIn(o.system, own, enemyCols), 1), order: o };
    return { ws, order: o };
  }
  return { ws, order: o };
}

/** A fleet set to withdraw that is outgunned over its planet, or worn down away from a home system, pulls back to
 *  the nearest safe colony system of its side (no enemy fleet there, not blockaded). Returns the new ships, or null. */
function withdraw(g: Galaxy, ws: Warship[], f: Fleet, own: readonly Colony[], ownUnits: readonly Unit[], enemyUnits: readonly Unit[], enemyHomes: Set<number>, enemy: readonly Warship[], month: number): Warship[] | null {
  const stance = stanceOf(f);
  if (stance === "aggressive") return null;
  const ms = members(ws, f.id);
  if (!isParked(ms)) return null;
  const at = ms[0].at, p = overPlanet(ms[0]);
  const safe = landedIn(own).filter((c) => !c.state.blockaded && !enemy.some((w) => !flying(w) && w.at === sysOf(c.planet)));
  const homes = new Set(safe.map((c) => sysOf(c.planet)));
  const myHome = new Set(landedIn(own).map((c) => c.planet));
  const str = (us: readonly Unit[], home: boolean) => us.filter((u) => !flying(u) && overPlanet(u) === p).reduce((t, u) => t + u.hp, 0) * (home ? 1 + WAR.defence : 1);
  const theirs = str(enemyUnits, enemyHomes.has(p)), mine = str(ownUnits, myHome.has(p));
  const outgunned = theirs > 0 && (stance === "passive" || theirs > mine * FLEET.withdrawOdds);
  const worn = hullShare(ms) < FLEET.withdrawHull && !homes.has(at);
  if (!outgunned && !worn) return null;
  const dist = (s: number) => pathBetween(g, at, s).length - 1;
  const to = safe.filter((c) => sysOf(c.planet) !== at && pathBetween(g, at, sysOf(c.planet)).length).sort((a, b) => dist(sysOf(a.planet)) - dist(sysOf(b.planet)) || a.planet - b.planet)[0];
  if (!to) return null;
  // ships joining from the same spot go too
  const ids = new Set(shipsOf(ws, f.id).filter((w) => !flying(w) && w.at === at).map((w) => w.id));
  return sendShips(g, ws, ids, sysOf(to.planet), month, to.planet, 1);
}

/** One side's fleets for a month: organise new ships, bring joiners in, pull back fleets that withdraw, finish
 *  repairs, and carry out standing orders. */
function sideNavy<S extends NavySide>(g: Galaxy, side: S, ai: boolean, enemyCols: readonly Colony[], enemy: readonly Warship[], month: number, news: LogEntry[] | null, targets: Targets = noTargets): S {
  const org = organise(g, side, ai, "evasive");
  let ws = join(g, org.warships, month);
  const ownUnits: Unit[] = [...ws, ...platformsOf(side.colonies)], enemyUnits: Unit[] = [...enemy, ...platformsOf(enemyCols)];
  const enemyHomes = new Set(landedIn(enemyCols).map((c) => c.planet));
  const homes = new Set(landedIn(side.colonies).filter((c) => !c.state.blockaded).map((c) => sysOf(c.planet)));
  const navy = org.navy.map((f) => {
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
    const r = steer(g, ws, f, side.colonies, enemyCols, enemy, month, targets);
    ws = r.ws;
    if (news && f.order.kind === "attack" && r.order.kind === "hold") news.push({ tick: month, text: `${f.name}: the enemy fleet it was hunting is gone`, kind: "info" });
    return r.order === f.order && r.route === f.route ? f : { ...f, order: r.order, route: r.route };
  });
  return { ...side, navy, warships: ws };
}

/** The month for every side's fleets (run after the battles). Rivals' fleets only withdraw and regroup; their war
 *  plans move them. */
export function navyMonth(e: Empire, news: LogEntry[]): Empire {
  if (!e.warships.length && !e.navy.length && !e.rivals.some((r) => r.warships.length || r.navy.length)) return e;
  const me = sideNavy(e.galaxy, e, false, enemyColonies(e), enemyShips(e), e.month, news, targetsOf(e));
  const rivals = e.rivals.map((r) => (!r.warships.length && !r.navy.length ? r
    : sideNavy(e.galaxy, r, true, r.war ? e.colonies : [], r.war ? me.warships : [], e.month, null)));
  return { ...me, rivals };
}

/** Run a rival's war plans (which move whole stacks) without touching its fleets that are repairing, or its transports. */
export function besidesRepairs(r: Rival, plan: (r: Rival) => Rival): Rival {
  const resting = new Set(r.navy.filter((f) => f.repairing).map((f) => f.id));
  // transports aren't part of the war plans either: they carry the troops on their own errands (rivals.ts)
  const aside = r.warships.filter((w) => isTransport(w) || (w.fleet !== undefined && resting.has(w.fleet)));
  if (!aside.length) return plan(r);
  const out = plan({ ...r, warships: r.warships.filter((w) => !aside.includes(w)) });
  return { ...out, warships: [...out.warships, ...aside] };
}

/** Group loose ships into fleets by where they are (for old saves and hand-built states). */
export function groupLoose<S extends NavySide>(g: Galaxy, side: S, ai: boolean): S {
  return organise(g, side, ai, "evasive") as S;
}

/** What one of your fleets is up to, for the outliner. */
export type FleetStatus = "combat" | "moving" | "repairing" | "merging" | "idle" | "patrol" | "guard" | "blockade" | "attack";
export function fleetStatus(e: Empire, id: number): FleetStatus {
  const f = fleetIn(e, id), ws = e.warships, ms = members(ws, id);
  if (!f || !ms.length) return "idle";
  if (isParked(ms)) {
    const p = overPlanet(ms[0]);
    const foes: Unit[] = [...enemyShips(e), ...platformsOf(enemyColonies(e))];
    if (foes.some((u) => !flying(u as Warship) && overPlanet(u as Warship) === p)) return "combat";
  }
  if (f.repairing) return "repairing";
  const k = f.order.kind;
  if (k === "patrol" || k === "guard" || k === "blockade" || k === "attack") return k;
  if (!isParked(ms) || (f.route ?? []).length) return "moving";
  if (shipsOf(ws, id).length > ms.length) return "merging";
  return "idle";
}
