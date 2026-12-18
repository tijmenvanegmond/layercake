// War: warships, battles, blockades, interception and depot raids. Pure, like the rest of the rules.
//
// - Warships are built at a colony's shipyard (orbital goods, like every ship) and sit in stacks at a system.
//   They fly along FTL lanes (WARSHIP.perHop months a hop) and ignore blockades.
// - Parked warships sit over a planet, in one of its two orbit layers (0 low, 1 high). Fleets arrive in
//   high orbit; you can move them to another planet of the system or another layer at once.
// - Battle: every month, over every planet where two sides at war both have warships (or defence platforms), each
//   deals WARSHIP.attack to the enemy there, high orbit first (it screens low orbit), weakest
//   ship first (WAR.defence more over a planet where its side has a colony). Simultaneous and deterministic.
// - A fleet alone over an enemy colony (no enemy ships or platforms left there) blockades it, as deep as it sits:
//   * high: freighters can't reach the depot (it no longer counts for the system);
//   * low: also the colony's shipyards wait, launches stop and raiders take WAR.raid of every good in the depot each month (and live off it).
// - Fleets in high orbit with no enemy warships anywhere in the system hold the system: the enemy's civilian ships
//   (freight, colony, survey) there are destroyed, freighter hull and cargo included, and its new flights
//   route around it (galaxy.ts laneOpen with `avoid`). So a fleet either interdicts a system from high orbit or
//   squeezes one colony from low orbit.
// - Supply: a warship pays WARSHIP.upkeep a month from a depot of its side in its system or one lane away
//   (it repairs at home). A fleet blockading an enemy colony lives off the raid. Anything else loses hull to attrition.
// - Wars are between you and one rival (rivals don't fight each other yet). Rivals arm when relations sour, declare
//   when hostile and armed, defend their systems and strike your nearest one, and sue for peace when beaten.
import { addDebris, wreckOf } from "./debris.ts";
import { BRIDGEHEAD, DEFENCE, DIPLOMACY, LAYERS, RIVALS, SHIP_CLASSES, WAR, WARSHIP } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { LIFTABLE, ORBITAL_BY_ID, orbitals } from "./engine.ts";
import { laneNeighbours, pathBetween, pid, planetOf, sysOf } from "./galaxy.ts";
import { navAt, navMonths, navSegs } from "./nav.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Colony, Empire, Faction, Flight, Rival } from "./empire.ts";
import type { Bridgehead } from "./factions.ts";
import type { GameState, Layer, LogEntry, Resource, Troops } from "./types.ts";
import { berth, ringSize } from "./berths.ts";
import { cameFrom, coverMask, entrySlot, inRange } from "./formations.ts";
import { bridgeId, bridgeUnits, isBridge } from "./zones.ts";

export interface Warship {
  id: number;
  /** The system it is at (or left from, while flying). */
  at: number;
  hp: number;
  /** Parked: the planet it sits over and its orbit layer (default high). A parked ship without a planet takes its
   *  side's colony in the system (else an enemy colony there, else the first planet) next month. */
  planet?: number;
  layer?: Layer;
  /** While flying: the target system, when it left and arrives, and the systems on the way; where it will park. */
  to?: number;
  depart?: number;
  arrive?: number;
  path?: number[];
  dest?: number;
  destLayer?: Layer;
  /** While flying: the planet it left from (for where it is inside a system, see nav.ts). */
  from?: number;
  /** The fleet it belongs to (navy.ts), and whether it is still on its way to join it. */
  fleet?: number;
  joining?: boolean;
  /** Its class (default frigate). */
  cls?: ShipClass;
  /** Parked: the block whose orbit slot it holds (berths.ts): its own in low orbit; in high orbit where its fleet's
   *  formation puts it (formations.ts). */
  slot?: number;
  /** Low orbit, while it moves along the orbit (Tijmen 2026-12-18 "move through orbits"): the slot it is heading for,
   *  speedOf(n) slots a month (berths.ts); -1: pick a new one. Gone once it is there. */
  goal?: number;
  /** The month it arrived: where it came in from (a system, or -1 - planet from a planet of the same system), so it
   *  comes in as a stack on that side of the planet (formations.ts entrySlot). Cleared once it is seated. */
  came?: number;
  /** Transports (Tijmen 2026-12-18, armies.ts): the troops aboard, lost with the ship; and a drop order over an enemy
   *  colony (the block, -1: the best one), carried out next month. */
  load?: { units: number; troops: Troops };
  drop?: number;
}
/** What war needs from a side: you (an Empire) and every Rival have these. */
export type Side = Pick<Faction, "colonies" | "fleet" | "hulls" | "warships" | "avoid">;

export const classOf = (w: { cls?: ShipClass }) => SHIP_CLASSES[w.cls ?? "frigate"];
/** A warship's full hull. */
export const maxHp = (w: { cls?: ShipClass }) => classOf(w).hp;
export function newWarship(id: number, at: number, planet?: number, layer: Layer = 1, cls?: ShipClass): Warship {
  const w: Warship = planet === undefined ? { id, at, hp: SHIP_CLASSES[cls ?? "frigate"].hp } : { id, at, hp: SHIP_CLASSES[cls ?? "frigate"].hp, planet, layer };
  if (cls && cls !== "frigate") w.cls = cls;
  return w;
}
export const flying = (w: Warship) => w.to !== undefined;
/** A ship with guns (a transport has none: it doesn't hold a system, blockade or escort anyone). */
export const armed = (w: { cls?: ShipClass }) => classOf(w).attack > 0;
export const isTransport = (w: { cls?: ShipClass }) => w.cls === "transport";
/** Soldiers aboard a transport (one seat each). */
export const aboard = (w: Warship) => (w.load ? w.load.units + Object.values(w.load.troops).reduce((t, v) => t + (v ?? 0), 0) : 0);
export const layerOf = (w: Warship): Layer => w.layer ?? 1;
/** The planet a parked ship sits over (a ship not yet placed counts as over the system's first planet). */
export const overPlanet = (w: Warship) => w.planet ?? pid(w.at, 0);
/** Warships parked over a planet (optionally in one layer). */
export const over = (ws: readonly Warship[], planet: number, layer?: Layer) =>
  ws.filter((w) => !flying(w) && overPlanet(w) === planet && (layer === undefined || layerOf(w) === layer));
