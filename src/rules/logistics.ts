// Logistics: the one cargo model that trade and war build on. Pure, like the engine.
//
// - Depots: every colony's orbit is a depot (orbitStock, capacity from engine.depotCapacity). A system's orbital goods
//   are the sum of its depots: anything in the system can count on them, but goods are only used where they physically are.
// - Requests: queued orbital builds and shipyard jobs wait for goods at their colony's depot (Order.waiting, Yard.waiting);
//   orbital upkeep asks for a few months' buffer. Nothing is used until it has arrived.
// - Hulls: freighters you build and own, each with a home colony and a hold. The dispatcher, every month:
//   1. lane routes between systems (from, to, resource, rule: fixed cargo or keep-stocked, priority) take their freighters;
//   2. in each system, idle freighters haul from the depot with the most to spare to whoever requests goods;
//   3. overflow (a depot over capacity) goes to the depot with most room.
//   4. convoys between systems fill what a system can't fill itself.
//   Before that, older freighters docked at home refit into the newest class (refitHulls).
//   A hull flies home -> source (empty), source -> destination (loaded), and back home. Trips between systems cost credits.
//   Lanes without a gate take years: freighters fly them anyway, and only food for troops who would starve first jumps (jump.ts).
// - War hooks: flights carry their path (galaxy.ts pathBetween keeps out of systems an enemy fleet holds), cargo sits in the flight
//   until it lands (so it can be intercepted), and deliver() drops cargo whose destination is gone. A depot is a colony
//   orbit, so blockading or taking an orbit cuts it out.
import { FREIGHT, FREIGHTER, HULLS, INTERSTELLAR_FREIGHT_MULT, JUMP, SHIP_CLASSES } from "./data.ts";
import type { HullDef } from "./data.ts";
import { armyFood, DEPOT_GOODS, depotCapacity, depotTarget, depotUsed, drainAsk, economy, freeSurface, launchesBlocked, LIFTABLE, planOf, techSum, waitingFor } from "./engine.ts";
import { pathBetween, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { ORBITAL_BY_ID } from "./ring.ts";
import { RESOURCES } from "./types.ts";
import type { GameState, LogEntry, Resource, Stock } from "./types.ts";
import type { Colony, Empire, Flight } from "./empire.ts";
import { checkTrade, quote, tradeBlock } from "./trade.ts";
import { lanesApart } from "./jump.ts";
import { armed, jumping } from "./war.ts";

export interface Hull {
  id: number;
  /** The colony it docks at and serves. */
  home: number;
  /** HULLS id when not the plain freighter. */
  kind?: string;
  /** Month it is docked at home again (<= now: docked). */
  busyUntil: number;
  /** Its last trip (set when dispatched): with busyUntil it says where the hauler is (hullWhere). */
  trip?: { from: number; to: number; depart: number; arrive: number;
    /** The month it set off for `from`. */
    sent?: number;
    /** Its loaded leg is a jump on fuel (jump.ts), charged over `from`. */
    jump?: true };
}
/** Where a hauler is this month (Tijmen 2026-12-19: haulers are real ships at the depots): docked at the depot of
 *  `planet`, or on a leg from there `to` the next one (home -> source empty, source -> destination loaded, destination ->
 *  home empty). `jump`: it is charging a jump over `planet` instead of flying. */
export interface HullSpot { planet: number; loaded: boolean; left: number; to?: number; depart?: number; arrive?: number; jump?: true }
export function hullWhere(h: Hull, month: number): HullSpot {
  const t = h.trip;
  if (!t || h.busyUntil <= month) return { planet: h.home, loaded: false, left: 0 };
  const leg = (planet: number, to: number, depart: number, arrive: number, loaded = false): HullSpot => ({ planet, to, depart, arrive, loaded, left: arrive - month });
  // (it set off for its source as many months before it loads as it takes to get there: the month it was sent)
  if (month < t.depart) return leg(h.home, t.from, t.sent ?? month, t.depart);
  if (month < t.arrive) return { ...leg(t.from, t.to, t.depart, t.arrive, true), ...(t.jump ? { jump: true as const } : {}) };
  return leg(t.to, h.home, t.arrive, h.busyUntil);
}
/** The orbit slot a hauler docks at over this colony: its first depot, if it has one. */
export function dockOf(s: GameState): { slot: number; layer: 0 | 1 } | null {
  for (let i = 0; i < s.orbit.length; i++) for (const layer of [0, 1] as const) {
    const id = s.orbit[i][layer];
    if (id && ORBITAL_BY_ID[id]?.kind === "depot") return { slot: i, layer };
  }
  return null;
}
export type Rule = { kind: "fixed"; amount: number } | { kind: "keep"; level: number };
export interface Route {
  id: number;
  from: number;
  to: number;
  resource: Resource;
  rule: Rule;
  /** Higher goes first when freighters are short. */
  priority: number;
  /** A trade route to another faction's depot (`to`): sell `resource` there, or buy it and bring it home to `from`. */
  trade?: { side: "sell" | "buy" };
}

export const newHull = (id: number, home: number, kind?: string): Hull => {
  const h = HULLS.find((x) => x.id === kind);
  return h && h.id !== "freighter" ? { id, home, busyUntil: 0, kind: h.id } : { id, home, busyUntil: 0 };
};
export const HULL_BY_ID: Record<string, HullDef> = Object.fromEntries(HULLS.map((h) => [h.id, h]));
/** The class of a freighter. */
export const hullDef = (h: Hull): HullDef => HULL_BY_ID[h.kind ?? "freighter"] ?? HULLS[0];
/** The newest freighter class this research brings: the only one shipyards build. */
export const newestHull = (techs: readonly string[]): HullDef => HULLS.filter((h) => !h.tech || techs.includes(h.tech)).at(-1)!;
const older = (h: Hull, than: HullDef) => HULLS.indexOf(hullDef(h)) < HULLS.indexOf(than);
/** The freighters of a colony that an upgrade waits for: older than the newest class it knows. */
export const outdated = (e: Empire, c: Colony) => { const best = newestHull(c.state.techs); return best === HULLS[0] ? [] : e.hulls.filter((h) => h.home === c.planet && older(h, best)); };
/** The biggest load a freighter based here carries (a plain freighter's when it has none yet). */
export const holdAt = (e: Empire, planet: number) => Math.max(0, ...hullsAt(e, planet).map((h) => hullDef(h).hold)) || FREIGHTER.hold;
const landedAt = (e: Empire, p: number): Colony | null => e.colonies.find((c) => c.planet === p && c.state.phase === "colony") ?? null;
/** Credits per unit carried: free inside a system, a fee per unit between systems. */
export const freightRate = (from: number, to: number) => (sysOf(from) === sysOf(to) ? 0 : FREIGHT.creditsPerUnit * INTERSTELLAR_FREIGHT_MULT);
/** Credits a unit for an automatic convoy between systems: the lane fee, cut by Freight Lines. */
export const convoyRate = (s: GameState, from: number, to: number) => freightRate(from, to) * Math.max(0, 1 + techSum(s.techs, "convoyFee"));
/** Cargo flying between two of your systems by itself (not on a lane route): the convoys. */
export const convoys = (e: Empire) => e.fleet.filter((f) => f.kind === "freight" && f.cargo && f.route === undefined && sysOf(f.from) !== sysOf(f.to));
export const hullsAt = (e: Empire, p: number) => e.hulls.filter((h) => h.home === p);
/** Freighters based anywhere in a system. */
export const docked = (e: Empire, h: Hull) => h.busyUntil <= e.month;
/** Cargo of `k` already flying to `to`. */
export const inbound = (e: Empire, to: number, k: Resource) => e.fleet.reduce((t, f) => t + (f.cargo && f.to === to && f.cargo.resource === k ? f.cargo.amount : 0), 0);

// ------------------------------------------------------------------ routes
export function checkRoute(e: Empire, r: Omit<Route, "id" | "priority">): string | null {
  if (r.trade) {
    const why = checkTrade(e, r);
    if (why) return why;
  } else if (!landedAt(e, r.from) || !landedAt(e, r.to)) return "Both ends need a landed colony";
  if (r.from === r.to) return "Pick another colony";
  if (sysOf(r.from) === sysOf(r.to)) return "Inside a system, freighters haul between depots by themselves";
  if (!LIFTABLE.includes(r.resource)) return "Unknown cargo";
  if (r.rule.kind === "fixed" ? !FREIGHT.amounts.includes(r.rule.amount) : !FREIGHT.keepLevels.includes(r.rule.level)) return "Unknown rule";
  if (e.routes.filter((x) => x.from === r.from).length >= FREIGHT.perColony) return `At most ${FREIGHT.perColony} routes out of one colony`;
  if (e.routes.some((x) => x.from === r.from && x.to === r.to && x.resource === r.resource && x.trade?.side === r.trade?.side)) return "That route already exists";
  return null;
}
export function addRoute(e: Empire, r: Omit<Route, "id" | "priority"> & { priority?: number }): Empire {
  const why = checkRoute(e, r);
  if (why) throw new Error(why);
  const id = e.nextId;
  return { ...e, routes: [...e.routes, { priority: 0, ...r, id }], nextId: id + 1 };
}
export const removeRoute = (e: Empire, id: number): Empire => ({ ...e, routes: e.routes.filter((r) => r.id !== id) });
export const setPriority = (e: Empire, id: number, priority: number): Empire => ({ ...e, routes: e.routes.map((r) => (r.id === id ? { ...r, priority } : r)) });

/** How much a route wants to carry on its next trip, before hold, source stock and fees. */
export function wanted(e: Empire, r: Route): number {
  if (r.trade) return quote(e, r)?.amount ?? 0;
  if (r.rule.kind === "fixed") return r.rule.amount;
  const to = landedAt(e, r.to);
  return to ? Math.max(0, r.rule.level - to.state.orbitStock[r.resource] - inbound(e, r.to, r.resource)) : 0;
}
/** Average units a month one freighter moves on this route at most: a full trip (hold or fixed cargo) per round trip. */
export function routeThroughput(e: Empire, r: Route) {
  const cargo = r.rule.kind === "fixed" ? Math.min(r.rule.amount, holdAt(e, r.from)) : holdAt(e, r.from);
  return cargo / (2 * routeMonths(e, r));
}
/** Months one way on this route, for the fastest freighter based at its start. */
export const routeMonths = (e: Empire, r: Pick<Route, "from" | "to">) =>
  travelTime(e.galaxy, r.from, r.to, [], Math.min(...hullsAt(e, r.from).map((h) => hullDef(h).perHop), HULLS[0].perHop));
/** A freighter based here that enemy warships don't stop. */
const armouredAt = (e: Empire, planet: number) => hullsAt(e, planet).some((h) => hullDef(h).armoured);
/** Cut off from freight: an enemy fleet holds its orbit, and from low orbit not even an armoured freighter docks. */
const cutOff = (s: GameState | undefined, armoured: boolean) => !!s?.blockaded && !(armoured && s.siege === 1);
/** What a route is doing right now, for the UI and the bottleneck list. `stalled` means goods want to move but can't. */
export function routeStatus(e: Empire, r: Route): { text: string; stalled: boolean } {
  const flying = e.fleet.find((f) => f.route === r.id);
  if (flying) return { text: `in flight, lands in ${Math.max(0, flying.arrive - e.month)} mo`, stalled: false };
  if (r.trade) {
    const why = tradeBlock(e, r);
    if (why) return { text: why, stalled: why !== "stocked" };
  }
  const want = wanted(e, r);
  if (want < 1) return { text: "destination stocked", stalled: false };
  const armoured = armouredAt(e, r.from);
  if (cutOff(landedAt(e, r.from)?.state, armoured) || cutOff(landedAt(e, r.to)?.state, armoured)) return { text: "blockaded by an enemy fleet", stalled: true };
  if (!pathBetween(e.galaxy, sysOf(r.from), sysOf(r.to), armoured ? [] : e.avoid).length) return { text: "every lane there is blockaded", stalled: true };
  const from = landedAt(e, r.from);
  if (!from || (r.trade?.side !== "buy" && from.state.orbitStock[r.resource] < 1)) return { text: `nothing to carry at ${planetOf(e.galaxy, r.from)?.name}`, stalled: true };
  const hulls = hullsAt(e, r.from);
  if (!hulls.length) return { text: "no freighter: build one here", stalled: true };
  if (!hulls.some((h) => docked(e, h))) return { text: `freighters busy (back in ${Math.min(...hulls.map((h) => h.busyUntil)) - e.month} mo)`, stalled: true };
  return { text: "loading", stalled: false };
}

// ------------------------------------------------------------------ depots and requests
const zero = () => Object.fromEntries(RESOURCES.map((k) => [k, 0])) as Stock;
const landedIn = (e: Empire, system: number) => e.colonies.filter((c) => c.state.phase === "colony" && sysOf(c.planet) === system);
/** Months of orbital upkeep each depot asks to keep on hand. */
export const UPKEEP_MONTHS = 6;

/** What a colony's depot asks for, in two tiers. `need`: goods its queued builds and shipyards wait for, an upkeep buffer
 *  for its orbitals and parked warships, a trip's worth for outbound routes. `keep`: the share of each good it drains,
 *  and what its surface is short of on top. A need may take any depot's stock beyond that depot's own needs; a drain
 *  only takes from depots that feed that good. */
export function asksOf(e: Empire, c: Colony): { need: Partial<Stock>; keep: Partial<Stock> } {
  const need: Partial<Stock> = { ...waitingFor(c.state) };
  for (const y of e.yards) if (y.planet === c.planet) for (const [k, v] of Object.entries(y.waiting ?? {}) as [Resource, number][]) if (v > 0) need[k] = (need[k] ?? 0) + v;
  const use = economy(c.state).orbit.flat().filter((o) => o !== null);
  for (const k of LIFTABLE) {
    const burn = -use.reduce((t, o) => t + Math.min(0, o.yield[k] ?? 0), 0);
    if (burn > 0) need[k] = (need[k] ?? 0) + burn * UPKEEP_MONTHS;
  }
  // troops here eat: keep a few months of rations in orbit
  const rations = armyFood(c.state);
  if (rations > 0) need.food = (need.food ?? 0) + Math.ceil(rations * UPKEEP_MONTHS);
  // warships parked over this planet draw upkeep from its depot
  for (const w of e.warships.filter((w) => w.to === undefined && w.planet === c.planet))
    for (const [k, v] of Object.entries(SHIP_CLASSES[w.cls ?? "frigate"].upkeep) as [Resource, number][]) need[k] = (need[k] ?? 0) + v * UPKEEP_MONTHS;
  // outbound lane routes (and trade routes that sell) want a trip's worth ready in orbit
  for (const r of e.routes) {
    if (r.from !== c.planet) continue;
    // a trip's worth of goods (selling or carrying; buying flies out empty). Its fee is paid in credits.
    const trip = r.rule.kind === "fixed" ? r.rule.amount : Math.min(holdAt(e, c.planet), depotTarget(c.state, r.resource));
    if (r.trade?.side !== "buy") need[r.resource] = (need[r.resource] ?? 0) + trip;
  }
  // an older freighter based here refits into the newest class
  if (!c.state.beachhead && outdated(e, c).length)
    for (const [k, v] of Object.entries(newestHull(c.state.techs).refit) as [Resource, number][]) need[k] = (need[k] ?? 0) + v;
  const keep = drainAsk(c.state);
  // warships over this planet want fuel at hand, for a jump of JUMP.ready lanes
  if (c.state.techs.includes(JUMP.tech)) {
    const fuel = JUMP.ready * e.warships.reduce((t, w) => t + (!jumping(w) && armed(w) && w.planet === c.planet ? SHIP_CLASSES[w.cls ?? "frigate"].fuel : 0), 0);
    if (fuel) keep.fuel = Math.max(keep.fuel ?? 0, Math.min(JUMP.tank, fuel));
  }
  return { need, keep };
}
/** Food a colony with troops on it runs down a month that nothing there makes up for. */
function frontShort(s: GameState): number {
  if (armyFood(s) <= 0) return 0;
  const eco = economy(s);
  return Math.max(0, r2(-(eco.net.food + eco.orbitNet.food)));
}
const plus = (a: Partial<Stock>, b: Partial<Stock>) => { const out = { ...a }; for (const [k, v] of Object.entries(b) as [Resource, number][]) out[k] = (out[k] ?? 0) + v; return out; };
/** Everything a colony's depot asks for (needs and drains). */
export function requestsOf(e: Empire, c: Colony): Partial<Stock> {
  const a = asksOf(e, c);
  return plus(a.need, a.keep);
}
/** The rest of the system's depots, less what their own needs take (their shares count as spare): what a colony here
 *  can count on getting for its builds. */
export function nearbyFor(e: Empire, planet: number, asks?: Map<number, Partial<Stock>>): Stock {
  const out = zero();
  if (e.colonies.find((c) => c.planet === planet)?.state.blockaded) return out; // cut off from the rest of the system
  for (const c of landedIn(e, sysOf(planet))) {
    if (c.planet === planet || c.state.blockaded || c.state.beachhead) continue; // (a foothold's stores stay with its troops)
    const own = asks?.get(c.planet) ?? asksOf(e, c).need;
    for (const k of LIFTABLE) out[k] += Math.max(0, c.state.orbitStock[k] - (own[k] ?? 0));
  }
  return out;
}
/** A colony as its panels see it: with the spare in the rest of its system as it is now. The same object for the same
 *  empire, and the colony's own state when that is already up to date, so its economy is worked out once, not on every
 *  panel and alert that asks (economy() is kept per state object). */
const views = new WeakMap<Empire, Map<number, GameState>>();
export function colonyView(e: Empire, c: Colony): GameState {
  if (c.state.phase !== "colony") return c.state;
  let m = views.get(e);
  if (!m) views.set(e, (m = new Map()));
  let v = m.get(c.planet);
  if (!v) {
    const nearby = nearbyFor(e, c.planet), had = c.state.nearby;
    v = had && RESOURCES.every((k) => had[k] === nearby[k]) ? c.state : { ...c.state, nearby };
    m.set(c.planet, v);
  }
  return v;
}
/** Refresh every colony's view of the other depots in its system (engine checks count on them). */
export function withNearby(e: Empire): Empire {
  // each depot's requests once (not once per neighbour: that grew with the square of the colonies in a system)
  const landed = e.colonies.filter((c) => c.state.phase === "colony");
  const asks = new Map(landed.map((c) => [c.planet, asksOf(e, c)]));
  const needs = new Map([...asks].map(([p, a]) => [p, a.need]));
  // wants (what launches never send down): needs, and the share of each good it feeds (a drained share is there to go down)
  const wants = (c: Colony) => { const out = { ...asks.get(c.planet)!.need }; for (const k of LIFTABLE) { const t = planOf(c.state, k) === "feed" ? depotTarget(c.state, k) : 0; if (t > 0) out[k] = (out[k] ?? 0) + t; } return out; };
  return { ...e, colonies: e.colonies.map((c) => (c.state.phase === "colony" ? { ...c, state: { ...c.state, nearby: nearbyFor(e, c.planet, needs), wants: wants(c) } } : c)) };
}
/** Goods a colony can count on: its own depot plus the spare in the rest of its system. */
export function available(e: Empire, planet: number): Stock {
  const c = e.colonies.find((x) => x.planet === planet)!, n = nearbyFor(e, planet), out = zero();
  // launches bring surface goods up by themselves: count what this surface has free, less what its shipyards already wait for
  const yards: Partial<Stock> = {};
  for (const y of e.yards) if (y.planet === planet) for (const [k, v] of Object.entries(y.waiting ?? {}) as [Resource, number][]) yards[k] = (yards[k] ?? 0) + v;
  const lifts = c.state.phase === "colony" && !launchesBlocked(c.state);
  for (const k of RESOURCES) out[k] = c.state.orbitStock[k] + n[k] + (lifts && LIFTABLE.includes(k) ? Math.max(0, freeSurface(c.state, k) - (yards[k] ?? 0)) : 0);
  return out;
}

/** A system's orbital goods: every depot (held, capacity), the total, and cargo flying between them. */
export function systemOrbit(e: Empire, system: number) {
  const held = zero(), moving = zero();
  const here = landedIn(e, system);
  const depots = here.map((c) => ({ planet: c.planet, stock: c.state.orbitStock, used: depotUsed(c.state), capacity: depotCapacity(c.state) }));
  for (const c of here) for (const k of RESOURCES) held[k] += c.state.orbitStock[k];
  for (const f of e.fleet) if (f.cargo && sysOf(f.to) === system && sysOf(f.from) === system) moving[f.cargo.resource] += f.cargo.amount;
  return { held, moving, colonies: here.length, depots, capacity: depots.reduce((t, d) => t + d.capacity, 0) };
}
/** Freight flying to this colony (for "arriving in n months" on build queues and shipyards). */
export const deliveriesTo = (e: Empire, planet: number) => e.fleet.filter((f) => f.cargo && f.to === planet);

// ------------------------------------------------------------------ the dispatcher
const r2 = (x: number) => Math.round(x * 100) / 100;
/** The systems a freighter keeps out of. */
const avoids = (e: Empire, h: Hull): readonly number[] => (hullDef(h).armoured ? [] : e.avoid);
const legs = (e: Empire, h: Hull, a: number, b: number) => (a === b ? 0 : travelTime(e.galaxy, a, b, avoids(e, h), hullDef(h).perHop));

/** Older freighters become the newest class where they dock (HULLS): one a month per colony, at once, so the rest keep
 *  hauling, and only from what its depot holds beyond everything else asked of it. */
export function refitHulls(e: Empire, news: LogEntry[]): Empire {
  const done = new Map<number, HullDef>(), paid = new Map<number, Partial<Stock>>();
  for (const c of e.colonies) {
    if (c.state.phase !== "colony" || c.state.blockaded || c.state.beachhead) continue;
    const h = outdated(e, c).find((x) => docked(e, x));
    if (!h) continue;
    const to = newestHull(c.state.techs), need = asksOf(e, c).need; // (the refit is one of its needs)
    if ((Object.keys(to.refit) as Resource[]).some((k) => c.state.orbitStock[k] < (need[k] ?? 0))) continue;
    done.set(h.id, to); paid.set(c.planet, to.refit);
  }
  if (!done.size) return e;
  const hulls = e.hulls.map((h) => { const to = done.get(h.id); return to ? { ...h, kind: to.id } : h; });
  for (const to of new Set(done.values())) {
    if (!e.hulls.some((h) => hullDef(h) === to)) news.push({ tick: e.month, topic: "ships", at: { planet: [...paid.keys()][0] }, text: `Your freighters are becoming ${to.name}s, one by one as they dock at home`, kind: "good" });
    if (!hulls.some((h) => older(h, to))) news.push({ tick: e.month, topic: "ships", at: { planet: [...paid.keys()][0] }, text: `All your freighters are ${to.name}s now`, kind: "good" });
  }
  const pay = (s: Stock, cost: Partial<Stock>) => { const out = { ...s }; for (const [k, v] of Object.entries(cost) as [Resource, number][]) out[k] = r2(out[k] - v); return out; };
  return { ...e, hulls, colonies: e.colonies.map((c) => { const cost = paid.get(c.planet); return cost ? { ...c, state: { ...c.state, orbitStock: pay(c.state.orbitStock, cost) } } : c; }) };
}

/** One month of freight: lane routes by priority, then in-system hauls to requests, then overflow. Each trip is a Flight. */
export function dispatch(e: Empire, news: LogEntry[] = []): Empire {
  if (!e.hulls.length) return e;
  // a blockaded depot is cut off: nothing flies to or from it; lanes through enemy-held systems are avoided. Armoured
  // freighters fly past the enemy, and dock unless it holds low orbit.
  const armada = e.hulls.some((h) => hullDef(h).armoured);
  const cols = new Map(e.colonies.filter((c) => c.state.phase === "colony" && !cutOff(c.state, armada)).map((c) => [c.planet, c]));
  const avoid = e.avoid;
  const stocks = new Map([...cols].map(([p, c]) => [p, { ...c.state.orbitStock }]));
  const fleet = [...e.fleet];
  const hulls = e.hulls.map((h) => ({ ...h }));
  let credits = e.credits;
  const inFlight = (to: number, k: Resource) => fleet.reduce((t, f) => t + (f.cargo && f.to === to && f.cargo.resource === k ? f.cargo.amount : 0), 0);
  const idle = (system: number) => hulls.filter((h) => h.busyUntil <= e.month && sysOf(h.home) === system && cols.has(h.home));
  const calm = (p: number) => !cols.get(p)?.state.blockaded;
  /** Whether any freighter can fly from a to b, or (`armoured`) one the enemy doesn't stop. */
  const flyable = (a: number, b: number, armoured: boolean) => armoured || (calm(a) && calm(b) && pathBetween(e.galaxy, sysOf(a), sysOf(b), avoid).length > 0);
  /** Whether this freighter can make the trip: out to `from` and on to `to` (enemies on the way back may be gone by then). */
  const able = (h: Hull, from: number, to: number) => { const a = !!hullDef(h).armoured; return flyable(h.home, from, a) && flyable(from, to, a); };
  /** Whether a trip is open: to any freighter, or to an armoured one idle at either end. */
  const open = (from: number, to: number) => flyable(from, to, false) || (armada && [sysOf(from), sysOf(to)].some((s) => idle(s).some((h) => hullDef(h).armoured)));

  /** Fuel a freighter burns to jump there, what the depots of a system have of it, and paying it. */
  const hullFuel = (h: Hull, from: number, to: number) => (hullDef(h).fuel ?? Infinity) * lanesApart(e.galaxy, sysOf(from), sysOf(to));
  const tanks = (p: number) => [...cols.keys()].filter((q) => sysOf(q) === sysOf(p) && calm(q)).map((q) => stocks.get(q)!).sort((a, b) => b.fuel - a.fuel);
  const burn = (p: number, n: number) => { for (const st of tanks(p)) { const x = Math.min(n, st.fuel); st.fuel -= x; n -= x; } };
  /** An idle freighter that can jump from here to there now, with fuel for it. */
  const jumper = (from: number, to: number) => {
    if (!e.jumpFreight || sysOf(from) === sysOf(to) || !cols.get(from)!.state.techs.includes(JUMP.tech)) return undefined;
    const have = tanks(from).reduce((t, st) => t + st.fuel, 0);
    return idle(sysOf(from)).filter((h) => hullFuel(h, from, to) <= have && able(h, h.home, from)).sort((a, b) => legs(e, a, a.home, from) - legs(e, b, b.home, from) || hullDef(b).hold - hullDef(a).hold)[0];
  };

  /** Hull h flies home -> from (empty), loads up to n of k, flies to `to`, then home. Returns what it loaded. */
  const fly = (h: Hull, from: number, to: number, k: Resource, n: number, route?: number, side?: "sell" | "buy", rate = freightRate(from, to), jump = false) => {
    const src = stocks.get(from)!, loads = side !== "buy";
    n = Math.floor(Math.min(n, hullDef(h).hold, loads ? src[k] : Infinity));
    const fee = (x: number) => x * rate;
    if (fee(n) > credits + 1e-9) n = Math.floor(credits / rate + 1e-9);
    if (n < 1) return 0;
    if (loads) src[k] -= n;
    credits = r2(credits - fee(n));
    const out = legs(e, h, h.home, from), there = jump ? JUMP.charge : legs(e, h, from, to);
    if (jump) burn(from, hullFuel(h, from, to));
    const f: Flight = { kind: side ? "trade" : "freight", from, to, depart: e.month + out, arrive: e.month + out + there, hull: h.id, path: jump ? [sysOf(from), sysOf(to)] : pathBetween(e.galaxy, sysOf(from), sysOf(to), avoids(e, h), hullDef(h).perHop), ...(jump ? { jump: true as const } : {}) };
    if (loads) f.cargo = { resource: k, amount: n };
    if (side) f.deal = { side, resource: k, amount: n };
    if (route !== undefined) f.route = route;
    fleet.push(f);
    h.trip = { from, to, depart: f.depart, arrive: f.arrive, sent: e.month, ...(jump ? { jump: true as const } : {}) };
    // (enemy warships on every way back: it counts on them being gone by then)
    const back = legs(e, h, to, h.home);
    h.busyUntil = f.arrive + (Number.isFinite(back) ? back : travelTime(e.galaxy, to, h.home, [], hullDef(h).perHop));
    return n;
  };
  /** The idle hull in this system closest to `from` that can take a load from there to `to` (the biggest of equals). */
  const nearestHull = (system: number, from: number, to: number) => idle(system).filter((h) => able(h, from, to)).sort((a, b) => legs(e, a, a.home, from) - legs(e, b, b.home, from) || hullDef(b).hold - hullDef(a).hold)[0];
  /** An idle freighter of colony `r.from` for a route (the biggest that can fly it). */
  const routeHull = (r: Route) => hulls.filter((x) => x.home === r.from && x.busyUntil <= e.month && able(x, r.from, r.to)).sort((a, b) => hullDef(b).hold - hullDef(a).hold)[0];

  // 1. lane routes: each colony's own freighters, highest priority first (one trip per route per month)
  for (const r of [...e.routes].sort((a, b) => b.priority - a.priority || a.id - b.id)) {
    if (r.trade) {
      // to another faction's depot: what the host will trade now (prices, their stock and credits, yours)
      const h = stocks.has(r.from) ? routeHull(r) : undefined;
      if (!h || tradeBlock({ ...e, fleet }, r, stocks.get(r.from))) continue;
      fly(h, r.from, r.to, r.resource, quote({ ...e, fleet }, r, stocks.get(r.from))!.amount, r.id, r.trade.side);
      continue;
    }
    if (!stocks.has(r.from) || !stocks.has(r.to)) continue;
    const h = routeHull(r);
    if (!h) continue; // none docked, or every way there is blockaded
    const want = r.rule.kind === "fixed" ? r.rule.amount : Math.max(0, r.rule.level - stocks.get(r.to)![r.resource] - inFlight(r.to, r.resource));
    if (want >= 1) fly(h, r.from, r.to, r.resource, want, r.id);
  }

  // 2. in each system: haul to requests from the depot with most to spare
  const systems = new Set([...cols.keys()].map(sysOf));
  const tiers = new Map([...cols].map(([p, c]) => [p, asksOf(e, c)]));
  const all = new Map([...tiers].map(([p, a]) => [p, plus(a.need, a.keep)]));
  // (a foothold's stores stay with its troops: nothing is hauled away from it)
  const kept = (p: number) => !!cols.get(p)!.state.beachhead;
  const spare = (p: number, k: Resource) => (kept(p) ? 0 : stocks.get(p)![k] - (all.get(p)![k] ?? 0));
  const beyondNeeds = (p: number, k: Resource) => (kept(p) ? 0 : stocks.get(p)![k] - (tiers.get(p)!.need[k] ?? 0));
  // (each pair's lane path once: asked per depot, good and source, it was a fifth of a late month)
  // months as the slowest freighter flies it (a front's food on the way has to last that long)
  const times = new Map<string, number>(), slowest = Math.max(...hulls.map((h) => hullDef(h).perHop));
  const time = (q: number, p: number) => {
    const key = `${q}>${p}`;
    let t = times.get(key);
    if (t === undefined) times.set(key, (t = travelTime(e.galaxy, q, p, flyable(q, p, false) ? avoid : [], slowest)));
    return t;
  };
  // troops eat first: a front's convoys leave before anything else is hauled. They keep what the troops there run down over
  // the whole flight on the way, on top of the months in the depot (or a far army got six months of food every
  // eighteen), in loads worth the trip. From the nearest depot with food to spare and a freighter to carry it, in its
  // own system first.
  for (const [p, c] of cols) {
    const short = frontShort(c.state), k: Resource = "food";
    if (!short) continue;
    const from = [...cols.keys()].filter((q) => q !== p && beyondNeeds(q, k) >= 1 && open(q, p)).sort((a, b) => time(a, p) - time(b, p) || beyondNeeds(b, k) - beyondNeeds(a, k));
    if (!from.length) continue;
    // they would starve before anything that flies is there: one freighter that can jumps ahead (jump.ts)
    const lasts = Math.max(0, stocks.get(p)![k] + c.state.stock[k]) / short, wait = Math.min(time(from[0], p), ...fleet.filter((f) => f.to === p && f.cargo?.resource === k).map((f) => f.arrive - e.month));
    if (wait > Math.max(lasts, 2)) {
      const src = from.find((q) => jumper(q, p));
      if (src !== undefined) fly(jumper(src, p)!, src, p, k, Math.min(Math.ceil(short * (wait + UPKEEP_MONTHS)), beyondNeeds(src, k)), undefined, undefined, convoyRate(cols.get(src)!.state, src, p), true);
    }
    const total = (tiers.get(p)!.need[k] ?? 0) + Math.ceil(short * time(from.find((q) => beyondNeeds(q, k) >= short * UPKEEP_MONTHS) ?? from[from.length - 1], p));
    let need = total - stocks.get(p)![k] - inFlight(p, k);
    if (need < Math.min(FREIGHT.convoyMin, total / 2)) continue;
    for (const src of from) while (need >= 1 && beyondNeeds(src, k) >= Math.min(need, FREIGHT.convoyMin)) {
      const h = nearestHull(sysOf(src), src, p) ?? nearestHull(sysOf(p), src, p);
      const n = h ? fly(h, src, p, k, Math.min(need, beyondNeeds(src, k)), undefined, undefined, convoyRate(cols.get(src)!.state, src, p)) : 0;
      if (n < 1) break;
      need -= n;
    }
  }
  for (const s of systems) {
    const members = [...cols.keys()].filter((p) => sysOf(p) === s);
    if (members.length < 2) continue;
    // first what builds, yards, upkeep and routes need (from anything beyond the others' needs), then drains (from
    // depots feeding that good: their whole stock beyond their needs; a depot that drains it too keeps its own)
    for (const pass of ["need", "keep"] as const) {
      const ask = pass === "need" ? (p: number) => tiers.get(p)!.need : (p: number) => all.get(p)!;
      const free = pass === "need" ? beyondNeeds : spare;
      for (const p of members) for (const k of LIFTABLE) {
        let need = (ask(p)[k] ?? 0) - stocks.get(p)![k] - inFlight(p, k);
        while (need >= 1) {
          // no 1-unit trips: wait for a load worth flying, unless that is all that's asked
          const src = members.filter((q) => q !== p && free(q, k) >= Math.min(need, FREIGHT.shareMin) && open(q, p)).sort((a, b) => free(b, k) - free(a, k))[0];
          if (src === undefined) break;
          const h = nearestHull(s, src, p);
          if (!h) break;
          const n = fly(h, src, p, k, Math.min(need, free(src, k)));
          if (n < 1) break;
          need -= n;
        }
      }
    }
    // 3. overflow: a depot over capacity sends its most plentiful good to the depot with most room
    for (const p of members) {
      const c = cols.get(p)!, over = DEPOT_GOODS.reduce((t, k) => t + Math.max(0, stocks.get(p)![k]), 0) - depotCapacity(c.state);
      if (over < 1) continue;
      const room = (q: number) => depotCapacity(cols.get(q)!.state) - DEPOT_GOODS.reduce((t, k) => t + Math.max(0, stocks.get(q)![k] + inFlight(q, k)), 0);
      const dst = members.filter((q) => q !== p && room(q) >= 1 && open(p, q)).sort((a, b) => room(b) - room(a))[0];
      const k = [...DEPOT_GOODS].sort((a, b) => spare(p, b) - spare(p, a))[0];
      const h = dst === undefined ? undefined : nearestHull(s, p, dst);
      if (h) fly(h, p, dst!, k, Math.min(over, room(dst!), spare(p, k)));
    }
  }

  // 4. convoys: what a system can't fill itself comes over the lanes from your other systems, by itself. Same tiers as
  //    in a system (needs from anything beyond the others' needs, drains only from depots that feed the good), nearest
  //    source first, loads of at least FREIGHT.convoyMin, a fee a unit; lanes through enemy-held systems are avoided.
  if (systems.size > 1) for (const pass of ["need", "keep"] as const) {
    // (a freighter isn't tied up for years: FREIGHT.convoyFar)
    const free = pass === "need" ? beyondNeeds : spare, far = FREIGHT.convoyFar[pass];
    for (const p of cols.keys()) for (const k of LIFTABLE) {
      const ask = pass === "need" ? tiers.get(p)!.need : all.get(p)!;
      let need = (ask[k] ?? 0) - stocks.get(p)![k] - inFlight(p, k);
      while (need >= 1) {
        const least = Math.min(need, FREIGHT.convoyMin);
        const src = [...cols.keys()].filter((q) => sysOf(q) !== sysOf(p) && free(q, k) >= least && time(q, p) + time(p, q) <= far && open(q, p))
          .sort((a, b) => time(a, p) - time(b, p) || free(b, k) - free(a, k))[0];
        if (src === undefined) break;
        // a freighter from the source's system, else one from home flies out empty to fetch it
        const h = nearestHull(sysOf(src), src, p) ?? nearestHull(sysOf(p), src, p);
        if (!h) break;
        const n = fly(h, src, p, k, Math.min(need, free(src, k)), undefined, undefined, convoyRate(cols.get(src)!.state, src, p));
        if (n < 1) break;
        need -= n;
      }
    }
  }
  return {
    ...e, fleet, hulls, credits,
    colonies: e.colonies.map((c) => {
      const st = stocks.get(c.planet);
      if (!st) return c;
      for (const k of RESOURCES) st[k] = r2(st[k]);
      return { ...c, state: { ...c.state, orbitStock: st } };
    }),
  };
}

/** A freight flight lands: the cargo goes into the destination's orbit (lost if that colony is gone). */
export function deliver(e: Empire, f: Flight): Empire {
  if (!f.cargo || !landedAt(e, f.to)) return e;
  const { resource: k, amount } = f.cargo;
  return { ...e, colonies: e.colonies.map((c) => (c.planet === f.to ? { ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, [k]: r2(c.state.orbitStock[k] + amount) } } } : c)) };
}

