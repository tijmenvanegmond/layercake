// War: warships, battles, blockades, interception and depot raids. Pure, like the rest of the rules.
//
// - Warships are built at a colony's shipyard (orbital goods, like every ship) and sit in stacks at a system.
//   Every ship always holds an orbit (Tijmen 2026-12-19): it sits over a planet, in one of its two orbit layers
//   (0 low, 1 high). Changing layer over the same planet is instant.
// - Trips (Tijmen 2026-12-24): a ship really flies to another body: it leaves orbit, crosses the system, and goes along
//   the lanes. A lane with a jump gate takes a month, one without takes very long (galaxy.ts laneMonths). Under way it is
//   in no orbit: nothing there can shoot it, and it does nothing. It can be sent elsewhere (steerShips). It arrives on
//   the side facing where it came from.
// - Battle: every month, over every planet where two sides at war both have warships (or defence platforms), each
//   deals WARSHIP.attack to the enemy there, high orbit first (it screens low orbit), weakest
//   ship first (WAR.defence more over a planet where its side has a colony). Simultaneous and deterministic.
// - A fleet alone over an enemy colony (no enemy ships or platforms left there) blockades it, as deep as it sits:
//   * high: freighters can't reach the depot (it no longer counts for the system);
//   * low: also the colony's shipyards wait, launches stop and raiders take WAR.raid of every good in the depot each month (and live off it).
// - Fleets in high orbit with no enemy warships anywhere in the system hold the system: the enemy's civilian ships
//   (freight, survey) there are destroyed, freighter hull and cargo included, and its new flights
//   route around it (galaxy.ts pathBetween with `avoid`). So a fleet either interdicts a system from high orbit or
//   squeezes one colony from low orbit.
// - Supply: a warship pays WARSHIP.upkeep a month from a depot of its side in its system or one lane away
//   (it repairs at home). A fleet blockading an enemy colony lives off the raid. Anything else loses hull to attrition.
// - Any two sides can be at war (ties.ts). Rivals only pick wars with people (you, or whoever plays another seat); they
//   arm when relations sour, declare when hostile and armed, defend their systems, strike, and sue for peace when beaten.
import { addDebris, wreckOf } from "./debris.ts";
import { DEFENCE, DIPLOMACY, LAYERS, RIVALS, SHIP_CLASSES, TROOPS, WAR, WARSHIP } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { LIFTABLE, ORBITAL_BY_ID, orbitals } from "./engine.ts";
import { gateRoad, laneNeighbours, pathBetween, pid, planetOf, sysOf } from "./galaxy.ts";
import { navMonths, navSegs, paceOf, reroute } from "./nav.ts";
import type { Trip } from "./nav.ts";
import type { Galaxy } from "./galaxy.ts";
import type { Colony, Empire, Faction, Flight, Rival } from "./empire.ts";
import type { GameState, Layer, LogEntry, NewsTopic, Resource, Troops, UnitId } from "./types.ts";
import { berth, ringSize } from "./berths.ts";
import { hullDef } from "./logistics.ts";
import { jumpReady } from "./jump.ts";
import { roadOpen } from "./offensives.ts";
import { asFoe, backFrom, facing, isPerson, knownTo, mainFoe, setTie, tieAfter, tieOf } from "./ties.ts";
import { atWarWith, factionOf, patchFaction, sideName } from "./factions.ts";
import { PLAYER } from "./trade.ts";
import { cameFrom, coverMask, entrySlot, inRange } from "./formations.ts";

