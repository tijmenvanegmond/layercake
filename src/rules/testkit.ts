// Shared helpers for the rule tests (not a test file itself).
import { COLONY_SHIP, FLIGHT } from "./data.ts";
import { apply, check, economy, hoverOver, settle } from "./engine.ts";
import { atWarWith, bestDrop, colonyOn, factionOf, holdOf, landersOf, newEmpire, orderDrop, othersOn, patchFaction, sendShip, tickEmpire, withColony } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { isColonyShip, jumping, newWarship, SEATS } from "./war.ts";
import type { Warship } from "./war.ts";
import { groundOrders } from "./ground.ts";
import type { Empire } from "./empire.ts";
import type { GameState, TroopId, Troops } from "./types.ts";

/** The galaxy with a jump gate on every lane (tests of other rules fly anywhere, as before gates). */
export const allGates = (g: Galaxy): Galaxy => ({ ...g, gates: g.lanes.flatMap(([a, b]) => [{ sys: a, toward: b, by: "player" }, { sys: b, toward: a, by: "player" }]) });
/** A new game whose lanes all have gates. */
export const openEmpire = (seed: number): Empire => { const e = newEmpire(seed); return { ...e, galaxy: allGates(e.galaxy) }; };

/** Run months until every ship (not freighters) has landed. */
export function fly(e: Empire): Empire {
  for (let k = 0; k < 200 && (e.fleet.some((f) => f.kind !== "freight") || e.warships.some((w) => (isColonyShip(w) || w.cls === "probe") && jumping(w))); k++) e = tickEmpire(e);
  return e;
}
/** A finished colony ship waiting over your first colony (or your home system's first world). */
export function withShip(e: Empire): Empire {
  const at = e.colonies.find((c) => c.state.phase === "colony")?.planet ?? 0;
  return { ...e, warships: [...e.warships, newWarship(e.nextId, sysOf(at), at, 1, "colony")], nextId: e.nextId + 1 };
}
/** Run months until the shipyards are done. */
export function build(e: Empire): Empire {
  for (let k = 0; k < 50 && e.yards.length; k++) e = tickEmpire(e);
  return e;
}

export const rockyPlanets = (e: Empire) => e.galaxy.systems[0].planets.map((p, i) => (p.kind === "rocky" ? i : -1)).filter((i) => i >= 0);

export function landFirst(e: Empire, planet: number): Empire {
  let s = colonyOn(e, planet)!.state;
  for (let i = 0; i < s.blocks.length && s.ship!.battery >= FLIGHT.satellite; i += 5) if (!check(s, { kind: "scan", block: i })) s = apply(s, { kind: "scan", block: i });
  const site = s.blocks.findIndex((_, i) => !check(hoverOver(s, i), { kind: "land", block: i }));
  s = apply(hoverOver(s, site), { kind: "land", block: site });
  return withColony(e, planet, s);
}

/** Land on a, grow its city and fill its stock, ready to build a ship (the drones it came with are gone: no ships at all). */
export function richColony(seed = 1) {
  let e = openEmpire(seed);
  const [a, b] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s = colonyOn(e, a)!.state;
  // a grown city: the Landing Site unpacked (its kit gone)
  const blocks = s.blocks.map(({ lander: _ship, ...x }) => (x.district === "city" ? { ...x, level: COLONY_SHIP.minCityLevel } : x));
  const lots = { minerals: 1000, food: 200, alloys: 200, research: 500, fuel: 0 };
  // no scorched ground: without its ship's hull the city would have to be a buried one, living on power (climate.ts sealOf)
  const climate = s.climate && { ...s.climate, temp: Math.min(s.climate.temp, 40) };
  const grown = { ...s, blocks, climate, stock: lots, orbitStock: { ...lots, research: 0 } };
  e = withColony(e, a, withShipyard({ ...grown, pops: economy(grown).housing })); // a full city: pops to spare for colonists and crews
  e = { ...e, probes: [], warships: [] };
  return { e, a, b };
}
/** A Space Shipyard in low orbit over the first city (ships are built in orbit). */
export function withShipyard(s: GameState): GameState {
  const k = Math.max(0, s.blocks.findIndex((x) => x.district === "city"));
  return { ...s, orbit: s.orbit.map((o, i) => (i === k ? ["shipyard", o[1]] : o)) };
}

