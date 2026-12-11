// The empire: a generated galaxy, the systems you know, and every colony in it. Each colony is a full planet game
// (its own ring, stock and borders); the empire ticks them together, shares research between them,
// and runs freight routes. Pure, like the engine.
import { aiMiners, assignMiner, checkAssign, mineMonth, minersOn, recallMiner, ringBody, ringColony } from "./bodies.ts";
import type { Miner } from "./bodies.ts";
import { BELT, BODIES, CITY, COLONY_SHIP, RING, DIPLOMACY, FREIGHT, FREIGHTER, GROUND, HULLS, MARKET, POP, SHARED, INTERSTELLAR_FREIGHT_MULT, RIVALS, SHIP_CLASSES, SURVEY_SHIP, WARSHIP } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { addStack, armyStrength, beachhead, beaten, cities, coverOf, draft, draftable, dropShare, dropSites, freeSites, flakLosses, flakShare, groundOrders, hitArmy, landingSite, march, raise, strength } from "./ground.ts";
import type { GroundEvent } from "./ground.ts";
import { migrate } from "./pops.ts";
import { borders, freeLand, syncRing } from "./shared.ts";
import type { View } from "./shared.ts";
import { aiExport, aiLand, aiMonth, aiShipyard, aiTrade } from "./ai.ts";
import { bodyOfClass, check, economy, LIFTABLE, neighbours, newGame, order, ORBITAL_BY_ID, orbitals, settle as settleRing, structure, TECH_BY_ID, techMult, techSum, tick, yardsBlocked } from "./engine.ts";
import { generateGalaxy, laneNeighbours, pathBetween, pid, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { available, deliver, dispatch, newHull, withNearby } from "./logistics.ts";
import { PLAYER, settleTrades } from "./trade.ts";
import type { Hull, Route } from "./logistics.ts";
import { knownTechs, newResearch, researchMonth } from "./research.ts";
import type { Research } from "./research.ts";
import { classOf, flying, layerOf, newWarship, over, overPlanet, platformsOf, rivalArming, rivalWar, warMonth } from "./war.ts";
import type { BattleRecord, Unit, Warship } from "./war.ts";
import { besidesRepairs, navyMonth, sendFleet } from "./navy.ts";
import type { Fleet } from "./navy.ts";
export { checkDeclare, checkMove, checkPeace, checkStation, declareWar, fleetTime, moveFleet, offerPeace, over, station, stationed } from "./war.ts";
export { addRoute, available, checkRoute, removeRoute, routeThroughput, setPriority, systemOrbit } from "./logistics.ts";
export { hops, travelTime } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Deal } from "./trade.ts";
import { RESOURCES } from "./types.ts";
import type { GameState, Layer, LogEntry, Resource, Stock, TroopId, Troops } from "./types.ts";

export interface Colony {
  /** Galaxy-wide planet id (system * 100 + index, see galaxy.ts). */
  planet: number;
  state: GameState;
}
/** Something in flight. Planet ids are galaxy-wide; a survey flight's `to` is planet 0 of the target system. */
export interface Flight {
  kind: "colony" | "survey" | "freight" | "troops" | "trade";
  from: number;
  to: number;
  depart: number;
  arrive: number;
  cargo?: { resource: Resource; amount: number };
  /** The freighter flying it, and the route it serves (freight only; balancing trips have no route). */
  hull?: number;
  route?: number;
  /** Troop ships: infantry aboard (and the specialists from the colony it left), landing on the enemy colony at `to`. */
  units?: number;
  troops?: Troops;
  /** Systems it passes through, origin to destination: where war will block or intercept it. */
  path?: number[];
  /** A trade trip to a foreign depot (kind "trade"): sell the cargo there, or buy `amount` and bring it home. */
  deal?: { side: "sell" | "buy"; resource: Resource; amount: number };
}
/** A job at a colony's shipyard: a colony ship, a freighter, or a survey ship being readied for `target` (a system).
 *  `waiting` is what still has to arrive at this colony's depot; the job only progresses once it is all here. */
export interface Yard { planet: number; left: number; kind?: "colony" | "freighter" | "survey" | "warship" | "troops" | "ring" | "miner"; target?: number; waiting?: Partial<Stock>;
  /** HULLS id of a freighter job (default: the plain freighter). */
  hull?: string;
  /** Warship class of a warship job (default frigate). */
  cls?: ShipClass }

export interface Empire {
  galaxy: Galaxy;
  /** Systems you have surveyed (your home system is known from the start). */
  known: number[];
  colonies: Colony[];
  /** Colony ships ever owned (each colony used one). */
  ships: number;
  /** Your best so far (for the end screen): most colonies and pops held at once. Missing in older saves. */
  best?: { colonies: number; pops: number };
  /** You won and chose to keep playing: the end screen doesn't come back. */
  playOn?: boolean;
  routes: Route[];
  /** AI factions playing the same rules. */
  rivals: Rival[];
  /** Months since the first landing anywhere. */
  month: number;
  /** Galaxy-level news (contact, pacts, rival expansion). */
  news: LogEntry[];
  /** Ships and cargo in flight. */
  fleet: Flight[];
  /** Colony ships being built. */
  yards: Yard[];
  /** Freighters you own, and the next id for hulls and routes. */
  hulls: Hull[];
  nextId: number;
  /** Your warships (war.ts), and the systems enemy fleets hold against you (civilian flights route around them). */
  warships?: Warship[];
  avoid?: number[];
  /** Your fleets: named groups of warships with standing orders (navy.ts). */
  navy?: Fleet[];
  /** Troop landings this month, for the UI to play out (replaced every month). */
  drops?: Drop[];
  /** Ground fights this month on every shared ring (replaced every month). */
  groundFights?: GroundFight[];
  /** Troop ships waiting in high orbit over enemy planets, one force per planet. */
  landers?: Lander[];
  /** This month's space battles you fought in (war.ts), for the orbit show. */
  battles?: BattleRecord[];
  /** The research queue and progress (techs themselves live on every colony's state). */
  research: Research;
  /** The treasury: credits come from selling to other factions and pay for buying from them. A ledger, not cargo. */
  credits: number;
  /** Recent deals between factions (yours, and rivals' you can see). */
  deals?: Deal[];
  /** Goods you won't sell to visiting freighters. */
  embargo?: Resource[];
  /** Mining ships (bodies.ts): idle, or assigned to an asteroid belt. */
  miners?: Miner[];
}

/** An AI faction: its own known systems, colonies and ships, plus how it feels about you. */
export interface Rival {
  id: string;
  known: number[];
  colonies: Colony[];
  ships: number;
  met: boolean;
  relation: number;
  pact: boolean;
  fleet: Flight[];
  yards: Yard[];
  hulls?: Hull[];
  nextId?: number;
  warships?: Warship[];
  avoid?: number[];
  navy?: Fleet[];
  /** At war with you since this month (null or missing: at peace). */
  war?: { since: number; suing?: boolean } | null;
  /** After a landing that was shot down or wiped out, no new troop ship before this month. */
  invadeAfter?: number;
  landers?: Lander[];
  credits?: number;
  /** Its own lane and trade routes. */
  routes?: Route[];
  /** Other rivals it has a trade pact with. */
  partners?: string[];
  embargo?: Resource[];
  miners?: Miner[];
}

/** The home system is system 0. */
export const HOME = 0;
export function newEmpire(seed: number): Empire {
  const galaxy = generateGalaxy(seed);
  return { galaxy, known: [HOME], colonies: [], ships: COLONY_SHIP.start, routes: [], rivals: spawnRivals(galaxy), month: 0, news: [], fleet: [], yards: [], hulls: [], nextId: 1, research: newResearch(), credits: MARKET.startCredits, deals: [] };
}

/** Rivals start spread around the ring from you, each already landed on the best world of its home system. */
export function spawnRivals(galaxy: Galaxy): Rival[] {
  const n = galaxy.systems.length;
  return RIVALS.map((def, i) => {
    const home = Math.round((n * (i + 1)) / (RIVALS.length + 1));
    const planets = galaxy.systems[home].planets;
    const k = planets.findIndex((p) => p.kind === "rocky" && p.zone === "temperate");
    const p = planets[k];
    const state = aiLand(newGame(p.seed, p.size, p.planetClass));
    const planet = home * 100 + k;
    // like yours, its first colony comes with one freighter
    return { id: def.id, known: [home], colonies: [{ planet, state }], ships: 1, met: false, relation: 0, pact: false, fleet: [], yards: [], hulls: [newHull(1, planet)], nextId: 2,
      credits: MARKET.startCredits, routes: [], partners: [] };
  });
}
const WAR_FLEET = 3;
/** Rivals only hold minerals back for ships once they make at least this many a month. */
const AI_SAVE_FROM = 6;
export const RIVAL_BY_ID = Object.fromEntries(RIVALS.map((r) => [r.id, r]));
/** Who holds this planet, if anyone else: a rival's id. */
export const rivalOn = (e: Empire, planet: number) => e.rivals.find((r) => r.colonies.some((c) => c.planet === planet)) ?? null;
const systemsOf = (colonies: Colony[]) => new Set(colonies.map((c) => sysOf(c.planet)));
export const landed = (c: Colony) => c.state.phase === "colony";
export const colonyOn = (e: Empire, planet: number) => e.colonies.find((c) => c.planet === planet) ?? null;
/** A ship still in orbit (scanning, not yet landed), if any. */
export const shipInOrbit = (e: Empire) => e.colonies.find((c) => !landed(c)) ?? null;
/** Ships built but not yet sent anywhere. */
export const shipsLeft = (e: Empire) => e.ships - e.colonies.length - (e.fleet ?? []).filter((f) => f.kind === "colony").length;

// ------------------------------------------------------------------ travel
/** Where a spare colony ship launches from: the landed colony closest (in months) to the target, or your home system's first world. */
export function launchSite(e: Empire, to: number): number {
  const sites = e.colonies.filter(landed).map((c) => c.planet);
  if (!sites.length) return pid(e.known[0] ?? HOME, 0);
  return sites.reduce((best, p) => (travelTime(e.galaxy, p, to) < travelTime(e.galaxy, best, to) ? p : best));
}
/** Months until a flight lands. */
export const eta = (e: Empire, f: Flight) => Math.max(0, f.arrive - e.month);
/** 0..1 along the way. */
export const progress = (e: Empire, f: Flight) => Math.min(1, Math.max(0, (e.month - f.depart) / Math.max(1, f.arrive - f.depart)));

