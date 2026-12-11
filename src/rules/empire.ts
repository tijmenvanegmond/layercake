// The empire: a generated galaxy, the systems you know, and every colony in it. Each colony is a full planet game
// (its own ring, stock and borders); the empire ticks them together, shares research between them,
// and runs freight routes. Pure, like the engine.
// This file holds a new game and the monthly tick; the rest lives in factions.ts (shapes, sides, shared planets),
// ships.ts (flights, yards, surveys, miners), armies.ts, rivals.ts and invasions.ts, all re-exported here.
import { aiLand } from "./ai.ts";
import { unloadArmies } from "./armies.ts";
import { COLONY_SHIP, MARKET, RIVALS, SHARED } from "./data.ts";
import { newGame, tick } from "./engine.ts";
import { deserted, newFaction, dropColony, gone, HOME, landed, r2, RIVAL_BY_ID, rivalName, setColony, sharedViews, sideName, sideOf, sides, syncPlanets } from "./factions.ts";
import type { Empire, Outcome, Rival } from "./factions.ts";
import { generateGalaxy, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { bombardment, groundWar, landings } from "./invasions.ts";
import { berth, skyFire } from "./berths.ts";
import { dispatch, newHull, withNearby } from "./logistics.ts";
import { besidesRepairs, navyMonth } from "./navy.ts";
import { migrate } from "./pops.ts";
import { newResearch, researchMonth } from "./research.ts";
import { diplomacy, powerSales, rivalTurn } from "./rivals.ts";
import { borders } from "./shared.ts";
import { arrivals, bodiesMonth, shipyards } from "./ships.ts";
import { settleTrades } from "./trade.ts";
import type { LogEntry } from "./types.ts";
import { clampRel, rivalWar, warMonth } from "./war.ts";
export { checkDeclare, checkMove, checkPeace, checkStation, declareWar, fleetTime, moveFleet, offerPeace, over, station, stationed } from "./war.ts";
export { addRoute, available, checkRoute, removeRoute, routeThroughput, setPriority, systemOrbit } from "./logistics.ts";
export { hops, travelTime } from "./galaxy.ts";
export * from "./factions.ts";
export * from "./ships.ts";
export * from "./armies.ts";
export * from "./rivals.ts";
export * from "./invasions.ts";
export * from "./berths.ts";

export function newEmpire(seed: number): Empire {
  const galaxy = generateGalaxy(seed);
  return { ...newFaction(), galaxy, known: [HOME], ships: COLONY_SHIP.start, rivals: spawnRivals(galaxy), month: 0, news: [], research: newResearch(), credits: MARKET.startCredits, deals: [] };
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
    return { ...newFaction(), id: def.id, known: [home], colonies: [{ planet, state }], ships: 1, met: false, relation: 0, pact: false, war: null, hulls: [newHull(1, planet)], nextId: 2,
      credits: MARKET.startCredits, partners: [] };
  });
}
// ------------------------------------------------------------------ the monthly tick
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
  const rivals = (next.rivals ?? []).map((r, i) => (gone(r) ? r : isolated(r, month, news, () => rivalTurn(next, r, i, month, news))));
  next = { ...next, rivals };
  next = withNearby(settleTrades(next, news));
  next = diplomacy(next, news);
  next = { ...next, rivals: next.rivals.map((r) => (gone(r) ? r : isolated(r, month, news, () => besidesRepairs(r, (x) => rivalWar(next, x, news))))) };
  next = warMonth(next, news);
  next = unloadArmies(next, news);
  next = navyMonth(next, news);
  next = berth(next);
  next = skyFire(next, news);
  next = bombardment(next, news);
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

/** Marks the news line a rival's failed turn leaves (tests look for it: it means a bug). */
export const TURN_FAILED = "skipped its turn (a bug";
/** Run a rival's part of the month; if it throws, that rival sits this month out and the news says so. One rival's bug
 *  used to throw out of the whole month, every month after, and the game stopped while the page kept running. */
export function isolated(r: Rival, month: number, news: LogEntry[], turn: () => Rival): Rival {
  try { return turn(); } catch (err) {
    news.push({ tick: month, text: `The ${rivalName(r)} ${TURN_FAILED}: ${err instanceof Error ? err.message : String(err)})`, kind: "info" });
    return r;
  }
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
/** The game is over: lost when you are gone (once the clock has started), won when every rival is. */
export function gameOver(e: Empire): Outcome | null {
  if ((e.month ?? 0) > 0 && gone(e)) return { kind: "lost", month: e.month };
  if (!e.playOn && (e.rivals ?? []).length && e.rivals.every(gone) && e.colonies.some(landed)) return { kind: "won", month: e.month };
  return null;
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