/** A military district (level 1) on the first block of your land with nothing on it (where armies are recruited). */
export function withMilitary(s: GameState): { s: GameState; k: number } {
  const k = s.blocks.findIndex((b) => b.owned && !b.holder && !b.district && b.terrain !== "water");
  return { s: settle({ ...s, blocks: s.blocks.map((b, i) => (i === k ? { ...b, district: "military", level: 1 } : b)) }), k };
}
/** A flat, fully scanned ring of n blocks with a level-1 city at each of `cities` (for shared-ring and ground tests). */
export function flatRing(cities: number[], n = 10): GameState {
  const { e, a } = richColony();
  const { climate: _c, ...s } = colonyOn(e, a)!.state; // hand-built ground: no climate
  const blocks = s.blocks.slice(0, n).map(({ lander: _ship, ...b }, i) => ({ ...b, terrain: "plains", height: 1, vision: 2 as const, owned: false, holder: undefined, taken: undefined,
    district: cities.includes(i) ? "city" : null, building: null, level: cities.includes(i) ? 1 : 0, border: 2, growth: 0 }));
  return settle({ ...s, blocks, orbit: blocks.map(() => [null, null]), queue: [], units: 0 });
}

/** Your forces waiting in high orbit go down where they do best next month (what a player would pick). */
export const dropAll = (e: Empire): Empire => landersOf(e).reduce((x, l) => (l.drop === undefined && bestDrop(x, l.planet) >= 0 ? orderDrop(x, l.planet, bestDrop(x, l.planet)) : x), e);
/** Transports of `by`'s parked in high orbit over `planet` with `units` infantry (and `troops`) aboard: as many as it
 *  takes to seat them (`drop`: their drop order). Replaces any army `by` had there. */
export function troopsOver(e: Empire, planet: number, units: number, troops: Troops = {}, by = "player", drop?: number): Empire {
  const hold = holdOf(e, by), f = factionOf(e, by)!;
  const ws: Warship[] = [];
  let id = f.nextId, left = units, spec = { ...troops };
  while (left > 0.001 || Object.values(spec).some((v) => v)) {
    const w: Warship = { ...newWarship(id++, sysOf(planet), planet, 1, "transport"), load: { units: Math.min(hold, left), troops: {} } };
    left = Math.max(0, left - hold);
    let room = hold - w.load!.units;
    for (const k of Object.keys(spec) as TroopId[]) { const n = Math.min(spec[k] ?? 0, Math.floor(room / SEATS[k])); if (n > 0) { w.load!.troops[k] = n; spec[k] = (spec[k] ?? 0) - n; room -= n * SEATS[k]; } if (!spec[k]) delete spec[k]; }
    if (drop !== undefined) w.drop = drop;
    ws.push(w);
    if (ws.length > 200) break;
  }
  const keep = f.warships.filter((w) => !(w.cls === "transport" && w.planet === planet && w.to === undefined));
  return patchFaction(e, by, () => ({ warships: [...keep, ...ws], nextId: id }));
}
/** `units` of your infantry in high orbit over `target`, ordered down next month. */
export const troopsDown = (e: Empire, target: number, units: number): Empire => troopsOver(e, target, units, {}, "player", bestDrop(e, target));

/** Give your ground stacks the orders a rival would (you move yours by hand in the game). */
export function commandGround(e: Empire): Empire {
  for (const c of e.colonies) {
    const others = othersOn(e, c.planet);
    if (!others.length) continue;
    const st = groundOrders([{ by: "player", state: c.state }, ...others], "player", (a, b) => atWarWith(e, a, b));
    if (st !== c.state) e = withColony(e, c.planet, st);
  }
  return e;
}
