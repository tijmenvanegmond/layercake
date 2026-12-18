// Ships and shipyards: flights and arrivals, colony, troop, war and freight ships, surveys, mining ships and ring habitats.
import { sameWorld } from "./climate.ts";
import { aiMiners, bestJob, minerTime, checkJob, idleMiner, mineMonth, minersOn, orderMiner, ringBody, ringColony } from "./bodies.ts";
import type { Job } from "./bodies.ts";
import { driftDebris } from "./debris.ts";
import { BELT, BODIES, COLONY_SHIP, DIPLOMACY, DRONE, GROUND, HULLS, POP, RING, SHIP_CLASSES, SURVEY_SHIP, YARD_QUEUE } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { bodyOfClass, newGame, ORBITAL_BY_ID, orbitals, TECH_BY_ID, techMult, techSum, yardsBlocked } from "./engine.ts";
import { allSides, colonyOn, empireTechs, gone, HOME, landed, othersOn, playerSide, rivalName, rivalOn, shipInOrbit, shipsLeft, sideName, systemsOf, withColony } from "./factions.ts";
import type { Colony, Empire, Flight, Rival, Yard } from "./factions.ts";
import { laneNeighbours, pathBetween, pid, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { draft, draftable } from "./ground.ts";
import { available, deliver, newHull } from "./logistics.ts";
import { freeLand, syncRing } from "./shared.ts";
import { charted, chartFrom, newProbe } from "./probes.ts";
import type { GameState, LogEntry, Resource, Stock } from "./types.ts";
import { clampRel, newWarship } from "./war.ts";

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
  if (e.fleet.some((f) => f.kind === "colony" && f.to === planet)) return "Your ship is already on its way here";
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
  return { ...e, colonies, fleet: [...e.fleet, f] };
}

/** A colony ship reaches its world: it goes into orbit there (scan, then land), unless someone got there first. */
function settle(e: Empire, f: Flight, news: LogEntry[]): Empire {
  const p = planetOf(e.galaxy, f.to)!;
  const others = othersOn(e, f.to);
  if (colonyOn(e, f.to) || (others.length && !freeLand(others, p.size))) { news.push({ tick: e.month, text: `Colony ship reached ${p.name}, but there is no free land left. The ship is waiting for new orders`, kind: "bad" }); return e; }
  // beside others on a shared planet: you see their land from orbit and can only land on free ground
  // it starts from what your drones (or a colony ship that flew on) have charted of the world
  const fresh = { ...charted(e, f.to, newGame(p.seed, p.size, p.planetClass, p.sun)), techs: empireTechs(e) };
  const state = others.length ? syncRing([{ by: "self", state: sameWorld(fresh, others[0].state) }, ...others])[0] : fresh;
  if (others.length) news.push({ tick: e.month, text: `${p.name} is shared: ${[...new Set(others.map((o) => o.by))].map(sideName).join(", ")} already hold${others.length === 1 && others[0].by !== "player" ? "s" : ""} land there`, kind: "info" });
  // settling a system a rival already holds sours relations
  const intruded = (r: Rival) => systemsOf(r.colonies).has(sysOf(f.to)) && !e.colonies.some((c) => sysOf(c.planet) === sysOf(f.to));
  const rivals = e.rivals.map((r) => (intruded(r) ? { ...r, relation: clampRel(r.relation - DIPLOMACY.intrusion) } : r));
  for (const r of e.rivals) if (intruded(r) && r.met) news.push({ tick: e.month, text: `The ${rivalName(r)} resent you settling in their system (relation -${DIPLOMACY.intrusion})`, kind: "bad" });
  news.push({ tick: e.month, text: `Colony ship arrived at ${p.name}: scan, then land`, kind: "good" });
  // the colony ship carries a freighter tender (more with Tender Fleets), which stays with the new colony
  const id = e.nextId, tenders = 1 + techSum(empireTechs(e), "tenders");
  const tenderHulls = Array.from({ length: tenders }, (_, k) => newHull(id + k, f.to));
  // and its survey drones (probes.ts), which go up on the far side of the world from the ship
  const n = state.blocks.length, drones = Array.from({ length: DRONE.carried }, (_, k) => newProbe(e, id + tenders + k, f.to, Math.floor(n / 2) + k));
  const { [f.to]: _seen, ...charts } = e.charts;
  return { ...e, colonies: [...e.colonies, { planet: f.to, state }], rivals, hulls: [...e.hulls, ...tenderHulls], probes: [...e.probes, ...drones], charts, nextId: id + tenders + drones.length };
}