export interface Warship {
  id: number;
  /** The system it is at (spooling up: still this one). */
  at: number;
  hp: number;
  /** Parked: the planet it sits over and its orbit layer (default high). A parked ship without a planet takes its
   *  side's colony in the system (else an enemy colony there, else the first planet) next month. */
  planet?: number;
  layer?: Layer;
  /** On a trip: the target system, when it set off and when it is there, the systems it passes through, and the planet
   *  and layer it goes to. */
  to?: number;
  depart?: number;
  arrive?: number;
  path?: number[];
  dest?: number;
  destLayer?: Layer;
  /** It really flies there (Tijmen 2026-12-24): it has left orbit, `from` this planet, and is nowhere until it arrives
   *  (`at` is still the system it left). On a trip without it: still in its slot in high orbit, setting off this month
   *  or (`jump`) charging a jump on fuel, which it makes at once (jump.ts). */
  flying?: true;
  from?: number;
  jump?: true;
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
  /** Colony ships: its survey drones are out (they go up over the first world it scouts, settlers.ts). */
  launched?: boolean;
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
/** On a trip: flying, or about to go. */
export const jumping = (w: Warship) => w.to !== undefined;
/** Between orbits: it holds none, sees and shoots nothing, and nothing shoots it. */
export const flying = (w: Warship) => !!w.flying;
/** A ship with guns (a transport has none: it doesn't hold a system, blockade or escort anyone). */
export const armed = (w: { cls?: ShipClass }) => classOf(w).attack > 0;
export const isTransport = (w: { cls?: ShipClass }) => w.cls === "transport";
export const isColonyShip = (w: { cls?: ShipClass }) => w.cls === "colony";
/** Seats one of each kind of troops takes aboard a transport (TROOPS). */
export const SEATS = Object.fromEntries(TROOPS.map((t) => [t.id, t.seats])) as Record<UnitId, number>;
/** Seats taken aboard a transport. */
export const aboard = (w: Warship) => (w.load ? w.load.units + Object.entries(w.load.troops).reduce((t, [k, v]) => t + (v ?? 0) * SEATS[k as UnitId], 0) : 0);
export const layerOf = (w: Warship): Layer => w.layer ?? 1;
/** The planet a ship in orbit sits over (one not yet placed counts as over the system's first planet; -1: flying). */
export const overPlanet = (w: Warship) => (w.flying ? -1 : w.planet ?? pid(w.at, 0));
/** Warships parked over a planet (optionally in one layer). */
export const over = (ws: readonly Warship[], planet: number, layer?: Layer) =>
  ws.filter((w) => overPlanet(w) === planet && (layer === undefined || layerOf(w) === layer));
/** Warships in orbit in a system (those charging a jump are still there). */
export const stationed = (ws: readonly Warship[], s: number) => ws.filter((w) => w.at === s && !w.flying);
/** Systems with ships of these that are free to go. */
const idleSystems = (ws: readonly Warship[]) => new Set(ws.filter((w) => !jumping(w)).map((w) => w.at));
const presentIn = (ws: readonly Warship[]) => new Set(ws.filter((w) => !w.flying).map((w) => w.at));
const landedIn = (cols: readonly Colony[]) => cols.filter((c) => c.state.phase === "colony");
const colonySystems = (cols: readonly Colony[]) => new Set(landedIn(cols).map((c) => sysOf(c.planet)));
export const atWar = (r: Rival) => !!r.war;
const nameOf = (g: Galaxy, s: number) => g.systems[s]?.name ?? "?";

// ------------------------------------------------------------------ moving fleets
const perHopOf = (ships: readonly { cls?: ShipClass }[]) => SHIP_CLASSES.frigate.perHop * paceOf(ships);
/** The way ships of these classes fly between two systems. */
export const wayOf = (g: Galaxy, a: number, b: number, ships: readonly { cls?: ShipClass }[] = []) => pathBetween(g, a, b, [], perHopOf(ships));
/** Months these ships fly between two systems, from planet `from` to planet `to` when known (out to the jump point, along
 *  the lanes and across the systems on the way, in to the planet; see nav.ts), one at least. Over the same planet (or
 *  within a system, planets unknown): 0. They keep together, at the slowest one's pace. */
export function fleetTime(g: Galaxy, a: number, b: number, ships: readonly { cls?: ShipClass }[] = [], from?: number, to?: number): number {
  if (a === b && (from === undefined || to === undefined || from === to)) return 0;
  return Math.max(1, navMonths(navSegs(g, wayOf(g, a, b, ships), from, to, ships).total, a === b));
}

/** Where a side's unplaced ships park in a system: over its own colony there, else an enemy colony, else the first planet. */
export function anchorIn(s: number, own: readonly Colony[], enemy: readonly Colony[]): number {
  const here = (cols: readonly Colony[]) => landedIn(cols).find((c) => sysOf(c.planet) === s)?.planet;
  return here(own) ?? here(enemy) ?? pid(s, 0);
}
const placed = (ws: Warship[], own: readonly Colony[], enemy: readonly Colony[]) =>
  ws.map((w) => (w.planet !== undefined ? w : { ...w, planet: anchorIn(w.at, own, enemy), layer: layerOf(w) }));

/** Why the ships over `from` (in that layer) can't move to `planet` in `layer`, or null. Over the same planet it is
 *  instant; to another body of the system they jump. */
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
  if (from !== planet) return { ...e, warships: jumpShips(e.galaxy, e.warships, new Set(over(e.warships, from, fromLayer).filter((w) => !jumping(w)).map((w) => w.id)), sysOf(planet), e.month, planet, layer) };
  return berth({ ...e, warships: e.warships.map((w) => (!jumping(w) && overPlanet(w) === from && layerOf(w) === fromLayer ? shiftLayer(w, planet, layer) : w)) });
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
  return null;
}
/** Every warship parked at `from` jumps to `to` (as one stack), to park over `planet` (default: your colony there,
 *  else an enemy colony) in high orbit. */
export function moveFleet(e: Empire, from: number, to: number, planet?: number): Empire {
  const why = checkMove(e, from, to);
  if (why) throw new Error(why);
  return { ...e, warships: sendStack(e.galaxy, e.warships, from, to, e.month, planet) };
}
function sendStack(g: Galaxy, ws: Warship[], from: number, to: number, month: number, dest?: number, destLayer?: Layer): Warship[] {
  const ids = new Set(ws.filter((w) => !jumping(w) && w.at === from).map((w) => w.id));
  return jumpShips(g, ws, ids, to, month, dest ?? (from === to ? ws.find((w) => ids.has(w.id))?.planet : undefined), destLayer);
}
/** Ships `ids` (in orbit in one system) set off for `to`, over `dest` (default: placed on arrival) in `destLayer`
 *  (default high). Over the planet they are over already they just change layer, at once. Else they climb to high orbit,
 *  leave it with the month (liftOff) and are there after fleetTime months, as one group at the slowest one's pace. */
export function jumpShips(g: Galaxy, ws: Warship[], ids: Set<number>, to: number, month: number, dest?: number, destLayer: Layer = 1): Warship[] {
  const group = ws.filter((w) => ids.has(w.id) && !jumping(w)), lead = group[0];
  if (!lead) return ws;
  const from = overPlanet(lead), path = wayOf(g, lead.at, to, group), arrive = month + fleetTime(g, lead.at, to, group, from, dest);
  return ws.map((w) => {
    if (!ids.has(w.id) || jumping(w)) return w;
    if (w.at === to && (dest === undefined || dest === overPlanet(w))) return shiftLayer(w, overPlanet(w), destLayer);
    const { goal: _g, ...rest } = layerOf(w) === 1 ? w : shiftLayer(w, overPlanet(w), 1);
    const out: Warship = { ...rest, to, depart: month, arrive, path, destLayer };
    if (dest !== undefined) out.dest = dest;
    return out;
  });
}
/** Ships `ids`, wherever they are, set a new course for `to`: from orbit (jumpShips), or on from the spot they are at. */
export function steerShips(g: Galaxy, all: Warship[], ids: Set<number>, to: number, month: number, dest?: number, destLayer: Layer = 1): Warship[] {
  const ws = all.map((w) => (ids.has(w.id) ? stayPut(w) : w)), group = ws.filter((w) => ids.has(w.id) && jumping(w)), lead = group[0];
  if (!lead) return jumpShips(g, ws, ids, to, month, dest, destLayer);
  const t = reroute(g, tripOf(lead), to, dest, group, month);
  return jumpShips(g, ws, ids, to, month, dest, destLayer).map((w) => {
    if (!group.some((x) => x.id === w.id)) return w;
    const { from: _f, dest: _d, ...rest } = w;
    return { ...rest, at: t.path[0], to, depart: t.depart, arrive: t.arrive, path: [...t.path], destLayer, ...(t.from !== undefined ? { from: t.from } : {}), ...(dest !== undefined ? { dest } : {}) };
  });
}
/** A ship's trip, for nav.ts. */
export const tripOf = (w: Warship): Trip => ({ path: w.path?.length ? w.path : [w.at, w.to!], from: w.from ?? w.planet, dest: w.dest, depart: w.depart ?? 0, arrive: w.arrive ?? 0 });
/** Call off a trip: a ship still in orbit stays there. One already on its way flies on (steerShips turns it round). */
export function stayPut(w: Warship): Warship {
  if (w.flying) return w;
  const { to: _t, depart: _d, arrive: _a, path: _p, dest: _de, destLayer: _l, jump: _j, ...rest } = w;
  return rest;
}
/** Ships that set off last month leave orbit once this month's battles are fought: nobody slips away from under the guns. */
function liftOff(ws: Warship[], month: number): Warship[] {
  return ws.map((w) => {
    if (!jumping(w) || w.flying || w.jump || (w.depart ?? 0) >= month) return w;
    const { planet: _p, layer: _l, slot: _s, came: _c, ...rest } = w;
    return { ...rest, from: overPlanet(w), flying: true };
  });
}
/** Ships whose trip is over are there: over their target planet (if set) on the side facing where they came from, in
 *  high orbit (or as told). */
