// War: warships, battles, blockades, interception and depot raids. Pure, like the rest of the rules.
//
// - Warships are built at a colony's shipyard (orbital goods, like every ship) and sit in stacks at a system.
//   They fly along FTL lanes (WARSHIP.perHop months a hop) and ignore blockades.
// - Battle: every month, in every system where two sides at war both have warships, each ship deals WARSHIP.attack
//   to the weakest enemy ship there (WAR.defence more where its side has a colony). Simultaneous and deterministic.
// - A fleet that is alone in a system holds its orbit against the enemy side:
//   * the enemy's colonies there are blockaded: the surface economy runs, but launches stop, freighters can't reach
//     the depot, its shipyard waits, and raiders take WAR.raid of every good in the depot each month;
//   * the enemy's civilian ships (freight, colony, survey) that are in that system are destroyed, freighter hull and
//     cargo included, and its new flights route around it (galaxy.ts laneOpen with `avoid`).
// - Supply: a warship pays WARSHIP.upkeep a month from a depot of its side in its system or one lane away
//   (it repairs at home). A fleet blockading an enemy colony lives off the raid. Anything else loses hull to attrition.
// - Wars are between you and one rival (rivals don't fight each other yet). Rivals arm when relations sour, declare
//   when hostile and armed, defend their systems and strike your nearest one, and sue for peace when beaten.
import { DIPLOMACY, RIVALS, WAR, WARSHIP } from "./data.ts";
import { LIFTABLE } from "./engine.ts";
import { laneNeighbours, pathBetween, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Colony, Empire, Flight, Rival } from "./empire.ts";
import type { Hull } from "./logistics.ts";
import type { LogEntry, Resource } from "./types.ts";

export interface Warship {
  id: number;
  /** The system it is at (or left from, while flying). */
  at: number;
  hp: number;
  /** While flying: the target system, when it left and arrives, and the systems on the way. */
  to?: number;
  depart?: number;
  arrive?: number;
  path?: number[];
}
/** What war needs from a side: you (an Empire) and every Rival have these. */
export interface Side { colonies: Colony[]; fleet: Flight[]; hulls?: Hull[]; warships?: Warship[]; avoid?: number[] }

export const newWarship = (id: number, at: number): Warship => ({ id, at, hp: WARSHIP.hp });
export const flying = (w: Warship) => w.to !== undefined;
/** Warships parked at a system (not flying). */
export const stationed = (ws: readonly Warship[], s: number) => ws.filter((w) => !flying(w) && w.at === s);
const parkedSystems = (ws: readonly Warship[]) => new Set(ws.filter((w) => !flying(w)).map((w) => w.at));
const landedIn = (cols: readonly Colony[]) => cols.filter((c) => c.state.phase === "colony");
const colonySystems = (cols: readonly Colony[]) => new Set(landedIn(cols).map((c) => sysOf(c.planet)));
export const atWar = (r: Rival) => !!r.war;
const nameOf = (g: Galaxy, s: number) => g.systems[s]?.name ?? "?";

// ------------------------------------------------------------------ moving fleets
/** Months for a fleet to fly between two systems (0 in place). */
export const fleetTime = (g: Galaxy, a: number, b: number) => (a === b ? 0 : Math.max(1, WARSHIP.perHop * (pathBetween(g, a, b).length - 1)));

export function checkMove(e: Empire, from: number, to: number): string | null {
  if (from === to) return "Already there";
  if (!stationed(e.warships ?? [], from).length) return "No warships parked there";
  if (!e.known.includes(to)) return "Survey that system first";
  if (!pathBetween(e.galaxy, from, to).length) return "No lane leads there";
  return null;
}
/** Send every warship parked at `from` to `to` (they fly as one stack). */
export function moveFleet(e: Empire, from: number, to: number): Empire {
  const why = checkMove(e, from, to);
  if (why) throw new Error(why);
  return { ...e, warships: sendStack(e.galaxy, e.warships ?? [], from, to, e.month) };
}
function sendStack(g: Galaxy, ws: Warship[], from: number, to: number, month: number): Warship[] {
  const path = pathBetween(g, from, to);
  return ws.map((w) => (!flying(w) && w.at === from ? { ...w, to, depart: month, arrive: month + fleetTime(g, from, to), path } : w));
}
/** Flying warships that are due arrive (they park at their target). */
function land(ws: Warship[], month: number): Warship[] {
  return ws.map((w) => (flying(w) && (w.arrive ?? 0) <= month ? { id: w.id, at: w.to!, hp: w.hp } : w));
}

