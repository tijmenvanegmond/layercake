// Colony ships (Tijmen 2026-12-24: "we need colony ships to be real ships"). A colony ship is a ship like any other
// (SHIP_CLASSES.colony, war.ts): built in a shipyard, it waits in orbit in a fleet of its own until you send it, spools up
// and jumps like every ship, can be escorted (merged into a fleet), shot at and lost with its colonists.
//
// - Over a world you could settle it starts scouting: that world opens as a colony in its "orbit" phase (flight.ts: the
//   ship flies round, scans on its battery, lands), and Colony.ship names the ship flying there. The flight decides which
//   slot and layer the ship is in, so it is shot at where it really is.
// - It lands: the ship is gone, the colony stays. It jumps on (or is destroyed): the "orbit" colony closes, and what was
//   scanned stays on your chart.
import { sameWorld } from "./climate.ts";
import { BODIES, DIPLOMACY, DRONE } from "./data.ts";
import { bodyOfClass, newGame, techSum } from "./engine.ts";
import { colonyOn, empireTechs, HOME, landed, othersOn, rivalName, sideName, systemsOf } from "./factions.ts";
import type { Colony, Empire, Faction, Rival } from "./factions.ts";
import { aloft } from "./flight.ts";
import { pathBetween, pid, planetOf, sysOf } from "./galaxy.ts";
import { newHull } from "./logistics.ts";
import { detachShip } from "./navy.ts";
import { charted, newProbe } from "./probes.ts";
import { freeLand, syncRing } from "./shared.ts";
import type { GameState, Layer, LogEntry, Vision } from "./types.ts";
import { clampRel, fleetTime, isColonyShip, jumping, jumpShips, layerOf, overPlanet, stayPut } from "./war.ts";
import type { Warship } from "./war.ts";

// ------------------------------------------------------------------ which ships there are
type Holds = Pick<Faction, "colonies" | "warships">;
/** The ids of the ships scouting a world (flying round it before they land). */
const scoutIds = (f: Pick<Faction, "colonies">) => new Set(f.colonies.flatMap((c) => (c.ship !== undefined && !landed(c) ? [c.ship] : [])));
/** The colony ship scouting `planet`, if any. */
export const scoutAt = (f: Holds, planet: number): Warship | undefined => {
  const c = f.colonies.find((x) => x.planet === planet && !landed(x) && x.ship !== undefined);
  return c && f.warships.find((w) => w.id === c.ship);
};
/** Is this ship scouting (and not leaving)? Its flight places it, not its fleet (berths.ts). */
export const scouting = (f: Holds) => { const ids = scoutIds(f); return (w: Warship) => ids.has(w.id) && !jumping(w); };
/** Colony ships ready to be sent: in orbit, neither under way nor scouting a world. */
export const spareShips = (f: Holds): Warship[] => { const busy = scoutIds(f); return f.warships.filter((w) => isColonyShip(w) && !jumping(w) && !busy.has(w.id)); };

// ------------------------------------------------------------------ sending one
/** Months until a colony ship would be over `planet`. */
const tripOf = (e: Empire, w: Warship, planet: number) => fleetTime(e.galaxy, w.at, sysOf(planet), [w], overPlanet(w), planet);
const reaches = (e: Empire, from: number, planet: number) => pathBetween(e.galaxy, sysOf(from), sysOf(planet)).length > 0;
/** The colony ship that would go to `planet`: the nearest ready one, else the nearest one scouting another world. */
export function shipFor(e: Empire, planet: number): Warship | undefined {
  const near = (ws: Warship[]) => ws.filter((w) => reaches(e, overPlanet(w), planet)).sort((a, b) => tripOf(e, a, planet) - tripOf(e, b, planet) || a.id - b.id)[0];
  return near(spareShips(e)) ?? near(e.warships.filter(scouting(e)));
}
/** Where a new ship would set off from: the landed colony closest (in months) to the target, or your home system's first world. */
export function launchSite(e: Empire, to: number): number {
  const sites = e.colonies.filter(landed).map((c) => c.planet);
  if (!sites.length) return pid(e.known[0] ?? HOME, 0);
  const time = (p: number) => fleetTime(e.galaxy, sysOf(p), sysOf(to), [{ cls: "colony" }], p, to);
  return sites.reduce((best, p) => (time(p) < time(best) ? p : best));
}
/** Why no colony ship could settle this world at all, or null. */
function checkWorld(e: Empire, planet: number): string | null {
  const p = planetOf(e.galaxy, planet);
  if (!p) return "No such planet";
  if (!e.known.includes(sysOf(planet))) return "Survey this system first";
  if (p.kind === "gas") return "Gas giants have no surface to land on";
  const settleWhy = BODIES[bodyOfClass(p.planetClass)].settle;
  if (settleWhy) return settleWhy;
  // shared planets: you can settle beside others while some land is still free
  if (!colonyOn(e, planet) && othersOn(e, planet).length && !freeLand(othersOn(e, planet), p.size)) return "No free land left on it";
  return null;
}
/** Why a colony ship can't go to this planet, or null if it can. `from`: for a ship yet to be built there (rivals plan
 *  ahead), whether you have one or not. */