/** Warships parked at a system (not flying). */
export const stationed = (ws: readonly Warship[], s: number) => ws.filter((w) => !flying(w) && w.at === s);
const parkedSystems = (ws: readonly Warship[]) => new Set(ws.filter((w) => !flying(w)).map((w) => w.at));
const landedIn = (cols: readonly Colony[]) => cols.filter((c) => c.state.phase === "colony");
const colonySystems = (cols: readonly Colony[]) => new Set(landedIn(cols).map((c) => sysOf(c.planet)));
export const atWar = (r: Rival) => !!r.war;
const nameOf = (g: Galaxy, s: number) => g.systems[s]?.name ?? "?";

// ------------------------------------------------------------------ moving fleets
/** Months for ships to fly between two systems, from planet `from` to planet `to` when known (out to the jump point,
 *  along the lanes and across the systems on the way, in to the planet; see nav.ts). Inside one system: 0 for a short
 *  hop, else the months to cross. They keep together, at the slowest one's pace. */
export function fleetTime(g: Galaxy, a: number, b: number, ships: readonly { cls?: ShipClass }[] = [], from?: number, to?: number): number {
  if (a === b && (from === undefined || to === undefined || from === to)) return 0;
  const path = a === b ? [a] : pathBetween(g, a, b);
  if (!path.length) return 0;
  return navMonths(navSegs(g, path, from, to, ships).total, a === b);
}
/** A flying warship's trip, and where it is now: the system it is inside (null: on a lane). */
export function tripOf(g: Galaxy, w: Warship, ships: readonly { cls?: ShipClass }[] = [w]) {
  const path = w.path?.length ? w.path : w.at === w.to ? [w.at] : pathBetween(g, w.at, w.to!);
  return navSegs(g, path, w.from, w.dest, ships);
}
export function systemNow(g: Galaxy, w: Warship, month: number): number | null {
  if (!flying(w)) return w.at;
  const at = navAt(tripOf(g, w), month - (w.depart ?? month), Math.max(1, (w.arrive ?? month) - (w.depart ?? month)));
  return at ? at.seg.sys : null;
}

/** Where a side's unplaced ships park in a system: over its own colony there, else an enemy colony, else the first planet. */
export function anchorIn(s: number, own: readonly Colony[], enemy: readonly Colony[]): number {
  const here = (cols: readonly Colony[]) => landedIn(cols).find((c) => sysOf(c.planet) === s)?.planet;
  return here(own) ?? here(enemy) ?? pid(s, 0);
}
const placed = (ws: Warship[], own: readonly Colony[], enemy: readonly Colony[]) =>
  ws.map((w) => (flying(w) || w.planet !== undefined ? w : { ...w, planet: anchorIn(w.at, own, enemy), layer: layerOf(w) }));

/** Why the ships over `from` (in that layer) can't move to `planet` in `layer`, or null. Moving inside a system is instant. */
export function checkStation(e: Empire, from: number, fromLayer: Layer, planet: number, layer: Layer): string | null {
  if (from === planet && fromLayer === layer) return "Already there";
  if (!over(e.warships, from, fromLayer).length) return "No warships there";
  if (sysOf(from) !== sysOf(planet) || !planetOf(e.galaxy, planet)) return "Only to a planet in the same system";
  return null;
}
/** Move every warship over `from` in `fromLayer` to `planet`, in `layer`. */
export function station(e: Empire, from: number, fromLayer: Layer, planet: number, layer: Layer): Empire {
  const why = checkStation(e, from, fromLayer, planet, layer);
  if (why) throw new Error(why);
  // they let go of their slots and take new ones there (a fleet comes up into high orbit as one stack)
  // over the same planet they keep their slot and climb or come down there (into low orbit: then walk to new slots)
  return berth({ ...e, warships: e.warships.map((w) => (!flying(w) && overPlanet(w) === from && layerOf(w) === fromLayer ? shiftLayer(w, planet, layer) : w)) });
}

/** A parked ship moved to `layer` over `planet` at once: over the same planet it keeps its slot (going down, it picks a
 *  new one to walk to, berths.ts); over another planet it lets go of it. */
export function shiftLayer(w: Warship, planet: number, layer: Layer): Warship {
  const { slot, goal: _g, ...rest } = w;
  if (overPlanet(w) !== planet || slot === undefined) return { ...rest, planet, layer };
  return { ...rest, planet, layer, slot, ...(layer === 0 && layerOf(w) !== 0 ? { goal: -1 } : {}) };
}
export function checkMove(e: Empire, from: number, to: number): string | null {
  if (from === to) return "Already there";
  if (!stationed(e.warships, from).length) return "No warships parked there";
  if (!e.known.includes(to)) return "Survey that system first";
  if (!pathBetween(e.galaxy, from, to).length) return "No lane leads there";
  return null;
}
/** Send every warship parked at `from` to `to` (they fly as one stack), to park over `planet` (default: your colony
 *  there, else an enemy colony) in high orbit. */