// ------------------------------------------------------------------ battles
/** One month of battle in every system where both sides have parked warships. */
export function battle(a: Warship[], b: Warship[], aHome: Set<number>, bHome: Set<number>) {
  const fights: { system: number; lostA: number; lostB: number }[] = [];
  const pa = parkedSystems(a), pb = parkedSystems(b);
  const hit = new Map<number, number>();
  const focus = (targets: Warship[], dmg: number) => {
    for (const t of [...targets].sort((x, y) => x.hp - y.hp || x.id - y.id)) {
      if (dmg <= 0) break;
      const d = Math.min(dmg, t.hp);
      hit.set(t.id, d); dmg -= d;
    }
  };
  const lost = (ws: Warship[]) => ws.filter((w) => (hit.get(w.id) ?? 0) >= w.hp).length;
  for (const s of pa) {
    if (!pb.has(s)) continue;
    const A = stationed(a, s), B = stationed(b, s);
    focus(B, A.length * WARSHIP.attack * (aHome.has(s) ? 1 + WAR.defence : 1));
    focus(A, B.length * WARSHIP.attack * (bHome.has(s) ? 1 + WAR.defence : 1));
    fights.push({ system: s, lostA: lost(A), lostB: lost(B) });
  }
  const after = (ws: Warship[]) => ws.map((w) => ({ ...w, hp: w.hp - (hit.get(w.id) ?? 0) })).filter((w) => w.hp > 0);
  return { a: after(a), b: after(b), fights };
}
/** Systems where `theirs` has parked warships and `mine` has none: they hold those orbits against me. */
export function heldAgainst(mine: readonly Warship[], theirs: readonly Warship[]): Set<number> {
  const me = parkedSystems(mine);
  return new Set([...parkedSystems(theirs)].filter((s) => !me.has(s)));
}

// ------------------------------------------------------------------ one side's month
/** Which system a flight is in right now (along its path). */
export function flightSystem(f: Flight, month: number): number {
  const p = f.path?.length ? f.path : [sysOf(f.from)];
  const t = Math.min(1, Math.max(0, (month - f.depart) / Math.max(1, f.arrive - f.depart)));
  return p[Math.round(t * (p.length - 1))];
}

/**
 * The war's effect on one side for a month: blockades (and raids) on its colonies in `held`, its civilian flights
 * caught in `held`, its routing around `held`, and its warships' supply. `foraging`: systems where this side's
 * fleet blockades an enemy colony (it lives off the raid there).
 */
export function sideMonth<S extends Side>(g: Galaxy, side: S, held: Set<number>, foraging: Set<number>, month: number, you: boolean, news: LogEntry[]): S {
  const pname = (p: number) => planetOf(g, p)?.name ?? "?";
  // blockades and raids
  const colonies = side.colonies.map((c) => {
    if (c.state.phase !== "colony") return c;
    const blockaded = held.has(sysOf(c.planet));
    if (!blockaded && !c.state.blockaded) return c;
    if (blockaded !== !!c.state.blockaded) news.push(you
      ? { tick: month, text: blockaded ? `${pname(c.planet)} is blockaded: launches stopped, freighters can't reach its depot, raiders take its goods` : `The blockade of ${pname(c.planet)} is lifted`, kind: blockaded ? "bad" : "good" }
      : { tick: month, text: blockaded ? `Your fleet blockades ${pname(c.planet)}` : `Your blockade of ${pname(c.planet)} ended`, kind: blockaded ? "good" : "info" });
    if (!blockaded) return { ...c, state: { ...c.state, blockaded: false } };
    const orbitStock = { ...c.state.orbitStock };
    for (const k of LIFTABLE) orbitStock[k] = Math.round(orbitStock[k] * (1 - WAR.raid) * 100) / 100;
    return { ...c, state: { ...c.state, blockaded: true, orbitStock } };
  });
  // civilian ships caught in an enemy-held system
  const lostHulls = new Set<number>();
  const fleet = (side.fleet ?? []).filter((f) => {
    if (f.depart > month || !held.has(flightSystem(f, month))) return true;
    if (f.hull !== undefined) lostHulls.add(f.hull);
    const where = nameOf(g, flightSystem(f, month));
    const what = f.kind === "freight" ? `freighter with ${f.cargo?.amount ?? 0} ${f.cargo?.resource ?? "cargo"}` : f.kind === "colony" ? "colony ship" : f.kind === "troops" ? `troop ship with ${f.units} units` : "survey ship";
    news.push(you ? { tick: month, text: `Your ${what} was destroyed by an enemy fleet at ${where}`, kind: "bad" }
      : { tick: month, text: `Your fleet at ${where} caught an enemy ${what}`, kind: "good" });
    return false;
  });
  const hulls = (side.hulls ?? []).filter((h) => !lostHulls.has(h.id));
  // supply: upkeep from a depot of this side in the system or one lane away; repair at home; attrition otherwise
  const home = new Set(landedIn(colonies).filter((c) => !c.state.blockaded).map((c) => sysOf(c.planet)));
  const stocks = new Map(colonies.map((c) => [c.planet, { ...c.state.orbitStock }]));
  const pay = (s: number) => {
    const depots = landedIn(colonies).filter((c) => sysOf(c.planet) === s && !c.state.blockaded).map((c) => stocks.get(c.planet)!);
    const up = Object.entries(WARSHIP.upkeep) as [Resource, number][];
    const d = depots.find((st) => up.every(([k, v]) => st[k] >= v));
    if (!d) return false;
    for (const [k, v] of up) d[k] = Math.round((d[k] - v) * 100) / 100;
    return true;
  };
  let starved = 0;
  const warships = (side.warships ?? []).flatMap((w) => {
    if (flying(w)) return [w];
    if (foraging.has(w.at)) return [w];
    if (home.has(w.at) && pay(w.at)) return [{ ...w, hp: Math.min(WARSHIP.hp, w.hp + WARSHIP.repair) }];
    const near = laneNeighbours(g, w.at).filter((s) => home.has(s));
    if (near.some((s) => pay(s))) return [w];
    const hp = w.hp - WARSHIP.attrition;
    if (hp <= 0) { starved++; return []; }
    return [{ ...w, hp }];
  });
  if (starved && you) news.push({ tick: month, text: `${starved} warship${starved > 1 ? "s" : ""} lost to attrition: out of supply`, kind: "bad" });
  const out = side.warships?.length ? colonies.map((c) => (c.state.phase === "colony" ? { ...c, state: { ...c.state, orbitStock: stocks.get(c.planet)! } } : c)) : colonies;
  return { ...side, colonies: out, fleet, hulls, warships, avoid: [...held].sort((a, b) => a - b) };
}

