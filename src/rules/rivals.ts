// Rival empires: each takes its turn through the player's rules (asEmpire), plus diplomacy and pacts.
import { aiExport, aiFocus, aiFood, aiMonth, aiRefinery, aiShipyard, aiTrade } from "./ai.ts";
import { CITY, COLONY_SHIP, DIPLOMACY, GATE, LANDER, MARKET, RING, SHIP_CLASSES, SURVEY_SHIP, WAR, WARSHIP } from "./data.ts";
import { check, economy, hasBuilding, isLandingSite, LIFTABLE, order, planOf, setPlan, tick } from "./engine.ts";
import { addStock, landed, newFaction, othersOn, pairKey, r2, rivalName, sideName, systemsOf } from "./factions.ts";
import type { Colony, Empire, Rival } from "./factions.ts";
import { gated, gateRoad, laneNeighbours, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { available, dispatch, refitHulls, withNearby } from "./logistics.ts";
import { knowsJump } from "./jump.ts";
import { offensive, roadOpen, roadTo, transportsShort } from "./offensives.ts";
import { newResearch } from "./research.ts";
import { arrivals, buildGate, buildRing, buildShip, checkBuildGate, gateTargets, lacks, buildWarship, checkBuildRing, checkBuildShip, checkBuildWarship, checkSurvey, shipyards, shipyardsAt, survey, surveyable } from "./ships.ts";
import { checkSend, followFlight, launchSite, sendShip, spareShips, startScouting } from "./settlers.ts";
import { asFoe, backFrom, facing, isPerson, mainFoe, setTie, tieOf } from "./ties.ts";
import { PLAYER } from "./trade.ts";
import type { GameState, LogEntry, Stock } from "./types.ts";
import type { ShipClass } from "./data.ts";
import { armed, clampRel, isColonyShip, overPlanet, rivalArming } from "./war.ts";

const WAR_FLEET = 3;
/** Rivals only hold minerals back for ships once they make at least this many a month. */
const AI_SAVE_FROM = 6;
/** The rival as an Empire, with you and the other rivals as its rivals, so it uses the same ship and survey rules. */
export function asEmpire(e: Empire, r: Rival): Empire {
  // how it sees you (pact, relation, your treasury and embargo, war) and the other rivals (pact if partners); what it
  // doesn't see of yours (freighters, fleets, armies, miners) stays empty
  const you: Rival = { ...newFaction(), id: PLAYER, known: e.known, colonies: e.colonies, met: true, relation: r.relation, pact: r.pact, fleet: e.fleet, yards: e.yards,
    warships: e.warships, war: r.war, credits: e.credits, embargo: e.embargo, partners: [] };
  const others = e.rivals.filter((x) => x.id !== r.id).map((x) => {
    const { met, relation, pact, war } = facing(e, x, r.id);
    return { ...x, met: met || x.met, relation, pact, war };
  });
  // a pact shares charts: it knows where your colonies are
  const known = r.pact ? [...new Set([...r.known, ...systemsOf(e.colonies.filter(landed))])] : r.known;
  return { ...newFaction(), galaxy: e.galaxy, known, colonies: r.colonies, routes: r.routes, rivals: [you, ...others], month: e.month, news: [],
    fleet: r.fleet, yards: r.yards, hulls: r.hulls, nextId: r.nextId, warships: r.warships, navy: r.navy, avoid: r.avoid, research: newResearch(),
    credits: r.credits, embargo: r.embargo };
}
const backToRival = (r: Rival, x: Empire): Rival => ({ ...r, known: x.known, colonies: x.colonies, fleet: x.fleet, yards: x.yards, hulls: x.hulls, nextId: x.nextId, warships: x.warships, navy: x.navy, routes: x.routes, credits: x.credits });
/** Credits a month from colonies: spare power sold, plus Market Cities. */
export const powerSales = (colonies: Colony[]) => colonies.reduce((t, c) => t + (landed(c) ? economy(c.state).power.sold + economy(c.state).credits : 0), 0);
/** While a rival is sour enough to arm and no gates lead to `foe` yet (you in a solo game; `sour` is the rival as it
 *  stands with them, ties.ts): the lane its road takes next, the colony (index) that should have a shipyard for the
 *  gate, and the system to settle once that gate stands. */
function roadStep(e: Empire, r: Rival, sour: Rival, foe: Empire): { at: number; next: number; yard?: number; settle?: number } | null {
  if (r.person || (!sour.war && sour.relation >= WAR.aiArmBelow)) return null;
  const mine = systemsOf(foe.colonies.filter(landed)), theirs = systemsOf(r.colonies.filter(landed)), x = asEmpire(e, r);
  if (roadOpen(e.galaxy, theirs, mine)) return null;
  // charted systems with no world it could settle are no use as a stop on the way
  const dead = new Set(r.known.filter((s) => !theirs.has(s) && !r.colonies.some((c) => sysOf(c.planet) === s) && !r.fleet.some((f) => sysOf(f.to) === s) && !r.warships.some((w) => isColonyShip(w) && w.to === s)
    && e.galaxy.systems[s].planets.every((_, k) => !!checkSend(x, s * 100 + k, launchSite(x, s * 100 + k)))));
  const step = roadTo(e.galaxy, theirs, mine, dead);
  if (!step) return null;
  if (gated(e.galaxy, step.at, step.next)) return { ...step, settle: step.next };
  const at = r.colonies.map((c, k) => ({ c, k })).filter(({ c }) => landed(c) && sysOf(c.planet) === step.at);
  return { ...step, yard: (at.find(({ c }) => shipyardsAt(x, c.planet).total > 0) ?? at[0]).k };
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
  const built = shipyards(startScouting(arrivals(dispatch(withNearby(refitHulls(asEmpire(e, r), theirNews))), theirNews), theirNews), theirNews, false, r.id);
  if (built.galaxy !== e.galaxy) e = { ...e, galaxy: built.galaxy };
  r = backToRival(r, withNearby(built));
  for (const c of r.colonies) if (!settled.has(c.planet) && e.known.includes(sysOf(c.planet))) news.push({ tick: month, topic: "factions", at: { planet: c.planet }, text: `The ${rivalName(r)} settled ${planetOf(e.galaxy, c.planet)!.name}`, kind: "bad" });
  // every month: play each planet, then let it grow
  // while it has no spare ship, the first colony saves up the ship's minerals instead of spending them
  const saving = !spareShips(r).length && !r.yards.length;
  // ships are built in orbit: the first colony lifts what the next ship (and a survey craft) needs, keeping those goods back on the ground
  const want: Partial<Stock> = {};
  // whoever it is at odds with, in your place (ties.ts): `sour` is the rival as it stands with them
  const foe = mainFoe(e, r), them = asFoe(e, r, foe), sour = facing(e, r, foe);
  const arming = rivalArming(sour);
  const gating = r.colonies.some((c) => laneNeighbours(e.galaxy, sysOf(c.planet)).some((n) => !gated(e.galaxy, sysOf(c.planet), n)));
  for (const k of LIFTABLE) want[k] = (saving ? COLONY_SHIP.cost[k] ?? 0 : 0) + (SURVEY_SHIP.cost[k] ?? 0) + (gating ? GATE.cost[k] ?? 0 : 0) + (arming ? (WARSHIP.cost[k] ?? 0) + 6 * (WARSHIP.upkeep[k] ?? 0) * WAR_FLEET : 0)
    + (sour.war ? SHIP_CLASSES.transport.cost[k] ?? 0 : 0);
  // like a player, it weighs what to build on a few colonies a month (the neediest first, then by turns)
  const focus = aiFocus(r.colonies.map((c) => c.state), month);
  // at odds with you: the next stretch of its road to you (offensives.ts), from a shipyard where it ends now
  const road = roadStep(e, r, sour, them);
  // it fortifies once at war, or while arming with an industry to pay for it (else defences ate a young colony's growth)
  const fortify = !!sour.war || (arming && r.colonies.reduce((t, c) => t + (landed(c) ? economy(c.state).net.alloys : 0), 0) >= WAR.aiArmAlloys);
  const plan = (s: GameState, first: boolean, k: number) => {
    if (s.phase === "colony" && !first && (k === road?.yard || r.colonies[k].planet === r.invasion?.base)) {
      // a forward base asks its other systems' depots for the alloys it doesn't make: gates, ships and their upkeep
      if (k === road?.yard) s = aiShipyard(s);
      if (planOf(s, "alloys") === "feed" && economy(s).net.alloys <= 0) s = setPlan(s, "alloys", "drain");
    }
    if (!first || s.phase !== "colony") return aiFood(aiExport(aiMonth(s, fortify, focus.has(k))));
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
    return addStock(aiMonth(addStock(s, "minerals", -held), fortify, focus.has(k)), "minerals", held);
  };
  let colonies = r.colonies.map((c, k) => ({ ...c, state: plan(c.state, k === 0, k) }));
  // one Fuel Refinery once it arms with the Jump Drive known: an army that jumps needs no road (offensives.ts)
  const makesFuel = (s: GameState) => s.blocks.some((b) => b.owned && !b.holder && hasBuilding(b, "fuel_refinery")) || s.queue.some((o) => o.action.kind === "building" && o.action.id === "fuel_refinery");
  if ((sour.war || arming) && knowsJump(r) && !colonies.some((c) => makesFuel(c.state))) {
    const k = colonies.findIndex((c) => makesFuel(aiRefinery(c.state)));
    if (k >= 0) colonies = colonies.map((c, j) => (j === k ? { ...c, state: aiRefinery(c.state) } : c));
  }
  r = { ...r, credits: r2(r.credits + powerSales(colonies)) };
  colonies = colonies.map((c) => ({ ...c, state: tick(c.state) }));
  if (r.pact) colonies = colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
  r = followFlight({ ...r, colonies }); // a colony ship that landed is used up
  // at war: its offensive (offensives.ts) gathers warships and troop ships, jumps in and lands. Troop ships are built at
  // any free shipyard, once it has the warships to escort them (Tijmen 2026-12-18: troop ships are real ships)
  const building = (k: string) => r.yards.some((y) => (y.kind ?? "colony") === k && (k !== "warship" || y.cls !== "transport"));
  if (!r.person) r = backFrom(r, offensive(them, facing(e, r, foe), month, foe === PLAYER ? news : []), foe);
  const invading = r.warships.filter(armed).length >= WAR.aiReady && transportsShort(them, r) > 0;
  if (invading && !r.yards.some((y) => y.cls === "transport")) {
    const x = asEmpire(e, r), yard = byFreeYard(x).find((c) => !checkBuildWarship(x, c.planet, "transport"));
    if (yard) r = backToRival(r, buildWarship(x, yard.planet, "transport"));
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
  // the road to you comes before more colonies: its gate, then a colony ship to settle where it leads
  const unopened = road?.yard !== undefined && !x.yards.some((y) => y.kind === "gate");
  if (unopened) { const at = r.colonies[road!.yard!].planet; if (!checkBuildGate(x, at, road!.next)) x = buildGate(x, at, road!.next); }
  const yard = byFreeYard(x).find((c) => !checkBuildShip(x, c.planet));
  if (yard && !spareShips(x).length && !building("colony") && !invading) x = buildShip(x, yard.planet);
  if (spareShips(x).length) {
    const yours = systemsOf(them.colonies), ships = spareShips(x).map((w) => w.at);
    const targets = x.known.flatMap((s) => x.galaxy.systems[s].planets.map((p, k) => ({ p, id: s * 100 + k, s })))
      .filter(({ id, s }) => !x.avoid.includes(s) && !checkSend(x, id) && ships.some((a) => gateRoad(x.galaxy, a, s).length)) // not into your warships, nor years away
      .sort((a, b) => Number(b.s === road?.settle) - Number(a.s === road?.settle) // where its road to you goes on
        || Number(othersOn(x, a.id).length > 0) - Number(othersOn(x, b.id).length > 0) // free worlds first, then shared ones
        || Number(yours.has(a.s)) - Number(yours.has(b.s)) || Number(b.p.zone === "temperate") - Number(a.p.zone === "temperate"));
    if (targets.length) {
      const to = targets[0].id;
      x = sendShip(x, to); // it flies like yours, and lands (aiLand) the month after it is there
      const w = x.warships.find((y) => isColonyShip(y) && y.dest === to);
      if (r.war && w && (e.known.includes(w.at) || e.known.includes(sysOf(to)))) news.push({ tick: month, kind: "info", topic: "factions", at: e.known.includes(sysOf(to)) ? { planet: to } : { planet: overPlanet(w) },
        text: `A colony ship of the ${rivalName(r)} is leaving ${e.known.includes(w.at) ? planetOf(x.galaxy, overPlanet(w))!.name : "a world beyond your charts"} for ${e.known.includes(sysOf(to)) ? planetOf(x.galaxy, to)!.name : "a world beyond your charts"}: there in ${w.arrive! - month} months` });
    }
  }
  // a grown empire also builds ring habitats (one per four colonies), at a shipyard that has the goods on hand
  const rings = x.colonies.filter((c) => planetOf(x.galaxy, c.planet)?.kind === "ring").length + x.yards.filter((y) => y.kind === "ring").length;
  if (x.colonies.length >= 4 && rings < Math.floor(x.colonies.length / 4)) {
    const at = byFreeYard(x).find((c) => !checkBuildRing(x, c.planet) && !lacks(available(x, c.planet), RING.cost));
    if (at) x = buildRing(x, at.planet);
  }
  // jump gates (one at a time, one-way): after the one on its road to you: toward the next system to survey, then the way back along a lane it
  // came in by, else any lane out of its systems with none yet
  const open = surveyable(x), next = road && open.includes(road.next) ? road.next : open[0];
  if (!x.yards.some((y) => y.kind === "gate")) {
    const ways = byFreeYard(x).flatMap((c) => gateTargets(x, c.planet).filter((n) => !checkBuildGate(x, c.planet, n)).map((n) => ({ c, n })));
    const gate = ways.find((w) => w.n === next) ?? ways.find((w) => gated(x.galaxy, w.n, sysOf(w.c.planet))) ?? ways[0];
    if (gate) x = buildGate(x, gate.c.planet, gate.n);
  }
  const from = [...x.colonies].sort((a, b) => b.state.orbitStock.alloys - a.state.orbitStock.alloys)[0];
  if (next !== undefined && from && gateRoad(x.galaxy, sysOf(from.planet), next).length && !checkSurvey(x, from.planet, next)) x = survey(x, from.planet, next);
  return { rival: backToRival(r, x), galaxy: e.galaxy };
}

const pactResearch = (colonies: Colony[]) => colonies.map((c) => (landed(c) ? { ...c, state: addStock(c.state, "research", DIPLOMACY.pactResearch) } : c));
/** A month of how an AI side feels about another, whose colonies are in systems `a` and `b`: borders chafe, pacts warm,
 *  and with neither a sour relation slowly mends. */
function drift(g: Galaxy, t: { relation: number; pact: boolean; war: unknown }, a: Set<number>, b: Set<number>): number {
  let pairs = 0;
  for (const x of a) for (const y of b) if (x === y || laneNeighbours(g, x).includes(y)) pairs++;
  const mend = !pairs && !t.pact && !t.war && t.relation < 0 ? Math.min(DIPLOMACY.cooling, -t.relation) : 0;
  return clampRel(t.relation - pairs * DIPLOMACY.friction + (t.pact ? DIPLOMACY.pactWarmth : 0) + mend);
}
/** The same between the rivals where a person plays one of them: contact, how the AI side feels, and their pact. */
function otherTies(e: Empire): Empire {
  let next = e;
  for (const [i, a] of e.rivals.entries()) for (const b of e.rivals.slice(i + 1)) {
    const t = tieOf(next, a.id, b.id), people = Number(!!a.person) + Number(!!b.person);
    if (!people && !e.ties?.[pairKey(a.id, b.id)]) continue;
    const at = systemsOf(a.colonies), bt = systemsOf(b.colonies);
    if (!t.met) {
      if ([...bt].some((s) => a.known.includes(s)) || [...at].some((s) => b.known.includes(s))) next = setTie(next, a.id, b.id, { ...t, met: true, metAt: e.month, relation: 0 });
      continue;
    }
    const relation = people === 2 ? t.relation : drift(e.galaxy, t, at, bt), pact = t.pact && (people === 2 || relation >= DIPLOMACY.pactMin);
    if (relation !== t.relation || pact !== t.pact) next = setTie(next, a.id, b.id, { ...t, relation, pact });
    if (pact) next = { ...next, rivals: next.rivals.map((r) => (r.id === a.id || r.id === b.id ? { ...r, colonies: pactResearch(r.colonies) } : r)) };
  }
  return next;
}

/** First contact, border friction, pact warmth, and the pact bonus for your colonies. */
export function diplomacy(e: Empire, news: LogEntry[]): Empire {
  const mine = systemsOf(e.colonies);
  let colonies = e.colonies;
  const rivals = e.rivals.map((r0) => {
    const r = { ...r0 };
    const theirs = systemsOf(r.colonies);
    if (r.person && r.met) { // a person's feelings are their own: only the pact counts
      if (r.pact) colonies = pactResearch(colonies);
      return r;
    }
    let { met, relation, pact } = r;
    let metAt = r.metAt;
    if (!met && ([...theirs].some((s) => e.known.includes(s)) || [...mine].some((s) => r.known.includes(s)))) {
      met = true;
      metAt = e.month;
      news.push({ tick: e.month, at: { side: r.id }, text: `First contact: the ${rivalName(r)}`, kind: "info" });
    }
    if (!met) return r;
    relation = drift(e.galaxy, r, mine, theirs);
    if (pact && relation < DIPLOMACY.pactMin) {
      pact = false;
      news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} tore up the trade pact`, kind: "bad" });
    }
    if (pact) colonies = pactResearch(colonies);
    if (relation < WAR.aiArmBelow && r.relation >= WAR.aiArmBelow && !r.war) news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} are building up their navy`, kind: "bad" });
    if (relation < DIPLOMACY.hostile && r.relation >= DIPLOMACY.hostile) news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} now count you as an enemy`, kind: "bad" });
    return { ...r, met, metAt, relation, pact };
  });
  // rivals that have met each other trade under a pact of their own
  const holds = (r: Rival) => systemsOf(r.colonies);
  for (const a of rivals) for (const b of rivals) {
    if (a.id >= b.id || a.person || b.person || a.partners.includes(b.id) || e.ties?.[pairKey(a.id, b.id)]) continue;
    if (![...holds(b)].some((s) => a.known.includes(s)) && ![...holds(a)].some((s) => b.known.includes(s))) continue;
    a.partners = [...a.partners, b.id];
    b.partners = [...b.partners, a.id];
    if (a.met && b.met) news.push({ tick: e.month, at: { side: a.id }, text: `The ${rivalName(a)} and the ${rivalName(b)} signed a trade pact`, kind: "info" });
  }
  return otherTies({ ...e, rivals, colonies });
}

export const mood = (r: Rival) => (r.relation < DIPLOMACY.hostile ? "hostile" : r.relation < 0 ? "wary" : r.relation < 40 ? "neutral" : "friendly");

/** Side `by` (you by default) and a pact with `id`. */
export function checkPact(e: Empire, id: string, by = PLAYER): string | null {
  const t = tieOf(e, by, id);
  if (!t.met) return "You haven't met them";
  if (t.pact) return "Already trading";
  if (isPerson(e, id)) return t.war ? "You are at war with them" : t.offer === by ? "You offered: it is up to them" : null;
  if (t.relation < DIPLOMACY.pactMin) return "They won't talk trade with you";
  return null;
}
/** Sign or end a pact. A rival signs at once; between people it takes both: the first one offers, the second signs. */
export function setPact(e: Empire, id: string, on: boolean, by = PLAYER): Empire {
  if (on) { const why = checkPact(e, id, by); if (why) throw new Error(why); }
  const t = tieOf(e, by, id), offers = on && isPerson(e, id) && t.offer !== id;
  const next = setTie(e, by, id, offers ? { ...t, offer: by } : { ...t, offer: undefined, pact: on, relation: on ? t.relation : clampRel(t.relation - 15) });
  if (by !== PLAYER && id !== PLAYER) return next;
  const mine = by === PLAYER, them = sideName(mine ? id : by), They = them.replace(/^the/, "The");
  const text = offers ? (mine ? `You offered ${them} a trade pact` : `${They} offer you a trade pact`)
    : on ? `Trade pact signed with ${them}` : mine ? `You ended the trade pact with ${them}` : `${They} ended the trade pact with you`;
  return { ...next, news: [...(e.news ?? []), { tick: e.month, at: { side: mine ? id : by }, text, kind: (on ? "good" : "bad") as LogEntry["kind"] }].slice(-30) };
}