export function moveFleet(e: Empire, from: number, to: number, planet?: number): Empire {
  const why = checkMove(e, from, to);
  if (why) throw new Error(why);
  return { ...e, warships: sendStack(e.galaxy, e.warships, from, to, e.month, planet) };
}
function sendStack(g: Galaxy, ws: Warship[], from: number, to: number, month: number, dest?: number, destLayer?: Layer): Warship[] {
  if (from === to) return ws.map((w) => (!flying(w) && w.at === from ? { ...w, planet: dest ?? w.planet, layer: destLayer ?? layerOf(w) } : w));
  const group = ws.filter((w) => !flying(w) && w.at === from), start = group[0] ? overPlanet(group[0]) : undefined;
  const path = pathBetween(g, from, to), months = fleetTime(g, from, to, group, start, dest);
  return ws.map((w) => {
    if (flying(w) || w.at !== from) return w;
    const { planet: _p, layer: _l, ...rest } = w;
    const out: Warship = { ...rest, to, depart: month, arrive: month + months, path, from: overPlanet(w) };
    if (dest !== undefined) out.dest = dest;
    if (destLayer !== undefined) out.destLayer = destLayer;
    return out;
  });
}
/** Flying warships that are due arrive: they park over their destination planet (if set) in high orbit (or as told). */
function land(ws: Warship[], month: number): Warship[] {
  return ws.map((w) => {
    if (!flying(w) || (w.arrive ?? 0) > month) return w;
    const out: Warship = { id: w.id, at: w.to!, hp: w.hp, layer: w.destLayer ?? 1 };
    if (w.cls) out.cls = w.cls;
    if (w.dest !== undefined) out.planet = w.dest;
    if (w.fleet !== undefined) out.fleet = w.fleet;
    if (w.joining) out.joining = true;
    if (w.load) out.load = w.load;
    const c = cameFrom(w);
    if (c !== undefined) out.came = c;
    return out;
  });
}
/** Ships that came in this month take the slot facing where they came from, as one stack (high orbit; low orbit
 *  ships take their slots in berths.ts). */
function seat(e: Empire, ws: Warship[]): Warship[] {
  return ws.map((w) => {
    if (w.came === undefined || flying(w) || w.planet === undefined) return w;
    const n = ringSize(e, w.planet);
    // into low orbit it comes in there too, and walks to a slot of its own (berths.ts)
    return n ? { ...w, slot: entrySlot(e.galaxy, n, w.planet, w.came), ...(layerOf(w) === 0 ? { goal: -1 } : {}) } : w;
  });
}

// ------------------------------------------------------------------ battles
/** One unit in a battle, for showing it: what it is (ship class or orbital id), its hull before, the damage it took
 *  (dmg >= hp: destroyed) and what it dealt a month. Platforms carry the block they sit over. */
export interface Fighter { id: number; what: string; layer: Layer; hp: number; max: number; dmg: number; attack: number; block?: number;
  /** Ships: the slot it sat over. Every unit: the enemy units it fired at this month (its contact edge). */
  slot?: number; foes?: number[] }
/** A month's battle over one planet you fought at, for the orbit show (ui/battle.ts): your side and theirs. */
export interface BattleRecord { planet: number; foe: string; mine: Fighter[]; theirs: Fighter[]; mineHome: boolean; theirHome: boolean }
/** Something that fights over a planet: a warship, or a station with guns (`platform`: the colony, slot and station). */
export type Unit = Warship & { platform?: { colony: number; block: number; id: string } };
/** Full hull and damage a month of a unit. */
export const unitHp = (u: Unit) => (u.platform ? (u.platform.id === "bridgehead" ? BRIDGEHEAD.hp : ORBITAL_BY_ID[u.platform.id]?.guns?.hp ?? 0) : maxHp(u));
export const unitAttack = (u: Unit) => (u.platform ? (u.platform.id === "bridgehead" ? BRIDGEHEAD.attack : ORBITAL_BY_ID[u.platform.id]?.guns?.attack ?? 0) : classOf(u).attack);

/** A side's armed stations (Defence Station, Bastion) as units (negative ids), over each of its landed colonies. */
export function platformsOf(cols: readonly Colony[]): Unit[] {
  return landedIn(cols).flatMap((c) => orbitals(c.state.orbit).filter((o) => ORBITAL_BY_ID[o.id]?.guns).map((o) => ({
    id: -(c.planet * 1000 + o.block * 3 + o.layer + 1), at: sysOf(c.planet), planet: c.planet, layer: o.layer,
    hp: ORBITAL_BY_ID[o.id].guns!.hp - (c.state.orbitDamage?.[`${o.block}-${o.layer}`] ?? 0), platform: { colony: c.planet, block: o.block, id: o.id } })));
}

/** One month of battle over every planet where both sides have parked units. Each unit fires only at enemies within
 *  reach of its slot (formations.ts inRange; `ringOf` gives the planet's ring size, 0: everyone reaches everyone), the
 *  highest layer first (it screens low orbit), then the weakest, so spread-out fleets fight at their edges. A battle
 *  is only fought where somebody is in reach. `aHome`/`bHome`: planets where that side has a colony (it hits harder). */