// ------------------------------------------------------------------ the month
/** One month of war across the galaxy: fleets arrive, battles, then every side's blockades, interceptions and supply. */
export function warMonth(e: Empire, news: LogEntry[]): Empire {
  const month = e.month, g = e.galaxy;
  let mine = land(e.warships ?? [], month);
  let rivals = e.rivals.map((r) => ({ ...r, warships: land(r.warships ?? [], month) }));
  if (!mine.length && !rivals.some((r) => r.warships.length || r.avoid?.length) && !(e.avoid ?? []).length
    && !e.colonies.some((c) => c.state.blockaded) && !rivals.some((r) => r.colonies.some((c) => c.state.blockaded))) return e;
  const myHome = colonySystems(e.colonies);
  // battles, then who holds which orbits
  const againstMe = new Set<number>();
  const held = new Map<string, Set<number>>();
  rivals = rivals.map((r) => {
    if (!atWar(r)) return r;
    const name = rivalName(r);
    const res = battle(mine, r.warships, myHome, colonySystems(r.colonies));
    mine = res.a;
    for (const f of res.fights) news.push({ tick: month, text: `Battle at ${nameOf(g, f.system)} with the ${name}: you lost ${f.lostA}, they lost ${f.lostB}`, kind: f.lostA > f.lostB ? "bad" : f.lostB > f.lostA ? "good" : "info" });
    for (const s of heldAgainst(mine, res.b)) againstMe.add(s);
    held.set(r.id, heldAgainst(res.b, mine));
    return { ...r, warships: res.b };
  });
  const myForage = new Set<number>();
  for (const r of rivals) for (const s of held.get(r.id) ?? []) if (colonySystems(r.colonies).has(s)) myForage.add(s);
  const theirForage = new Set([...againstMe].filter((s) => myHome.has(s)));
  const me = sideMonth(g, { ...e, warships: mine }, againstMe, myForage, month, true, news);
  rivals = rivals.map((r) => sideMonth(g, r, held.get(r.id) ?? new Set(), atWar(r) ? theirForage : new Set(), month, false, news));
  return { ...me, rivals };
}

// ------------------------------------------------------------------ declaring war and peace
const rivalName = (r: Rival) => RIVALS.find((x) => x.id === r.id)?.name ?? r.id;
const clampRel = (x: number) => Math.max(-100, Math.min(100, Math.round(x * 100) / 100));
const strengthOf = (ws: readonly Warship[] | undefined) => (ws ?? []).reduce((t, w) => t + w.hp, 0);

