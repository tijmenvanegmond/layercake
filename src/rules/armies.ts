// Armies (Tijmen 2026-12-18: "you recruit armies at military districts", "move troops off and onto orbit", "make troop
// ships real ships"). Troops are recruited on the ground (ground.ts recruit: a stack on a military district) and carried
// between worlds by transports, real ships (SHIP_CLASSES.transport) built at a shipyard that fly in fleets like
// warships and can be shot down with whoever is aboard. A stack on your land boards the transports parked over its
// planet; loaded transports over a world of yours unload onto a block (or into the garrison), and over an enemy colony
// they drop the troops in pods (invasions.ts). Empty transports stay where they are, ready for the next army.
import { GROUND, SHIP_CLASSES } from "./data.ts";
import { addTroops, colonyOn, landed, patchFaction, r2, shipsOf, techsOf, withColony } from "./factions.ts";
import type { Empire } from "./factions.ts";
import { planetOf, sysOf, travelTime } from "./galaxy.ts";
import { aimFleet, members, sendFleet } from "./navy.ts";
import type { LogEntry } from "./types.ts";
import { addStack, garrisonCap, own, passable, stacksOf, strength } from "./ground.ts";
import { checkDrop, enemyOn } from "./invasions.ts";
import { ringDist, techSum } from "./engine.ts";
import type { Block, GameState, TroopId, Troops } from "./types.ts";
import { aboard, SEATS, isTransport, jumping, layerOf, overPlanet } from "./war.ts";
import type { Warship } from "./war.ts";

const SPECIALISTS: TroopId[] = ["mech", "armor", "artillery", "commando", "engineer"];
/** Seats aboard one of `by`'s transports (Ground Forces adds some). */
export const holdOf = (e: Empire, by = "player") => (SHIP_CLASSES.transport.hold ?? 0) + techSum(techsOf(e, by), "troopUnits");
/** `by`'s transports parked over `planet`. */
export const transportsOver = (e: Empire, by: string, planet: number) => shipsOf(e, by).filter((w) => isTransport(w) && !jumping(w) && overPlanet(w) === planet);
/** `by`'s transports in low orbit over `planet`, settled in a slot (moving along the orbit counts when the slot it
 *  passes is close enough); with `block`, only those within GROUND.pickup slots of it: troops go up and come down
 *  from right overhead (Tijmen 2026-12-19). */
export const transportsLow = (e: Empire, by: string, planet: number, block?: number) => {
  const n = colonyOn(e, planet)?.state.blocks.length ?? 0;
  return transportsOver(e, by, planet).filter((w) => layerOf(w) === 0 && w.slot !== undefined && (block === undefined || ringDist(n, w.slot, block) <= GROUND.pickup));
};
const seatsIn = (e: Empire, by: string, ws: readonly Warship[]) => {
  const hold = holdOf(e, by);
  return Math.max(0, Math.floor(ws.reduce((t, w) => t + hold - aboard(w), 0)));
};
/** Free seats aboard `by`'s transports over `planet` (any layer). */
export const seatsOver = (e: Empire, by: string, planet: number) => seatsIn(e, by, transportsOver(e, by, planet));
/** Free seats aboard your transports in low orbit over `planet` (with `block`: right over it). */
export const seatsLow = (e: Empire, planet: number, block?: number) => seatsIn(e, "player", transportsLow(e, "player", planet, block));
/** Seats a ship needs free to take anyone of these troops (a mech fills several). */
const seatFor = (x: { units: number; troops: Troops }) => Math.min(x.units >= 1 ? 1 : Infinity, ...SPECIALISTS.filter((k) => (x.troops[k] ?? 0) > 0).map((k) => SEATS[k]));
/** Is there a ship among `ws` with room for at least one of them? */
const roomFor = (e: Empire, ws: readonly Warship[], x: { units: number; troops: Troops }) => ws.some((w) => holdOf(e) - aboard(w) >= seatFor(x));
const count = (t: Troops) => Object.values(t).reduce((s, v) => s + (v ?? 0), 0);

