// Ships and shipyards: flights and arrivals, colony, troop, war and freight ships, surveys, mining ships and ring habitats.
import { aiMiners, bestJob, headedFor, minerTime, checkJob, idleMiner, mineMonth, minersOn, orderMiner, ringBody, ringColony } from "./bodies.ts";
import type { Job, Miner } from "./bodies.ts";
import { driftDebris } from "./debris.ts";
import { BODIES, COLONY_SHIP, GATE, POP, RING, SHIP_CLASSES, SURVEY_SHIP, YARD_QUEUE } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { bodyOfClass, ORBITAL_BY_ID, orbitals, TECH_BY_ID, techMult, techSum, yardsBlocked } from "./engine.ts";
import { allSides, colonyOn, empireTechs, factionOf, gone, landed, playerSide, withColony } from "./factions.ts";
import type { Colony, Empire, Flight, Rival, Yard } from "./factions.ts";
import { gateAt, gated, laneNeighbours, pathBetween, pid, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { draft, draftable } from "./ground.ts";
import { available, deliver, HULL_BY_ID, newestHull, newHull } from "./logistics.ts";
import { launch } from "./probes.ts";
import type { LogEntry, Resource, Stock } from "./types.ts";
import { enemiesOf } from "./ties.ts";
import { PLAYER } from "./trade.ts";
import { jumpAlone } from "./jump.ts";
import { armed, flying, jumpShips, newWarship, overPlanet } from "./war.ts";
import type { Warship } from "./war.ts";

// ------------------------------------------------------------------ travel
/** Months until a flight lands. */
export const eta = (e: Empire, f: Flight) => Math.max(0, f.arrive - e.month);
/** 0..1 along the way. */
export const progress = (e: Empire, f: Flight) => Math.min(1, Math.max(0, (e.month - f.depart) / Math.max(1, f.arrive - f.depart)));

/** Everything due this month lands: survey ships chart their system, freight unloads. */
export function arrivals(e: Empire, news: LogEntry[]): Empire {
  // trade trips wait in the fleet: settleTrades() runs them for every faction at once
  const due = e.fleet.filter((f) => f.arrive <= e.month && f.kind !== "trade");
  if (!due.length) return e;
  let next: Empire = { ...e, fleet: e.fleet.filter((f) => !due.includes(f)) };
  for (const f of due) {
    if (f.kind === "survey") {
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
  return { ...withColony(e, job.planet, { ...st, orbitStock, pops }), yards };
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

/** Take pops from a colony (colonists). */
const takePops = (e: Empire, planet: number, n: number): Empire =>
  ({ ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state: draft(c.state, n) } : c)) });
export function buildShip(e: Empire, planet: number): Empire {
  const why = checkBuildShip(e, planet);
  if (why) throw new Error(why);
  return pay(takePops(e, planet, POP.colonists), { planet, left: shipMonths(e), kind: "colony", pops: POP.colonists }, COLONY_SHIP.cost);
}
/** Months a colony ship takes at the shipyard (Colony Pods shorten it). */
export const warshipMonths = (e: Empire, cls: ShipClass = "frigate") => Math.max(1, SHIP_CLASSES[cls].buildMonths - techSum(empireTechs(e), "warshipMonths"));
export const shipMonths = (e: Empire) => Math.max(1, COLONY_SHIP.buildMonths - techSum(empireTechs(e), "colonyShipMonths"));
/** Why this colony can't build a freighter of this class now (the newest one you know, unless named), or null. */
export function checkBuildFreighter(e: Empire, planet: number, hull = newestHull(empireTechs(e)).id): string | null {
  const h = HULL_BY_ID[hull], newest = newestHull(empireTechs(e));
  if (!h) return "Unknown hull";
  if (h.tech && !empireTechs(e).includes(h.tech)) return `Needs ${TECH_BY_ID[h.tech].name}`;
  if (h !== newest) return `The ${newest.name} replaced it`;
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const short = lacks(available(e, planet), h.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildFreighter(e: Empire, planet: number, hull = newestHull(empireTechs(e)).id): Empire {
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
/** Shipyards work a month; finished ships join the spare pool. */
/** `drones`: your side, whose survey jobs are survey drones (probes.ts) that fly on to their system and stay; a
 *  rival's (they don't fly drones) are survey ships that chart the system on arrival and are gone. */
export function shipyards(e: Empire, news: LogEntry[], drones = false, by = "player"): Empire {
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
  const hulls = [...e.hulls], fleet = [...e.fleet], miners = [...e.miners];
  let warships = [...e.warships];
  const surveys: { from: number; to: number | null }[] = [];
  let galaxy = e.galaxy;
  for (const y of done) {
    const name = planetOf(e.galaxy, y.planet)!.name;
    if (y.kind === "freighter") { hulls.push(newHull(id++, y.planet, y.hull)); news.push({ tick: e.month, text: `New ${HULL_BY_ID[y.hull ?? "freighter"].name.toLowerCase()} at ${name}`, kind: "good" }); }
    else if (y.kind === "ring") {
      // the ring joins the system as a new body round the yard's planet, and is lived in at once
      const body = ringBody(galaxy, y.planet, (e.galaxy.seed * 7919 + e.month * 104729 + id++) % 1e9), k = galaxy.systems[sysOf(y.planet)].planets.length;
      galaxy = { ...galaxy, systems: galaxy.systems.map((x, i) => (i === sysOf(y.planet) ? { ...x, planets: [...x.planets, body] } : x)) };
      colonies = [...colonies, { planet: pid(sysOf(y.planet), k), state: ringColony(body, empireTechs(e)) }];
      news.push({ tick: e.month, text: `${body.name} is finished: its first settlers moved in`, kind: "good" });
    }
    else if (y.kind === "gate") {
      const sys = sysOf(y.planet), toward = y.target!;
      if (!gateAt(galaxy, sys, toward)) galaxy = { ...galaxy, gates: [...galaxy.gates, { sys, toward, by }] };
      news.push({ tick: e.month, text: `Jump gate to ${galaxy.systems[toward].name} is open: ships jump there in a month`, kind: "good" });
    }
    else if (y.kind === "miner") { warships.push(newWarship(id, sysOf(y.planet), y.planet, 1, "miner")); miners.push({ id: id++, auto: true, hold: {} }); news.push({ tick: e.month, text: `Mining ship ready at ${name}: on auto it finds its own belt or debris. Pick it on the system map to give it orders`, kind: "good" }); }
    else if (y.kind === "warship") { warships.push(newWarship(id++, sysOf(y.planet), y.planet, planetOf(galaxy, y.planet)?.kind === "ring" ? 0 : 1, y.cls)); news.push({ tick: e.month, text: `New ${SHIP_CLASSES[y.cls ?? "frigate"].name.toLowerCase()} at ${name}`, kind: "good" }); }
    else if (y.kind === "survey" && drones) {
      // one survey order (Tijmen 2026-12-19: "merge the survey drone build orders"): a drone, sent on to the system
      // it was ordered for, if any (it charts it on arrival, then sweeps the first world there it can scan)
      const to = y.target === undefined ? null : droneGoal(e, y.target);
      surveys.push({ from: y.planet, to });
      news.push({ tick: e.month, text: to === null ? `Survey drone ready at ${name}: pick it to fly it` : `Survey drone launched from ${name} to ${e.galaxy.systems[y.target!].name}`, kind: "good" });
    }
    else if (y.kind === "survey") {
      const to = pid(y.target!, 0);
      fleet.push({ kind: "survey", from: y.planet, to, depart: e.month, arrive: e.month + travelTime(e.galaxy, y.planet, to), path: pathBetween(e.galaxy, sysOf(y.planet), y.target!) });
      news.push({ tick: e.month, text: `Survey ship launched from ${name}`, kind: "info" });
    } else {
      warships.push(newWarship(id++, sysOf(y.planet), y.planet, planetOf(galaxy, y.planet)?.kind === "ring" ? 0 : 1, "colony"));
      news.push({ tick: e.month, text: `Colony ship ready over ${name}: pick it and right-click a world, or pick the world and send it`, kind: "good" });
    }
  }
  let next: Empire = { ...e, galaxy, colonies, fleet, yards: yards.filter((y) => y.left > 0), hulls, warships, miners, nextId: id };
  for (const x of surveys) {
    const drone = next.nextId;
    next = launch(next, x.from);
    if (x.to !== null) next = { ...next, warships: jumpShips(galaxy, next.warships, new Set([drone]), sysOf(x.to), e.month, x.to) };
  }
  return next;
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
  const short = lacks(available(e, planet), SHIP_CLASSES.miner.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildMiner(e: Empire, planet: number): Empire {
  const why = checkBuildMiner(e, planet);
  if (why) throw new Error(why);
  return pay(e, { planet, left: SHIP_CLASSES.miner.buildMonths, kind: "miner" }, SHIP_CLASSES.miner.cost);
}
/** Why you can't give this job to a mining ship (`id`: that ship; none: your nearest idle one), or null. */
export function checkMinerJob(e: Empire, job: Job, id?: number): string | null {
  const me = id === undefined ? idleMiner(playerSide(e)) : e.miners.find((m) => m.id === id);
  if (!me) return id === undefined ? "No idle mining ship: build one at a shipyard" : "No such ship";
  return checkJob(e.galaxy, allSides(e), playerSide(e), e.known, e.debris ?? [], job, me);
}
/** The ship of one of your mining ships. */
export const minerShip = (e: Pick<Empire, "warships">, id: number): Warship | undefined => e.warships.find((w) => w.id === id);
/** Give this job to your nearest idle mining ship. */
export function sendMiner(e: Empire, job: Job): Empire {
  const why = checkMinerJob(e, job);
  if (why) throw new Error(why);
  const idle = e.miners.filter((m) => !m.job && !m.auto), time = (m: Miner) => { const w = minerShip(e, m.id); return w ? minerTime(e.galaxy, headedFor(w), job.at) : Infinity; };
  const m = idle.reduce((a, b) => (time(b) < time(a) ? b : a));
  return { ...e, ...orderMiner(e.galaxy, playerSide(e), m.id, e.month, { job }) };
}
/** A side's mining ships, each with its warship (where it is, its hull). */
export const minersWithShips = (f: Pick<Empire, "miners" | "warships">) => f.miners.flatMap((m) => { const w = f.warships.find((x) => x.id === m.id); return w ? [{ m, w }] : []; });
/** Change one of your mining ships' orders: a new job (null: stop), auto on or off, its home colony (null: nearest),
 *  or take its load home now. `jump`: it jumps there on fuel (jump.ts). */
export function orderMinerShip(e: Empire, id: number, o: { job?: Job | null; auto?: boolean; home?: number | null; unload?: boolean }, jump = false): Empire {
  if (o.job) { const why = checkMinerJob(e, o.job, id); if (why) throw new Error(why); }
  const m = e.miners.find((x) => x.id === id), w = minerShip(e, id);
  if (!m || !w) throw new Error("No such ship");
  if (o.auto && o.job === undefined) o = { ...o, job: bestJob(e.galaxy, allSides(e), playerSide(e), m, headedFor(w), e.debris ?? []) ?? m.job ?? null };
  if (o.auto === undefined && o.job !== undefined) o = { ...o, auto: false };
  const next = { ...e, ...orderMiner(e.galaxy, playerSide(e), id, e.month, o) };
  return jump ? jumpAlone(next, id) : next;
}
/** Take one of your ships off this belt (the last one sent): it stops and waits for new orders. */
export function recallFromBelt(e: Empire, belt: number): Empire {
  const on = e.miners.filter((m) => m.job?.at === belt);
  if (!on.length) return e;
  return orderMinerShip(e, on.reduce((a, b) => (b.id > a.id ? b : a)).id, { job: null, auto: false });
}
/** Who mines this belt: ships per side ("player" or a rival id). */
export const minersAt = (e: Empire, belt: number) => minersOn(allSides(e), belt);
/** The bodies where a side's ships without guns would be shot at: enemy guns in orbit, none of its own. */
function dangerTo(e: Empire, id: string): Set<number> {
  const guns = (x: string) => factionOf(e, x)!.warships.filter((w) => armed(w) && !flying(w)).map(overPlanet);
  const out = new Set(enemiesOf(e, id).flatMap(guns));
  if (out.size) for (const p of guns(id)) out.delete(p);
  return out;
}
/** Mining ships dig, salvage and haul (debris fields drift apart a little first); rivals add ships now and then; ring
 *  habitats keep their size on the map. */
export function bodiesMonth(e: Empire, month: number): Empire {
  let debris = driftDebris(e.debris ?? []);
  let next: Empire = e;
  if (e.miners.length) {
    const r = mineMonth(e.galaxy, allSides(e), { ...playerSide(e), danger: dangerTo(e, PLAYER) }, debris, month);
    next = { ...next, colonies: r.colonies as Colony[], miners: r.miners, warships: r.warships };
    debris = r.debris;
  }
  const rivals = next.rivals.map((r, i) => {
    if (gone(r)) return r;
    let x: Rival = r;
    if (r.miners.length) {
      const m = mineMonth(next.galaxy, allSides(next), { id: r.id, colonies: r.colonies, miners: r.miners, warships: r.warships, known: r.known, avoid: r.avoid, danger: dangerTo(next, r.id) }, debris, month);
      x = { ...r, colonies: m.colonies as Colony[], miners: m.miners, warships: m.warships };
      debris = m.debris;
    }
    const add = aiMiners(next.galaxy, allSides(next), { id: x.id, colonies: x.colonies, miners: x.miners, warships: x.warships }, x.known, month, i, x.nextId);
    if (add) x = { ...x, colonies: add.colonies as Colony[], miners: add.miners, warships: add.warships, nextId: x.nextId + 1 };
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

// ------------------------------------------------------------------ jump gates
/** The systems this colony's system has an FTL lane to but no gate on it yet (where its shipyard could put one up). */
export const gateTargets = (e: Empire, planet: number) => laneNeighbours(e.galaxy, sysOf(planet)).filter((n) => !gated(e.galaxy, sysOf(planet), n));
/** Why this colony's shipyard can't build a jump gate toward system `toward`, or null. */
export function checkBuildGate(e: Empire, planet: number, toward: number): string | null {
  const s = sysOf(planet);
  if (!laneNeighbours(e.galaxy, s).includes(toward)) return "No FTL lane leads there";
  if (gated(e.galaxy, s, toward)) return "There is already a gate here toward it";
  if (e.yards.some((y) => y.kind === "gate" && y.target === toward && sysOf(y.planet) === s)) return "A gate there is already being built";
  const busy = yardCheck(e, planet);
  if (busy) return busy;
  const short = lacks(available(e, planet), GATE.cost);
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
/** Order a jump gate at the jump point toward `toward`, from this colony's shipyard (paid from orbit like a ship). */
export function buildGate(e: Empire, planet: number, toward: number): Empire {
  const why = checkBuildGate(e, planet, toward);
  if (why) throw new Error(why);
  return pay(e, { planet, left: GATE.months, kind: "gate", target: toward }, GATE.cost);
}

// ------------------------------------------------------------------ surveying the galaxy
/** Systems you could survey next: unknown, and on an FTL lane from a system you know. */
export const surveyable = (e: Empire) => [...new Set(e.known.flatMap((s) => laneNeighbours(e.galaxy, s)))].filter((s) => !e.known.includes(s));

/** Why this colony can't send a survey ship to that system, or null. */
export function checkSurvey(e: Empire, from: number, system: number): string | null {
  const c = colonyOn(e, from);
  if (!c || !landed(c)) return "Survey ships launch from a landed colony";
  if (e.known.includes(system)) return "Already surveyed";
  if (e.fleet.some((f) => f.kind === "survey" && sysOf(f.to) === system) || e.warships.some((w) => w.cls === "probe" && w.to === system)
    || e.yards.some((y) => y.kind === "survey" && y.target === system)) return "A survey drone is already on its way";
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
/** Where a drone sent to a system goes: its first world with ground to scan (else its first planet). */
export function droneGoal(e: Empire, system: number): number {
  const ps = e.galaxy.systems[system].planets;
  const k = ps.findIndex((p) => p.kind !== "gas" && !BODIES[bodyOfClass(p.planetClass)].settle);
  return pid(system, Math.max(0, k));
}
/** Why this colony can't build a survey drone (to stay round its own world), or null. */
export function checkBuildDrone(e: Empire, from: number): string | null {
  const busy = yardCheck(e, from);
  if (busy) return busy;
  const short = lacks(available(e, from), surveyCost(e));
  return short ? `Needs ${short[1]} ${short[0]} in orbit` : null;
}
export function buildDrone(e: Empire, from: number): Empire {
  const why = checkBuildDrone(e, from);
  if (why) throw new Error(why);
  return pay(e, { planet: from, left: SURVEY_SHIP.prepMonths, kind: "survey" }, surveyCost(e));
}
export function survey(e: Empire, from: number, system: number): Empire {
  const why = checkSurvey(e, from, system);
  if (why) throw new Error(why);
  return pay(e, { planet: from, left: SURVEY_SHIP.prepMonths, kind: "survey", target: system }, surveyCost(e));
}