/** Why a colony ship can't go to this planet, or null if it can. A ship in orbit can always be redirected. */
export function checkSend(e: Empire, planet: number): string | null {
  const p = planetOf(e.galaxy, planet);
  if (!p) return "No such planet";
  if (!e.known.includes(sysOf(planet))) return "Survey this system first";
  if (p.kind === "gas") return "Gas giants have no surface to land on";
  const settleWhy = BODIES[bodyOfClass(p.planetClass)].settle;
  if (settleWhy) return settleWhy;
  // shared planets: you can settle beside others while some land is still free
  if (!colonyOn(e, planet) && othersOn(e, planet).length && !freeLand(othersOn(e, planet), p.size)) return "No free land left on it";
  const here = colonyOn(e, planet);
  if (here) return landed(here) ? "You already have a colony here" : "Your ship is already here";
  if ((e.fleet ?? []).some((f) => f.kind === "colony" && f.to === planet)) return "Your ship is already on its way here";
  if (shipsLeft(e) <= 0 && !shipInOrbit(e)) return "No colony ship ready: build one at a colony with a grown city";
  return null;
}

/** Send a colony ship: a spare ship launches from the nearest colony, else the ship in orbit is redirected. It arrives after its flight time. */
export function sendShip(e: Empire, planet: number): Empire {
  const why = checkSend(e, planet);
  if (why) throw new Error(why);
  const orbiting = shipsLeft(e) > 0 ? null : shipInOrbit(e);
  const from = orbiting ? orbiting.planet : launchSite(e, planet);
  const colonies = orbiting ? e.colonies.filter((c) => c !== orbiting) : e.colonies;
  const f: Flight = { kind: "colony", from, to: planet, depart: e.month, arrive: e.month + travelTime(e.galaxy, from, planet), path: pathBetween(e.galaxy, sysOf(from), sysOf(planet)) };
  return { ...e, colonies, fleet: [...(e.fleet ?? []), f] };
}

/** A colony ship reaches its world: it goes into orbit there (scan, then land), unless someone got there first. */
function settle(e: Empire, f: Flight, news: LogEntry[]): Empire {
  const p = planetOf(e.galaxy, f.to)!;
  const others = othersOn(e, f.to);
  if (colonyOn(e, f.to) || (others.length && !freeLand(others, p.size))) { news.push({ tick: e.month, text: `Colony ship reached ${p.name}, but there is no free land left. The ship is waiting for new orders`, kind: "bad" }); return e; }
  // beside others on a shared planet: you see their land from orbit and can only land on free ground
  const fresh = { ...newGame(p.seed, p.size, p.planetClass), techs: empireTechs(e) };
  const state = others.length ? syncRing([{ by: "self", state: fresh }, ...others])[0] : fresh;
  if (others.length) news.push({ tick: e.month, text: `${p.name} is shared: ${[...new Set(others.map((o) => o.by))].map(sideName).join(", ")} already hold${others.length === 1 && others[0].by !== "player" ? "s" : ""} land there`, kind: "info" });
  // settling a system a rival already holds sours relations
  const rivals = e.rivals.map((r) => (systemsOf(r.colonies).has(sysOf(f.to)) && !e.colonies.some((c) => sysOf(c.planet) === sysOf(f.to))
    ? { ...r, relation: clampRel(r.relation - DIPLOMACY.intrusion) } : r));
  news.push({ tick: e.month, text: `Colony ship arrived at ${p.name}: scan, then land`, kind: "good" });
  // the colony ship carries a freighter tender (more with Tender Fleets), which stays with the new colony
  const id = e.nextId ?? 1, tenders = 1 + techSum(empireTechs(e), "tenders");
  const tenderHulls = Array.from({ length: tenders }, (_, k) => newHull(id + k, f.to));
  return { ...e, colonies: [...e.colonies, { planet: f.to, state }], rivals, hulls: [...(e.hulls ?? []), ...tenderHulls], nextId: id + tenders };
}

/** Everything due this month lands: colony ships settle, survey ships chart their system, freight unloads. */
function arrivals(e: Empire, news: LogEntry[]): Empire {
  // trade trips wait in the fleet: settleTrades() runs them for every faction at once
  const due = (e.fleet ?? []).filter((f) => f.arrive <= e.month && f.kind !== "trade");
  if (!due.length) return e;
  let next: Empire = { ...e, fleet: e.fleet.filter((f) => !due.includes(f)) };
  for (const f of due) {
    if (f.kind === "colony") next = settle(next, f, news);
    else if (f.kind === "survey") {
      const s = sysOf(f.to);
      if (!next.known.includes(s)) {
        next = { ...next, known: [...next.known, s] };
        news.push({ tick: e.month, text: `Survey ship charted ${next.galaxy.systems[s].name}: ${next.galaxy.systems[s].planets.length} planets`, kind: "good" });
      }
    } else if (f.cargo) next = deliver(next, f);
  }
  return next;
}

/** Space shipyards in this colony's orbit, and how many of them are free (each works one ship at a time). */
export function shipyardsAt(e: Empire, planet: number) {
  const c = colonyOn(e, planet);
  const yards = c && landed(c) ? orbitals(c.state.orbit).map((o) => ORBITAL_BY_ID[o.id]?.yard).filter((y) => !!y) : [];
  const total = yards.reduce((t, y) => t + y.jobs, 0);
  return { total, free: Math.max(0, total - (e.yards ?? []).filter((y) => y.planet === planet).length), cruisers: yards.some((y) => y.cruisers) };
}
/** Why this colony's orbit can't start a ship now (no shipyard, all busy, blockaded from low orbit), or null. */
export function yardCheck(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only a landed colony can build ships";
  const y = shipyardsAt(e, planet);
  if (!y.total) return "Needs a Shipyard in orbit";
  if (yardsBlocked(c.state)) return "Blockaded: enemy ships hold the orbit down to the shipyards";
  if (!y.free) return y.total > 1 ? "Every shipyard here is busy" : "The shipyard is busy";
  return null;
}

/** Why this colony can't build a colony ship right now, or null. */
export function checkBuildShip(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only a landed colony can build ships";
  if (!c.state.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel)) return `Needs a city of level ${COLONY_SHIP.minCityLevel} for colonists`;
  if (draftable(c.state) < POP.colonists) return `Needs ${POP.colonists} pops to spare for colonists (keeps ${POP.reserve})`;
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const short = lacks(available(e, planet), COLONY_SHIP.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}

/** Take pops from a colony (colonists, troop ship crews). */
const takePops = (e: Empire, planet: number, n: number): Empire =>
  ({ ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state: draft(c.state, n) } : c)) });
/** Infantry a troop ship carries. */
export const troopShipUnits = (e: Empire) => GROUND.troopShip.units + techSum(empireTechs(e), "troopUnits");
/** A troop ship's infantry come out of the colony's garrison first; the rest are drafted from its pops. */
export function crewFrom(s: GameState, units: number): { units: number; pops: number } {
  const fromGarrison = Math.min(s.units ?? 0, units);
  return { units: fromGarrison, pops: Math.round((units - fromGarrison) * POP.infantry * 100) / 100 };
}
const takeCrew = (e: Empire, planet: number): Empire => ({ ...e, colonies: e.colonies.map((c) => {
  if (c.planet !== planet) return c;
  const crew = crewFrom(c.state, troopShipUnits(e));
  return { ...c, state: draft({ ...c.state, units: Math.round(((c.state.units ?? 0) - crew.units) * 100) / 100 }, crew.pops) };
}) });