/** Put troops aboard `by`'s transports over `planet` (specialists first, then infantry), as many as there are seats for.
 *  Returns the empire and whatever didn't fit. */
export function loadOnto(e: Empire, by: string, planet: number, units: number, troops: Troops, only?: readonly Warship[]): { e: Empire; units: number; troops: Troops } {
  const hold = holdOf(e, by), ships = new Set((only ?? transportsOver(e, by, planet)).map((w) => w.id));
  let infantry = units;
  const left: Troops = { ...troops };
  const warships = shipsOf(e, by).map((w): Warship => {
    if (!ships.has(w.id)) return w;
    let free = hold - aboard(w);
    if (free < 0.01) return w;
    const load = { units: w.load?.units ?? 0, troops: { ...(w.load?.troops ?? {}) } };
    for (const k of SPECIALISTS) {
      const n = Math.min(left[k] ?? 0, Math.floor(free / SEATS[k]));
      if (n > 0) { load.troops[k] = (load.troops[k] ?? 0) + n; left[k] = (left[k] ?? 0) - n; free -= n * SEATS[k]; }
    }
    const n = r2(Math.min(infantry, free));
    if (n > 0) { load.units = r2(load.units + n); infantry = r2(infantry - n); }
    return load.units + count(load.troops) > 0 ? { ...w, load } : w;
  });
  for (const k of SPECIALISTS) if (!left[k]) delete left[k];
  return { e: patchFaction(e, by, () => ({ warships })), units: infantry, troops: left };
}
/** Empty `by`'s transports over `planet` (all of them, or the ones in `only`): returns the empire and the troops. */
export function unloadFrom(e: Empire, by: string, planet: number, only?: Set<number>): { e: Empire; units: number; troops: Troops } {
  let units = 0, troops: Troops = {};
  const ids = new Set(transportsOver(e, by, planet).filter((w) => !only || only.has(w.id)).map((w) => w.id));
  const warships = shipsOf(e, by).map((w) => {
    if (!ids.has(w.id) || (!w.load && w.drop === undefined)) return w;
    if (w.load) { units = r2(units + w.load.units); troops = addTroops(troops, w.load.troops); }
    const { load: _l, drop: _d, ...rest } = w;
    return rest;
  });
  return { e: patchFaction(e, by, () => ({ warships })), units, troops };
}

/** Ground of yours or nobody's (Tijmen 2026-12-19: landing only inside your borders "makes no sense"): troops go up
 *  from it and come down on it; another side's land is theirs (a drop, at war). */
export const unheld = (b: Block | undefined): b is Block => !!b && !b.holder;
/** Your colony on `planet` and the stack `id` standing on its land. */
const stackHere = (e: Empire, planet: number, id: number) => {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return null;
  const x = stacksOf(c.state).find((y) => y.id === id);
  return x ? { s: c.state, x } : null;
};
/** Why stack `id` on `planet` can't board transports there, or null. */
export function checkBoard(e: Empire, planet: number, id: number): string | null {
  const h = stackHere(e, planet, id);
  if (!h) return "No such troops";
  if (!unheld(h.s.blocks[h.x.block])) return "Troops board from your land or open ground, not another side's";
  if (!transportsLow(e, "player", planet, h.x.block).length) return "No transports in low orbit over these troops: right-click orbit to call them";
  if (!roomFor(e, transportsLow(e, "player", planet, h.x.block), h.x)) return "The transports over them are too full";
  return null;
}
/** Stack `id` on `planet` goes up to the transports parked overhead (as many as there are seats for; the rest stay). */
export function board(e: Empire, planet: number, id: number): Empire {
  const why = checkBoard(e, planet, id);
  if (why) throw new Error(why);
  const { s, x } = stackHere(e, planet, id)!;
  const r = loadOnto(e, "player", planet, x.units, x.troops, transportsLow(e, "player", planet, x.block));
  const rest = strength({ units: r.units, troops: r.troops }) >= 0.5 ? { ...x, units: r.units, troops: r.troops } : null;
  const stacks = stacksOf(s).flatMap((y) => (y.id !== id ? [y] : rest ? [rest] : []));
  return withColony(r.e, planet, { ...s, stacks: stacks.length ? stacks : undefined });
}
/** Every stack standing still on your land at `planet` goes up: it boards the transports right over it, or calls
 *  some down to it (callTransports). */