function land(ws: Warship[], month: number): Warship[] {
  return ws.map((w) => {
    if (!jumping(w) || (w.arrive ?? 0) > month) return w;
    const out: Warship = { id: w.id, at: w.to!, hp: w.hp, layer: w.destLayer ?? 1 };
    if (w.cls) out.cls = w.cls;
    if (w.dest !== undefined) out.planet = w.dest;
    if (w.fleet !== undefined) out.fleet = w.fleet;
    if (w.joining) out.joining = true;
    if (w.load) out.load = w.load;
    if (w.drop !== undefined) out.drop = w.drop;
    if (w.launched) out.launched = true;
    const c = cameFrom(w);
    if (c !== undefined) out.came = c;
    return out;
  });
}
/** Ships that came in this month take the slot facing where they came from, as one stack (high orbit; low orbit
 *  ships take their slots in berths.ts). */
function seat(e: Empire, ws: Warship[]): Warship[] {
  return ws.map((w) => {
    if (w.came === undefined || jumping(w) || w.planet === undefined) return w;
    const n = ringSize(e, w.planet);
    // into low orbit it comes in there too, and walks to a slot of its own (berths.ts)
    return n ? { ...w, slot: entrySlot(e.galaxy, n, w.planet, w.came), ...(layerOf(w) === 0 ? { goal: -1 } : {}) } : w;
  });
}

// ------------------------------------------------------------------ battles
/** One unit in a battle, for showing it: what it is (ship class or orbital id), its hull before, the damage it took
 *  (dmg >= hp: destroyed) and what it dealt a month. Platforms carry the block they sit over. */
export interface Fighter { id: number; what: string; layer: Layer; hp: number; max: number; dmg: number; attack: number; block?: number;
  /** Ships: the slot it sat over. Every unit: the enemy units it fired at this month (its contact edge); a battleship
   *  that fired its salvo this month. */
  slot?: number; foes?: number[]; salvo?: true }
/** A month's battle over one planet you fought at, for the orbit show (ui/battle.ts): your side and theirs. */
export interface BattleRecord { planet: number; foe: string; mine: Fighter[]; theirs: Fighter[]; mineHome: boolean; theirHome: boolean }
/** Something that fights over a planet: a warship, or a station with guns (`platform`: the colony, slot and station). */
export type Unit = Warship & { platform?: { colony: number; block: number; id: string } };
/** Full hull and damage a month of a unit. */
export const unitHp = (u: Unit) => (u.platform ? (ORBITAL_BY_ID[u.platform.id]?.guns?.hp ?? 0) : maxHp(u));
/** Does it fight back? */
const shoots = (u: Unit) => !!u.platform || armed(u);
export const unitAttack = (u: Unit) => (u.platform ? (ORBITAL_BY_ID[u.platform.id]?.guns?.attack ?? 0) : classOf(u).attack);

/** A side's armed stations (Defence Station, Bastion) as units (negative ids), over each of its landed colonies. */
export function platformsOf(cols: readonly Colony[]): Unit[] {
  return landedIn(cols).flatMap((c) => orbitals(c.state.orbit).filter((o) => ORBITAL_BY_ID[o.id]?.guns).map((o) => ({
    id: -(c.planet * 1000 + o.block * 3 + o.layer + 1), at: sysOf(c.planet), planet: c.planet, layer: o.layer,
    hp: ORBITAL_BY_ID[o.id].guns!.hp - (c.state.orbitDamage?.[`${o.block}-${o.layer}`] ?? 0), platform: { colony: c.planet, block: o.block, id: o.id } })));
}

/** One month of battle over every planet where both sides have units. Each unit deals WAR.pace of its attack, so a
 *  fight lasts months, and fires only at enemies it sees within reach of its slot (formations.ts inRange; `ringOf`
 *  gives the planet's ring size, 0: everyone reaches everyone), the highest layer first (it screens low orbit), then
 *  the weakest, so spread-out fleets fight at their edges. A battleship instead fires a salvo every `salvo` months
 *  (`month` sets the beat, staggered by ship), that many months' worth at once, at the heaviest enemy anywhere over
 *  the planet. A battle is only fought where somebody fires. `aHome`/`bHome`: planets where that side has a colony
 *  (it hits harder). */