export function buildShip(e: Empire, planet: number): Empire {
  const why = checkBuildShip(e, planet);
  if (why) throw new Error(why);
  return pay(takePops(e, planet, POP.colonists), { planet, left: shipMonths(e), kind: "colony" }, COLONY_SHIP.cost);
}
/** Months a colony ship takes at the shipyard (Colony Pods shorten it). */
export const warshipMonths = (e: Empire, cls: ShipClass = "frigate") => Math.max(1, SHIP_CLASSES[cls].buildMonths - techSum(empireTechs(e), "warshipMonths"));
export const shipMonths = (e: Empire) => Math.max(1, COLONY_SHIP.buildMonths - techSum(empireTechs(e), "colonyShipMonths"));
export const HULL_BY_ID = Object.fromEntries(HULLS.map((h) => [h.id, h]));
/** Why this colony can't build a freighter of this hull type now, or null. */
export function checkBuildFreighter(e: Empire, planet: number, hull = "freighter"): string | null {
  const h = HULL_BY_ID[hull];
  if (!h) return "Unknown hull";
  if (h.tech && !empireTechs(e).includes(h.tech)) return `Needs ${TECH_BY_ID[h.tech].name}`;
  const c = colonyOn(e, planet);
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const short = lacks(available(e, planet), h.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildFreighter(e: Empire, planet: number, hull = "freighter"): Empire {
  const why = checkBuildFreighter(e, planet, hull);
  if (why) throw new Error(why);
  const h = HULL_BY_ID[hull];
  return pay(e, { planet, left: h.buildMonths, kind: "freighter", ...(hull === "freighter" ? {} : { hull }) }, h.cost);
}
/** Why this colony can't build a warship of this class now, or null. Cruisers need a Drydock (shipyard level 2). */
export function checkBuildWarship(e: Empire, planet: number, cls: ShipClass = "frigate"): string | null {
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  if (SHIP_CLASSES[cls].cruisers && !shipyardsAt(e, planet).cruisers) return "Cruisers need a Drydock: upgrade the Shipyard";
  const short = lacks(available(e, planet), SHIP_CLASSES[cls].cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildWarship(e: Empire, planet: number, cls: ShipClass = "frigate"): Empire {
  const why = checkBuildWarship(e, planet, cls);
  if (why) throw new Error(why);
  return pay(e, { planet, left: warshipMonths(e, cls), kind: "warship", ...(cls === "frigate" ? {} : { cls }) }, SHIP_CLASSES[cls].cost);
}
/** Why this colony can't send troops to that enemy colony, or null. You must be at war with its owner and hold its orbit. */
export function checkInvade(e: Empire, from: number, target: number): string | null {
  const c = colonyOn(e, from);
  if (!c || !landed(c)) return "Troop ships launch from a landed colony";
  const owner = rivalOn(e, target);
  if (!owner) return "Not an enemy colony";
  if (!owner.war) return "You aren't at war with them";
  return troopCheck(e, from);
}
/** Crew, a free shipyard and the goods for one troop ship at this colony. */
function troopCheck(e: Empire, from: number): string | null {
  const c = colonyOn(e, from)!;
  const crew = crewFrom(c.state, troopShipUnits(e));
  if (draftable(c.state) < crew.pops) return `Needs ${troopShipUnits(e)} infantry: ${crew.units ? `${Math.floor(crew.units)} from the garrison and ` : ""}${crew.pops} pops to spare (keeps ${POP.reserve})`;
  const busy = yardCheck(e, from);
  if (busy) return busy;
  const short = lacks(available(e, from), GROUND.troopShip.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function invade(e: Empire, from: number, target: number): Empire {
  const why = checkInvade(e, from, target);
  if (why) throw new Error(why);
  return pay(takeCrew(e, from), { planet: from, left: GROUND.troopShip.buildMonths, kind: "troops", target }, GROUND.troopShip.cost);
}

// ------------------------------------------------------------------ armies
// An army is your troop ships waiting in high orbit over a planet (a Lander; one per planet, they stack). Raise one at
// a colony, then move it like a fleet: alone (a troop flight, which enemy fleets holding a system on the way destroy)
// or aboard an escort fleet (Fleet.army: it unloads when the fleet reaches the target's system, and dies with it).
// Over an enemy colony it drops when you pick a block; over your own colony it can stand down into the garrison.

/** Why this colony can't raise an army (a troop ship that waits over it), or null. */
export function checkRaiseArmy(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Armies are raised at a landed colony";
  return troopCheck(e, planet);
}
/** Build a troop ship that joins the army waiting in high orbit over this colony. */
export function raiseArmy(e: Empire, planet: number): Empire {
  const why = checkRaiseArmy(e, planet);
  if (why) throw new Error(why);
  return pay(takeCrew(e, planet), { planet, left: GROUND.troopShip.buildMonths, kind: "troops", target: planet }, GROUND.troopShip.cost);
}
/** Why the army over `from` can't move to `to` (alone, or aboard fleet `escort`), or null. */
export function checkMoveArmy(e: Empire, from: number, to: number, escort?: number): string | null {
  const l = landersOf(e).find((x) => x.planet === from);
  if (!l || strength(l) <= 0) return "No army waiting there";
  if (from === to) return "Already there";
  if (!planetOf(e.galaxy, to)) return "No such planet";
  if (!e.known.includes(sysOf(to))) return "Survey that system first";
  if (l.drop !== undefined) return "It is about to drop: call that off first";
  if (escort === undefined) {
    if (sysOf(from) !== sysOf(to) && !pathBetween(e.galaxy, sysOf(from), sysOf(to), e.avoid ?? []).length) return "No safe lane leads there: take an escort";
    return null;
  }
  const f = (e.navy ?? []).find((x) => x.id === escort), ms = (e.warships ?? []).filter((w) => w.fleet === escort && !w.joining);
  if (!f || !ms.length) return "No such fleet";
  if (f.army) return `${f.name} already carries an army`;
  if (!ms.every((w) => !flying(w) && w.at === sysOf(from))) return `${f.name} must be parked in this system`;
  if (sysOf(from) !== sysOf(to) && !pathBetween(e.galaxy, sysOf(from), sysOf(to)).length) return "No lane leads there";
  return null;
}
/** Send the army over `from` to wait over `to`: alone as a troop flight, or aboard `escort` (which flies there and holds). */
export function moveArmy(e: Empire, from: number, to: number, escort?: number): Empire {
  const why = checkMoveArmy(e, from, to, escort);
  if (why) throw new Error(why);
  const l = landersOf(e).find((x) => x.planet === from)!;
  let out = setLanders(e, "player", landersOf(e).filter((x) => x !== l));
  if (escort === undefined) {
    const avoid = e.avoid ?? [];
    const f: Flight = { kind: "troops", from, to, depart: e.month, arrive: e.month + travelTime(e.galaxy, from, to, avoid), units: l.units, troops: l.troops, path: pathBetween(e.galaxy, sysOf(from), sysOf(to), avoid) };
    return { ...out, fleet: [...out.fleet, f] };
  }
  out = { ...out, navy: (out.navy ?? []).map((f) => (f.id === escort ? { ...f, army: { units: l.units, troops: l.troops, to } } : f)) };
  out = sendFleet(out, escort, sysOf(to), to, 1);
  return unloadArmies(out, []);
}
/** Why the army over `planet` can't stand down into the garrison there, or null. */
export function checkDisband(e: Empire, planet: number): string | null {
  const l = landersOf(e).find((x) => x.planet === planet);
  if (!l) return "No army waiting there";
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only over a colony of yours";
  return null;
}
/** The army over one of your colonies comes down and joins its garrison. */
export function disbandArmy(e: Empire, planet: number): Empire {
  const why = checkDisband(e, planet);
  if (why) throw new Error(why);
  const l = landersOf(e).find((x) => x.planet === planet)!, c = colonyOn(e, planet)!;
  const out = setLanders(e, "player", landersOf(e).filter((x) => x !== l));
  return withColony(out, planet, { ...c.state, units: r2((c.state.units ?? 0) + l.units), troops: addTroops(c.state.troops ?? {}, l.troops) });
}
/** Armies aboard your fleets: lost with a fleet that is gone, unloaded into high orbit over their target once the
 *  fleet is parked in its system. */
export function unloadArmies(e: Empire, news: LogEntry[]): Empire {
  const carriers = (e.navy ?? []).filter((f) => f.army);
  if (!carriers.length) return e;
  let out = e;
  for (const f of carriers) {
    const a = f.army!, ws = (out.warships ?? []).filter((w) => w.fleet === f.id), ms = ws.filter((w) => !w.joining);
    const name = planetOf(e.galaxy, a.to)?.name ?? "?";
    if (!ws.length) {
      news.push({ tick: e.month, text: `${f.name} was destroyed with the army aboard (${Math.round(a.units)} infantry)`, kind: "bad" });
      out = { ...out, navy: (out.navy ?? []).map((x) => (x.id === f.id ? { ...x, army: undefined } : x)) };
      continue;
    }
    if (!ms.length || !ms.every((w) => !flying(w) && w.at === sysOf(a.to))) continue;
    const ls = [...landersOf(out)], at = ls.findIndex((l) => l.planet === a.to);
    if (at < 0) ls.push({ planet: a.to, units: a.units, troops: a.troops });
    else ls[at] = { ...ls[at], units: r2(ls[at].units + a.units), troops: addTroops(ls[at].troops, a.troops) };
    out = setLanders({ ...out, navy: (out.navy ?? []).map((x) => (x.id === f.id ? { ...x, army: undefined } : x)) }, "player", ls);
    news.push({ tick: e.month, text: `${f.name} unloaded its army over ${name}${enemyOn(out, "player", a.to) ? ": pick a block to drop on" : ""}`, kind: "info" });
  }
  return out;
}
/** Shipyards work a month; finished ships join the spare pool. */
function shipyards(e: Empire, news: LogEntry[]): Empire {
  if (!(e.yards ?? []).length) return e;
  // goods still on their way: take what has arrived at this depot; no work until it is all here
  let colonies = e.colonies;
  const yards = e.yards.map((y) => {
    const at = e.colonies.find((x) => x.planet === y.planet);
    if (at && yardsBlocked(at.state)) return y; // a yard under a low-orbit blockade waits
    if (!y.waiting || !Object.values(y.waiting).some((v) => (v ?? 0) > 0)) return { ...y, left: y.left - 1 };
    const c = colonies.find((x) => x.planet === y.planet);
    if (!c) return y;
    const orbitStock = { ...c.state.orbitStock }, waiting = { ...y.waiting };
    for (const [k, v] of Object.entries(waiting) as [Resource, number][]) { const take = Math.min(v, Math.max(0, orbitStock[k])); orbitStock[k] -= take; waiting[k] = v - take; }
    colonies = colonies.map((x) => (x === c ? { ...x, state: { ...x.state, orbitStock } } : x));
    return Object.values(waiting).some((v) => (v ?? 0) > 0) ? { ...y, waiting } : { ...y, waiting: undefined };
  });
  const done = yards.filter((y) => y.left <= 0);
  let id = e.nextId ?? 1;
  const hulls = [...(e.hulls ?? [])], fleet = [...(e.fleet ?? [])], warships = [...(e.warships ?? [])], miners = [...(e.miners ?? [])];
  let galaxy = e.galaxy;
  for (const y of done) {
    const name = planetOf(e.galaxy, y.planet)!.name;
    if (y.kind === "freighter") { hulls.push(newHull(id++, y.planet, y.hull)); news.push({ tick: e.month, text: `New ${HULL_BY_ID[y.hull ?? "freighter"].name.toLowerCase()} at ${name}`, kind: "good" }); }
    else if (y.kind === "troops") {
      const to = y.target!;
      // the colony's specialists (armor, engineers, commandos) go along
      const home = colonies.find((c) => c.planet === y.planet), troops = home?.state.troops ?? {};
      if (home && Object.values(troops).some((v) => (v ?? 0) > 0)) colonies = colonies.map((c) => (c === home ? { ...c, state: { ...c.state, troops: {} } } : c));
      // raised as an army at home: it waits in high orbit over the colony from next month
      const months = to === y.planet ? 0 : travelTime(e.galaxy, y.planet, to, e.avoid ?? []);
      fleet.push({ kind: "troops", from: y.planet, to, depart: e.month, arrive: e.month + months, units: troopShipUnits(e), troops, path: pathBetween(e.galaxy, sysOf(y.planet), sysOf(to), e.avoid ?? []) });
      if (to !== y.planet) news.push({ tick: e.month, text: `Troop ship launched from ${name} for ${planetOf(e.galaxy, to)!.name}`, kind: "info" });
    }
    else if (y.kind === "ring") {
      // the ring joins the system as a new body round the yard's planet, and is lived in at once
      const body = ringBody(galaxy, y.planet, (e.galaxy.seed * 7919 + e.month * 104729 + id++) % 1e9), k = galaxy.systems[sysOf(y.planet)].planets.length;
      galaxy = { ...galaxy, systems: galaxy.systems.map((x, i) => (i === sysOf(y.planet) ? { ...x, planets: [...x.planets, body] } : x)) };
      colonies = [...colonies, { planet: pid(sysOf(y.planet), k), state: ringColony(body, empireTechs(e)) }];
      news.push({ tick: e.month, text: `${body.name} is finished: its first settlers moved in`, kind: "good" });
    }
    else if (y.kind === "miner") { miners.push({ id: id++, at: y.planet }); news.push({ tick: e.month, text: `Mining ship ready at ${name}: assign it to an asteroid belt on the system map`, kind: "good" }); }
    else if (y.kind === "warship") { warships.push(newWarship(id++, sysOf(y.planet), y.planet, planetOf(galaxy, y.planet)?.kind === "ring" ? 0 : 1, y.cls)); news.push({ tick: e.month, text: `New ${SHIP_CLASSES[y.cls ?? "frigate"].name.toLowerCase()} at ${name}`, kind: "good" }); }
    else if (y.kind === "survey") {
      const to = pid(y.target!, 0);
      fleet.push({ kind: "survey", from: y.planet, to, depart: e.month, arrive: e.month + travelTime(e.galaxy, y.planet, to), path: pathBetween(e.galaxy, sysOf(y.planet), y.target!) });
      news.push({ tick: e.month, text: `Survey ship launched from ${name}`, kind: "info" });
    } else news.push({ tick: e.month, text: `Colony ship ready at ${name}: pick a world on the system map`, kind: "good" });
  }
  return { ...e, galaxy, colonies, fleet, yards: yards.filter((y) => y.left > 0), ships: e.ships + done.filter((y) => !y.kind || y.kind === "colony").length, hulls, warships, miners, nextId: id };
}

/** Why this colony's shipyard can't start a ring habitat, or null. */
export function checkBuildRing(e: Empire, planet: number): string | null {
  if (!empireTechs(e).includes(RING.tech)) return `Needs ${TECH_BY_ID[RING.tech].name}`;
  const host = planetOf(e.galaxy, planet);
  if (host && host.kind !== "rocky" && host.kind !== "moon") return "Rings are built round a planet or a moon";
  if ((e.yards ?? []).some((y) => y.kind === "ring" && sysOf(y.planet) === sysOf(planet))) return "A ring is already being built in this system";
  if (e.galaxy.systems[sysOf(planet)].planets.length >= 99) return "No room left in this system";
  return yardCheck(e, planet);
}
/** Lay down a ring habitat at this colony's shipyard: paid from orbit like a ship, it joins the system when done. */
export function buildRing(e: Empire, planet: number): Empire {
  const why = checkBuildRing(e, planet);
  if (why) throw new Error(why);
  return pay(e, { planet, left: RING.buildMonths, kind: "ring" }, RING.cost);
}

// ------------------------------------------------------------------ mining ships (bodies.ts)
const playerSide = (e: Empire) => ({ id: PLAYER, colonies: e.colonies, miners: e.miners });
const allSides = (e: Empire) => [playerSide(e), ...e.rivals.map((r) => ({ id: r.id, colonies: r.colonies, miners: r.miners }))];
/** Why this colony's shipyard can't build a mining ship now, or null. */
export function checkBuildMiner(e: Empire, planet: number): string | null {
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const short = lacks(available(e, planet), BELT.miner);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildMiner(e: Empire, planet: number): Empire {
  const why = checkBuildMiner(e, planet);
  if (why) throw new Error(why);
  return pay(e, { planet, left: BELT.minerMonths, kind: "miner" }, BELT.miner);
}
/** Why you can't send a mining ship to this belt, or null. */
export const checkAssignMiner = (e: Empire, belt: number) => checkAssign(e.galaxy, allSides(e), playerSide(e), e.known, belt);
/** Send your nearest idle mining ship to this belt. */
export function sendMiner(e: Empire, belt: number): Empire {
  const why = checkAssignMiner(e, belt);
  if (why) throw new Error(why);
  return { ...e, miners: assignMiner(e.galaxy, playerSide(e), belt, e.month, e.avoid ?? []) };
}
/** Take one of your ships off this belt: it waits there for new orders. */
export const recallFromBelt = (e: Empire, belt: number): Empire => ({ ...e, miners: recallMiner(playerSide(e), belt) });
/** Who mines this belt: ships per side ("player" or a rival id). */
export const minersAt = (e: Empire, belt: number) => minersOn(allSides(e), belt);
/** Mining ships ship their ore; rivals add ships now and then; ring habitats keep their size on the map. */
function bodiesMonth(e: Empire, month: number): Empire {
  let next: Empire = (e.miners ?? []).length ? { ...e, colonies: mineMonth(e.galaxy, playerSide(e), month) as Colony[] } : e;
  const rivals = next.rivals.map((r, i) => {
    if (gone(r)) return r;
    let x: Rival = (r.miners ?? []).length ? { ...r, colonies: mineMonth(next.galaxy, { id: r.id, colonies: r.colonies, miners: r.miners }, month) as Colony[] } : r;
    const add = aiMiners(next.galaxy, allSides(next), { id: x.id, colonies: x.colonies, miners: x.miners }, x.known, month, i, x.nextId ?? 1);
    if (add) x = { ...x, colonies: add.colonies as Colony[], miners: add.miners, nextId: (x.nextId ?? 1) + 1 };
    return x;
  });
  next = { ...next, rivals };
  // a ring that grew: its size on the system map follows its blocks
  let galaxy = next.galaxy;
  for (const c of next.colonies) {
    const p = planetOf(galaxy, c.planet);
    if (p && p.kind === "ring" && p.size !== c.state.blocks.length) {
      const s = sysOf(c.planet), k = c.planet % 100;
      galaxy = { ...galaxy, systems: galaxy.systems.map((x, i) => (i === s ? { ...x, planets: x.planets.map((q, j) => (j === k ? { ...q, size: c.state.blocks.length } : q)) } : x)) };
    }
  }
  return galaxy === next.galaxy ? next : { ...next, galaxy };
}

/** Start a shipyard job: take what this colony's depot has now; the rest is waited for (freighters bring it from the system). */
function pay(e: Empire, job: Yard, cost: Partial<Stock>): Empire {
  const c = colonyOn(e, job.planet)!;
  const orbitStock = { ...c.state.orbitStock }, waiting: Partial<Stock> = {};
  for (const [k, v] of Object.entries(cost) as [Resource, number][]) {
    const take = Math.min(v, Math.max(0, orbitStock[k]));
    orbitStock[k] -= take;
    if (v - take > 0) waiting[k] = v - take;
  }
  const y: Yard = Object.keys(waiting).length ? { ...job, waiting } : job;
  return { ...withColony(e, job.planet, { ...c.state, orbitStock }), yards: [...(e.yards ?? []), y] };
}
const lacks = (stock: Stock, cost: Partial<Stock>) => (Object.entries(cost) as [Resource, number][]).find(([k, v]) => stock[k] < v);

// ------------------------------------------------------------------ surveying the galaxy
/** Systems you could survey next: unknown, and on an FTL lane from a system you know. */
export const surveyable = (e: Empire) => [...new Set(e.known.flatMap((s) => laneNeighbours(e.galaxy, s)))].filter((s) => !e.known.includes(s));

/** Why this colony can't send a survey ship to that system, or null. */
export function checkSurvey(e: Empire, from: number, system: number): string | null {
  const c = colonyOn(e, from);
  if (!c || !landed(c)) return "Survey ships launch from a landed colony";
  if (e.known.includes(system)) return "Already surveyed";
  if ((e.fleet ?? []).some((f) => f.kind === "survey" && sysOf(f.to) === system)
    || (e.yards ?? []).some((y) => y.kind === "survey" && y.target === system)) return "A survey ship is already on its way";
  if (!surveyable(e).includes(system)) return "No FTL lane from a system you know";
  const busy = yardCheck(e, from);
  if (busy) return busy;
  const short = lacks(available(e, from), surveyCost(e));
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
/** What a survey ship costs this empire (Stellar Cartography halves it). */
export function surveyCost(e: Empire): Partial<Stock> {
  const m = techMult(empireTechs(e), "surveyCostMult");
  return Object.fromEntries(Object.entries(SURVEY_SHIP.cost).map(([k, v]) => [k, Math.ceil(v! * m)]));
}
export function survey(e: Empire, from: number, system: number): Empire {
  const why = checkSurvey(e, from, system);
  if (why) throw new Error(why);
  return pay(e, { planet: from, left: SURVEY_SHIP.prepMonths, kind: "survey", target: system }, surveyCost(e));
}

/** Every tech any colony knows. */
export const empireTechs = knownTechs;

/** Research is shared: a tech learnt anywhere is known everywhere. */
function shareTechs(e: Empire): Empire {
  const all = empireTechs(e);
  if (e.colonies.every((c) => c.state.techs.length === all.length)) return e;
  return { ...e, colonies: e.colonies.map((c) => (c.state.techs.length === all.length ? c : { ...c, state: { ...c.state, techs: all } })) };
}

/** Replace one colony's planet game (after the player acted there). */
export const withColony = (e: Empire, planet: number, state: GameState): Empire =>
  syncPlanets(shareTechs({ ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) }), planet);

// ------------------------------------------------------------------ shared planets
/** Every other faction's colony on this planet, as views of the ring (from this empire's side: you are e.colonies). */
export function othersOn(e: Empire, planet: number): View[] {
  return e.rivals.flatMap((r) => r.colonies.filter((c) => c.planet === planet).map((c) => ({ by: r.id, state: c.state })));
}
/** Every faction's view of every planet more than one faction holds. */
function sharedViews(e: Empire, only?: number): Map<number, View[]> {
  const out = new Map<number, View[]>();
  const add = (by: string, cols: Colony[]) => { for (const c of cols) if (only === undefined || c.planet === only) out.set(c.planet, [...(out.get(c.planet) ?? []), { by, state: c.state }]); };
  add("player", e.colonies);
  for (const r of e.rivals) add(r.id, r.colonies);
  for (const [p, v] of out) if (v.length < 2) out.delete(p);
  return out;
}
/** Bring every view of shared rings in line (who holds which block). */
export function syncPlanets(e: Empire, only?: number): Empire {
  if (e.rivals.some((r) => r.id === "player")) return e; // a rival's own view (asEmpire): the real sync runs at the top level
  let next = e;
  for (const [planet, views] of sharedViews(e, only)) {
    const states = syncRing(views);
    states.forEach((st, k) => { if (st !== views[k].state) next = setColony(next, views[k].by, planet, st); });
  }
  return next;
}

// ------------------------------------------------------------------ freight
/** One month: every landed colony, freighters load, flights land, shipyards work, then the rivals' turn and diplomacy. */
export function tickEmpire(e: Empire): Empire {
  const month = (e.month ?? 0) + 1;
  const news: LogEntry[] = [];
  // spare power (batteries full) is sold for credits
  const credits = r2(e.credits + powerSales(e.colonies));
  let next: Empire = { ...e, month, credits, colonies: e.colonies.map((c) => (landed(c) ? { ...c, state: tick(c.state) } : c)) };
  next = landings(next, news);
  next = researchMonth(next, news, month);
  next = withNearby(shipyards(arrivals(dispatch(withNearby(next)), news), news));
  next = bodiesMonth(next, month);
  // a faction that is gone (no colony, no colony ship) stays gone: it plays no more turns
  const rivals = (next.rivals ?? []).map((r, i) => (gone(r) ? r : rivalTurn(next, r, i, month, news)));
  next = { ...next, rivals };
  next = withNearby(settleTrades(next, news));
  next = diplomacy(next, news);
  next = { ...next, rivals: next.rivals.map((r) => (gone(r) ? r : besidesRepairs(r, (x) => rivalWar(next, x, news)))) };
  next = warMonth(next, news);
  next = unloadArmies(next, news);
  next = navyMonth(next, news);
  next = bombardment(next);
  next = syncPlanets(next);
  next = groundWar(next, news);
  next = migration(next, news);
  next = abandonment(next, news);
  next = borderLife(next);
  const held = next.colonies.filter(landed), pops = Math.round(held.reduce((t, c) => t + (c.state.pops ?? 0), 0));
  if (held.length > (next.best?.colonies ?? 0) || pops > (next.best?.pops ?? 0)) next = { ...next, best: { colonies: Math.max(held.length, next.best?.colonies ?? 0), pops: Math.max(pops, next.best?.pops ?? 0) } };
  for (const r of next.rivals) if (gone(r) && !gone(e.rivals.find((x) => x.id === r.id) ?? r) && r.met) news.push({ tick: month, text: `The ${rivalName(r)} are gone: their last colony is lost`, kind: "good" });
  return news.length ? { ...next, news: [...(next.news ?? []), ...news].slice(-30) } : next;
}

// ------------------------------------------------------------------ rivals
const clampRel = (x: number) => Math.max(-100, Math.min(100, Math.round(x * 100) / 100));
const rivalName = (r: Rival) => RIVAL_BY_ID[r.id]?.name ?? r.id;
const addStock = (s: GameState, k: Resource, v: number): GameState => ({ ...s, stock: { ...s.stock, [k]: s.stock[k] + v } });

/** The rival as an Empire, with you and the other rivals as its rivals, so it uses the same ship and survey rules. */
export function asEmpire(e: Empire, r: Rival): Empire {
  // how it sees you (pact, relation, your treasury and embargo, war) and the other rivals (pact if partners)
  const you: Rival = { id: PLAYER, known: e.known, colonies: e.colonies, ships: e.ships, met: true, relation: r.relation, pact: r.pact, fleet: e.fleet, yards: e.yards,
    warships: e.warships, war: r.war ?? null, credits: e.credits ?? 0, embargo: e.embargo ?? [] };
  const others = e.rivals.filter((x) => x.id !== r.id).map((x) => {
    const pact = (r.partners ?? []).includes(x.id);
    return { ...x, met: pact || x.met, relation: MARKET.rivalRelation, pact };
  });
  // a pact shares charts: it knows where your colonies are
  const known = r.pact ? [...new Set([...r.known, ...systemsOf(e.colonies.filter(landed))])] : r.known;
  return { galaxy: e.galaxy, known, colonies: r.colonies, ships: r.ships, routes: r.routes ?? [], rivals: [you, ...others], month: e.month, news: [],
    fleet: r.fleet ?? [], yards: r.yards ?? [], hulls: r.hulls ?? [], nextId: r.nextId ?? 1, warships: r.warships ?? [], navy: r.navy ?? [], avoid: r.avoid ?? [], research: newResearch(),
    credits: r.credits ?? 0, embargo: r.embargo ?? [] };
}
const backToRival = (r: Rival, x: Empire): Rival => ({ ...r, known: x.known, colonies: x.colonies, ships: x.ships, fleet: x.fleet, yards: x.yards, hulls: x.hulls, nextId: x.nextId, warships: x.warships, navy: x.navy, routes: x.routes, credits: x.credits });
/** Credits a side's colonies earn this month selling spare power (once their batteries are full). */
/** Credits a month from colonies: spare power sold, plus Market Cities. */
export const powerSales = (colonies: Colony[]) => colonies.reduce((t, c) => t + (landed(c) ? economy(c.state).power.sold + economy(c.state).credits : 0), 0);
const r2 = (x: number) => Math.round(x * 100) / 100;

function rivalTurn(e: Empire, r: Rival, i: number, month: number, news: LogEntry[]): Rival {
  // its ships fly and its yards build by the same rules as yours (its own news stays private)
  const theirNews: LogEntry[] = [];
  const settled = new Set(r.colonies.map((c) => c.planet));
  r = backToRival(r, withNearby(shipyards(arrivals(dispatch(withNearby(asEmpire(e, r))), theirNews), theirNews)));
  for (const c of r.colonies) if (!settled.has(c.planet) && e.known.includes(sysOf(c.planet))) news.push({ tick: month, text: `The ${rivalName(r)} settled ${planetOf(e.galaxy, c.planet)!.name}`, kind: "bad" });
  // every month: play each planet, then let it grow
  // while it has no spare ship, the first colony saves up the ship's minerals instead of spending them
  const saving = shipsLeft(asEmpire(e, r)) <= 0 && !(r.yards ?? []).length;
  // ships are built in orbit: the first colony lifts what the next ship (and a survey craft) needs, keeping those goods back on the ground
  const want: Partial<Stock> = {};
  const arming = rivalArming(r);
  for (const k of LIFTABLE) want[k] = (saving ? COLONY_SHIP.cost[k] ?? 0 : 0) + (SURVEY_SHIP.cost[k] ?? 0) + (arming ? (WARSHIP.cost[k] ?? 0) + 6 * (WARSHIP.upkeep[k] ?? 0) * WAR_FLEET : 0)
    + (r.war ? GROUND.troopShip.cost[k] ?? 0 : 0);
  const plan = (s: GameState, first: boolean) => {
    const armed = !!r.war || arming;
    if (!first || s.phase !== "colony") return aiExport(aiMonth(s, armed));
    // ships come from a shipyard in orbit: the first colony puts one up before anything else
    s = aiShipyard(s);
    s = aiExport(s); // launches lift what its ships and builds wait for by themselves
    const grown = s.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel);
    // grow the economy before saving: a colony living on its base yield would save forever and never build
    const keep = economy(s).net.minerals < AI_SAVE_FROM ? 0
      : Math.max(0, (want.minerals ?? 0) - s.orbitStock.minerals) + (grown ? 0 : CITY.upgradeCost[COLONY_SHIP.minCityLevel]);
    const held = Math.min(keep, s.stock.minerals);
    return addStock(aiMonth(addStock(s, "minerals", -held), armed), "minerals", held);
  };
  let colonies = r.colonies.map((c, k) => ({ ...c, state: plan(c.state, k === 0) }));
  r = { ...r, credits: r2((r.credits ?? 0) + powerSales(colonies)) };
  colonies = colonies.map((c) => ({ ...c, state: tick(c.state) }));
  if (r.pact) colonies = colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
  r = { ...r, colonies };
  // arming: any free shipyard with the goods builds a warship (same rules as yours)
  if (r.war && !(r.yards ?? []).length) {
    // holding one of your colonies' orbits: send troops
    const x = asEmpire(e, r);
    // not straight after a failed landing, not while troops are on the way, and only with a fair chance of getting a
    // foothold: what would land after flak must match half the defenders (reinforcing a foothold is always worth it)
    const ready = (r.invadeAfter ?? 0) <= month && !(r.fleet ?? []).some((f) => f.kind === "troops") && !(r.landers ?? []).length;
    const target = ready ? e.colonies.find((c) => c.state.blockaded && (r.warships ?? []).some((w) => w.to === undefined && w.at === sysOf(c.planet))) : undefined;
    const yard = target && x.colonies.find((c) => !checkInvade(x, c.planet, target.planet));
    const foothold = target && r.colonies.some((c) => c.planet === target.planet);
    const load = (yard ? yard.state.troops : undefined) ?? {}, inf = GROUND.troopShip.units + techSum(empireTechs(x), "troopUnits");
    const lands = target ? strength({ units: inf, troops: load }) - flakLosses(target.state, inf, load).lost * 1.5 : 0;
    if (target && yard && (foothold || lands >= armyStrength(target.state) * GROUND.aiOdds)) r = backToRival(r, invade(x, yard.planet, target.planet));
  }
  if (arming && !(r.yards ?? []).length) {
    // every third ship is a cruiser where a Drydock can build one
    const x = asEmpire(e, r), heavy = (r.warships ?? []).length % 3 === 2;
    const big = heavy ? x.colonies.find((c) => !checkBuildWarship(x, c.planet, "cruiser")) : undefined;
    const yard = big ?? x.colonies.find((c) => !checkBuildWarship(x, c.planet));
    if (yard) r = backToRival(r, buildWarship(x, yard.planet, big ? "cruiser" : "frigate"));
  }
  // every half year: look over its trade routes (open a profitable one, drop the ones that no longer pay)
  if ((month + i * 3) % MARKET.aiEvery === 0) r = backToRival(r, aiTrade(asEmpire(e, r)));
  if ((month + i * 5) % DIPLOMACY.thinkEvery !== 0) return r;
  // every so often: build a ship, settle a free world, or survey further out
  // a shipyard needs a grown city: grow one if nothing qualifies yet
  if (!r.colonies.some((c) => c.state.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel))) {
    r = { ...r, colonies: r.colonies.map((c, k) => {
      if (k !== 0) return c;
      const city = c.state.blocks.findIndex((x, b) => x.district === "city" && !check(c.state, { kind: "upgrade", block: b }));
      return city >= 0 ? { ...c, state: order(c.state, { kind: "upgrade", block: city }) } : c;
    }) };
  }
  let x = asEmpire(e, r);
  const yard = x.colonies.find((c) => !checkBuildShip(x, c.planet));
  if (yard && shipsLeft(x) <= 0 && !x.yards.length) x = buildShip(x, yard.planet);
  if (shipsLeft(x) > 0) {
    const yours = systemsOf(e.colonies);
    const targets = x.known.flatMap((s) => x.galaxy.systems[s].planets.map((p, k) => ({ p, id: s * 100 + k, s })))
      .filter(({ id }) => !checkSend(x, id))
      .sort((a, b) => Number(othersOn(x, a.id).length > 0) - Number(othersOn(x, b.id).length > 0) // free worlds first, then shared ones
        || Number(yours.has(a.s)) - Number(yours.has(b.s)) || Number(b.p.zone === "temperate") - Number(a.p.zone === "temperate"));
    if (targets.length) {
      x = sendShip(x, targets[0].id); // it lands (aiLand) the month it arrives, in aiMonth
    }
  }
  const next = surveyable(x)[0];
  const from = [...x.colonies].sort((a, b) => b.state.orbitStock.alloys - a.state.orbitStock.alloys)[0];
  if (next !== undefined && from && !checkSurvey(x, from.planet, next)) x = survey(x, from.planet, next);
  return backToRival(r, x);
}

/** First contact, border friction, pact warmth, and the pact bonus for your colonies. */
function diplomacy(e: Empire, news: LogEntry[]): Empire {
  const mine = systemsOf(e.colonies);
  const near = (a: number, b: number) => a === b || laneNeighbours(e.galaxy, a).includes(b);
  let colonies = e.colonies;
  const rivals = e.rivals.map((r0) => {
    const r = { ...r0 };
    const theirs = systemsOf(r.colonies);
    let { met, relation, pact } = r;
    if (!met && ([...theirs].some((s) => e.known.includes(s)) || [...mine].some((s) => r.known.includes(s)))) {
      met = true;
      news.push({ tick: e.month, text: `First contact: the ${rivalName(r)}`, kind: "info" });
    }
    if (!met) return r;
    let pairs = 0;
    for (const a of mine) for (const b of theirs) if (near(a, b)) pairs++;
    relation = clampRel(relation - pairs * DIPLOMACY.friction + (pact ? DIPLOMACY.pactWarmth : 0));
    if (pact && relation < DIPLOMACY.pactMin) {
      pact = false;
      news.push({ tick: e.month, text: `The ${rivalName(r)} tore up the trade pact`, kind: "bad" });
    }
    if (pact) colonies = colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
    if (relation < DIPLOMACY.hostile && r.relation >= DIPLOMACY.hostile) news.push({ tick: e.month, text: `The ${rivalName(r)} now count you as an enemy`, kind: "bad" });
    return { ...r, met, relation, pact };
  });
  // rivals that have met each other trade under a pact of their own
  const holds = (r: Rival) => systemsOf(r.colonies);
  for (const a of rivals) for (const b of rivals) {
    if (a.id >= b.id || (a.partners ?? []).includes(b.id)) continue;
    if (![...holds(b)].some((s) => a.known.includes(s)) && ![...holds(a)].some((s) => b.known.includes(s))) continue;
    a.partners = [...(a.partners ?? []), b.id];
    b.partners = [...(b.partners ?? []), a.id];
    if (a.met && b.met) news.push({ tick: e.month, text: `The ${rivalName(a)} and the ${rivalName(b)} signed a trade pact`, kind: "info" });
  }
  return { ...e, rivals, colonies };
}

export const mood = (r: Rival) => (r.relation < DIPLOMACY.hostile ? "hostile" : r.relation < 0 ? "wary" : r.relation < 40 ? "neutral" : "friendly");

export function checkPact(e: Empire, id: string): string | null {
  const r = e.rivals.find((x) => x.id === id);
  if (!r || !r.met) return "You haven't met them";
  if (r.pact) return "Already trading";
  if (r.relation < DIPLOMACY.pactMin) return "They won't talk trade with you";
  return null;
}
export function setPact(e: Empire, id: string, on: boolean): Empire {
  if (on) { const why = checkPact(e, id); if (why) throw new Error(why); }
  const r = e.rivals.find((x) => x.id === id)!;
  const text = on ? `Trade pact signed with the ${rivalName(r)}` : `You ended the trade pact with the ${rivalName(r)}`;
  return {
    ...e,
    rivals: e.rivals.map((x) => (x.id === id ? { ...x, pact: on, relation: on ? x.relation : clampRel(x.relation - 15) } : x)),
    news: [...(e.news ?? []), { tick: e.month, text, kind: (on ? "good" : "bad") as LogEntry["kind"] }].slice(-30),
  };
}



// ------------------------------------------------------------------ ground war
/** Every side's colonies, labelled with who holds them ("player" or a rival id). */
const sideOf = (e: Empire, id: string) => (id === "player" ? e.colonies : e.rivals.find((r) => r.id === id)?.colonies ?? []);
export const atWarWith = (e: Empire, a: string, b: string) => (a === b ? false : a === "player" ? !!e.rivals.find((r) => r.id === b)?.war : b === "player" ? !!e.rivals.find((r) => r.id === a)?.war : false);
const sideName = (id: string) => (id === "player" ? "you" : `the ${RIVAL_BY_ID[id]?.name ?? id}`);
const sides = (e: Empire) => ["player", ...e.rivals.map((r) => r.id)];
const techsOf = (e: Empire, id: string) => [...new Set(sideOf(e, id).flatMap((c) => c.state.techs))];

function setColony(e: Empire, owner: string, planet: number, state: GameState): Empire {
  if (owner === "player") return { ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? { ...r, colonies: r.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) } : r)) };
}
function addColony(e: Empire, owner: string, c: Colony): Empire {
  if (owner === "player") return { ...e, colonies: [...e.colonies, c] };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? { ...r, colonies: [...r.colonies, c] } : r)) };
}
/** A colony is gone: with it its freighters, shipyard jobs and routes. */
function dropColony(e: Empire, owner: string, planet: number): Empire {
  const drop = <T extends { colonies: Colony[]; hulls?: Hull[]; yards?: Yard[] }>(x: T): T => ({ ...x, colonies: x.colonies.filter((c) => c.planet !== planet),
    hulls: (x.hulls ?? []).filter((h) => h.home !== planet), yards: (x.yards ?? []).filter((y) => y.planet !== planet) });
  if (owner === "player") return { ...drop(e), routes: e.routes.filter((r) => r.from !== planet && r.to !== planet) };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? drop(r) : r)) };
}