export function checkSend(e: Empire, planet: number, from?: number): string | null {
  const why = checkWorld(e, planet);
  if (why) return why;
  const here = colonyOn(e, planet);
  if (here) return landed(here) ? "You already have a colony here" : "Your ship is already here";
  if (e.warships.some((w) => isColonyShip(w) && jumping(w) && w.dest === planet)) return "Your ship is already on its way here";
  if (from === undefined && !spareShips(e).length && !e.warships.some(scouting(e))) return "No colony ship ready: build one at a colony with a grown city";
  if (from === undefined ? !shipFor(e, planet) : !reaches(e, from, planet)) return "No jump gate on the way: build one at a shipyard";
  return null;
}
/** Send a colony ship to settle `planet`: the nearest one ready (it leaves its escort, if it has one), else the one scouting
 *  another world. It spools up where it is, then is there. */
export function sendShip(e: Empire, planet: number): Empire {
  const why = checkSend(e, planet);
  if (why) throw new Error(why);
  const w = shipFor(e, planet)!;
  const out = alone(e, w.id), fleet = out.warships.find((x) => x.id === w.id)!.fleet;
  const navy = out.navy.map((f) => (f.id === fleet ? { ...f, order: { kind: "hold" as const }, route: undefined, aim: undefined, repairing: false } : f));
  // already over it (it was waiting there): it starts scouting at once
  return startScouting(followFlights({ ...out, navy, warships: jumpShips(out.galaxy, out.warships, new Set([w.id]), sysOf(planet), out.month, planet, 1) }), []);
}
/** The ship in a fleet of its own (one shared with other ships goes on without it). */
const alone = (e: Empire, ship: number): Empire => {
  const fleet = e.warships.find((w) => w.id === ship)?.fleet;
  return fleet !== undefined && e.warships.some((w) => w.fleet === fleet && w.id !== ship) ? detachShip(e, ship) : e;
};

// ------------------------------------------------------------------ over a world
/** Colony ships that sit over a world they could settle start scouting it: it opens as a colony in its orbit phase.
 *  One passing through (its fleet has more stops) flies on. */
export function startScouting(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const w of spareShips(e)) {
    const planet = overPlanet(w), f = e.navy.find((x) => x.id === w.fleet);
    if (colonyOn(next, planet) || f?.route?.length || f?.repairing) continue;
    const why = checkWorld(next, planet);
    if (!why) next = scout(alone(next, w.id), w, planet, news);
    else if (w.came !== undefined) news.push({ tick: e.month, text: `Colony ship reached ${planetOf(e.galaxy, planet)?.name ?? "?"}: ${why[0].toLowerCase()}${why.slice(1)}. It waits for new orders`, kind: "bad" });
  }
  return next;
}
function scout(e: Empire, w: Warship, planet: number, news: LogEntry[]): Empire {
  const p = planetOf(e.galaxy, planet)!, others = othersOn(e, planet);
  // beside others on a shared planet: you see their land from orbit and can only land on free ground
  // it starts from what your drones (or a colony ship that flew on) have charted of the world
  const fresh = { ...charted(e, planet, newGame(p.seed, p.size, p.planetClass, p.sun)), techs: empireTechs(e) };
  const ring = others.length ? syncRing([{ by: "self", state: sameWorld(fresh, others[0].state) }, ...others])[0] : fresh;
  const n = ring.blocks.length, at = w.slot !== undefined && w.slot >= 0 && w.slot < n ? w.slot : 0; // where it came in
  const state: GameState = { ...ring, ship: { ...ring.ship!, at, low: layerOf(w) === 0 } };
  if (others.length) news.push({ tick: e.month, text: `${p.name} is shared: ${[...new Set(others.map((o) => o.by))].map(sideName).join(", ")} already hold${others.length === 1 && others[0].by !== "player" ? "s" : ""} land there`, kind: "info" });
  // settling a system a rival already holds sours relations
  const intruded = (r: Rival) => systemsOf(r.colonies).has(sysOf(planet)) && !e.colonies.some((c) => sysOf(c.planet) === sysOf(planet));
  const rivals = e.rivals.map((r) => (intruded(r) ? { ...r, relation: clampRel(r.relation - DIPLOMACY.intrusion) } : r));
  for (const r of e.rivals) if (intruded(r) && r.met) news.push({ tick: e.month, text: `The ${rivalName(r)} resent you settling in their system (relation -${DIPLOMACY.intrusion})`, kind: "bad" });
  news.push({ tick: e.month, text: `Colony ship arrived at ${p.name}: scan, then land`, kind: "good" });
  // the colony ship carries a freighter tender (more with Tender Fleets), which stays with the new colony
  const id = e.nextId, tenders = 1 + techSum(empireTechs(e), "tenders");
  const tenderHulls = Array.from({ length: tenders }, (_, k) => newHull(id + k, planet));
  // and its survey drones (probes.ts), which go up on the far side of the world from the ship, over the first world it scouts
  const drones = w.launched ? [] : Array.from({ length: DRONE.carried }, (_, k) => newProbe(e, id + tenders + k, planet, (at + Math.floor(n / 2) + k) % n));
  const { [planet]: _seen, ...charts } = e.charts;
  return { ...e, colonies: [...e.colonies, { planet, state, ship: w.id }], rivals, hulls: [...e.hulls, ...tenderHulls], probes: [...e.probes, ...drones], charts,
    nextId: id + tenders + drones.length, warships: e.warships.map((x) => (x.id === w.id ? { ...x, launched: true } : x)) };
}