export function battle<A extends Unit, B extends Unit>(a: A[], b: B[], aHome: Set<number>, bHome: Set<number>, ringOf: (planet: number) => number = () => 0, month = 0) {
  const fights: { system: number; planet: number; lostA: number; lostB: number; a: Fighter[]; b: Fighter[] }[] = [];
  const spots = (ws: Unit[]) => new Set(ws.map(overPlanet));
  const pb = spots(b);
  const hitA = new Map<number, number>(), hitB = new Map<number, number>(), foes = new Map<Unit, number[]>(), salvos = new Set<Unit>();
  const shoot = (from: Unit[], at: Unit[], hit: Map<number, number>, mult: number, n: number) => {
    let any = false;
    for (const s of [...from].sort((x, y) => x.id - y.id)) {
      const salvo = s.platform ? undefined : classOf(s).salvo;
      if (salvo && (month + s.id) % salvo !== 0) continue; // loading its next salvo
      let dmg = unitAttack(s) * mult * WAR.pace * (salvo ?? 1);
      if (dmg <= 0) continue;
      const left = (t: Unit) => t.hp - (hit.get(t.id) ?? 0);
      // the guns go for what fights back first: transports are shot at once the escort is gone (or out of reach);
      // a salvo goes over the horizon at the heaviest hull
      const ts = salvo ? at.filter((t) => left(t) > 0).sort((x, y) => left(y) - left(x) || x.id - y.id)
        : at.filter((t) => left(t) > 0 && inRange(n, s, t)).sort((x, y) => layerOf(y) - layerOf(x) || +!shoots(x) - +!shoots(y) || left(x) - left(y) || x.id - y.id);
      if (salvo && ts.length) salvos.add(s);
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
    const A = a.filter((w) => overPlanet(w) === p), B = b.filter((w) => overPlanet(w) === p);
    if (!A.some((w) => !w.platform) && !B.some((w) => !w.platform)) continue; // platforms alone don't duel
    const n = ringOf(p);
    // both sides fire at once: each picks its targets from the hull they had at the start of the month
    const firedB = shoot(A, B, hitB, aHome.has(p) ? 1 + WAR.defence : 1, n);
    const firedA = shoot(B, A, hitA, bHome.has(p) ? 1 + WAR.defence : 1, n);
    if (!firedA && !firedB) continue; // nobody within reach of anybody: no battle yet
    const snap = (ws: Unit[], hit: Map<number, number>): Fighter[] => ws.map((w) => ({ id: w.id, what: w.platform ? w.platform.id : w.cls ?? "frigate", layer: layerOf(w),
      hp: w.hp, max: unitHp(w), dmg: Math.min(w.hp, hit.get(w.id) ?? 0), attack: unitAttack(w), ...(w.platform ? { block: w.platform.block } : w.slot !== undefined ? { slot: w.slot } : {}),
      ...(foes.get(w)?.length ? { foes: [...new Set(foes.get(w))] } : {}), ...(salvos.has(w) ? { salvo: true } : {}) }));
    fights.push({ system: sysOf(p), planet: p, lostA: lost(A, hitA), lostB: lost(B, hitB), a: snap(A, hitA), b: snap(B, hitB) });
  }
  const after = <T extends Unit>(ws: T[], hit: Map<number, number>) => ws.map((w) => (hit.has(w.id) ? { ...w, hp: Math.round((w.hp - hit.get(w.id)!) * 100) / 100 } : w)).filter((w) => w.hp > 0);
  return { a: after(a, hitA), b: after(b, hitB), fights, fought: new Set(fights.map((f) => f.planet)) };
}
/** Systems where `theirs` has warships parked in high orbit and `mine` has no warships at all: they hold those
 *  systems against me (my civilian ships there are caught, and my flights route around them). */
export function heldAgainst(mine: readonly Warship[], theirs: readonly Warship[]): Set<number> {
  const me = presentIn(mine.filter(armed));
  return new Set(theirs.filter((w) => armed(w) && layerOf(w) === 1 && !me.has(w.at)).map((w) => w.at));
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
    if (lostN) news.push({ tick: month, topic: "war", at: { planet: c.planet }, text: you ? `${lostN} defence platform${lostN > 1 ? "s" : ""} over ${planetOf(g, c.planet)?.name ?? "?"} destroyed` : `Your fleet destroyed ${lostN} enemy defence platform${lostN > 1 ? "s" : ""} over ${planetOf(g, c.planet)?.name ?? "?"}`, kind: you ? "bad" : "good" });
    const state: GameState = { ...c.state, orbit, orbitDamage };
    return { ...c, state };
  });
}

// ------------------------------------------------------------------ one side's month
/** Which system a flight is in right now (along its path). */
export function flightSystem(f: Flight, month: number): number {
  const p = f.path?.length && !(f.jump && month < f.arrive) ? f.path : [sysOf(f.from)];
  const t = Math.min(1, Math.max(0, (month - f.depart) / Math.max(1, f.arrive - f.depart)));
  return p[Math.round(t * (p.length - 1))];
}

/**
 * The war's effect on one side for a month: blockades (and raids) on its colonies in `siege` (planet -> the lowest
 * layer the enemy holds there), its civilian flights caught in `held` systems, its routing around `held`, and its
 * warships' supply. `foraging`: planets where this side's fleet sits in low orbit over an enemy colony it blockades
 * (the ships there live off the raid). `yours`: what of it your own fleets do, when others are at war with this side
 * too (the news only tells you about that; without it everything is yours).
 */