// ------------------------------------------------------------------ empty colonies, and the end of the game
/** Nobody is left: no pops, no troops, no city to grow new ones in (and none on order). Such a colony is abandoned:
 *  it is dropped, and its land goes free (on a shared ring the neighbours' borders can grow into it). A colony at 0 pops
 *  that still has a city stays, as an empty outpost: settlers trickle back into free homes (POP.base) once there is food. */
export function deserted(s: GameState): boolean {
  if (s.phase !== "colony" || s.pops === undefined) return false;
  const cityOrdered = (s.queue ?? []).some((o) => o.action.kind === "district" && o.action.id === "city");
  return s.pops < 0.05 && armyStrength(s) < 1 && cities(s) === 0 && !cityOrdered;
}
function abandonment(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const id of sides(e)) for (const c of sideOf(e, id)) {
    if (!deserted(c.state)) continue;
    next = syncPlanets(dropColony(next, id, c.planet), c.planet);
    const name = planetOf(e.galaxy, c.planet)!.name;
    if (id === "player") news.push({ tick: e.month, text: `${name} is abandoned: nobody is left there`, kind: "bad" });
    else if (e.known.includes(sysOf(c.planet))) news.push({ tick: e.month, text: `The ${RIVAL_BY_ID[id]?.name ?? id} abandoned ${name}`, kind: "info" });
  }
  return next;
}
/** A side is gone when it holds no colony (landed, in orbit or a foothold) and has no colony ship in flight. */
export const gone = (x: { colonies: Colony[]; fleet?: Flight[] }) => !x.colonies.length && !(x.fleet ?? []).some((f) => f.kind === "colony");
export interface Outcome { kind: "lost" | "won"; month: number }
/** The game is over: lost when you are gone (once the clock has started), won when every rival is. */
export function gameOver(e: Empire): Outcome | null {
  if ((e.month ?? 0) > 0 && gone(e)) return { kind: "lost", month: e.month };
  if (!e.playOn && (e.rivals ?? []).length && e.rivals.every(gone) && e.colonies.some(landed)) return { kind: "won", month: e.month };
  return null;
}