export function battle<A extends Unit, B extends Unit>(a: A[], b: B[], aHome: Set<number>, bHome: Set<number>, ringOf: (planet: number) => number = () => 0) {
  const fights: { system: number; planet: number; lostA: number; lostB: number; a: Fighter[]; b: Fighter[] }[] = [];
  const spots = (ws: Unit[]) => new Set(ws.filter((w) => !flying(w)).map(overPlanet));
  const pb = spots(b);
  const hitA = new Map<number, number>(), hitB = new Map<number, number>(), foes = new Map<Unit, number[]>();
  const shoot = (from: Unit[], at: Unit[], hit: Map<number, number>, mult: number, n: number) => {
    let any = false;
    for (const s of [...from].sort((x, y) => x.id - y.id)) {
      let dmg = unitAttack(s) * mult;
      if (dmg <= 0) continue;
      const left = (t: Unit) => t.hp - (hit.get(t.id) ?? 0);
      // the guns go for what fights back first: transports are shot at once the escort is gone (or out of reach)
      const ts = at.filter((t) => left(t) > 0 && inRange(n, s, t)).sort((x, y) => layerOf(y) - layerOf(x) || +isTransport(x) - +isTransport(y) || left(x) - left(y) || x.id - y.id);
      for (const t of ts) {
        if (dmg <= 0) break;
        const d = Math.min(dmg, left(t));
        hit.set(t.id, (hit.get(t.id) ?? 0) + d); dmg -= d; any = true;
        foes.set(s, [...(foes.get(s) ?? []), t.id]);
      }
    }
    return any;
  };
  const lost = (ws: Unit[], hit: Map<number, number>) => ws.filter((w) => !w.platform && (hit.get(w.id) ?? 0) >= w.hp).length;
  for (const p of spots(a)) {
    if (!pb.has(p)) continue;
    const A = a.filter((w) => !flying(w) && overPlanet(w) === p), B = b.filter((w) => !flying(w) && overPlanet(w) === p);
    if (!A.some((w) => !w.platform) && !B.some((w) => !w.platform)) continue; // platforms alone don't duel
    const n = ringOf(p);
    // both sides fire at once: each picks its targets from the hull they had at the start of the month
    const firedB = shoot(A, B, hitB, aHome.has(p) ? 1 + WAR.defence : 1, n);
    const firedA = shoot(B, A, hitA, bHome.has(p) ? 1 + WAR.defence : 1, n);
    if (!firedA && !firedB) continue; // nobody within reach of anybody: no battle yet
    const snap = (ws: Unit[], hit: Map<number, number>): Fighter[] => ws.map((w) => ({ id: w.id, what: w.platform ? w.platform.id : w.cls ?? "frigate", layer: layerOf(w),
      hp: w.hp, max: unitHp(w), dmg: Math.min(w.hp, hit.get(w.id) ?? 0), attack: unitAttack(w), ...(w.platform ? { block: w.platform.block } : w.slot !== undefined ? { slot: w.slot } : {}),
      ...(foes.get(w)?.length ? { foes: [...new Set(foes.get(w))] } : {}) }));
    fights.push({ system: sysOf(p), planet: p, lostA: lost(A, hitA), lostB: lost(B, hitB), a: snap(A, hitA), b: snap(B, hitB) });
  }
  const after = <T extends Unit>(ws: T[], hit: Map<number, number>) => ws.map((w) => ({ ...w, hp: w.hp - (hit.get(w.id) ?? 0) })).filter((w) => w.hp > 0);
  return { a: after(a, hitA), b: after(b, hitB), fights, fought: new Set(fights.map((f) => f.planet)) };
}
/** Systems where `theirs` has warships parked in high orbit and `mine` has no warships at all: they hold those
 *  systems against me (my civilian ships there are caught, and my flights route around them). */
export function heldAgainst(mine: readonly Warship[], theirs: readonly Warship[]): Set<number> {
  const me = parkedSystems(mine.filter(armed));
  return new Set(theirs.filter((w) => armed(w) && !flying(w) && layerOf(w) === 1 && !me.has(w.at)).map((w) => w.at));
}
/** Colonies of `cols` that `theirs` blockades, with how deep. A blockade holds only on the blocks `theirs` covers
 *  and `mine` (warships and platforms) doesn't (formations.ts cover); it takes hold of a colony once that seals every
 *  block the colony holds (gaps let its freighters out), as deep as low orbit if the ships in low orbit seal it on their own, else from high orbit. */
export function sieges(cols: readonly Colony[], mine: readonly Unit[], theirs: readonly Warship[]): Map<number, Layer> {
  const out = new Map<number, Layer>();
  for (const c of landedIn(cols)) {
    const them = over(theirs, c.planet).filter(armed), n = c.state.blocks.length;
    if (!them.length || !n) continue;
    const back = coverMask((over(mine, c.planet) as Unit[]).filter((u) => u.platform || armed(u)), n);
    const land = c.state.blocks.map((b) => b.owned && !b.holder);
    const seals = (us: readonly Unit[]) => { const m = coverMask(us, n); return m.every((h, i) => !land[i] || (h && !back[i])); };
    if (!seals(them)) continue;
    out.set(c.planet, seals(them.filter((w) => layerOf(w) === 0)) ? 0 : 1);
  }
  return out;
}
/** Bridgeheads after a battle: their hull from the units that came out of it (bridgeUnits); the ones that fell are gone. */
function settleBridges(bs: readonly Bridgehead[], after: readonly Unit[], g: Galaxy, you: boolean, news: LogEntry[], month: number): Bridgehead[] {
  if (!bs.length) return [...bs];
  const alive = new Map(after.filter(isBridge).map((u) => [bridgeId(u), u.hp]));
  const out: Bridgehead[] = [];
  for (const b of bs) {
    const hp = alive.get(b.id);
    if (hp === undefined) { news.push({ tick: month, text: you ? `Your bridgehead over ${planetOf(g, b.planet)?.name ?? "?"} was destroyed` : `Your fleet destroyed an enemy bridgehead over ${planetOf(g, b.planet)?.name ?? "?"}`, kind: you ? "bad" : "good" }); continue; }
    out.push(hp === b.hp ? b : { ...b, hp });
  }
  return out;
}
/** Platforms over planets that saw no battle this month repair. */
function mendPlatforms(cols: Colony[], fought: Set<number>): Colony[] {
  return cols.map((c) => {
    const d = c.state.orbitDamage;
    if (!d || !Object.keys(d).length || fought.has(c.planet)) return c;
    const orbitDamage: Record<string, number> = {};
    for (const [k, v] of Object.entries(d)) if (v > DEFENCE.repair) orbitDamage[k] = v - DEFENCE.repair;
    return { ...c, state: { ...c.state, orbitDamage } };
  });
}
/** Write the platforms' damage back into their colonies; platforms that died are removed from orbit. */
function settlePlatforms(cols: Colony[], before: readonly Unit[], after: readonly Unit[], g: Galaxy, you: boolean, news: LogEntry[], month: number): Colony[] {
  const alive = new Map(after.filter((u) => u.platform).map((u) => [u.id, u]));
  return cols.map((c) => {
    const mine = before.filter((u) => u.platform?.colony === c.planet);
    if (!mine.length) return c;
    const orbit = c.state.orbit.map((o) => [...o]);
    const orbitDamage: Record<string, number> = {};
    let lostN = 0;
    for (const u of mine) {
      const key = `${u.platform!.block}-${layerOf(u)}`, now = alive.get(u.id);
      if (!now) { orbit[u.platform!.block][layerOf(u)] = null; lostN++; continue; }
      const dmg = unitHp(u) - now.hp;
      if (dmg > 0) orbitDamage[key] = dmg;
    }
    if (lostN) news.push({ tick: month, text: you ? `${lostN} defence platform${lostN > 1 ? "s" : ""} over ${planetOf(g, c.planet)?.name ?? "?"} destroyed` : `Your fleet destroyed ${lostN} enemy defence platform${lostN > 1 ? "s" : ""} over ${planetOf(g, c.planet)?.name ?? "?"}`, kind: you ? "bad" : "good" });
    const state: GameState = { ...c.state, orbit, orbitDamage };
    return { ...c, state };
  });
}