export function boardAll(e: Empire, planet: number): Empire {
  const c = colonyOn(e, planet);
  if (!c) return e;
  let out = e;
  for (const x of stacksOf(c.state).filter((y) => y.to === undefined && !y.embark)) if (!checkCallTransports(out, planet, x.id)) out = callTransports(out, planet, x.id);
  return out;
}
/** Why the garrison of your colony on `planet` can't board the transports overhead, or null. */
export function checkBoardGarrison(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only at a colony of yours";
  if (Math.floor(c.state.units ?? 0) < 1 && !count(c.state.troops ?? {})) return "No troops in the garrison";
  if (!transportsLow(e, "player", planet).length) return "No transports in low orbit here: bring some down to low orbit";
  if (!roomFor(e, transportsLow(e, "player", planet), { units: c.state.units ?? 0, troops: c.state.troops ?? {} })) return "The transports in low orbit are too full";
  return null;
}
/** The garrison of your colony on `planet` goes up to the transports in low orbit in one go (specialists first, then
 *  whole infantry), as many as there are seats for; the cities raise new infantry for the garrison as usual. */
export function boardGarrison(e: Empire, planet: number): Empire {
  const why = checkBoardGarrison(e, planet);
  if (why) throw new Error(why);
  const s = colonyOn(e, planet)!.state, whole = Math.floor(s.units ?? 0);
  const r = loadOnto(e, "player", planet, whole, s.troops ?? {}, transportsLow(e, "player", planet));
  return withColony(r.e, planet, { ...s, units: r2((s.units ?? 0) - whole + r.units), troops: r.troops });
}
/** Why the army aboard your transports over `planet` can't come down onto `block` (null: into the garrison), or null.
 *  Over a world where an enemy at war holds land, troops go down as a drop instead (invasions.ts orderDrop). */
export function checkUnload(e: Empire, planet: number, block: number | null): string | null {
  if (!transportsOver(e, "player", planet).some((w) => aboard(w) > 0)) return "No troops aboard transports here";
  if (enemyOn(e, "player", planet)) return "An enemy holds land here: drop them instead";
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only over a colony of yours";
  if (block !== null) {
    const b = c.state.blocks[block];
    if (!unheld(b)) return "Not on another side's land";
    if (!passable(b)) return "Not on open water";
  }
  if (block === null && !transportsLow(e, "player", planet).some((w) => aboard(w) > 0)) return "Bring the transports down to low orbit first";
  return null;
}
/** The army aboard your transports over `planet` lands on `block` as a stack: each fleet comes down to low orbit over
 *  it (landFleet; at once if it is there). Null: the ones in low orbit anywhere come down into the garrison. */
export function unload(e: Empire, planet: number, block: number | null): Empire {
  const why = checkUnload(e, planet, block);
  if (why) throw new Error(why);
  if (block !== null) {
    let out = e;
    const fleets = new Set(transportsOver(e, "player", planet).filter((w) => aboard(w) > 0 && w.fleet !== undefined).map((w) => w.fleet!));
    for (const f of fleets) if (!checkLandFleet(out, f, planet, block)) out = landFleet(out, f, planet, block);
    return out;
  }
  const r = unloadFrom(e, "player", planet, new Set(transportsLow(e, "player", planet).map((w) => w.id)));
  return withColony(r.e, planet, landTroops(colonyOn(r.e, planet)!.state, block, r.units, r.troops));
}
/** Troops come down on a block of a colony (a stack there), or into its garrison (block null). */
export function landTroops(s: GameState, block: number | null, units: number, troops: Troops): GameState {
  if (block !== null) return addStack(s, block, units, troops);
  return { ...s, units: r2((s.units ?? 0) + units), troops: addTroops(s.troops ?? {}, troops) };
}