/** A troop landing: `units` came down on `block`, `lost` of them were shot down by `owner`'s cities. */
/** A ground fight this month (march() in ground.ts), on which planet: for the news and the ring's effects. */
export type GroundFight = GroundEvent & { planet: number };
export interface Drop {
  planet: number; block: number; by: string; owner: string;
  /** Infantry and specialists that came down, and of those, what flak shot down (`lost` = pods hit in all). */
  units: number; troops: Troops; lost: number; lostInfantry: number; lostTroops: Troops;
}

/** Troop ships waiting in high orbit over a planet (one force per side per planet, built up ship by ship). `drop` is
 *  the block they go down onto next month (-1: wherever suits, for rivals); without it they wait. */
export interface Lander { planet: number; units: number; troops: Troops; drop?: number }

const shipsOf = (e: Empire, id: string) => (id === "player" ? e.warships ?? [] : e.rivals.find((r) => r.id === id)?.warships ?? []);
export const landersOf = (e: Empire, id = "player") => (id === "player" ? e.landers ?? [] : e.rivals.find((r) => r.id === id)?.landers ?? []);
function setLanders(e: Empire, id: string, ls: Lander[]): Empire {
  const v = ls.length ? ls : undefined;
  return id === "player" ? { ...e, landers: v } : { ...e, rivals: e.rivals.map((r) => (r.id === id ? { ...r, landers: v } : r)) };
}
const addTroops = (a: Troops, b: Troops): Troops => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b) as [TroopId, number][]) o[k] = (o[k] ?? 0) + v;
  return o;
};
const shrink = (l: Lander, f: number): Lander => ({ ...l, units: r2(l.units * f),
  troops: Object.fromEntries(Object.entries(l.troops).map(([k, v]) => [k, Math.floor((v ?? 0) * f)]).filter(([, v]) => (v as number) > 0)) });