export function sideMonth<S extends Side>(g: Galaxy, side: S, held: Set<number>, siege: Map<number, Layer>, foraging: Set<number>, month: number, you: boolean, news: LogEntry[], yours?: { siege: Map<number, Layer>; held: Set<number> }): S {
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
    if (was !== sg && (!yours || yours.siege.has(c.planet))) news.push(you
      ? { tick: month, topic: "war", at: { planet: c.planet }, text: blockaded ? `${pname(c.planet)} is blockaded ${depth(sg!)}` : `The blockade of ${pname(c.planet)} is lifted`, kind: blockaded ? "bad" : "good" }
      : { tick: month, topic: "war", at: { planet: c.planet }, text: blockaded ? `Your fleet blockades ${pname(c.planet)} from ${LAYERS[sg!].name.toLowerCase()}` : `Your blockade of ${pname(c.planet)} ended`, kind: blockaded ? "good" : "info" });
    if (!blockaded) { const { siege: _s, ...state } = c.state; return { ...c, state: { ...state, blockaded: false } }; }
    const orbitStock = { ...c.state.orbitStock };
    if (sg === 0) for (const k of LIFTABLE) orbitStock[k] = Math.round(orbitStock[k] * (1 - WAR.raid) * 100) / 100;
    return { ...c, state: { ...c.state, blockaded: true, siege: sg, orbitStock } };
  });
  // civilian ships caught in an enemy-held system
  const lostHulls = new Set<number>(), armoured = new Set(side.hulls.filter((h) => hullDef(h).armoured).map((h) => h.id));
  const fleet = side.fleet.filter((f) => {
    if (f.depart > month || !held.has(flightSystem(f, month)) || (f.hull !== undefined && armoured.has(f.hull))) return true;
    if (f.hull !== undefined) lostHulls.add(f.hull);
    if (yours && !yours.held.has(flightSystem(f, month))) return false;
    const where = nameOf(g, flightSystem(f, month));
    const what = f.kind === "trade" ? `trader${f.cargo ? ` with ${f.cargo.amount} ${f.cargo.resource}` : ""}` : f.kind === "freight" ? `freighter with ${f.cargo?.amount ?? 0} ${f.cargo?.resource ?? "cargo"}` : "survey ship";
    news.push(you ? { tick: month, topic: "war", at: { sys: flightSystem(f, month) }, text: `Your ${what} was destroyed by an enemy fleet at ${where}`, kind: "bad" }
      : { tick: month, topic: "war", at: { sys: flightSystem(f, month) }, text: `Your fleet at ${where} caught an enemy ${what}`, kind: "good" });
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
  let starved = 0, starvedAt: number | undefined;
  const warships = side.warships.flatMap((w) => {
    if (jumping(w)) return [w]; // supplied for the trip, like any ship setting off
    if (layerOf(w) === 0 && foraging.has(overPlanet(w))) return [w];
    const c = classOf(w);
    if (home.has(w.at) && pay(w.at, c.upkeep)) return [{ ...w, hp: Math.min(c.hp, w.hp + c.repair + (docks.get(overPlanet(w)) ?? 0)) }];
    const near = laneNeighbours(g, w.at).filter((s) => home.has(s));
    if (near.some((s) => pay(s, c.upkeep))) return [w];
    if (isColonyShip(w)) return [w]; // it lives off its own stores
    const hp = w.hp - WARSHIP.attrition;
    if (hp <= 0) { starved++; starvedAt ??= w.at; return []; }
    return [{ ...w, hp }];
  });
  if (starved && you) news.push({ tick: month, topic: "war", at: { sys: starvedAt }, text: `${starved} warship${starved > 1 ? "s" : ""} lost to attrition: out of supply`, kind: "bad" });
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
  const landedAll = [e, ...e.rivals].map((s) => land(s.warships, month));
  // ships under way are out of it: they are nowhere until they arrive
  let mine = landedAll[0].filter((w) => !flying(w));
  let rivals = e.rivals.map((r, i) => ({ ...r, warships: landedAll[i + 1].filter((w) => !flying(w)) }));
  if (!mine.length && !rivals.some((r) => r.warships.length || r.avoid?.length) && !e.avoid.length
    && !e.colonies.some((c) => c.state.blockaded) && !rivals.some((r) => r.colonies.some((c) => c.state.blockaded))) {
    const none = new Set<number>();
    return { ...e, warships: landedAll[0], battles: undefined, colonies: mendPlatforms(e.colonies, none), rivals: e.rivals.map((r, i) => ({ ...r, warships: landedAll[i + 1], colonies: mendPlatforms(r.colonies, none) })) };
  }
  const foesOf = new Map([PLAYER, ...rivals.map((r) => r.id)].map((id) => [id, [PLAYER, ...rivals.map((r) => r.id)].filter((x) => atWarWith(e, id, x))]));
  const enemyCols = (id: string) => foesOf.get(id)!.flatMap((x) => factionOf(e, x)!.colonies);
  mine = seat(e, placed(mine, e.colonies, enemyCols(PLAYER)));
  rivals = rivals.map((r) => ({ ...r, warships: seat(e, placed(r.warships, r.colonies, enemyCols(r.id))) }));
  // transports that went down took their troops with them
  const sunk = (before: readonly Unit[], after: readonly Unit[], you: boolean) => {
    const left = new Set(after.map((u) => u.id));
    const gone = before.filter((u) => !u.platform && !left.has(u.id) && aboard(u) > 0), lost = gone.reduce((t, u) => t + aboard(u), 0);
    if (lost) news.push({ tick: month, topic: "war", at: { planet: overPlanet(gone[0]) }, text: you ? `${Math.round(lost)} of your troops went down with their transports` : `Your guns sank enemy transports with ${Math.round(lost)} troops aboard`, kind: you ? "bad" : "good" });
    // and so did colonists
    for (const u of before) if (!u.platform && isColonyShip(u) && !left.has(u.id)) news.push({ tick: month, topic: "war", at: { planet: overPlanet(u) }, text: `${you ? "Your" : "An enemy"} colony ship was destroyed over ${planetOf(g, overPlanet(u))?.name ?? "?"} with everyone aboard`, kind: you ? "bad" : "good" });
  };
  const homeOf = (cols: readonly Colony[]) => new Set(landedIn(cols).map((c) => c.planet));
  let myCols = e.colonies;
  const fought = new Set<number>();
  const battles: BattleRecord[] = [];
  let debris = e.debris ?? [];
  // battles over each planet, then who holds which orbits
  const againstMe = new Set<number>(), mySiege = new Map<number, Layer>();
  const held = new Map<string, Set<number>>(), theirSiege = new Map<string, Map<number, Layer>>();
  rivals = rivals.map((r) => {
    if (!atWar(r)) return r;
    const name = rivalName(r);
    const myUnits: Unit[] = [...mine, ...platformsOf(myCols)], theirUnits: Unit[] = [...r.warships, ...platformsOf(r.colonies)];
    const res = battle(myUnits, theirUnits, homeOf(myCols), homeOf(r.colonies), (p) => ringSize(e, p), month);
    sunk(myUnits, res.a, true);
    sunk(theirUnits, res.b, false);
    for (const p of res.fought) fought.add(p);
    mine = res.a.filter(isShip).map(stripUnit);
    myCols = settlePlatforms(myCols, myUnits, res.a, g, true, news, month);
    const theirs = res.b.filter(isShip).map(stripUnit);
    const cols = settlePlatforms(r.colonies, theirUnits, res.b, g, false, news, month);
    for (const f of res.fights) for (const u of [...f.a, ...f.b]) if (u.dmg >= u.hp) debris = addDebris(debris, f.planet, wreckOf(u.what), month);
    for (const f of res.fights) battles.push({ planet: f.planet, foe: r.id, mine: f.a, theirs: f.b, mineHome: homeOf(myCols).has(f.planet), theirHome: homeOf(r.colonies).has(f.planet) });
    // battles run for months: news when ships go down, and when one begins
    for (const f of res.fights) if (f.lostA || f.lostB || !(e.battles ?? []).some((b) => b.planet === f.planet)) news.push({ tick: month, topic: "war", at: { planet: f.planet }, text: f.lostA || f.lostB ? `Battle over ${planetOf(g, f.planet)?.name ?? nameOf(g, f.system)} with the ${name}: you lost ${f.lostA}, they lost ${f.lostB}` : `Battle begins over ${planetOf(g, f.planet)?.name ?? nameOf(g, f.system)} with the ${name}`, kind: f.lostA > f.lostB ? "bad" : f.lostB > f.lostA ? "good" : "info" });
    for (const s of heldAgainst(mine, theirs)) againstMe.add(s);
    held.set(r.id, heldAgainst(theirs, mine));
    for (const [p, l] of sieges(myCols, [...mine, ...platformsOf(myCols)], theirs)) minLayer(mySiege, p, l);
    theirSiege.set(r.id, sieges(cols, [...theirs, ...platformsOf(cols)], mine));
    return { ...r, warships: theirs, colonies: cols };
  });
  // rivals at war with each other (one of them a person's seat, or both): the same, with no news of it for you
  const yours = new Map(rivals.map((r) => [r.id, { siege: theirSiege.get(r.id) ?? new Map<number, Layer>(), held: held.get(r.id) ?? new Set<number>() }]));
  for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
    if (!foesOf.get(rivals[i].id)!.includes(rivals[j].id)) continue;
    const a = rivals[i], b = rivals[j], ua: Unit[] = [...a.warships, ...platformsOf(a.colonies)], ub: Unit[] = [...b.warships, ...platformsOf(b.colonies)];
    const res = battle(ua, ub, homeOf(a.colonies), homeOf(b.colonies), (p) => ringSize(e, p), month);
    for (const p of res.fought) fought.add(p);
    const wa = res.a.filter(isShip).map(stripUnit), wb = res.b.filter(isShip).map(stripUnit);
    const ca = settlePlatforms(a.colonies, ua, res.a, g, false, [], month), cb = settlePlatforms(b.colonies, ub, res.b, g, false, [], month);
    for (const f of res.fights) for (const u of [...f.a, ...f.b]) if (u.dmg >= u.hp) debris = addDebris(debris, f.planet, wreckOf(u.what), month);
    rivals = rivals.map((r, k) => (k === i ? { ...r, warships: wa, colonies: ca } : k === j ? { ...r, warships: wb, colonies: cb } : r));
    for (const [id, own, other, cols] of [[a.id, wa, wb, ca], [b.id, wb, wa, cb]] as const) {
      held.set(id, new Set([...(held.get(id) ?? []), ...heldAgainst(own, other)]));
      const sg = new Map(theirSiege.get(id) ?? []);
      for (const [p, l] of sieges(cols, [...own, ...platformsOf(cols)], other)) minLayer(sg, p, l);
      theirSiege.set(id, sg);
    }
  }
  // ships in low orbit over a colony they blockade from low orbit live off the raid
  const myForage = new Set([...theirSiege.values()].flatMap((m) => [...m].filter(([, l]) => l === 0).map(([p]) => p)));
  myCols = mendPlatforms(myCols, fought);
  rivals = rivals.map((r) => ({ ...r, colonies: mendPlatforms(r.colonies, fought) }));
  const me = sideMonth(g, { ...e, colonies: myCols, warships: mine }, againstMe, mySiege, myForage, month, true, news);
  rivals = rivals.map((r) => {
    const foes = foesOf.get(r.id)!, forage = new Set(foes.flatMap((id) => [...(id === PLAYER ? mySiege : theirSiege.get(id) ?? new Map<number, Layer>())])
      .filter(([p, l]) => l === 0 && over(r.warships, p, 0).length).map(([p]) => p));
    return sideMonth(g, r, held.get(r.id) ?? new Set(), theirSiege.get(r.id) ?? new Map(), forage, month, false, news, foes.some((id) => id !== PLAYER) ? yours.get(r.id) : undefined);
  });
  for (const d of debris) if (!(e.debris ?? []).some((x) => x.planet === d.planet)) news.push({ tick: month, topic: "ships", at: { planet: d.planet }, text: `Wreckage drifts over ${planetOf(g, d.planet)?.name ?? "?"}: mining ships can salvage it`, kind: "info" });
  /** With the ones under way back in their place in the list. */
  const whole = (all: readonly Warship[], here: readonly Warship[]) => { const at = new Map(here.map((w) => [w.id, w])); return liftOff(all.flatMap((w) => (flying(w) ? [w] : at.get(w.id) ?? [])), month); };
  return { ...me, warships: whole(landedAll[0], me.warships), rivals: rivals.map((r, i) => ({ ...r, warships: whole(landedAll[i + 1], r.warships) })), debris, battles: battles.length ? battles : undefined };
}