/** A won invasion's stacks: infantry fill the new colony's garrison (so its cities don't draft their few people), and the
 *  rest board the transports over the planet again (where troops eat nothing); with no seat
 *  left they join the garrison too. */
export function reboard(e: Empire, planet: number): Empire {
  const c = colonyOn(e, planet);
  if (!c || c.state.phase !== "colony" || !c.state.stacks?.length) return e;
  const s = c.state, units = s.stacks!.reduce((t, x) => t + x.units, 0);
  const troops = s.stacks!.reduce((t, x) => addTroops(t, x.troops), {} as Troops);
  const stay = Math.min(units, Math.max(0, garrisonCap(s) - (s.units ?? 0)));
  let out = withColony(e, planet, { ...s, units: r2((s.units ?? 0) + stay), stacks: undefined });
  const rest = { units: r2(units - stay), troops };
  if (strength(rest) < 1) return out;
  const r = transportsOver(out, "player", planet).length ? loadOnto(out, "player", planet, rest.units, rest.troops) : { e: out, ...rest };
  out = r.e;
  if (strength({ units: r.units, troops: r.troops }) < 0.5) return out;
  const cs = colonyOn(out, planet)!.state;
  return withColony(out, planet, { ...cs, units: r2((cs.units ?? 0) + r.units), troops: addTroops(cs.troops ?? {}, r.troops) });
}

// ------------------------------------------------------------------ by right-click (Tijmen 2026-12-19: "right click a
// army into orbit, transports get there, right click transport fleet on land, they land")
/** Your fleets that are transports alone, parked, with room for some of `x`. */
const freeTransportFleets = (e: Empire, x: { units: number; troops: Troops }) => {
  return e.navy.filter((f) => {
    const ms = members(e.warships, f.id);
    return ms.length && ms.every((w) => isTransport(w) && !jumping(w)) && roomFor(e, ms, x);
  });
};
/** Why stack `id` on `planet` can't call transports to it, or null. */
export function checkCallTransports(e: Empire, planet: number, id: number): string | null {
  const h = stackHere(e, planet, id);
  if (!h) return "No such troops";
  if (!unheld(h.s.blocks[h.x.block])) return "Troops go up from your land or open ground, not another side's";
  if (roomFor(e, transportsLow(e, "player", planet, h.x.block), h.x)) return null;
  if (!freeTransportFleets(e, h.x).some((f) => travelTime(e.galaxy, overPlanet(members(e.warships, f.id)[0]), planet) < Infinity)) return "No transports with seats free: build some at a shipyard";
  return null;
}
/** Stack `id` on `planet` goes up: aboard at once if transports with seats are in low orbit right over it, else the
 *  nearest group of transports with seats comes down to low orbit over its block (Tijmen 2026-12-19: "the transport
 *  ships need to move to low orbit above the tile to pick up units") and the stack boards once they are there
 *  (Stack.embark). */
export function callTransports(e: Empire, planet: number, id: number): Empire {
  const why = checkCallTransports(e, planet, id);
  if (why) throw new Error(why);
  const x0 = stackHere(e, planet, id)!.x;
  if (roomFor(e, transportsLow(e, "player", planet, x0.block), x0)) return board(e, planet, id);
  const f = freeTransportFleets(e, x0).map((x) => ({ x, t: travelTime(e.galaxy, overPlanet(members(e.warships, x.id)[0]), planet) }))
    .filter((y) => y.t < Infinity).sort((a, b) => a.t - b.t || a.x.id - b.x.id)[0].x;
  const out = aimFleet(e, f.id, planet, x0.block, 0);
  const s = colonyOn(out, planet)!.state;
  return withColony(out, planet, { ...s, stacks: stacksOf(s).map((x) => (x.id === id ? { ...x, embark: true, to: undefined } : x)) });
}
/** A month: stacks waiting to go up board the transports once some with seats are in low orbit right over them. */
export function embarkMonth(e: Empire, news: LogEntry[]): Empire {
  let out = e;
  for (const c of e.colonies) {
    for (const x of stacksOf(c.state).filter((y) => y.embark)) {
      if (checkBoard(out, c.planet, x.id)) continue;
      out = board(out, c.planet, x.id);
      news.push({ tick: e.month, topic: "war", at: { planet: c.planet, block: x.block }, text: `Your troops on block ${x.block + 1} boarded the transports over ${planetOf(e.galaxy, c.planet)?.name ?? "?"}`, kind: "info" });
    }
  }
  return out;
}