// ------------------------------------------------------------------ one side's month
/** Which system a flight is in right now (along its path). */
export function flightSystem(f: Flight, month: number): number {
  const p = f.path?.length ? f.path : [sysOf(f.from)];
  const t = Math.min(1, Math.max(0, (month - f.depart) / Math.max(1, f.arrive - f.depart)));
  return p[Math.round(t * (p.length - 1))];
}

/**
 * The war's effect on one side for a month: blockades (and raids) on its colonies in `siege` (planet -> the lowest
 * layer the enemy holds there), its civilian flights caught in `held` systems, its routing around `held`, and its
 * warships' supply. `foraging`: planets where this side's fleet sits in low orbit over an enemy colony it blockades
 * (the ships there live off the raid).
 */
export function sideMonth<S extends Side>(g: Galaxy, side: S, held: Set<number>, siege: Map<number, Layer>, foraging: Set<number>, month: number, you: boolean, news: LogEntry[]): S {
  const pname = (p: number) => planetOf(g, p)?.name ?? "?";
  const depth = (l: Layer) => (l === 0 ? "from low orbit: launches stopped, raiders take its goods, shipyards and freighters cut off"
    : "from high orbit: freighters can't reach its depot");
  // blockades and raids
  const colonies = side.colonies.map((c) => {
    if (c.state.phase !== "colony") return c;
    const sg = siege.get(c.planet);
    const blockaded = sg !== undefined;
    if (!blockaded && !c.state.blockaded) return c;
    const was = c.state.blockaded ? c.state.siege ?? 0 : undefined;
    if (was !== sg) news.push(you
      ? { tick: month, text: blockaded ? `${pname(c.planet)} is blockaded ${depth(sg!)}` : `The blockade of ${pname(c.planet)} is lifted`, kind: blockaded ? "bad" : "good" }
      : { tick: month, text: blockaded ? `Your fleet blockades ${pname(c.planet)} from ${LAYERS[sg!].name.toLowerCase()}` : `Your blockade of ${pname(c.planet)} ended`, kind: blockaded ? "good" : "info" });
    if (!blockaded) { const { siege: _s, ...state } = c.state; return { ...c, state: { ...state, blockaded: false } }; }
    const orbitStock = { ...c.state.orbitStock };
    if (sg === 0) for (const k of LIFTABLE) orbitStock[k] = Math.round(orbitStock[k] * (1 - WAR.raid) * 100) / 100;
    return { ...c, state: { ...c.state, blockaded: true, siege: sg, orbitStock } };
  });
  // civilian ships caught in an enemy-held system
  const lostHulls = new Set<number>();
  const fleet = side.fleet.filter((f) => {
    if (f.depart > month || !held.has(flightSystem(f, month))) return true;
    if (f.hull !== undefined) lostHulls.add(f.hull);
    const where = nameOf(g, flightSystem(f, month));
    const what = f.kind === "trade" ? `trader${f.cargo ? ` with ${f.cargo.amount} ${f.cargo.resource}` : ""}` : f.kind === "freight" ? `freighter with ${f.cargo?.amount ?? 0} ${f.cargo?.resource ?? "cargo"}` : f.kind === "colony" ? "colony ship" : "survey ship";
    news.push(you ? { tick: month, text: `Your ${what} was destroyed by an enemy fleet at ${where}`, kind: "bad" }
      : { tick: month, text: `Your fleet at ${where} caught an enemy ${what}`, kind: "good" });
    return false;
  });
  const hulls = side.hulls.filter((h) => !lostHulls.has(h.id));
  // supply: upkeep from a depot of this side in the system or one lane away; repair at home; attrition otherwise
  const home = new Set(landedIn(colonies).filter((c) => !c.state.blockaded).map((c) => sysOf(c.planet)));
  const stocks = new Map(colonies.map((c) => [c.planet, { ...c.state.orbitStock }]));
  const pay = (s: number, cost: Partial<Record<Resource, number>>) => {
    const depots = landedIn(colonies).filter((c) => sysOf(c.planet) === s && !c.state.blockaded).map((c) => stocks.get(c.planet)!);
    const up = Object.entries(cost) as [Resource, number][];
    const d = depots.find((st) => up.every(([k, v]) => st[k] >= v));
    if (!d) return false;
    for (const [k, v] of up) d[k] = Math.round((d[k] - v) * 100) / 100;
    return true;
  };
  // a Starport over the planet speeds repairs
  const docks = new Map(landedIn(colonies).filter((c) => !c.state.blockaded).map((c) => [c.planet, orbitals(c.state.orbit).reduce((t, o) => t + (ORBITAL_BY_ID[o.id]?.repair ?? 0), 0)]));
  let starved = 0;
  const warships = side.warships.flatMap((w) => {
    if (flying(w)) return [w];
    if (layerOf(w) === 0 && foraging.has(overPlanet(w))) return [w];
    const c = classOf(w);
    if (home.has(w.at) && pay(w.at, c.upkeep)) return [{ ...w, hp: Math.min(c.hp, w.hp + c.repair + (docks.get(overPlanet(w)) ?? 0)) }];
    const near = laneNeighbours(g, w.at).filter((s) => home.has(s));
    if (near.some((s) => pay(s, c.upkeep))) return [w];
    const hp = w.hp - WARSHIP.attrition;
    if (hp <= 0) { starved++; return []; }
    return [{ ...w, hp }];
  });
  if (starved && you) news.push({ tick: month, text: `${starved} warship${starved > 1 ? "s" : ""} lost to attrition: out of supply`, kind: "bad" });
  const out = side.warships?.length ? colonies.map((c) => (c.state.phase === "colony" ? { ...c, state: { ...c.state, orbitStock: stocks.get(c.planet)! } } : c)) : colonies;
  return { ...side, colonies: out, fleet, hulls, warships, avoid: [...held].sort((a, b) => a - b) };
}