/** Warships and armed platforms of every side at war with `by`, over `planet`, in `layers`. */
function hostile(e: Empire, by: string, planet: number, layers: Layer[]): Unit[] {
  return sides(e).filter((id) => atWarWith(e, by, id)).flatMap((id): Unit[] => [...shipsOf(e, id), ...platformsOf(sideOf(e, id))])
    .filter((u) => !flying(u) && overPlanet(u) === planet && layers.includes(layerOf(u)));
}
/** The side at war with `by` that has a colony on `planet`, and that colony. */
function enemyOn(e: Empire, by: string, planet: number) {
  const owner = sides(e).find((id) => atWarWith(e, by, id) && sideOf(e, id).some((c) => c.planet === planet && c.state.phase === "colony"));
  return owner ? { owner, target: sideOf(e, owner).find((c) => c.planet === planet)! } : undefined;
}
/** A drop on `planet` right now: the share shot down, the ground's own flak, how many enemy units the pods fall past
 *  (low orbit), and how much your warships in low orbit cover them. */
export function dropOdds(e: Empire, planet: number, by = "player") {
  const en = enemyOn(e, by, planet);
  const passing = hostile(e, by, planet, [0]).length;
  const coverAttack = over(shipsOf(e, by), planet, 0).reduce((t, w) => t + classOf(w).attack, 0);
  return { share: en ? dropShare(en.target.state, passing, coverAttack) : 0, flak: en ? flakShare(en.target.state) : 0, passing, cover: coverOf(coverAttack) };
}
/** Is `by`'s force over `planet` exposed: enemy warships or platforms in high orbit, and none of `by`'s warships there? */
export const exposedAt = (e: Empire, planet: number, by = "player") => hostile(e, by, planet, [1]).length > 0 && !over(shipsOf(e, by), planet, 1).length;
/** Are `by`'s warships in low orbit over an enemy colony, with no enemy ship or platform there, holding its Shield Domes
 *  down (Tijmen 2026-12-10): drops may then land under them. */