/** Fleet `id`'s transports with troops aboard. */
const loadedIn = (e: Empire, id: number) => members(e.warships, id).filter((w) => isTransport(w) && aboard(w) > 0);
/** Why fleet `id` can't land its troops on block `block` of `planet`, or null: your own land (they unload there as a
 *  stack) or enemy land you could drop on. */
export function checkLandFleet(e: Empire, id: number, planet: number, block: number): string | null {
  if (!loadedIn(e, id).length) return "No troops aboard this fleet";
  if (enemyOn(e, "player", planet)) {
    const c = colonyOn(e, planet), b = c?.state.blocks[block];
    if (b && own(b)) return passable(b) ? null : "Not on open water";
    const why = checkDrop({ ...e, warships: e.warships.map((w) => (loadedIn(e, id).some((x) => x.id === w.id) ? { ...w, to: undefined, planet } : w)) }, planet, block);
    return why === "No troop ships waiting in high orbit here" ? null : why;
  }
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only on a colony of yours, or an enemy's you are at war with";
  const b = c.state.blocks[block];
  if (!unheld(b)) return "Not on another side's land";
  if (!passable(b)) return "Not on open water";
  return null;
}
/** Fleet `id` lands its troops on block `block` of `planet`. On your own land they come down from low orbit right
 *  over it: at once if they are there already, else the fleet comes down to low orbit over the block with the order
 *  (Warship.drop) and they unload once they are over it (landOrders). On enemy land it is a drop from high orbit, the
 *  month after the fleet gets there (landings in invasions.ts). */
export function landFleet(e: Empire, id: number, planet: number, block: number): Empire {
  const why = checkLandFleet(e, id, planet, block);
  if (why) throw new Error(why);
  const ships = loadedIn(e, id), ids = new Set(ships.map((w) => w.id));
  if (!enemyOn(e, "player", planet)) {
    const low = new Set(transportsLow(e, "player", planet, block).filter((w) => ids.has(w.id)).map((w) => w.id));
    if (low.size === ids.size) {
      const r = unloadFrom(e, "player", planet, low);
      return withColony(r.e, planet, landTroops(colonyOn(r.e, planet)!.state, block, r.units, r.troops));
    }
    const out = patchFaction(e, "player", (f) => ({ warships: f.warships.map((w) => (ids.has(w.id) ? { ...w, drop: block } : w)) }));
    return aimFleet(out, id, planet, block, 0);
  }
  let out = patchFaction(e, "player", (f) => ({ warships: f.warships.map((w) => (ids.has(w.id) ? { ...w, drop: block } : w)) }));
  if (!ships.every((w) => overPlanet(w) === planet)) out = sendFleet(out, id, sysOf(planet), planet, 1);
  return out;
}
/** A month: your loaded transports with a landing order over a colony of yours set their troops down once they are in
 *  low orbit right over the block (into the garrison if the block is no longer yours). */
export function landOrders(e: Empire): Empire {
  let out = e;
  for (const w of e.warships) {
    if (!isTransport(w) || jumping(w) || w.drop === undefined || w.drop < 0 || !aboard(w)) continue;
    const planet = overPlanet(w);
    if (enemyOn(out, "player", planet)) continue; // a drop: landings() does it
    const c = colonyOn(out, planet);
    if (!c || !landed(c)) continue;
    if (!transportsLow(out, "player", planet, w.drop).some((x) => x.id === w.id)) continue;
    const b = c.state.blocks[w.drop], ok = unheld(b) && passable(b);
    const r = unloadFrom(out, "player", planet, new Set([w.id]));
    out = withColony(r.e, planet, landTroops(colonyOn(r.e, planet)!.state, ok ? w.drop : null, r.units, r.troops));
  }
  return out;
}