// ------------------------------------------------------------------ the month
const minLayer = (m: Map<number, Layer>, p: number, l: Layer) => m.set(p, Math.min(l, m.get(p) ?? 1) as Layer);
const isShip = (u: Unit) => !u.platform;
const stripUnit = (u: Unit): Warship => { const { platform: _p, ...w } = u; return w; };

/** One month of war across the galaxy: fleets arrive and take their places, battles over each planet (platforms
 *  join in), then every side's blockades, interceptions and supply. */
export function warMonth(e: Empire, news: LogEntry[]): Empire {
  const month = e.month, g = e.galaxy;
  let mine = land(e.warships, month);
  let rivals = e.rivals.map((r) => ({ ...r, warships: land(r.warships, month) }));
  if (!mine.length && !rivals.some((r) => r.warships.length || r.avoid?.length) && !e.avoid.length
    && !e.colonies.some((c) => c.state.blockaded) && !rivals.some((r) => r.colonies.some((c) => c.state.blockaded))) {
    const none = new Set<number>();
    return { ...e, battles: undefined, colonies: mendPlatforms(e.colonies, none), rivals: e.rivals.map((r) => ({ ...r, colonies: mendPlatforms(r.colonies, none) })) };
  }
  const enemyCols = rivals.filter(atWar).flatMap((r) => r.colonies);
  mine = seat(e, placed(mine, e.colonies, enemyCols));
  rivals = rivals.map((r) => ({ ...r, warships: seat(e, placed(r.warships, r.colonies, atWar(r) ? e.colonies : [])) }));
  // warships passing through a system an enemy fleet holds are stopped there, and fight before they fly on
  const enemyShipsOfMine = rivals.filter(atWar).flatMap((r) => r.warships);
  const hunted = intercept(g, mine, heldAgainst(mine, enemyShipsOfMine), e.colonies, enemyCols, month);
  mine = hunted.ws;
  for (const s of hunted.at) news.push({ tick: month, text: `Your warships were stopped in ${nameOf(g, s)} by an enemy fleet holding it`, kind: "bad" });
  rivals = rivals.map((r) => (atWar(r) ? { ...r, warships: intercept(g, r.warships, heldAgainst(r.warships, mine), r.colonies, e.colonies, month).ws } : r));
  const resume = hunted.resume;
  // transports that went down took their troops with them
  const sunk = (before: readonly Unit[], after: readonly Unit[], you: boolean) => {
    const left = new Set(after.map((u) => u.id));
    const lost = before.filter((u) => !u.platform && !left.has(u.id) && aboard(u) > 0).reduce((t, u) => t + aboard(u), 0);
    if (lost) news.push({ tick: month, text: you ? `${Math.round(lost)} of your troops went down with their transports` : `Your guns sank enemy transports with ${Math.round(lost)} troops aboard`, kind: you ? "bad" : "good" });
  };
  const homeOf = (cols: readonly Colony[]) => new Set(landedIn(cols).map((c) => c.planet));
  let myCols = e.colonies, myBridges = e.bridgeheads;
  const fought = new Set<number>();
  const battles: BattleRecord[] = [];
  let debris = e.debris ?? [];
  // battles over each planet, then who holds which orbits
  const againstMe = new Set<number>(), mySiege = new Map<number, Layer>();
  const held = new Map<string, Set<number>>(), theirSiege = new Map<string, Map<number, Layer>>();
  rivals = rivals.map((r) => {
    if (!atWar(r)) return r;
    const name = rivalName(r);
    const myUnits: Unit[] = [...mine, ...platformsOf(myCols), ...bridgeUnits({ bridgeheads: myBridges })], theirUnits: Unit[] = [...r.warships, ...platformsOf(r.colonies), ...bridgeUnits(r)];
    const res = battle(myUnits, theirUnits, homeOf(myCols), homeOf(r.colonies), (p) => ringSize(e, p));
    sunk(myUnits, res.a, true);
    sunk(theirUnits, res.b, false);
    for (const p of res.fought) fought.add(p);
    mine = res.a.filter(isShip).map(stripUnit);
    myCols = settlePlatforms(myCols, myUnits, res.a, g, true, news, month);
    myBridges = settleBridges(myBridges, res.a, g, true, news, month);
    const theirs = res.b.filter(isShip).map(stripUnit);
    const cols = settlePlatforms(r.colonies, theirUnits, res.b, g, false, news, month);
    const bridgeheads = settleBridges(r.bridgeheads, res.b, g, false, news, month);
    for (const f of res.fights) for (const u of [...f.a, ...f.b]) if (u.dmg >= u.hp) debris = addDebris(debris, f.planet, wreckOf(u.what), month);
    for (const f of res.fights) battles.push({ planet: f.planet, foe: r.id, mine: f.a, theirs: f.b, mineHome: homeOf(myCols).has(f.planet), theirHome: homeOf(r.colonies).has(f.planet) });
    for (const f of res.fights) news.push({ tick: month, text: `Battle over ${planetOf(g, f.planet)?.name ?? nameOf(g, f.system)} with the ${name}: you lost ${f.lostA}, they lost ${f.lostB}`, kind: f.lostA > f.lostB ? "bad" : f.lostB > f.lostA ? "good" : "info" });
    for (const s of heldAgainst(mine, theirs)) againstMe.add(s);
    held.set(r.id, heldAgainst(theirs, mine));
    for (const [p, l] of sieges(myCols, [...mine, ...platformsOf(myCols)], theirs)) minLayer(mySiege, p, l);
    theirSiege.set(r.id, sieges(cols, [...theirs, ...platformsOf(cols)], mine));
    return { ...r, warships: theirs, colonies: cols, bridgeheads };
  });
  // ships in low orbit over a colony they blockade from low orbit live off the raid
  const myForage = new Set([...theirSiege.values()].flatMap((m) => [...m].filter(([, l]) => l === 0).map(([p]) => p)));
  myCols = mendPlatforms(myCols, fought);
  rivals = rivals.map((r) => ({ ...r, colonies: mendPlatforms(r.colonies, fought) }));
  const me = sideMonth(g, { ...e, colonies: myCols, warships: mine, bridgeheads: myBridges }, againstMe, mySiege, myForage, month, true, news);
  rivals = rivals.map((r) => {
    const forage = new Set(atWar(r) ? [...mySiege].filter(([p, l]) => l === 0 && over(r.warships, p, 0).length).map(([p]) => p) : []);
    return sideMonth(g, r, held.get(r.id) ?? new Set(), theirSiege.get(r.id) ?? new Map(), forage, month, false, news);
  });
  // your fleets that were stopped pick up their trip where it was cut, once they get away
  const navy = resume.size ? me.navy.map((f) => (resume.has(f.id) ? { ...f, route: [resume.get(f.id)!, ...(f.route ?? [])] } : f)) : me.navy;
  for (const d of debris) if (!(e.debris ?? []).some((x) => x.planet === d.planet)) news.push({ tick: month, text: `Wreckage drifts over ${planetOf(g, d.planet)?.name ?? "?"}: mining ships can salvage it`, kind: "info" });
  return { ...me, navy, rivals, debris, battles: battles.length ? battles : undefined };
}