export function checkDeclare(e: Empire, id: string): string | null {
  const r = e.rivals.find((x) => x.id === id);
  if (!r || !r.met) return "You haven't met them";
  if (r.war) return "Already at war";
  return null;
}
export function declareWar(e: Empire, id: string): Empire {
  const why = checkDeclare(e, id);
  if (why) throw new Error(why);
  const r = e.rivals.find((x) => x.id === id)!;
  return {
    ...e,
    rivals: e.rivals.map((x) => (x.id === id ? { ...x, pact: false, war: { since: e.month }, relation: clampRel(Math.min(x.relation, DIPLOMACY.hostile) - WAR.declarePenalty) } : x)),
    news: [...(e.news ?? []), { tick: e.month, text: `You declared war on the ${rivalName(r)}`, kind: "bad" as const }].slice(-30),
  };
}
/** Why a rival won't take peace right now, or null if it will. */
export function checkPeace(e: Empire, id: string): string | null {
  const r = e.rivals.find((x) => x.id === id);
  if (!r?.war) return "You aren't at war with them";
  const months = e.month - r.war.since;
  if (r.war.suing) return null;
  if (months < WAR.minMonths) return `They won't talk for another ${WAR.minMonths - months} months`;
  if (months < WAR.weary && strengthOf(r.warships) > strengthOf(e.warships)) return "They think they are winning";
  return null;
}
export function makePeace(e: Empire, id: string, news: LogEntry[] = []): Empire {
  const r = e.rivals.find((x) => x.id === id)!;
  news.push({ tick: e.month, text: `Peace with the ${rivalName(r)}`, kind: "good" });
  return {
    ...e,
    rivals: e.rivals.map((x) => (x.id === id ? { ...x, war: null, relation: Math.max(x.relation, WAR.peaceRelation) } : x)),
    news: [...(e.news ?? []), ...news].slice(-30),
  };
}
export function offerPeace(e: Empire, id: string): Empire {
  const why = checkPeace(e, id);
  if (why) throw new Error(why);
  return makePeace(e, id);
}

// ------------------------------------------------------------------ the rivals' war plans
/** Whether a rival wants (more) warships now. */
export const rivalArming = (r: Rival) => (atWar(r) || r.relation < WAR.aiArmBelow) && (r.warships ?? []).length < WAR.aiFleet;

/** A rival decides on war and peace and moves its fleet: declare when hostile and armed, sue for peace when beaten,
 *  defend its own systems first, else strike your nearest colony system with everything it has parked. */
export function rivalWar(e: Empire, r: Rival, news: LogEntry[]): Rival {
  const g = e.galaxy, mine = colonySystems(e.colonies);
  let ws = r.warships ?? [];
  if (!r.war) {
    if (r.met && r.relation < DIPLOMACY.hostile && ws.length >= WAR.aiReady && mine.size) {
      news.push({ tick: e.month, text: `The ${rivalName(r)} declared war on you`, kind: "bad" });
      return { ...r, pact: false, war: { since: e.month } };
    }
    // at peace: bring the fleet home
    const home = r.colonies[0] ? sysOf(r.colonies[0].planet) : null;
    for (const s of parkedSystems(ws)) if (home !== null && s !== home) ws = sendStack(g, ws, s, home, e.month);
    return { ...r, warships: ws };
  }
  if (!ws.length && !r.war.suing && e.month - r.war.since >= WAR.minMonths) {
    // beaten in space: it asks for peace, and you choose when to accept (an invasion may be under way)
    news.push({ tick: e.month, text: `The ${rivalName(r)} sue for peace: accept on the galaxy map's faction list`, kind: "good" });
    return { ...r, war: { ...r.war, suing: true } };
  }
  const theirs = colonySystems(r.colonies);
  const enemyAt = parkedSystems(e.warships ?? []);
  const threatened = [...theirs].filter((s) => enemyAt.has(s));
  const parked = [...parkedSystems(ws)];
  const hopsTo = (a: number, b: number) => pathBetween(g, a, b).length - 1;
  if (threatened.length) {
    for (const s of parked) {
      if (theirs.has(s) && enemyAt.has(s)) continue; // already defending here
      const t = [...threatened].sort((a, b) => hopsTo(s, a) - hopsTo(s, b))[0];
      ws = sendStack(g, ws, s, t, e.month);
    }
    return { ...r, warships: ws };
  }
  // strike: gather what is parked at home and go for your nearest, least defended colony system
  const atHome = parked.filter((s) => theirs.has(s));
  const ready = ws.filter((w) => !flying(w) && atHome.includes(w.at)).length;
  if (ready >= WAR.aiReady && mine.size) {
    const from = atHome[0];
    const guard = (s: number) => stationed(e.warships ?? [], s).length;
    const target = [...mine].sort((a, b) => guard(a) - guard(b) || hopsTo(from, a) - hopsTo(from, b))[0];
    for (const s of atHome) ws = sendStack(g, ws, s, target, e.month);
  }
  return { ...r, warships: ws };
}