/** One side's colony ships and the worlds they scout brought in line: a ship that landed is used up; one that left or was
 *  lost closes its world (what it saw stays on the chart); one spooling up for a jump calls off its landing; the others
 *  sit in the slot and orbit their flight has them in. */
export function followFlight<F extends Faction>(f: F): F {
  let { colonies, warships, hulls, navy, charts } = f, changed = false;
  for (const c of f.colonies) {
    if (c.ship === undefined) continue;
    const w = warships.find((x) => x.id === c.ship);
    const set = (x: Colony | null) => { changed = true; colonies = x ? colonies.map((y) => (y === c ? x : y)) : colonies.filter((y) => y !== c); };
    if (landed(c)) {
      const { ship: _s, ...rest } = c;
      set(rest);
      warships = warships.filter((x) => x.id !== c.ship);
      navy = navy.filter((x) => x.id !== w?.fleet || warships.some((y) => y.fleet === x.id));
    } else if (!w || w.at !== sysOf(c.planet) || overPlanet(w) !== c.planet) {
      set(null);
      hulls = hulls.filter((h) => h.home !== c.planet);
      charts = { ...charts, [c.planet]: c.state.blocks.map((b, i) => Math.max(b.vision, charts[c.planet]?.[i] ?? 0) as Vision) };
    } else if (jumping(w)) {
      const sh = c.state.ship!;
      if (sh.low || sh.land || sh.to !== null || sh.descent !== undefined) set({ ...c, state: { ...c.state, ship: { ...aloft(sh), low: false, land: false, to: null } } });
    } else {
      const layer: Layer = c.state.ship!.low ? 0 : 1, slot = c.state.ship!.at;
      if (w.slot === slot && layerOf(w) === layer && w.goal === undefined) continue;
      changed = true;
      const { goal: _g, ...rest } = w;
      warships = warships.map((x) => (x === w ? { ...rest, slot, layer } : x));
    }
  }
  return changed ? { ...f, colonies, warships, hulls, navy, charts } : f;
}
/** Every side's (followFlight), after orders and through the month. */
export function followFlights(e: Empire): Empire {
  const me = followFlight(e), rivals = e.rivals.map((r) => followFlight(r));
  return rivals.some((r, i) => r !== e.rivals[i]) ? { ...me, rivals } : me;
}
/** Flown somewhere over its world (or down to land) while it spools up for a jump: the new order stands, the jump is off. */
export function holdToFly(e: Empire, planet: number, state: GameState): Empire {
  const was = colonyOn(e, planet)?.state.ship, sh = state.ship;
  const told = !!was && !!sh && ((sh.to !== null && sh.to !== was.to) || (sh.land && !was.land) || (sh.low && !was.low) || (sh.descent !== undefined && was.descent === undefined));
  const w = told ? scoutAt(e, planet) : undefined;
  return w && jumping(w) ? { ...e, warships: e.warships.map((x) => (x === w ? stayPut(w) : x)) } : e;
}