// ------------------------------------------------------------------ declaring war and peace
const rivalName = (r: Rival) => RIVALS.find((x) => x.id === r.id)?.name ?? r.id;
/** Relations stay within -100..100, rounded to hundredths. */
export const clampRel = (x: number) => Math.max(-100, Math.min(100, Math.round(x * 100) / 100));
const strengthOf = (ws: readonly Warship[]) => ws.filter(armed).reduce((t, w) => t + w.hp, 0);

const telling = (e: Empire, side: string, text: string, kind: LogEntry["kind"], topic?: NewsTopic) => ({ ...e, news: [...(e.news ?? []), { tick: e.month, topic, at: { side }, text, kind }].slice(-30) });
const Named = (id: string) => sideName(id).replace(/^the/, "The");
/** The orders below are yours, or side `by`'s (another player's seat, or a rival). News only reaches you. */
export function checkDeclare(e: Empire, id: string, by = PLAYER): string | null {
  const t = tieOf(e, by, id);
  if (!t.met) return "You haven't met them";
  if (t.war) return "Already at war";
  return null;
}
export function declareWar(e: Empire, id: string, by = PLAYER): Empire {
  const why = checkDeclare(e, id, by);
  if (why) throw new Error(why);
  const t = tieOf(e, by, id);
  const next = setTie(e, by, id, { ...t, pact: false, offer: undefined, threat: undefined, war: { since: e.month, by }, relation: clampRel(Math.min(t.relation, DIPLOMACY.hostile) - WAR.declarePenalty) });
  return by === PLAYER ? telling(next, id, `You declared war on ${sideName(id)}`, "bad", "war") : warNews(next, by, id);
}
/** Someone declared war: on you, or on a side you both know of. */
function warNews(e: Empire, by: string, on: string): Empire {
  if (on === PLAYER) return telling(e, by, `${Named(by)} declared war on you`, "bad", "war");
  return tieOf(e, PLAYER, by).met && tieOf(e, PLAYER, on).met ? telling(e, by, `${Named(by)} declared war on ${sideName(on)}`, "info") : e;
}
/** Why a rival won't take peace right now, or null if it will. (A person decides for themselves: you can always ask.) */
export function checkPeace(e: Empire, id: string, by = PLAYER): string | null {
  const t = tieOf(e, by, id);
  if (!t.war) return "You aren't at war with them";
  const months = e.month - t.war.since;
  if (t.war.suing === id) return null;
  if (t.war.suing === by) return "You asked for peace: it is up to them";
  if (months < WAR.minMonths) return `They won't talk for another ${WAR.minMonths - months} months`;
  if (isPerson(e, id)) return null;
  if (months < WAR.weary && strengthOf(factionOf(e, id)!.warships) > strengthOf(factionOf(e, by)!.warships)) return "They think they are winning";
  return null;
}
export function makePeace(e: Empire, id: string, by = PLAYER): Empire {
  const t = tieOf(e, by, id), next = setTie(e, by, id, { ...t, war: null, relation: Math.max(t.relation, WAR.peaceRelation) });
  return by === PLAYER || id === PLAYER ? telling(next, by === PLAYER ? id : by, `Peace with ${sideName(by === PLAYER ? id : by)}`, "good") : next;
}
/** Offer peace, or accept it. A rival that would take it does at once; a person gets the offer and has to offer it back. */
export function offerPeace(e: Empire, id: string, by = PLAYER): Empire {
  const why = checkPeace(e, id, by);
  if (why) throw new Error(why);
  const t = tieOf(e, by, id);
  if (!isPerson(e, id) || t.war!.suing === id) return makePeace(e, id, by);
  const next = setTie(e, by, id, { ...t, war: { ...t.war!, suing: by } });
  return by === PLAYER ? telling(next, id, `You asked ${sideName(id)} for peace`, "info") : id === PLAYER ? telling(next, by, `${Named(by)} ask for peace`, "good") : next;
}

