// The empire: a generated galaxy, the systems you know, and every colony in it. Each colony is a full planet game
// (its own ring, stock and borders); the empire ticks them together, shares research between them,
// and runs freight routes. Pure, like the engine.
// This file holds a new game and the monthly tick; the rest lives in factions.ts (shapes, sides, shared planets),
// ships.ts (flights, yards, surveys, miners), armies.ts, rivals.ts and invasions.ts, all re-exported here.
import { aiLand } from "./ai.ts";
import { COLONY_SHIP, HAPPY, MARKET, RIVALS, SHARED } from "./data.ts";
import { newGame, popNews, tick } from "./engine.ts";
import { deserted, newFaction, dropColony, gone, HOME, landed, r2, RIVAL_BY_ID, rivalName, setColony, sharedViews, sideName, sideOf, sides, syncPlanets } from "./factions.ts";
import type { Empire, Outcome, Rival } from "./factions.ts";
import { generateGalaxy, pid, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { bombardment, groundWar, landings } from "./invasions.ts";
import { berth, skyFire } from "./berths.ts";
import { embarkMonth, landOrders } from "./armies.ts";
import { zonesMonth } from "./zones.ts";
import { dispatch, newHull, refitHulls, withNearby } from "./logistics.ts";
import { besidesRepairs, groupLoose, navyMonth } from "./navy.ts";
import { migrate, moodMonth, revolt } from "./pops.ts";
import type { Move } from "./pops.ts";
import { armyStrength, flip } from "./ground.ts";
import { newResearch, researchMonth } from "./research.ts";
import { diplomacy, powerSales, rivalTurn } from "./rivals.ts";
import { borders } from "./shared.ts";
import { arrivals, bodiesMonth, shipyards } from "./ships.ts";
import { droneScans, probesMonth } from "./probes.ts";
import { followFlights, startScouting } from "./settlers.ts";
import { isPerson, setTie, tieOf } from "./ties.ts";
import { settleTrades } from "./trade.ts";
import type { GameState, LogEntry } from "./types.ts";
import { armed, clampRel, newWarship, warMonth, warPlans } from "./war.ts";
export { aboard, armed, isColonyShip, isTransport, checkDeclare, checkMove, checkPeace, checkStation, checkTribute, declareWar, payTribute, tributeOf, warReady, fleetTime, moveFleet, offerPeace, over, station, stationed } from "./war.ts";
export { addRoute, available, checkRoute, HULL_BY_ID, newestHull, removeRoute, routeThroughput, setPriority, systemOrbit } from "./logistics.ts";
export { hops, travelTime } from "./galaxy.ts";
export * from "./factions.ts";
export * from "./ships.ts";
export * from "./settlers.ts";
export * from "./armies.ts";
export * from "./rivals.ts";
export * from "./invasions.ts";
export * from "./berths.ts";
export * from "./zones.ts";
export * from "./formations.ts";
export { isPerson, setTie, tieOf } from "./ties.ts";
export * from "./probes.ts";
export { checkJump, fuelIn, jumpFleet, jumpFuel, knowsJump, lanesApart } from "./jump.ts";

export function newEmpire(seed: number): Empire {
  const galaxy = generateGalaxy(seed);
  return { ...newFaction(), galaxy, known: [HOME], ...startShips(galaxy), rivals: spawnRivals(galaxy), month: 0, news: [], research: newResearch(), credits: MARKET.startCredits, deals: [] };
}

/** The colony ships you start with: in high orbit over your home system's first planet, each a fleet, waiting to be sent. */
function startShips(galaxy: Galaxy): Pick<Empire, "warships" | "navy" | "nextId"> {
  const warships = Array.from({ length: COLONY_SHIP.start }, (_, k) => newWarship(1 + k, HOME, pid(HOME, 0), 1, "colony"));
  const { navy, warships: ws } = groupLoose(galaxy, { colonies: [], warships, navy: [] }, false);
  return { warships: ws, navy, nextId: 1 + warships.length };
}
/** Rivals start spread around the ring from you, each already landed on the best world of its home system. */
export function spawnRivals(galaxy: Galaxy): Rival[] {
  const n = galaxy.systems.length;
  return RIVALS.map((def, i) => {
    const home = Math.round((n * (i + 1)) / (RIVALS.length + 1));
    const planets = galaxy.systems[home].planets;
    const k = planets.findIndex((p) => p.kind === "rocky" && p.zone === "temperate");
    const p = planets[k];
    const state = aiLand(newGame(p.seed, p.size, p.planetClass, p.sun));
    const planet = home * 100 + k;
    // like yours, its first colony comes with one freighter
    return { ...newFaction(), id: def.id, known: [home], colonies: [{ planet, state }], met: false, relation: 0, pact: false, war: null, hulls: [newHull(1, planet)], nextId: 2,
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
  let next: Empire = { ...e, month, credits, colonies: e.colonies.map((c) => (landed(c) || c.state.ship ? { ...c, state: tick(c.state) } : c)) };
  next = followFlights(next); // colony ships that touched down are used up
  next = landings(embarkMonth(landOrders(next), news), news);
  next = researchMonth(next, news, month);
  next = withNearby(shipyards(arrivals(dispatch(withNearby(refitHulls(next, news)), news), news), news, true));
  next = probesMonth(next, news);
  // a rival's survey drones scan where they go up, at once (only your drones fly round)
  next = { ...next, rivals: next.rivals.map((r) => (r.colonies.some((c) => c.state.drones?.length) ? { ...r, colonies: r.colonies.map((c) => (c.state.drones?.length ? { ...c, state: droneScans(c.state) } : c)) } : r)) };
  next = bodiesMonth(next, month, news);
  // a faction that is gone (no colony, no colony ship) stays gone: it plays no more turns
  const rivals: Rival[] = [];
  let galaxy = next.galaxy;
  for (const [i, r] of next.rivals.entries()) {
    if (gone(r)) { rivals.push(r); continue; }
    // a ring a rival finished joins the galaxy; a turn that throws leaves the rival (and the galaxy) as it was
    const t = isolatedTurn(r, month, news, () => rivalTurn({ ...next, galaxy }, r, i, month, news));
    rivals.push(t ? t.rival : r); if (t) galaxy = t.galaxy;
  }
  next = { ...next, rivals, galaxy };
  next = withNearby(settleTrades(next, news));
  next = diplomacy(next, news);
  // your transports and colony ships don't count as a fleet to the rivals' war plans
  const unarmedOut = { ...next, warships: next.warships.filter(armed) };
  // (nor do another player's)
  const armedOnly = { ...unarmedOut, rivals: next.rivals.map((r) => (r.person ? { ...r, warships: r.warships.filter(armed) } : r)) };
  let plans: Empire = armedOnly;
  for (const r of armedOnly.rivals) if (!gone(r)) plans = isolatedTurn(r, month, news, () => warPlans(plans, r.id, news, besidesRepairs)) ?? plans;
  next = { ...next, ...(plans.ties ? { ties: plans.ties } : {}), rivals: next.rivals.map((r, i) => (r.person ? r : plans.rivals[i])) };
  next = warMonth(next, news);
  next = navyMonth(next, news);
  next = startScouting(followFlights(next), news);
  next = berth(next, true);
  next = zonesMonth(next, news);
  next = skyFire(next, news);
  next = bombardment(next, news);
  next = syncPlanets(next);
  next = groundWar(next, news);
  next = migration(next, news);
  next = moods(next);
  next = abandonment(next, news);
  next = borderLife(next);
  const held = next.colonies.filter(landed), pops = Math.round(held.reduce((t, c) => t + (c.state.pops ?? 0), 0));
  if (held.length > (next.best?.colonies ?? 0) || pops > (next.best?.pops ?? 0)) next = { ...next, best: { colonies: Math.max(held.length, next.best?.colonies ?? 0), pops: Math.max(pops, next.best?.pops ?? 0) } };
  for (const r of next.rivals) if (gone(r) && !gone(e.rivals.find((x) => x.id === r.id) ?? r) && r.met) news.push({ tick: month, at: { side: r.id }, text: `The ${rivalName(r)} are gone: their last colony is lost`, kind: "good" });
  return news.length ? { ...next, news: [...(next.news ?? []), ...news].slice(-30) } : next;
}

/** Marks the news line a rival's failed turn leaves (tests look for it: it means a bug). */
export const TURN_FAILED = "skipped its turn (a bug";
/** Run a rival's part of the month; if it throws, that rival sits this month out and the news says so. One rival's bug
 *  used to throw out of the whole month, every month after, and the game stopped while the page kept running. */
export function isolated(r: Rival, month: number, news: LogEntry[], turn: () => Rival): Rival {
  return isolatedTurn(r, month, news, turn) ?? r;
}
/** The same for a turn that returns more than the rival: null when it threw. */
function isolatedTurn<T>(r: Rival, month: number, news: LogEntry[], turn: () => T): T | null {
  try { return turn(); } catch (err) {
    news.push({ tick: month, text: `The ${rivalName(r)} ${TURN_FAILED}: ${err instanceof Error ? err.message : String(err)})`, kind: "info" });
    return null;
  }
}

function abandonment(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const id of sides(e)) for (const c of sideOf(e, id)) {
    if (!deserted(c.state)) continue;
    next = syncPlanets(dropColony(next, id, c.planet), c.planet);
    const name = planetOf(e.galaxy, c.planet)!.name;
    const troops = Math.round(armyStrength(c.state));
    if (id === "player") news.push({ tick: e.month, at: { planet: c.planet }, text: `${name} is abandoned: no city and no pops left${troops ? ` (its ${troops} troops disband)` : ""}`, kind: "bad" });
    else if (e.known.includes(sysOf(c.planet))) news.push({ tick: e.month, topic: "factions", at: { planet: c.planet }, text: `The ${RIVAL_BY_ID[id]?.name ?? id} abandoned ${name}`, kind: "info" });
  }
  return next;
}
/** The game is over: lost when you are gone (once the clock has started), won when every rival is. */
export function gameOver(e: Empire): Outcome | null {
  if ((e.month ?? 0) > 0 && gone(e)) return { kind: "lost", month: e.month };
  if (!e.playOn && (e.rivals ?? []).length && e.rivals.every(gone) && e.colonies.some(landed)) return { kind: "won", month: e.month };
  return null;
}

/** Pops on the move: full unrest makes a city defect to a happier neighbour on its ring; homeless, jobless and unhappy
 *  pops move to a neighbour with homes and jobs to spare (on the ring first, then in the system). A rival whose people
 *  come to you holds it against you. */
function migration(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  const before = new Map(e.colonies.map((c) => [c.planet, c.state.pops ?? 0]));
  const lost = new Map<string, number>(); // "rival id|person" -> pops it lost to that person (you, mostly) this month
  const tally = (moves: Move[]) => { for (const m of moves) if (m.to !== m.from && isPerson(e, m.to) && !isPerson(e, m.from)) lost.set(`${m.from}|${m.to}`, (lost.get(`${m.from}|${m.to}`) ?? 0) + m.pops); };
  const rose = new Set<number>();
  const ring = (planet: number) => sharedViews(next, planet).get(planet) ?? [];
  // revolts first: the city goes over with all its people
  for (const planet of sharedViews(e).keys()) {
    for (let k = 0; k < ring(planet).length; k++) {
      const views = ring(planet), r = revolt(views, k);
      if (!r) continue;
      const loser = views[k], winner = views[r.to];
      const [w, l] = flip(winner.state, loser.state, winner.by, r.block, 0);
      next = setColony(setColony(next, winner.by, planet, w), loser.by, planet, { ...l, unrest: HAPPY.afterRevolt });
      next = syncPlanets(next, planet);
      rose.add(planet);
      const name = planetOf(e.galaxy, planet)!.name;
      if (loser.by === "player") news.push({ tick: e.month, at: { planet, block: r.block }, text: `${name}: the city on block ${r.block + 1} revolted and went over to ${sideName(winner.by)}`, kind: "bad" });
      else if (winner.by === "player") news.push({ tick: e.month, at: { planet, block: r.block }, text: `${name}: the city on block ${r.block + 1} rose against ${sideName(loser.by)} and joined you`, kind: "good" });
    }
  }
  for (const planet of sharedViews(next).keys()) {
    const views = ring(planet), { states, moves } = migrate(views);
    states.forEach((st, k) => { if (st !== views[k].state) next = setColony(next, views[k].by, planet, st); });
    tally(moves);
  }
  // then between the planets of one system, slower
  const bySystem = new Map<number, { by: string; planet: number; state: GameState }[]>();
  for (const id of sides(next)) for (const c of sideOf(next, id)) if (landed(c)) bySystem.set(sysOf(c.planet), [...(bySystem.get(sysOf(c.planet)) ?? []), { by: id, planet: c.planet, state: c.state }]);
  for (const cols of bySystem.values()) {
    if (new Set(cols.map((c) => c.planet)).size < 2) continue;
    const { states, moves } = migrate(cols, HAPPY.systemRate, (a, b) => cols[a].planet !== cols[b].planet);
    states.forEach((st, k) => { if (st !== cols[k].state) next = setColony(next, cols[k].by, cols[k].planet, st); });
    tally(moves);
  }
  for (const [k, pops] of lost) { const [a, b] = k.split("|"), t = tieOf(next, a, b); next = setTie(next, a, b, { ...t, relation: clampRel(t.relation - HAPPY.poached * pops) }); }
  // news when a whole pop came or went (the player is told about their own people), one line a month for all colonies;
  // growth and starvation already ran in tick(): only report what migration did
  const came: string[] = [], left: string[] = [];
  let cameTo: number | undefined, leftFrom: number | undefined; // where the news line goes: the first of them
  for (const c of next.colonies) {
    const was = before.get(c.planet), now = c.state.pops ?? 0;
    if (was === undefined || rose.has(c.planet) || Math.abs(now - was) < 0.01) continue;
    const note = popNews(c.state.popsShown, was, now);
    if (note.shown !== c.state.popsShown) next = setColony(next, "player", c.planet, { ...c.state, popsShown: note.shown });
    const name = planetOf(e.galaxy, c.planet)!.name;
    if (note.dir > 0 && now > was) { came.push(name); cameTo ??= c.planet; }
    else if (note.dir < 0 && now < was) { left.push(name); leftFrom ??= c.planet; }
  }
  if (came.length) news.push({ tick: e.month, at: { planet: cameTo }, text: `Settlers moved into your cities on ${came.join(", ")}`, kind: "good" });
  if (left.length) news.push({ tick: e.month, at: { planet: leftFrom }, text: `Your people are leaving ${left.join(", ")} for happier places`, kind: "bad" });
  return next;
}

/** A month of mood on every colony: unrest builds or fades, war scars fade; fighting this month leaves fresh ones. */
function moods(e: Empire): Empire {
  let next = e;
  const fought = new Set((e.groundFights ?? []).map((f) => f.planet));
  for (const id of sides(e)) for (const c of sideOf(e, id)) {
    if (!landed(c)) continue;
    let st = moodMonth(c.state);
    if (fought.has(c.planet)) st = { ...st, scars: HAPPY.scars };
    if (st !== c.state) next = setColony(next, id, c.planet, st);
  }
  return next;
}

/** Shared borders: with a trade pact each border edge trades research both ways; without one it breeds tension. */
function borderLife(e: Empire): Empire {
  let next = e;
  for (const [planet, views] of sharedViews(e)) {
    for (const [key, edges] of borders(views)) {
      const [a, b] = key.split("|");
      const people = Number(isPerson(next, a)) + Number(isPerson(next, b));
      if (!people) continue; // rivals share a border without a word
      const t = tieOf(next, a, b);
      if (t.war) continue;
      if (t.pact) {
        for (const id of a === "player" ? [a, b] : [b, a]) {
          const c = sideOf(next, id).find((x) => x.planet === planet);
          if (c) next = setColony(next, id, planet, { ...c.state, stock: { ...c.state.stock, research: c.state.stock.research + SHARED.exchange * edges } });
        }
      } else if (people === 1) next = setTie(next, a, b, { ...t, relation: clampRel(t.relation - SHARED.tension * edges) });
    }
  }
  return next;
}
