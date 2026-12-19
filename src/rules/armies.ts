// Armies (Tijmen 2026-12-18: "you recruit armies at military districts", "move troops off and onto orbit", "make troop
// ships real ships"). Troops are recruited on the ground (ground.ts recruit: a stack on a military district) and carried
// between worlds by transports, real ships (SHIP_CLASSES.transport) built at a shipyard that fly in fleets like
// warships and can be shot down with whoever is aboard. A stack on your land boards the transports parked over its
// planet; loaded transports over a world of yours unload onto a block (or into the garrison), and over an enemy colony
// they drop the troops in pods (invasions.ts). Empty transports stay where they are, ready for the next army.
import { SHIP_CLASSES } from "./data.ts";
import { addTroops, colonyOn, landed, patchFaction, r2, shipsOf, techsOf, withColony } from "./factions.ts";
import type { Empire } from "./factions.ts";
import { addStack, garrisonCap, own, passable, stacksOf, strength } from "./ground.ts";
import { enemyOn } from "./invasions.ts";
import { techSum } from "./engine.ts";
import type { GameState, TroopId, Troops } from "./types.ts";
import { aboard, flying, isTransport, overPlanet } from "./war.ts";
import type { Warship } from "./war.ts";

const SPECIALISTS: TroopId[] = ["armor", "artillery", "commando", "engineer"];
/** Seats aboard one of `by`'s transports (Ground Forces adds some). */
export const holdOf = (e: Empire, by = "player") => (SHIP_CLASSES.transport.hold ?? 0) + techSum(techsOf(e, by), "troopUnits");
/** `by`'s transports parked over `planet`. */
export const transportsOver = (e: Empire, by: string, planet: number) => shipsOf(e, by).filter((w) => isTransport(w) && !flying(w) && overPlanet(w) === planet);
/** Free seats aboard `by`'s transports over `planet`. */
export const seatsOver = (e: Empire, by: string, planet: number) => {
  const hold = holdOf(e, by);
  return Math.max(0, Math.floor(transportsOver(e, by, planet).reduce((t, w) => t + hold - aboard(w), 0)));
};
const count = (t: Troops) => Object.values(t).reduce((s, v) => s + (v ?? 0), 0);

/** Put troops aboard `by`'s transports over `planet` (specialists first, then infantry), as many as there are seats for.
 *  Returns the empire and whatever didn't fit. */
export function loadOnto(e: Empire, by: string, planet: number, units: number, troops: Troops): { e: Empire; units: number; troops: Troops } {
  const hold = holdOf(e, by), ships = new Set(transportsOver(e, by, planet).map((w) => w.id));
  let infantry = units;
  const left: Troops = { ...troops };
  const warships = shipsOf(e, by).map((w): Warship => {
    if (!ships.has(w.id)) return w;
    let free = hold - aboard(w);
    if (free < 0.01) return w;
    const load = { units: w.load?.units ?? 0, troops: { ...(w.load?.troops ?? {}) } };
    for (const k of SPECIALISTS) {
      const n = Math.min(left[k] ?? 0, Math.floor(free));
      if (n > 0) { load.troops[k] = (load.troops[k] ?? 0) + n; left[k] = (left[k] ?? 0) - n; free -= n; }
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
  if (!own(h.s.blocks[h.x.block])) return "Troops board from your own land";
  if (!transportsOver(e, "player", planet).length) return "No transports over this planet: build some at a shipyard, or bring a fleet with some";
  if (seatsOver(e, "player", planet) < 1) return "The transports here are full";
  return null;
}
/** Stack `id` on `planet` goes up to the transports parked overhead (as many as there are seats for; the rest stay). */
export function board(e: Empire, planet: number, id: number): Empire {
  const why = checkBoard(e, planet, id);
  if (why) throw new Error(why);
  const { s, x } = stackHere(e, planet, id)!;
  const r = loadOnto(e, "player", planet, x.units, x.troops);
  const rest = strength({ units: r.units, troops: r.troops }) >= 0.5 ? { ...x, units: r.units, troops: r.troops } : null;
  const stacks = stacksOf(s).flatMap((y) => (y.id !== id ? [y] : rest ? [rest] : []));
  return withColony(r.e, planet, { ...s, stacks: stacks.length ? stacks : undefined });
}
/** Every stack standing still on your land at `planet` boards the transports overhead (nearest to full first). */
export function boardAll(e: Empire, planet: number): Empire {
  const c = colonyOn(e, planet);
  if (!c) return e;
  let out = e;
  for (const x of stacksOf(c.state).filter((y) => y.to === undefined)) if (!checkBoard(out, planet, x.id)) out = board(out, planet, x.id);
  return out;
}
/** Why the garrison of your colony on `planet` can't board the transports overhead, or null. */
export function checkBoardGarrison(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only at a colony of yours";
  if (Math.floor(c.state.units ?? 0) < 1 && !count(c.state.troops ?? {})) return "No troops in the garrison";
  if (!transportsOver(e, "player", planet).length) return "No transports over this planet: build some at a shipyard, or bring a fleet with some";
  if (seatsOver(e, "player", planet) < 1) return "The transports here are full";
  return null;
}
/** The garrison of your colony on `planet` goes up to the transports overhead in one go (specialists first, then
 *  whole infantry), as many as there are seats for; the cities raise new infantry for the garrison as usual. */
export function boardGarrison(e: Empire, planet: number): Empire {
  const why = checkBoardGarrison(e, planet);
  if (why) throw new Error(why);
  const s = colonyOn(e, planet)!.state, whole = Math.floor(s.units ?? 0);
  const r = loadOnto(e, "player", planet, whole, s.troops ?? {});
  return withColony(r.e, planet, { ...s, units: r2((s.units ?? 0) - whole + r.units), troops: r.troops });
}
/** Why the army aboard your transports over `planet` can't come down onto `block` (null: into the garrison), or null.
 *  Over a world where an enemy at war holds land, troops go down as a drop instead (invasions.ts orderDrop). */
export function checkUnload(e: Empire, planet: number, block: number | null): string | null {
  if (!transportsOver(e, "player", planet).some((w) => aboard(w) > 0)) return "No troops aboard transports here";
  if (enemyOn(e, "player", planet)) return "An enemy holds land here: drop them instead";
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only over a colony of yours";
  if (block === null) return null;
  const b = c.state.blocks[block];
  if (!b || !own(b)) return "They land on your own land";
  if (!passable(b)) return "Not on open water";
  return null;
}
/** The army aboard your transports over `planet` lands on `block` as a stack (null: joins the garrison). */
export function unload(e: Empire, planet: number, block: number | null): Empire {
  const why = checkUnload(e, planet, block);
  if (why) throw new Error(why);
  const r = unloadFrom(e, "player", planet);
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