/** Why your colony ship in orbit over `from` can't fly on to planet `to`, or null. */
export function checkRedirect(e: Empire, from: number, to: number): string | null {
  const c = colonyOn(e, from);
  if (!c || landed(c)) return "No colony ship in orbit there";
  if (from === to) return "Already here";
  return checkSend({ ...e, colonies: e.colonies.filter((x) => x !== c) }, to);
}
/** Your colony ship in orbit over `from` flies on to `to` (Tijmen 2026-12-18: colony ships move between planets too).
 *  What it scanned stays on your chart of `from`. */
export function redirectShip(e: Empire, from: number, to: number): Empire {
  const why = checkRedirect(e, from, to);
  if (why) throw new Error(why);
  const c = colonyOn(e, from)!, next = chartFrom(e, from, c.state);
  const f: Flight = { kind: "colony", from, to, depart: e.month, arrive: e.month + travelTime(e.galaxy, from, to), path: pathBetween(e.galaxy, sysOf(from), sysOf(to)) };
  return { ...next, colonies: next.colonies.filter((x) => x.planet !== from), fleet: [...next.fleet, f] };
}

/** Everything due this month lands: colony ships settle, survey ships chart their system, freight unloads. */
export function arrivals(e: Empire, news: LogEntry[]): Empire {
  // trade trips wait in the fleet: settleTrades() runs them for every faction at once
  const due = e.fleet.filter((f) => f.arrive <= e.month && f.kind !== "trade");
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

/** Space shipyards in this colony's orbit: slipways (each works one ship at a time), how many are free, and how many
 *  jobs wait their turn behind them. */
export function shipyardsAt(e: Empire, planet: number) {
  const c = colonyOn(e, planet);
  const yards = c && landed(c) ? orbitals(c.state.orbit).map((o) => ORBITAL_BY_ID[o.id]?.yard).filter((y) => !!y) : [];
  const total = yards.reduce((t, y) => t + y.jobs, 0), jobs = e.yards.filter((y) => y.planet === planet).length;
  return { total, free: Math.max(0, total - jobs), queued: Math.max(0, jobs - total), size: yards.reduce((t, y) => Math.max(t, y.size ?? 1), 0) };
}
/** Why this colony's orbit can't take another ship job now (no shipyard, its queue full, blockaded from low orbit), or null.
 *  With every slipway busy a job waits its turn (paid when ordered). */
export function yardCheck(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only a landed colony can build ships";
  const y = shipyardsAt(e, planet);
  if (!y.total) return "Needs a Shipyard in orbit";
  if (yardsBlocked(c.state)) return "Blockaded: enemy ships hold the orbit down to the shipyards";
  if (y.queued >= YARD_QUEUE) return `Shipyard queue full (${YARD_QUEUE} waiting)`;
  return null;
}
const yardShort = (y: Yard) => !!y.waiting && Object.values(y.waiting).some((v) => (v ?? 0) > 0);
/** This colony's shipyard jobs in order, with where each sits in e.yards, whether a slipway works it now, and the months
 *  until it is done (slipways take jobs in turn; goods still on the way are counted as if they were here). */
export function yardQueue(e: Empire, planet: number): { job: Yard; index: number; active: boolean; eta: number }[] {
  const n = shipyardsAt(e, planet).total, free = Array<number>(Math.max(1, n)).fill(0);
  let slots = n;
  return e.yards.flatMap((job, index) => {
    if (job.planet !== planet) return [];
    const k = free.indexOf(Math.min(...free));
    free[k] += Math.max(0, job.left);
    const active = !yardShort(job) && slots > 0;
    if (active) slots--;
    return [{ job, index, active, eta: free[k] }];
  });
}
/** Move shipyard job `index` (into e.yards) past the job before (-1) or after (+1) it at the same colony. */
export function moveYard(e: Empire, index: number, d: -1 | 1): Empire {
  const job = e.yards[index];
  if (!job) return e;
  const same = e.yards.map((y, k) => (y.planet === job.planet ? k : -1)).filter((k) => k >= 0), at = same.indexOf(index), j = same[at + d];
  if (j === undefined) return e;
  const yards = [...e.yards];
  [yards[index], yards[j]] = [yards[j], yards[index]];
  return { ...e, yards };
}
/** Cancel shipyard job `index`: the goods it took go back to that colony's depot, its crew back to the colony. */
export function cancelYard(e: Empire, index: number): Empire {
  const job = e.yards[index];
  if (!job) return e;
  const yards = e.yards.filter((_, k) => k !== index), c = colonyOn(e, job.planet);
  if (!c) return { ...e, yards };
  const orbitStock = { ...c.state.orbitStock };
  for (const [k, v] of Object.entries(job.paid ?? {}) as [Resource, number][]) orbitStock[k] = Math.round((orbitStock[k] + v) * 100) / 100;
  const st = c.state, pops = st.pops === undefined || !job.pops ? st.pops : Math.round((st.pops + job.pops) * 100) / 100;
  const units = job.units ? Math.round(((st.units ?? 0) + job.units) * 100) / 100 : st.units;
  return { ...withColony(e, job.planet, { ...st, orbitStock, pops, units }), yards };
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
export const takeCrew = (e: Empire, planet: number): Empire => ({ ...e, colonies: e.colonies.map((c) => {
  if (c.planet !== planet) return c;
  const crew = crewFrom(c.state, troopShipUnits(e));
  return { ...c, state: draft({ ...c.state, units: Math.round(((c.state.units ?? 0) - crew.units) * 100) / 100 }, crew.pops) };
}) });

export function buildShip(e: Empire, planet: number): Empire {
  const why = checkBuildShip(e, planet);
  if (why) throw new Error(why);
  return pay(takePops(e, planet, POP.colonists), { planet, left: shipMonths(e), kind: "colony", pops: POP.colonists }, COLONY_SHIP.cost);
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
/** Why this colony can't build a warship of this class now, or null. Cruisers need a Drydock (shipyard level 2),
 *  battleships a Fleet Yard (level 3). */
export function checkBuildWarship(e: Empire, planet: number, cls: ShipClass = "frigate"): string | null {
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const need = SHIP_CLASSES[cls].yard;
  if (shipyardsAt(e, planet).size < need) return need >= 3 ? "Battleships need a Fleet Yard: upgrade the Drydock" : "Cruisers need a Drydock: upgrade the Shipyard";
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
export function troopCheck(e: Empire, from: number): string | null {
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
  const crew = crewFrom(colonyOn(e, from)!.state, troopShipUnits(e));
  return pay(takeCrew(e, from), { planet: from, left: GROUND.troopShip.buildMonths, kind: "troops", target, pops: crew.pops, units: crew.units }, GROUND.troopShip.cost);
}

/** Shipyards work a month; finished ships join the spare pool. */
export function shipyards(e: Empire, news: LogEntry[]): Empire {
  if (!e.yards.length) return e;
  // goods still on their way: take what has arrived at this depot; no work until it is all here
  // each colony's slipways work the first jobs (in order) that have all their goods; the rest wait their turn
  let colonies = e.colonies;
  const slots = new Map<number, number>();
  const yards = e.yards.map((y) => {
    const at = e.colonies.find((x) => x.planet === y.planet);
    if (at && yardsBlocked(at.state)) return y; // a yard under a low-orbit blockade waits
    if (!yardShort(y)) {
      if (!slots.has(y.planet)) slots.set(y.planet, shipyardsAt(e, y.planet).total);
      const free = slots.get(y.planet)!;
      if (free <= 0) return y;
      slots.set(y.planet, free - 1);
      return { ...y, left: y.left - 1 };
    }
    const c = colonies.find((x) => x.planet === y.planet);
    if (!c) return y;
    const orbitStock = { ...c.state.orbitStock }, waiting = { ...y.waiting }, paid = { ...y.paid };
    for (const [k, v] of Object.entries(waiting) as [Resource, number][]) {
      const take = Math.min(v ?? 0, Math.max(0, orbitStock[k])); orbitStock[k] -= take; waiting[k] = (v ?? 0) - take;
      if (take > 0) paid[k] = (paid[k] ?? 0) + take;
    }
    colonies = colonies.map((x) => (x === c ? { ...x, state: { ...x.state, orbitStock } } : x));
    return Object.values(waiting).some((v) => (v ?? 0) > 0) ? { ...y, waiting, paid } : { ...y, waiting: undefined, paid };
  });
  const done = yards.filter((y) => y.left <= 0);
  let id = e.nextId;
  const hulls = [...e.hulls], fleet = [...e.fleet], warships = [...e.warships], miners = [...e.miners];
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
      const months = to === y.planet ? 0 : travelTime(e.galaxy, y.planet, to, e.avoid);
      fleet.push({ kind: "troops", from: y.planet, to, depart: e.month, arrive: e.month + months, units: troopShipUnits(e), troops, path: pathBetween(e.galaxy, sysOf(y.planet), sysOf(to), e.avoid) });
      if (to !== y.planet) news.push({ tick: e.month, text: `Troop ship launched from ${name} for ${planetOf(e.galaxy, to)!.name}`, kind: "info" });
    }
    else if (y.kind === "ring") {
      // the ring joins the system as a new body round the yard's planet, and is lived in at once
      const body = ringBody(galaxy, y.planet, (e.galaxy.seed * 7919 + e.month * 104729 + id++) % 1e9), k = galaxy.systems[sysOf(y.planet)].planets.length;
      galaxy = { ...galaxy, systems: galaxy.systems.map((x, i) => (i === sysOf(y.planet) ? { ...x, planets: [...x.planets, body] } : x)) };
      colonies = [...colonies, { planet: pid(sysOf(y.planet), k), state: ringColony(body, empireTechs(e)) }];
      news.push({ tick: e.month, text: `${body.name} is finished: its first settlers moved in`, kind: "good" });
    }
    else if (y.kind === "miner") { miners.push({ id: id++, at: y.planet, auto: true, hold: {} }); news.push({ tick: e.month, text: `Mining ship ready at ${name}: on auto it finds its own belt or debris. Pick it on the system map to give it orders`, kind: "good" }); }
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
  if (e.yards.some((y) => y.kind === "ring" && sysOf(y.planet) === sysOf(planet))) return "A ring is already being built in this system";
  if (e.galaxy.systems[sysOf(planet)].planets.length >= 99) return "No room left in this system";
  return yardCheck(e, planet);
}
/** Lay down a ring habitat at this colony's shipyard: paid from orbit like a ship, it joins the system when done. */
export function buildRing(e: Empire, planet: number): Empire {
  const why = checkBuildRing(e, planet);
  if (why) throw new Error(why);
  return pay(e, { planet, left: RING.buildMonths, kind: "ring" }, RING.cost);
}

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
/** Why you can't give this job to a mining ship (`id`: that ship; none: your nearest idle one), or null. */
export function checkMinerJob(e: Empire, job: Job, id?: number): string | null {
  const me = id === undefined ? idleMiner(playerSide(e)) : e.miners.find((m) => m.id === id);
  if (!me) return id === undefined ? "No idle mining ship: build one at a shipyard" : "No such ship";
  return checkJob(e.galaxy, allSides(e), playerSide(e), e.known, e.debris ?? [], job, me);
}
/** Give this job to your nearest idle mining ship. */
export function sendMiner(e: Empire, job: Job): Empire {
  const why = checkMinerJob(e, job);
  if (why) throw new Error(why);
  const idle = e.miners.filter((m) => !m.job && !m.auto), time = (m: { at: number; to?: number }) => minerTime(e.galaxy, m.to ?? m.at, job.at, e.avoid);
  const m = idle.reduce((a, b) => (time(b) < time(a) ? b : a));
  return { ...e, miners: orderMiner(e.galaxy, playerSide(e), m.id, e.month, { job }) };
}
/** Change one of your mining ships' orders: a new job (null: stop), auto on or off, its home colony (null: nearest),
 *  or take its load home now. */
export function orderMinerShip(e: Empire, id: number, o: { job?: Job | null; auto?: boolean; home?: number | null; unload?: boolean }): Empire {
  if (o.job) { const why = checkMinerJob(e, o.job, id); if (why) throw new Error(why); }
  const m = e.miners.find((x) => x.id === id);
  if (!m) throw new Error("No such ship");
  if (o.auto && o.job === undefined) o = { ...o, job: bestJob(e.galaxy, allSides(e), playerSide(e), m, e.debris ?? []) ?? m.job ?? null };
  if (o.auto === undefined && o.job !== undefined) o = { ...o, auto: false };
  return { ...e, miners: orderMiner(e.galaxy, playerSide(e), id, e.month, o) };
}
/** Take one of your ships off this belt (the last one sent): it stops and waits for new orders. */
export function recallFromBelt(e: Empire, belt: number): Empire {
  const on = e.miners.filter((m) => m.job?.at === belt);
  if (!on.length) return e;
  return orderMinerShip(e, on.reduce((a, b) => (b.id > a.id ? b : a)).id, { job: null, auto: false });
}
/** Who mines this belt: ships per side ("player" or a rival id). */
export const minersAt = (e: Empire, belt: number) => minersOn(allSides(e), belt);
/** Mining ships dig, salvage and haul (debris fields drift apart a little first); rivals add ships now and then; ring
 *  habitats keep their size on the map. */
export function bodiesMonth(e: Empire, month: number, news: LogEntry[] = []): Empire {
  let debris = driftDebris(e.debris ?? []);
  let next: Empire = e;
  if (e.miners.length) {
    const r = mineMonth(e.galaxy, allSides(e), playerSide(e), debris, month, true, news);
    next = { ...next, colonies: r.colonies as Colony[], miners: r.miners };
    debris = r.debris;
  }
  const rivals = next.rivals.map((r, i) => {
    if (gone(r)) return r;
    let x: Rival = r;
    if (r.miners.length) {
      const m = mineMonth(next.galaxy, allSides(next), { id: r.id, colonies: r.colonies, miners: r.miners, known: r.known, avoid: r.avoid }, debris, month, false, news);
      x = { ...r, colonies: m.colonies as Colony[], miners: m.miners };
      debris = m.debris;
    }
    const add = aiMiners(next.galaxy, allSides(next), { id: x.id, colonies: x.colonies, miners: x.miners }, x.known, month, i, x.nextId);
    if (add) x = { ...x, colonies: add.colonies as Colony[], miners: add.miners, nextId: (x.nextId) + 1 };
    return x;
  });
  next = { ...next, rivals, debris };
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
export function pay(e: Empire, job: Yard, cost: Partial<Stock>): Empire {
  const c = colonyOn(e, job.planet)!;
  const orbitStock = { ...c.state.orbitStock }, waiting: Partial<Stock> = {}, paid: Partial<Stock> = {};
  for (const [k, v] of Object.entries(cost) as [Resource, number][]) {
    const take = Math.min(v, Math.max(0, orbitStock[k]));
    orbitStock[k] -= take;
    if (take > 0) paid[k] = take;
    if (v - take > 0) waiting[k] = v - take;
  }
  const y: Yard = { ...job, paid, ...(Object.keys(waiting).length ? { waiting } : {}) };
  return { ...withColony(e, job.planet, { ...c.state, orbitStock }), yards: [...e.yards, y] };
}
export const lacks = (stock: Stock, cost: Partial<Stock>) => (Object.entries(cost) as [Resource, number][]).find(([k, v]) => stock[k] < v);

// ------------------------------------------------------------------ surveying the galaxy
/** Systems you could survey next: unknown, and on an FTL lane from a system you know. */
export const surveyable = (e: Empire) => [...new Set(e.known.flatMap((s) => laneNeighbours(e.galaxy, s)))].filter((s) => !e.known.includes(s));

/** Why this colony can't send a survey ship to that system, or null. */
export function checkSurvey(e: Empire, from: number, system: number): string | null {
  const c = colonyOn(e, from);
  if (!c || !landed(c)) return "Survey ships launch from a landed colony";
  if (e.known.includes(system)) return "Already surveyed";
  if (e.fleet.some((f) => f.kind === "survey" && sysOf(f.to) === system)
    || e.yards.some((y) => y.kind === "survey" && y.target === system)) return "A survey ship is already on its way";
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