export const breaching = (e: Empire, planet: number, by = "player") => !!enemyOn(e, by, planet) && over(shipsOf(e, by), planet, 0).length > 0 && !hostile(e, by, planet, [0]).length;
/** Is `by` bombarding `planet`: warships in low orbit over an enemy colony, with no enemy ship or platform in low orbit
 *  (the same hold as breaching: whoever holds low orbit covers the drops and bombards). */
export const bombarding = breaching;
/** Blocks `by` can drop onto at `planet`: the enemy's drop sites, and `by`'s own land there (reinforcements). */
export function dropTargets(e: Empire, planet: number, by = "player"): number[] {
  const en = enemyOn(e, by, planet);
  if (!en) return [];
  const home = sideOf(e, by).find((c) => c.planet === planet);
  const mine = home ? home.state.blocks.map((b, i) => (b.owned && !b.holder ? i : -1)).filter((i) => i >= 0) : [];
  const br = breaching(e, planet, by);
  const free = freeSites(en.target.state, br).filter((i) => !home || (!home.state.blocks[i].owned && !home.state.blocks[i].holder));
  return [...new Set([...dropSites(en.target.state, br), ...free, ...mine])].sort((a, b) => a - b);
}
/** Where a force does best to come down (rivals always drop here): on the front of a foothold, else on enemy land as
 *  far from the defenders' cities as it gets, else anywhere it holds. -1: nowhere. */
export function bestDrop(e: Empire, planet: number, by = "player"): number {
  const en = enemyOn(e, by, planet);
  if (!en) return -1;
  const hb = sideOf(e, by).find((c) => c.planet === planet)?.state.blocks ?? [], n = hb.length;
  const ours = (i: number) => !!hb[i]?.owned && !hb[i].holder;
  const front = hb.findIndex((_, i) => ours(i) && neighbours(n, i).some((j) => hb[j].holder === en.owner));
  if (front >= 0) return front;
  // a foothold cut off from the enemy (big rings: sea or open land between) lands a new front on their ground instead
  const site = landingSite(en.target.state, breaching(e, planet, by));
  return site >= 0 ? site : hb.findIndex((_, i) => ours(i));
}
export function checkDrop(e: Empire, planet: number, block: number): string | null {
  const l = landersOf(e).find((x) => x.planet === planet);
  if (!l || strength(l) <= 0) return "No troop ships waiting in high orbit here";
  if (!enemyOn(e, "player", planet)) return "No enemy colony here at war with you";
  if (!dropTargets(e, planet).includes(block)) return "Can't drop there: not on cities, water, blocked land, or under a Shield Dome (warships in low orbit hold domes down)";
  return null;
}
/** Send the force waiting over `planet` down onto `block` next month (null: call it off). */
export function orderDrop(e: Empire, planet: number, block: number | null): Empire {
  if (block !== null) { const why = checkDrop(e, planet, block); if (why) throw new Error(why); }
  return setLanders(e, "player", landersOf(e).map((l) => (l.planet === planet ? { ...l, drop: block ?? undefined } : l)));
}

/** Troop ships that are due join their side's force in high orbit over the target. Forces there with enemy ships or
 *  platforms beside them (and no escort) take losses. Forces with a drop order go down: onto enemy land (a beachhead, or
 *  more land for a foothold) or their own (reinforcements), through flak, enemy units in low orbit, and under
 *  the cover of their warships in low orbit. Rivals drop as soon as they blockade the planet. */
function landings(e: Empire, news: LogEntry[]): Empire {
  const month = e.month, gone = (f: Flight) => f.kind === "troops" && f.arrive <= month;
  let next: Empire = e.drops ? { ...e, drops: undefined } : e;
  for (const id of sides(e)) {
    const fl = (id === "player" ? e.fleet : e.rivals.find((r) => r.id === id)!.fleet) ?? [];
    const due = fl.filter(gone);
    if (!due.length) continue;
    const rest = fl.filter((f) => !gone(f));
    next = id === "player" ? { ...next, fleet: rest } : { ...next, rivals: next.rivals.map((r) => (r.id === id ? { ...r, fleet: rest } : r)) };
    const ls = [...landersOf(next, id)];
    for (const f of due) {
      const at = ls.findIndex((l) => l.planet === f.to);
      if (at < 0) ls.push({ planet: f.to, units: f.units ?? 0, troops: f.troops ?? {} });
      else ls[at] = { ...ls[at], units: r2(ls[at].units + (f.units ?? 0)), troops: addTroops(ls[at].troops, f.troops ?? {}) };
      if (id === "player") news.push({ tick: month, text: enemyOn(next, "player", f.to) ? `Troop ship in high orbit over ${planetOf(e.galaxy, f.to)!.name}: pick a block to drop on` : `Army waiting in high orbit over ${planetOf(e.galaxy, f.to)!.name}`, kind: "info" });
    }
    next = setLanders(next, id, ls);
  }
  const drops: Drop[] = [];
  for (const by of sides(next)) {
    const keep: Lander[] = [], mine = by === "player";
    for (let l of landersOf(next, by)) {
      const p = planetOf(e.galaxy, l.planet)!, en = enemyOn(next, by, l.planet);
      if (!en && mine) {
        // your army waits where you sent it (until you move it, or stand it down over a colony of yours); enemy guns
        // in high orbit with no escort of yours still hit it
        if (exposedAt(next, l.planet, by)) {
          const before = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
          l = shrink(l, 1 - GROUND.exposed);
          const lost = Math.round(before - l.units - Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0));
          if (lost) news.push({ tick: month, text: `Enemy guns in high orbit over ${p.name} hit your waiting army: ${lost} lost`, kind: "bad" });
          if (strength(l) < 1) continue;
        }
        keep.push(l.drop === undefined ? l : { ...l, drop: undefined });
        continue;
      }
      if (!en) {
        // nobody to fight here any more: they come down on their own side's land, or go home
        const home = sideOf(next, by).find((c) => c.planet === l.planet && c.state.phase === "colony");
        if (home) next = setColony(next, by, l.planet, { ...home.state, units: r2((home.state.units ?? 0) + l.units), troops: addTroops(home.state.troops ?? {}, l.troops) });
        if (mine) news.push({ tick: month, text: home ? `Your troops over ${p.name} came down on your own land` : `Your troops over ${p.name} stood down: no war there`, kind: "info" });
        continue;
      }
      if (exposedAt(next, l.planet, by)) {
        const before = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
        l = shrink(l, 1 - GROUND.exposed);
        const after = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0), lost = Math.round(before - after);
        if (lost && (mine || en.owner === "player")) news.push({ tick: month, text: mine ? `Enemy guns in high orbit over ${p.name} hit your waiting troop ships: ${lost} lost` : `Your guns over ${p.name} hit ${sideName(by)}'s waiting troop ships: ${lost} lost`, kind: mine ? "bad" : "good" });
        if (strength(l) < 1) continue;
      }
      if (!mine && l.drop === undefined && en.target.state.blockaded) l = { ...l, drop: -1 };
      if (l.drop === undefined) { keep.push(l); continue; }
      const r = dropDown(next, by, l, en, news, drops);
      next = r.e;
      if (r.kept) keep.push(r.kept);
    }
    next = setLanders(next, by, keep);
  }
  return drops.length ? { ...next, drops } : next;
}