/** Flying warships inside a system in `held` (not where they left from or are going) stop there, in high orbit over
 *  their side's colony there (else the enemy's, else the first planet). Returns the ships, the systems, and for each
 *  fleet stopped where it was going. */
function intercept(g: Galaxy, ws: Warship[], held: Set<number>, own: readonly Colony[], enemy: readonly Colony[], month: number) {
  const at = new Set<number>(), resume = new Map<number, { system: number; planet?: number; layer?: Layer }>();
  if (!held.size) return { ws, at, resume };
  const out = ws.map((w) => {
    if (!flying(w) || w.to === w.at) return w;
    const s = systemNow(g, w, month);
    if (s === null || s === w.at || s === w.to || !held.has(s)) return w;
    at.add(s);
    if (w.fleet !== undefined && !w.joining && !resume.has(w.fleet)) resume.set(w.fleet, { system: w.to!, ...(w.dest !== undefined ? { planet: w.dest } : {}), layer: w.destLayer ?? 1 });
    const p: Warship = { id: w.id, at: s, hp: w.hp, planet: anchorIn(s, own, enemy), layer: 1 };
    if (w.cls) p.cls = w.cls;
    if (w.fleet !== undefined) p.fleet = w.fleet;
    if (w.joining) p.joining = true;
    if (w.load) p.load = w.load;
    return p;
  });
  return { ws: out, at, resume };
}

// ------------------------------------------------------------------ declaring war and peace
const rivalName = (r: Rival) => RIVALS.find((x) => x.id === r.id)?.name ?? r.id;
/** Relations stay within -100..100, rounded to hundredths. */
export const clampRel = (x: number) => Math.max(-100, Math.min(100, Math.round(x * 100) / 100));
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
    rivals: e.rivals.map((x) => (x.id === id ? { ...x, pact: false, threat: undefined, war: { since: e.month }, relation: clampRel(Math.min(x.relation, DIPLOMACY.hostile) - WAR.declarePenalty) } : x)),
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
/** A war the rival started is still in its siege months: no troop ships and no marches on you yet. */
export const besieging = (r: Rival, month: number) => !!r.war?.theirs && month - r.war.since < WAR.siege;
/** Whether a rival may start getting ready for war: not in the opening of the game, nor soon after meeting you. */
export const warReady = (e: Empire, r: Rival) => e.month >= WAR.opening && e.month - (r.metAt ?? 0) >= WAR.afterContact;
/** Its colony system fewest jumps from one of yours (it masses its fleet there). */
function stagingOf(g: Galaxy, r: Rival, mine: Set<number>): number {
  const hops = (s: number) => Math.min(...[...mine].map((m) => pathBetween(g, s, m).length || 99));
  return [...colonySystems(r.colonies)].sort((a, b) => hops(a) - hops(b) || a - b)[0];
}
/** The tribute a rival asks of you. */
export const tributeOf = (e: Empire) => WAR.tribute + WAR.tributePerColony * landedIn(e.colonies).length;
const seenAt = (e: Empire, s: number) => (e.known.includes(s) ? `in ${nameOf(e.galaxy, s)}` : "beyond your charts");
export function checkTribute(e: Empire, id: string): string | null {
  const r = e.rivals.find((x) => x.id === id);
  if (!r?.threat) return "They aren't asking for anything";
  if (e.credits < r.threat.tribute) return `Needs ¢${r.threat.tribute}`;
  return null;
}
/** Pay what a rival massing for war demands: it stands down, and relations ease above hostile. */
export function payTribute(e: Empire, id: string): Empire {
  const why = checkTribute(e, id);
  if (why) throw new Error(why);
  const r = e.rivals.find((x) => x.id === id)!;
  return {
    ...e,
    credits: Math.round((e.credits - r.threat!.tribute) * 100) / 100,
    rivals: e.rivals.map((x) => (x.id === id ? { ...x, threat: undefined, relation: clampRel(Math.max(x.relation, DIPLOMACY.hostile + WAR.tributeRelief)) } : x)),
    news: [...(e.news ?? []), { tick: e.month, text: `You paid the ${rivalName(r)} ¢${r.threat!.tribute}: they stood their fleet down`, kind: "info" as const }].slice(-30),
  };
}
/** Whether a rival wants (more) warships now. */
export const rivalArming = (r: Rival) => (atWar(r) || r.relation < WAR.aiArmBelow) && r.warships.filter(armed).length < WAR.aiFleet;