// ------------------------------------------------------------------ feeding the troops
export interface Larder {
  /** Food the troops eat a month, and what the colony runs down a month in all (0: it feeds itself). */
  eat: number; short: number;
  /** Food within the troops' reach, and what convoys and haulers bring. */
  held: number; coming: number;
  /** Months until the next food lands (null: none on its way). */
  next: number | null;
  /** Months until the food is gone with what is on its way (Infinity: it lasts), and whether they go without now. */
  months: number; hungry: boolean;
  /** What keeps more food from coming, and what to do about it (null: nothing does). */
  why: string | null;
}
/** How long the troops on a colony of yours can eat, and what stops more food; null without troops there. */
export function larder(e: Empire, planet: number): Larder | null {
  const c = landedAt(e, planet);
  if (!c || armyFood(c.state) <= 0) return null;
  const s = c.state, eco = economy(s), eat = eco.upkeep.troops, short = frontShort(s);
  const held = r2(s.stock.food + (launchesBlocked(s) ? 0 : s.orbitStock.food));
  // (through a blockade only armoured freighters come, and only from high orbit)
  const armoured = new Set(e.hulls.filter((h) => hullDef(h).armoured).map((h) => h.id));
  const flights = e.fleet.filter((f) => f.cargo?.resource === "food" && f.to === planet && !cutOff(s, f.hull !== undefined && armoured.has(f.hull)));
  const coming = flights.reduce((t, f) => t + f.cargo!.amount, 0), hungry = eco.upkeep.unfed > 0.01;
  let months = Infinity;
  if (short > 0) {
    let left = held;
    const last = Math.max(0, ...flights.map((f) => f.arrive - e.month));
    for (let m = 1; months === Infinity && m <= 600; m++) {
      left -= short;
      if (left < 0) months = m - 1;
      for (const f of flights) if (f.arrive - e.month === m) left += f.cargo!.amount;
      // convoys keep coming: food that holds out until the last one on its way is a line that works
      if (flights.length && m >= last && left >= 0) break;
    }
  }
  const next = flights.length ? Math.max(1, Math.min(...flights.map((f) => f.arrive - e.month))) : null;
  // (months of food already on its way and there in time: nothing to fix, it only has to land)
  const fine = (months === Infinity && !hungry) || (coming >= short * UPKEEP_MONTHS && next! <= Math.max(UPKEEP_MONTHS, months));
  return { eat, short, held, coming, next, months, hungry, why: fine ? null : foodBlock(e, c, Math.max(UPKEEP_MONTHS, Number.isFinite(months) ? months : 0)) };
}
function foodBlock(e: Empire, c: Colony, lasts: number): string | null {
  const armoured = e.hulls.some((h) => hullDef(h).armoured);
  if (cutOff(c.state, armoured)) return launchesBlocked(c.state) ? "An enemy fleet in low orbit cuts them off from the depot: win the orbit back" : "An enemy fleet keeps freighters away: win the orbit back";
  const from = e.colonies.filter((x) => x.planet !== c.planet && x.state.phase === "colony" && !x.state.blockaded && !x.state.beachhead
    && x.state.orbitStock.food - (asksOf(e, x).need.food ?? 0) >= 1);
  if (!from.length) return "No depot of yours has food to spare: grow more, or let a farm world feed its depot";
  if (!from.some((x) => sysOf(x.planet) === sysOf(c.planet) || pathBetween(e.galaxy, sysOf(x.planet), sysOf(c.planet), armoured ? [] : e.avoid).length)) return "No open lane for freighters: enemy warships hold every way there";
  // food that is there only after they have starved is no help
  const slow = Math.min(...from.map((x) => travelTime(e.galaxy, x.planet, c.planet, armoured ? [] : e.avoid)));
  if (slow > lasts) return `The nearest food is ${slow} months away: build the jump gates on the way there`;
  if (!e.hulls.length) return "You have no freighters: build some";
  if (e.credits < 1) return "No credits left for the freight fee";
  if (!e.hulls.some((h) => docked(e, h))) return "Every freighter is busy: build more";
  return null;
}