// ------------------------------------------------------------------ the rivals' war plans
/** A war the rival started is still in its siege months: no troop ships and no marches on you yet. */
export const besieging = (r: Rival, month: number) => !!r.war?.theirs && month - r.war.since < WAR.siege;
/** Whether a rival may start getting ready for war: not in the opening of the game, nor soon after meeting you. */
export const warReady = (e: Empire, r: Rival) => e.month >= WAR.opening && e.month - (r.metAt ?? 0) >= WAR.afterContact;
/** Its colony system fewest jumps from one of yours (it masses its fleet there). */
function stagingOf(g: Galaxy, r: Rival, mine: Set<number>): number {
  const hops = (s: number) => Math.min(...[...mine].map((m) => gateRoad(g, s, m).length || 99));
  return [...colonySystems(r.colonies)].sort((a, b) => hops(a) - hops(b) || a - b)[0];
}
/** The tribute a rival asks of you. */
export const tributeOf = (e: Empire) => WAR.tribute + WAR.tributePerColony * landedIn(e.colonies).length;
const seenAt = (e: Empire, s: number) => (e.known.includes(s) ? `in ${nameOf(e.galaxy, s)}` : "beyond your charts");
export function checkTribute(e: Empire, id: string, by = PLAYER): string | null {
  const t = tieOf(e, by, id).threat;
  if (t?.by !== id) return "They aren't asking for anything";
  if (factionOf(e, by)!.credits < t.tribute) return `Needs ¢${t.tribute}`;
  return null;
}
/** Pay what a rival massing for war demands: it stands down, and relations ease above hostile. */
export function payTribute(e: Empire, id: string, by = PLAYER): Empire {
  const why = checkTribute(e, id, by);
  if (why) throw new Error(why);
  const t = tieOf(e, by, id), due = t.threat!.tribute;
  const paid = patchFaction(e, by, (f) => ({ credits: Math.round((f.credits - due) * 100) / 100 }));
  const next = setTie(paid, by, id, { ...t, threat: undefined, relation: clampRel(Math.max(t.relation, DIPLOMACY.hostile + WAR.tributeRelief)) });
  return by === PLAYER ? telling(next, id, `You paid ${sideName(id)} ¢${due}: they stood their fleet down`, "info") : next;
}
/** Whether a rival wants (more) warships now. */
export const rivalArming = (r: Rival) => (atWar(r) || r.relation < WAR.aiArmBelow) && r.warships.filter(armed).length < WAR.aiFleet + Math.floor(r.colonies.length / WAR.aiFleetPer);

/** A rival's war plans for the month, against everyone it has dealings with (ties.ts): it threatens, declares and sues
 *  for peace with each, and its fleet goes by the one that matters most (mainFoe). A person plans their own wars.
 *  `plan` runs one of them (navy.ts besidesRepairs leaves out the fleets that are repairing). */
export function warPlans(e: Empire, id: string, news: LogEntry[], plan: (r: Rival, go: (r: Rival) => Rival) => Rival): Empire {
  const r0 = e.rivals.find((r) => r.id === id)!;
  if (r0.person) return e;
  const main = mainFoe(e, r0);
  let next = e;
  for (const foe of [main, ...(e.ties ? knownTo(e, id).filter((x) => x !== main) : [])]) {
    const r = next.rivals.find((x) => x.id === id)!, was = facing(next, r, foe);
    // (only what a rival does to you is news to you)
    const now = plan(was, (x) => rivalWar(asFoe(next, r, foe), x, foe === PLAYER ? news : [], foe === main));
    next = tieAfter({ ...next, rivals: next.rivals.map((x) => (x.id === id ? backFrom(x, now, foe) : x)) }, was, now, foe);
    if (foe !== PLAYER && now.war && !was.war) { const told = warNews({ ...next, news: [] }, id, foe).news; news.push(...told); }
  }
  return next;
}