/** A rival decides on war and peace and moves its fleet: declare when hostile and armed, sue for peace when beaten,
 *  defend its own systems first, else strike your nearest colony system with everything it has parked. */
export function rivalWar(e: Empire, r: Rival, news: LogEntry[]): Rival {
  const g = e.galaxy, mine = colonySystems(e.colonies);
  let ws = r.warships;
  if (!r.war) {
    const hostile = r.met && r.relation < DIPLOMACY.hostile && mine.size > 0;
    let threat = r.threat;
    if (threat && !hostile) {
      news.push({ tick: e.month, text: `The ${rivalName(r)} stood their fleet down`, kind: "good" });
      threat = undefined;
    } else if (!threat && hostile && warReady(e, r)) {
      // the build-up: mass the fleet in the open at its system nearest you, and name a price
      threat = { at: e.month + WAR.warning, staging: stagingOf(g, r, mine), tribute: tributeOf(e) };
      news.push({ tick: e.month, text: `The ${rivalName(r)} are massing warships ${seenAt(e, threat.staging)} and demand ¢${threat.tribute}: pay, or war in about ${WAR.warning} months`, kind: "bad" });
    } else if (threat) {
      const massed = stationed(ws, threat.staging).length;
      if (e.month === threat.at - WAR.lastCall) news.push({ tick: e.month, text: `Last call: the ${rivalName(r)} will strike in ${WAR.lastCall} months unless you pay ¢${threat.tribute}`, kind: "bad" });
      if (e.month >= threat.at && massed >= WAR.aiReady) {
        news.push({ tick: e.month, text: `The ${rivalName(r)} declared war on you`, kind: "bad" });
        return { ...r, pact: false, threat: undefined, war: { since: e.month, theirs: true } };
      }
    }
    // at peace: the fleet sits at home, in high orbit over its first colony (or over its colony where it masses)
    const base = threat ? landedIn(r.colonies).find((c) => sysOf(c.planet) === threat!.staging) ?? r.colonies[0] : r.colonies[0];
    const home = base ? sysOf(base.planet) : null;
    for (const s of parkedSystems(ws)) if (home !== null && s !== home) ws = sendStack(g, ws, s, home, e.month, base.planet, 1);
    return { ...r, warships: ws, threat };
  }
  if (!ws.length && !r.war.suing && e.month - r.war.since >= WAR.minMonths) {
    // beaten in space: it asks for peace, and you choose when to accept (an invasion may be under way)
    news.push({ tick: e.month, text: `The ${rivalName(r)} sue for peace: accept on the galaxy map's faction list`, kind: "good" });
    return { ...r, war: { ...r.war, suing: true } };
  }
  const theirs = colonySystems(r.colonies);
  const enemyAt = parkedSystems(e.warships);
  const threatened = [...theirs].filter((s) => enemyAt.has(s));
  const parked = [...parkedSystems(ws)];
  const hopsTo = (a: number, b: number) => pathBetween(g, a, b).length - 1;
  if (threatened.length) {
    // defend in high orbit over the colony the enemy sits over (or the first one in that system)
    const guardAt = (t: number) => {
      const cs = landedIn(r.colonies).filter((c) => sysOf(c.planet) === t);
      return (cs.find((c) => over(e.warships, c.planet).length) ?? cs[0]).planet;
    };
    for (const s of parked) {
      const t = theirs.has(s) && enemyAt.has(s) ? s : [...threatened].sort((a, b) => hopsTo(s, a) - hopsTo(s, b))[0];
      ws = sendStack(g, ws, s, t, e.month, guardAt(t), 1);
    }
    return { ...r, warships: ws };
  }
  // strike: gather what is parked at home and go for your nearest, least defended colony system
  const atHome = parked.filter((s) => theirs.has(s));
  const ready = ws.filter((w) => !flying(w) && atHome.includes(w.at)).length;
  if (ready >= WAR.aiReady && mine.size) {
    const from = atHome[0];
    const guard = (s: number) => stationed(e.warships, s).length;
    const target = [...mine].sort((a, b) => guard(a) - guard(b) || hopsTo(from, a) - hopsTo(from, b))[0];
    // to your colony there: into high orbit to fight if your fleet is over it (Auto: they pincer it), else straight
    // down to low orbit (the siege: a blockade where they cover the ring, and troops can land)
    const at = landedIn(e.colonies).find((c) => sysOf(c.planet) === target)!.planet;
    for (const s of atHome) ws = sendStack(g, ws, s, target, e.month, at, over(e.warships, at).length ? 1 : 0);
  }
  // won the fight in high orbit over one of your colonies: down to low orbit to lay the siege
  const mineAt = new Set(landedIn(e.colonies).map((c) => c.planet));
  ws = ws.map((w) => (!flying(w) && layerOf(w) === 1 && mineAt.has(overPlanet(w)) && !over(e.warships, overPlanet(w)).length ? shiftLayer(w, overPlanet(w), 0) : w));
  return { ...r, warships: ws };
}
