// Rival empires: each takes its turn through the player's rules (asEmpire), plus diplomacy and pacts.
import { aiExport, aiFocus, aiFood, aiMonth, aiShipyard, aiTrade } from "./ai.ts";
import { CITY, COLONY_SHIP, DIPLOMACY, GATE, GROUND, LANDER, MARKET, POP, RING, SHIP_CLASSES, SURVEY_SHIP, WAR, WARSHIP } from "./data.ts";
import { holdOf } from "./armies.ts";
import { check, economy, isLandingSite, LIFTABLE, order, tick } from "./engine.ts";
import { addStock, landed, newFaction, othersOn, r2, rivalName, shipsLeft, systemsOf } from "./factions.ts";
import type { Colony, Empire, Rival } from "./factions.ts";
import { gated, laneNeighbours, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { draft, draftable, garrisonCap } from "./ground.ts";
import { breaching } from "./invasions.ts";
import { available, dispatch, withNearby } from "./logistics.ts";
import { newResearch } from "./research.ts";
import { arrivals, buildGate, buildRing, buildShip, checkBuildGate, gateTargets, lacks, buildWarship, checkBuildRing, checkBuildShip, checkBuildWarship, checkSend, checkSurvey, sendShip, shipyards, shipyardsAt, survey, surveyable } from "./ships.ts";
import { PLAYER } from "./trade.ts";
import type { GameState, LogEntry, Stock, TroopId, Troops } from "./types.ts";
import type { ShipClass } from "./data.ts";
import { aboard, armed, SEATS, besieging, clampRel, isTransport, jumpShips, jumping, overPlanet, rivalArming } from "./war.ts";

const WAR_FLEET = 3;
/** Rivals only hold minerals back for ships once they make at least this many a month. */
const AI_SAVE_FROM = 6;
/** The rival as an Empire, with you and the other rivals as its rivals, so it uses the same ship and survey rules. */
export function asEmpire(e: Empire, r: Rival): Empire {
  // how it sees you (pact, relation, your treasury and embargo, war) and the other rivals (pact if partners); what it
  // doesn't see of yours (freighters, fleets, armies, miners) stays empty
  const you: Rival = { ...newFaction(), id: PLAYER, known: e.known, colonies: e.colonies, ships: e.ships, met: true, relation: r.relation, pact: r.pact, fleet: e.fleet, yards: e.yards,
    warships: e.warships, war: r.war, credits: e.credits, embargo: e.embargo, partners: [] };
  const others = e.rivals.filter((x) => x.id !== r.id).map((x) => {
    const pact = r.partners.includes(x.id);
    return { ...x, met: pact || x.met, relation: MARKET.rivalRelation, pact };
  });
  // a pact shares charts: it knows where your colonies are
  const known = r.pact ? [...new Set([...r.known, ...systemsOf(e.colonies.filter(landed))])] : r.known;
  return { ...newFaction(), galaxy: e.galaxy, known, colonies: r.colonies, ships: r.ships, routes: r.routes, rivals: [you, ...others], month: e.month, news: [],
    fleet: r.fleet, yards: r.yards, hulls: r.hulls, nextId: r.nextId, warships: r.warships, navy: r.navy, avoid: r.avoid, research: newResearch(),
    credits: r.credits, embargo: r.embargo };
}
const backToRival = (r: Rival, x: Empire): Rival => ({ ...r, known: x.known, colonies: x.colonies, ships: x.ships, fleet: x.fleet, yards: x.yards, hulls: x.hulls, nextId: x.nextId, warships: x.warships, navy: x.navy, routes: x.routes, credits: x.credits });
/** Credits a month from colonies: spare power sold, plus Market Cities. */
export const powerSales = (colonies: Colony[]) => colonies.reduce((t, c) => t + (landed(c) ? economy(c.state).power.sold + economy(c.state).credits : 0), 0);
/** A rival's transports (they stay out of its fleets and war plans): at war, empty ones over a colony of its load an
 *  army there (the garrison above half its cap first, then drafted pops, and the colony's specialists) and loaded ones fly
 *  to high orbit over `target`, the colony of yours its fleet besieges; empty ones elsewhere go home. */
function rivalTransports(e: Empire, r: Rival, target: number | undefined, month: number): Rival {
  const mine = r.warships.filter((w) => isTransport(w) && !jumping(w));
  if (!mine.length) return r;
  const x = asEmpire(e, r), hold = holdOf(x);
  let ws = r.warships, colonies = r.colonies;
  const homeOf = (p: number) => colonies.find((c) => c.planet === p && c.state.phase === "colony");
  for (const w of mine) {
    const home = homeOf(overPlanet(w));
    if (!aboard(w) && home && target !== undefined) {
      const s = home.state, keep = garrisonCap(s) / 2;
      const garrison = Math.min(hold, Math.max(0, Math.floor((s.units ?? 0) - keep)));
      const drafted = Math.max(0, Math.min(hold - garrison, Math.floor(draftable(s) / POP.infantry)));
      const troops = { ...(s.troops ?? {}) };
      const seats = Math.max(0, hold - garrison - drafted), took: Troops = {};
      let room = seats;
      for (const [k, v] of Object.entries(troops) as [TroopId, number][]) { const n = Math.min(v ?? 0, Math.floor(room / SEATS[k])); if (n > 0) { took[k] = n; troops[k] = (v ?? 0) - n; room -= n * SEATS[k]; } }
      if (garrison + drafted < hold / 2) continue; // not enough to be worth the trip yet
      const state = draft({ ...s, units: r2((s.units ?? 0) - garrison), troops }, drafted * POP.infantry);
      colonies = colonies.map((c) => (c === home ? { ...c, state } : c));
      ws = ws.map((y) => (y.id === w.id ? { ...y, load: { units: garrison + drafted, troops: took } } : y));
    }
  }
  const now = (id: number) => ws.find((y) => y.id === id)!;
  const loaded = mine.filter((w) => aboard(now(w.id)) > 0 && target !== undefined && overPlanet(w) !== target);
  for (const s of new Set(loaded.map((w) => w.at))) ws = jumpShips(e.galaxy, ws, new Set(loaded.filter((w) => w.at === s).map((w) => w.id)), sysOf(target!), month, target, 1);
  const base = colonies.find((c) => c.state.phase === "colony");
  const strays = mine.filter((w) => !aboard(now(w.id)) && !homeOf(overPlanet(w)) && base);
  for (const s of new Set(strays.map((w) => w.at))) ws = jumpShips(e.galaxy, ws, new Set(strays.filter((w) => w.at === s).map((w) => w.id)), sysOf(base!.planet), month, base!.planet, 1);
  return { ...r, warships: ws, colonies };
}
/** One rival's month. A ring habitat it finished joins the galaxy, so the galaxy comes back with it. */
/** Its colonies, the ones with a free slipway first, then by the shortest shipyard queue: a job it orders waits its turn
 *  like yours, but it would rather start one now. */
const byFreeYard = (x: Empire) => [...x.colonies].sort((a, b) => {
  const p = shipyardsAt(x, a.planet), q = shipyardsAt(x, b.planet);
  return Number(q.free > 0) - Number(p.free > 0) || p.queued - q.queued;
});
export function rivalTurn(e: Empire, r: Rival, i: number, month: number, news: LogEntry[]): { rival: Rival; galaxy: Galaxy } {
  // its ships fly and its yards build by the same rules as yours (its own news stays private)
  const theirNews: LogEntry[] = [];
  const settled = new Set(r.colonies.map((c) => c.planet));
  const built = shipyards(arrivals(dispatch(withNearby(asEmpire(e, r))), theirNews), theirNews, false, r.id);
  if (built.galaxy !== e.galaxy) e = { ...e, galaxy: built.galaxy };
  r = backToRival(r, withNearby(built));
  for (const c of r.colonies) if (!settled.has(c.planet) && e.known.includes(sysOf(c.planet))) news.push({ tick: month, text: `The ${rivalName(r)} settled ${planetOf(e.galaxy, c.planet)!.name}`, kind: "bad" });
  // every month: play each planet, then let it grow
  // while it has no spare ship, the first colony saves up the ship's minerals instead of spending them
  const saving = shipsLeft(asEmpire(e, r)) <= 0 && !r.yards.length;
  // ships are built in orbit: the first colony lifts what the next ship (and a survey craft) needs, keeping those goods back on the ground
  const want: Partial<Stock> = {};
  const arming = rivalArming(r);
  const gating = r.colonies.some((c) => laneNeighbours(e.galaxy, sysOf(c.planet)).some((n) => !gated(e.galaxy, sysOf(c.planet), n)));
  for (const k of LIFTABLE) want[k] = (saving ? COLONY_SHIP.cost[k] ?? 0 : 0) + (SURVEY_SHIP.cost[k] ?? 0) + (gating ? GATE.cost[k] ?? 0 : 0) + (arming ? (WARSHIP.cost[k] ?? 0) + 6 * (WARSHIP.upkeep[k] ?? 0) * WAR_FLEET : 0)
    + (r.war ? SHIP_CLASSES.transport.cost[k] ?? 0 : 0);
  // like a player, it weighs what to build on a few colonies a month (the neediest first, then by turns)
  const focus = aiFocus(r.colonies.map((c) => c.state), month);
  const plan = (s: GameState, first: boolean, k: number) => {
    const armed = !!r.war || arming;
    if (!first || s.phase !== "colony") return aiFood(aiExport(aiMonth(s, armed, focus.has(k))));
    // ships come from a shipyard in orbit: the first colony puts one up before anything else
    s = aiShipyard(s);
    s = aiFood(aiExport(s)); // launches lift what its ships and builds wait for by themselves
    // colony ships need a grown city: grow one as soon as it can pay for it (until then it saves for that first)
    const grown = s.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel)
      || s.queue.some((o) => o.action.kind === "upgrade" && s.blocks[o.action.block].district === "city");
    // (the Landing Site first: unpacking it is the cheap way to a level 2 city)
    const site = s.blocks.findIndex((x) => isLandingSite(x) && !x.holder);
    const city = grown ? -1 : site >= 0 ? (check(s, { kind: "upgrade", block: site }) ? -1 : site)
      : s.blocks.findIndex((x, b) => x.district === "city" && !x.holder && !check(s, { kind: "upgrade", block: b }));
    if (city >= 0) s = order(s, { kind: "upgrade", block: city });
    // grow the economy before saving: a colony living on its base yield would save forever and never build
    const net = economy(s).net.minerals;
    const keep = (net < AI_SAVE_FROM ? 0 : Math.max(0, (want.minerals ?? 0) - s.orbitStock.minerals))
      + (grown || city >= 0 || net < 3 ? 0 : s.blocks.some(isLandingSite) ? LANDER.unpackCost : CITY.upgradeCost[COLONY_SHIP.minCityLevel]);
    const held = Math.min(keep, s.stock.minerals);
    return addStock(aiMonth(addStock(s, "minerals", -held), armed, focus.has(k)), "minerals", held);
  };
  let colonies = r.colonies.map((c, k) => ({ ...c, state: plan(c.state, k === 0, k) }));
  r = { ...r, credits: r2(r.credits + powerSales(colonies)) };
  colonies = colonies.map((c) => ({ ...c, state: tick(c.state) }));
  if (r.pact) colonies = colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
  r = { ...r, colonies };
  // at war, holding one of your colonies' orbits: transports first (any free shipyard), loaded at home and sent over
  // it, then more warships (Tijmen 2026-12-18: troop ships are real ships)
  const building = (k: string) => r.yards.some((y) => (y.kind ?? "colony") === k && (k !== "warship" || y.cls !== "transport"));
  let invading = false;
  if (r.war) {
    const x = asEmpire(e, r);
    // not straight after a failed landing. Armies gather in high orbit over the target until they are strong enough to
    // go down (invasions.ts); reinforcing a foothold is always worth it
    const ready = (r.invadeAfter ?? 0) <= month && !besieging(r, month);
    const target = ready ? e.colonies.find((c) => (c.state.blockaded || breaching(e, c.planet, r.id)) && r.warships.some((w) => armed(w) && w.to === undefined && w.at === sysOf(c.planet))) : undefined;
    const fleet = r.warships.filter(isTransport).length + r.yards.filter((y) => y.kind === "warship" && y.cls === "transport").length;
    if (target && fleet < GROUND.aiGather && !r.yards.some((y) => y.cls === "transport")) {
      const yard = byFreeYard(x).find((c) => !checkBuildWarship(x, c.planet, "transport"));
      if (yard) r = backToRival(r, buildWarship(x, yard.planet, "transport"));
    }
    r = rivalTransports(e, r, target?.planet, month);
    // a blockade it can't yet follow up: keep a shipyard free for the transports rather than queue more warships
    invading = !!target && fleet < GROUND.aiGather && r.warships.filter(armed).length >= WAR.aiReady;
  }
  // arming: a free shipyard with the goods builds a warship (same rules as yours), one at a time
  if (arming && !invading && !building("warship")) {
    // every third ship is a cruiser where a Drydock can build one; every sixth a battleship where a Fleet Yard can
    const x = asEmpire(e, r), k = r.warships.filter(armed).length % 6;
    const want: ShipClass[] = k === 5 ? ["battleship", "cruiser", "frigate"] : k === 2 ? ["cruiser", "frigate"] : ["frigate"];
    const pick = want.flatMap((cls) => byFreeYard(x).filter((c) => !checkBuildWarship(x, c.planet, cls)).map((c) => ({ c, cls })))[0];
    if (pick) r = backToRival(r, buildWarship(x, pick.c.planet, pick.cls));
  }
  // every half year: look over its trade routes (open a profitable one, drop the ones that no longer pay)
  if ((month + i * 3) % MARKET.aiEvery === 0) r = backToRival(r, aiTrade(asEmpire(e, r)));
  if ((month + i * 5) % DIPLOMACY.thinkEvery !== 0) return { rival: r, galaxy: e.galaxy };
  // every so often: build a ship, settle a free world, or survey further out
  let x = asEmpire(e, r);
  const yard = byFreeYard(x).find((c) => !checkBuildShip(x, c.planet));
  if (yard && shipsLeft(x) <= 0 && !building("colony") && !invading) x = buildShip(x, yard.planet);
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
  // a grown empire also builds ring habitats (one per four colonies), at a shipyard that has the goods on hand
  const rings = x.colonies.filter((c) => planetOf(x.galaxy, c.planet)?.kind === "ring").length + x.yards.filter((y) => y.kind === "ring").length;
  if (x.colonies.length >= 4 && rings < Math.floor(x.colonies.length / 4)) {
    const at = byFreeYard(x).find((c) => !checkBuildRing(x, c.planet) && !lacks(available(x, c.planet), RING.cost));
    if (at) x = buildRing(x, at.planet);
  }
  // jump gates (one at a time, one-way): toward the next system to survey first, then the way back along a lane it
  // came in by, else any lane out of its systems with none yet
  const next = surveyable(x)[0];
  if (!x.yards.some((y) => y.kind === "gate")) {
    const ways = byFreeYard(x).flatMap((c) => gateTargets(x, c.planet).filter((n) => !checkBuildGate(x, c.planet, n)).map((n) => ({ c, n })));
    const gate = ways.find((w) => w.n === next) ?? ways.find((w) => gated(x.galaxy, w.n, sysOf(w.c.planet))) ?? ways[0];
    if (gate) x = buildGate(x, gate.c.planet, gate.n);
  }
  const from = [...x.colonies].sort((a, b) => b.state.orbitStock.alloys - a.state.orbitStock.alloys)[0];
  if (next !== undefined && from && !checkSurvey(x, from.planet, next)) x = survey(x, from.planet, next);
  return { rival: backToRival(r, x), galaxy: e.galaxy };
}