// ------------------------------------------------------------------ overview
/** Everything the logistics overview shows: routes with their status, hulls, and where goods are stuck or short. */
export function logisticsReport(e: Empire) {
  const routes = e.routes.map((r) => ({ route: r, ...routeStatus(e, r), throughput: routeThroughput(e, r) }));
  const hulls = e.hulls;
  const shortages = e.colonies.filter((c) => c.state.phase === "colony").flatMap((c) => {
    const eco = economy(c.state);
    return [...eco.shortages.map((k) => ({ planet: c.planet, resource: k, where: "surface" as const })),
      ...eco.orbitShortages.map((k) => ({ planet: c.planet, resource: k, where: "orbit" as const }))];
  });
  const waiting = e.colonies.filter((c) => c.state.phase === "colony").flatMap((c) => {
    const ask = { ...waitingFor(c.state) };
    for (const y of e.yards) if (y.planet === c.planet) for (const [k, v] of Object.entries(y.waiting ?? {}) as [Resource, number][]) ask[k] = (ask[k] ?? 0) + v;
    return (Object.entries(ask) as [Resource, number][]).filter(([k, v]) => v - c.state.orbitStock[k] >= 1)
      .map(([k, v]) => ({ planet: c.planet, resource: k, missing: r2(v - c.state.orbitStock[k]), coming: inbound(e, c.planet, k) }));
  });
  return {
    routes, waiting,
    stalled: routes.filter((r) => r.stalled),
    hulls: { total: hulls.length, docked: hulls.filter((h) => docked(e, h)).length, away: hulls.filter((h) => !docked(e, h)).length,
      kinds: HULLS.map((d) => ({ name: d.name, n: hulls.filter((h) => hullDef(h) === d).length })).filter((x) => x.n) },
    shortages,
  };
}