/** A rival decides on war and peace and moves its fleet: declare when hostile and armed, sue for peace when beaten,
 *  defend its own systems first, else gather for its offensive (offensives.ts), and lay the siege where that lands.
 *  Not `lead`: this foe isn't the one its fleet is busy with, so it only talks (and starts nothing new). */
export function rivalWar(e: Empire, r: Rival, news: LogEntry[], lead = true): Rival {
  const g = e.galaxy, mine = colonySystems(e.colonies);
  let ws = r.warships;
  if (!r.war) {
    const hostile = r.met && r.relation < DIPLOMACY.hostile && mine.size > 0;
    let threat = r.threat;
    if (threat && (!hostile || !lead)) {
      news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} stood their fleet down`, kind: "good" });
      threat = undefined;
    } else if (!threat && lead && hostile && warReady(e, r) && (roadOpen(g, colonySystems(r.colonies), mine) || jumpReady(g, r.colonies, mine))) {
      // the build-up: mass the fleet in the open at its system nearest you, and name a price
      threat = { at: e.month + WAR.warning, staging: stagingOf(g, r, mine), tribute: tributeOf(e) };
      news.push({ tick: e.month, topic: "war", at: e.known.includes(threat.staging) ? { sys: threat.staging } : { side: r.id }, text: `The ${rivalName(r)} are massing warships ${seenAt(e, threat.staging)} and demand ¢${threat.tribute}: pay, or war in about ${WAR.warning} months`, kind: "bad" });
    } else if (threat) {
      const massed = stationed(ws, threat.staging).filter(armed).length;
      if (e.month === threat.at - WAR.lastCall) news.push({ tick: e.month, topic: "war", at: { side: r.id }, text: `Last call: the ${rivalName(r)} will strike in ${WAR.lastCall} months unless you pay ¢${threat.tribute}`, kind: "bad" });
      if (e.month >= threat.at && massed >= WAR.aiReady) {
        news.push({ tick: e.month, topic: "war", at: { side: r.id }, text: `The ${rivalName(r)} declared war on you`, kind: "bad" });
        return { ...r, pact: false, threat: undefined, war: { since: e.month, theirs: true } };
      }
    }
    if (!lead) return { ...r, threat };
    // at peace: the fleet sits at home, in high orbit over its first colony (or over its colony where it masses)
    const base = threat ? landedIn(r.colonies).find((c) => sysOf(c.planet) === threat!.staging) ?? r.colonies[0] : r.colonies[0];
    const home = base ? sysOf(base.planet) : null;
    for (const s of idleSystems(ws)) if (home !== null && s !== home) ws = sendStack(g, ws, s, home, e.month, base.planet, 1);
    return { ...r, warships: ws, threat };
  }
  if (!ws.length && !r.war.suing && e.month - r.war.since >= WAR.minMonths) {
    // beaten in space: it asks for peace, and you choose when to accept (an invasion may be under way)
    news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} sue for peace: accept on the galaxy map's faction list`, kind: "good" });
    return { ...r, war: { ...r.war, suing: true } };
  }
  if (r.war.suing && ws.length >= WAR.aiReady) {
    news.push({ tick: e.month, at: { side: r.id }, text: `The ${rivalName(r)} rebuilt their fleet and take back their offer of peace`, kind: "bad" });
    return { ...r, war: { ...r.war, suing: undefined } };
  }
  if (!lead) return r;
  const theirs = colonySystems(r.colonies);
  const enemyAt = presentIn(e.warships);
  const threatened = [...theirs].filter((s) => enemyAt.has(s));
  const parked = [...idleSystems(ws)];
  const hopsTo = (a: number, b: number) => pathBetween(g, a, b).length - 1;
  const mineAt = new Set(landedIn(e.colonies).map((c) => c.planet));
  const landingAt = (s: number) => r.invasion?.sent !== undefined && sysOf(r.invasion.target) === s;
  if (threatened.length) {
    // defend in high orbit over the colony the enemy sits over (or the first one in that system)
    const guardAt = (t: number) => {
      const cs = landedIn(r.colonies).filter((c) => sysOf(c.planet) === t);
      return (cs.find((c) => over(e.warships, c.planet).length) ?? cs[0]).planet;
    };
    for (const s of parked) {
      if (landingAt(s)) continue; // it stays with its landing
      const t = theirs.has(s) && enemyAt.has(s) ? s : [...threatened].sort((a, b) => hopsTo(s, a) - hopsTo(s, b))[0];
      ws = sendStack(g, ws, s, t, e.month, guardAt(t), 1);
    }
    return { ...r, warships: ws };
  }
  // the fleet gathers in high orbit over the base of its offensive (offensives.ts sends it on from there), or at home
  // while it has none; ships already over the target keep the siege there, and without an offensive any siege goes on
  // (but not after a landing, won or lost: they come home, where they are supplied)
  const base = r.invasion?.base ?? landedIn(r.colonies)[0]?.planet, resting = (r.invadeAfter ?? 0) > e.month;
  const stays = (w: Warship) => overPlanet(w) === base || (r.invasion ? overPlanet(w) === r.invasion.target : !resting && (theirs.has(w.at) || mineAt.has(overPlanet(w))));
  if (base !== undefined) for (const s of parked) if (!landingAt(s)) ws = jumpShips(g, ws, new Set(ws.filter((w) => !jumping(w) && w.at === s && !stays(w)).map((w) => w.id)), sysOf(base), e.month, base, 1);
  // won the fight in high orbit over one of your colonies: down to low orbit to lay the siege
  ws = ws.map((w) => (!jumping(w) && layerOf(w) === 1 && mineAt.has(overPlanet(w)) && !over(e.warships, overPlanet(w)).length ? shiftLayer(w, overPlanet(w), 0) : w));
  return { ...r, warships: ws };
}