/** First contact, border friction, pact warmth, and the pact bonus for your colonies. */
export function diplomacy(e: Empire, news: LogEntry[]): Empire {
  const mine = systemsOf(e.colonies);
  const near = (a: number, b: number) => a === b || laneNeighbours(e.galaxy, a).includes(b);
  let colonies = e.colonies;
  const rivals = e.rivals.map((r0) => {
    const r = { ...r0 };
    const theirs = systemsOf(r.colonies);
    let { met, relation, pact } = r;
    let metAt = r.metAt;
    if (!met && ([...theirs].some((s) => e.known.includes(s)) || [...mine].some((s) => r.known.includes(s)))) {
      met = true;
      metAt = e.month;
      news.push({ tick: e.month, text: `First contact: the ${rivalName(r)}`, kind: "info" });
    }
    if (!met) return r;
    let pairs = 0;
    for (const a of mine) for (const b of theirs) if (near(a, b)) pairs++;
    // borders chafe, pacts warm, and with neither a sour relation slowly mends
    const mend = !pairs && !pact && !r.war && relation < 0 ? Math.min(DIPLOMACY.cooling, -relation) : 0;
    relation = clampRel(relation - pairs * DIPLOMACY.friction + (pact ? DIPLOMACY.pactWarmth : 0) + mend);
    if (pact && relation < DIPLOMACY.pactMin) {
      pact = false;
      news.push({ tick: e.month, text: `The ${rivalName(r)} tore up the trade pact`, kind: "bad" });
    }
    if (pact) colonies = colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
    if (relation < WAR.aiArmBelow && r.relation >= WAR.aiArmBelow && !r.war) news.push({ tick: e.month, text: `The ${rivalName(r)} are building up their navy`, kind: "bad" });
    if (relation < DIPLOMACY.hostile && r.relation >= DIPLOMACY.hostile) news.push({ tick: e.month, text: `The ${rivalName(r)} now count you as an enemy`, kind: "bad" });
    return { ...r, met, metAt, relation, pact };
  });
  // rivals that have met each other trade under a pact of their own
  const holds = (r: Rival) => systemsOf(r.colonies);
  for (const a of rivals) for (const b of rivals) {
    if (a.id >= b.id || a.partners.includes(b.id)) continue;
    if (![...holds(b)].some((s) => a.known.includes(s)) && ![...holds(a)].some((s) => b.known.includes(s))) continue;
    a.partners = [...a.partners, b.id];
    b.partners = [...b.partners, a.id];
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