/** One force goes down onto its block. Returns the empire after, and the force if it couldn't go (kept waiting). */
function dropDown(e: Empire, by: string, l: Lander, en: { owner: string; target: Colony }, news: LogEntry[], drops: Drop[]): { e: Empire; kept?: Lander } {
  const p = planetOf(e.galaxy, l.planet)!, mine = by === "player", { owner, target } = en, month = e.month;
  const found = sideOf(e, by).find((c) => c.planet === l.planet);
  const hb = found?.state.blocks ?? [], n = hb.length;
  const ours = (i: number) => !!hb[i]?.owned && !hb[i].holder;
  const block = l.drop! < 0 ? bestDrop(e, l.planet, by) : l.drop!;
  const br = breaching(e, l.planet, by);
  if (block < 0 || !(ours(block) || dropSites(target.state, br).includes(block) || freeSites(target.state, br).includes(block))) {
    if (mine) news.push({ tick: month, text: `Your troops over ${p.name} can't drop on block ${block + 1} any more: pick another`, kind: "bad" });
    return { e, kept: { ...l, drop: undefined } };
  }
  const flak = flakLosses(target.state, l.units, l.troops, dropOdds(e, l.planet, by).share), lost = flak.lost;
  const units = r2(l.units - flak.infantry), troops: Troops = {};
  for (const [k, v] of Object.entries(l.troops) as [TroopId, number][]) if (v - (flak.troops[k] ?? 0) > 0) troops[k] = v - (flak.troops[k] ?? 0);
  const sent = Math.round(l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0)), landed = sent - lost;
  drops.push({ planet: l.planet, block, by, owner, units: l.units, troops: l.troops, lost, lostInfantry: flak.infantry, lostTroops: flak.troops });
  let next = e;
  if (landed <= 0) {
    if (!mine) next = { ...next, rivals: next.rivals.map((r) => (r.id === by ? { ...r, invadeAfter: month + GROUND.retryMonths } : r)) };
    if (mine || owner === "player") news.push({ tick: month, text: mine ? `${sent === 1 ? "Your only troop pod was" : `All ${sent} of your troop pods were`} shot down over ${p.name}` : `Your defences shot down all ${sent} of ${sideName(by)}'s troop pods over ${p.name}!`, kind: mine ? "bad" : "good" });
    return { e: next };
  }
  // one pod per unit: those that get through stand on the block as a stack, to be moved from there
  if (ours(block)) {
    next = setColony(next, by, l.planet, addStack(found!.state, block, units, troops));
  } else {
    if (found) {
      // a foothold takes another block (pods overwhelm the spot), or its stack stands on the free land it came down on
      const src = target.state.blocks[block], enemy = src.owned && !src.holder;
      next = setColony(next, by, l.planet, settleRing(addStack({ ...found.state,
        blocks: enemy ? found.state.blocks.map((b, i) => (i === block ? { ...b, ...structure(src), holder: undefined, taken: true } : b)) : found.state.blocks }, block, units, troops)));
      if (!enemy) { next = syncPlanets(next, l.planet); if (mine || owner === "player") news.push({ tick: month, text: mine ? `${landed} of your troops landed on ${p.name}${lost ? ` (${lost} shot down)` : ""}` : `${sideName(by)} landed ${landed} troops on ${p.name}!`, kind: mine ? "good" : "bad" }); return { e: next }; }
    } else {
      const state = beachhead(newGame(p.seed, p.size, p.planetClass), target.state, owner, block, units, techsOf(next, by), troops);
      next = addColony(next, by, { planet: l.planet, state });
    }
    // the defender's own view loses the block at once (as in a fight)
    next = setColony(next, owner, l.planet, settleRing({ ...target.state, blocks: target.state.blocks.map((b, i) => (i === block ? { ...b, holder: by, owned: false, taken: undefined, border: 0, growth: 0 } : b)) }));
  }
  next = syncPlanets(next, l.planet);
  const shot = lost ? ` (${lost} shot down)` : "";
  if (mine || owner === "player") news.push({ tick: month, text: mine ? `${landed} of your troops landed on ${p.name}${shot}` : `${sideName(by)} landed ${landed} troops on ${p.name}!${shot}`, kind: mine ? "good" : "bad" });
  return { e: next };
}

/** Warships in low orbit over an enemy colony, with no enemy ship or platform beside them in low orbit, bombard it:
 *  its troops lose GROUND.bombard strength per point of attack a month (specialists last). */
function bombardment(e: Empire): Empire {
  let next = e;
  for (const by of sides(e)) {
    const low = shipsOf(e, by).filter((w) => !flying(w) && layerOf(w) === 0);
    for (const planet of new Set(low.map(overPlanet))) {
      if (!bombarding(next, planet, by)) continue;
      const en = enemyOn(next, by, planet)!;
      if (armyStrength(en.target.state) <= 0) continue;
      const power = over(low, planet, 0).reduce((t, w) => t + classOf(w).attack, 0) * GROUND.bombard;
      next = setColony(next, en.owner, planet, hitArmy(en.target.state, power));
    }
  }
  return next;
}

/** A month on every ring: cities raise units; colonies at war that share a border fight; a beaten colony falls. */
function groundWar(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const id of sides(e)) for (const c of sideOf(e, id)) { const st = raise(c.state); if (st !== c.state) next = setColony(next, id, c.planet, st); }
  const war = (a: string, b: string) => atWarWith(next, a, b);
  const fights: GroundFight[] = [];
  // every shared ring, and any ring where a side's stacks are under way (alone on a planet they still walk)
  const marching = sides(next).flatMap((id) => sideOf(next, id).filter((c) => c.state.stacks?.some((x) => x.to !== undefined)).map((c) => c.planet));
  for (const planet of new Set([...sharedViews(next).keys(), ...marching])) {
    const name = planetOf(e.galaxy, planet)!.name;
    const views = () => sharedViews(next, planet).get(planet) ?? sides(next).flatMap((id) => sideOf(next, id).filter((c) => c.planet === planet).map((c) => ({ by: id, state: c.state })));
    // rivals give their stacks orders (you give yours by hand), then every stack takes its step
    for (const v of views()) if (v.by !== "player") { const st = groundOrders(views(), v.by, war); if (st !== v.state) next = setColony(next, v.by, planet, st); }
    const r = march(views(), war);
    for (const v of r.views) next = setColony(next, v.by, planet, v.state);
    next = syncPlanets(next, planet);
    for (const ev of r.events) {
      fights.push({ planet, ...ev });
      if (!ev.took || (ev.by !== "player" && ev.foe !== "player")) continue;
      const you = ev.by === "player";
      news.push({ tick: e.month, text: `${name}: ${you ? "your troops took" : `${sideName(ev.by)} took`} ${ev.city ? "the city on " : ""}block ${ev.block + 1}`, kind: you ? "good" : "bad" });
    }
    // a colony with no city and no units falls: its land goes to the strongest side at war with it here
    for (const v of sharedViews(next, planet).get(planet) ?? []) {
      if (!beaten(v.state)) continue;
      const foes = (sharedViews(next, planet).get(planet) ?? []).filter((x) => atWarWith(next, x.by, v.by));
      if (!foes.length) continue;
      const w = [...foes].sort((x, y) => armyStrength(y.state) - armyStrength(x.state))[0];
      // the winner's foothold, if it was one, is a colony now: the planet is theirs to settle
      next = setColony(next, w.by, planet, { ...w.state, beachhead: undefined, blocks: w.state.blocks.map((b) => (b.holder === v.by ? { ...b, holder: undefined, taken: true } : b)) });
      // an invasion's foothold is wiped out (whatever it took on the way); a colony that was settled falls
      const landing = !!v.state.beachhead;
      next = syncPlanets(dropColony(next, v.by, planet), planet);
      if (v.by !== "player") next = { ...next, rivals: next.rivals.map((r) => (r.id === v.by ? { ...r, invadeAfter: e.month + GROUND.retryMonths } : r)) };
      const them = sideName(v.by).replace("the ", "");
      // a landing beaten the month it came down gets one line, not "landed" and "took" and "wiped out" side by side
      const landedNow = landing && news.some((n) => n.tick === e.month && n.text.includes(`on ${name}`) && /landed/.test(n.text));
      if (landedNow) for (let k = news.length - 1; k >= 0; k--) if (news[k].tick === e.month && (news[k].text.includes(`on ${name}`) && /landed/.test(news[k].text) || news[k].text.startsWith(`${name}: `) && /took/.test(news[k].text))) news.splice(k, 1);
      const now = landedNow ? " as soon as it touched down" : "";
      if (v.by === "player") news.push({ tick: e.month, text: landing ? `${name}: your landing force was wiped out by ${sideName(w.by)}${now}` : `${name}: your colony fell to ${sideName(w.by)}`, kind: "bad" });
      else if (w.by === "player") news.push({ tick: e.month, text: landing ? `${name}: the ${them} landing force was wiped out${now}. Their troops are gone from your planet` : `${name}: the ${them} colony was conquered. Its land is yours`, kind: "good" });
    }
  }
  next = { ...next, groundFights: fights.length ? fights : undefined };
  return shareTechs(next);
}

/** Shared planets: homeless and jobless pops move to a neighbour on the ring with homes and jobs to spare. */
function migration(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const [planet, views] of sharedViews(e)) {
    const { states, moves } = migrate(views);
    states.forEach((st, k) => { if (st !== views[k].state) next = setColony(next, views[k].by, planet, st); });
    // news when a whole pop crossed this month (the player is told about their own people)
    const name = planetOf(e.galaxy, planet)!.name;
    for (const m of moves) {
      if (m.from !== "player" && m.to !== "player") continue;
      const before = views.find((v) => v.by === "player")!.state.pops ?? 0;
      const after = next.colonies.find((c) => c.planet === planet)?.state.pops ?? 0;
      if (Math.floor(before) !== Math.floor(after)) news.push({ tick: e.month, text: m.to === "player" ? `${name}: settlers from ${sideName(m.from)} moved into your cities` : `${name}: your jobless people are moving to ${sideName(m.to)}`, kind: m.to === "player" ? "good" : "bad" });
      break;
    }
  }
  return next;
}

/** Shared borders: with a trade pact each border edge trades research both ways; without one it breeds tension. */
function borderLife(e: Empire): Empire {
  let next = e;
  for (const [planet, views] of sharedViews(e)) {
    for (const [key, edges] of borders(views)) {
      const [a, b] = key.split("|");
      const other = a === "player" ? b : b === "player" ? a : null;
      if (!other) continue;
      const r = next.rivals.find((x) => x.id === other);
      if (!r || r.war) continue;
      if (r.pact) {
        for (const id of ["player", other]) {
          const c = sideOf(next, id).find((x) => x.planet === planet);
          if (c) next = setColony(next, id, planet, { ...c.state, stock: { ...c.state.stock, research: c.state.stock.research + SHARED.exchange * edges } });
        }
      } else next = { ...next, rivals: next.rivals.map((x) => (x.id === other ? { ...x, relation: clampRel(x.relation - SHARED.tension * edges) } : x)) };
    }
  }
  return next;
}
