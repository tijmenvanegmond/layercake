// Shared helpers for the rule tests (not a test file itself).
import { COLONY_SHIP, FLIGHT } from "./data.ts";
import { apply, check, economy, hoverOver, settle } from "./engine.ts";
import { atWarWith, bestDrop, colonyOn, newEmpire, orderDrop, othersOn, sendShip, tickEmpire, withColony } from "./empire.ts";
import { groundOrders } from "./ground.ts";
import type { Empire } from "./empire.ts";
import type { GameState } from "./types.ts";

/** Run months until every ship (not freighters) has landed. */
export function fly(e: Empire): Empire {
  for (let k = 0; k < 200 && e.fleet.some((f) => f.kind !== "freight"); k++) e = tickEmpire(e);
  return e;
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

/** Land on a, grow its city and fill its stock, ready to build a ship. */
export function richColony(seed = 1) {
  let e = newEmpire(seed);
  const [a, b] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s = colonyOn(e, a)!.state;
  // a grown city: the Landing Site unpacked (its kit gone)
  const blocks = s.blocks.map(({ lander: _ship, ...x }) => (x.district === "city" ? { ...x, level: COLONY_SHIP.minCityLevel } : x));
  const lots = { minerals: 1000, food: 200, alloys: 200, research: 500 };
  const grown = { ...s, blocks, stock: lots, orbitStock: { ...lots, research: 0 } };
  e = withColony(e, a, withShipyard({ ...grown, pops: economy(grown).housing })); // a full city: pops to spare for colonists and crews
  return { e, a, b };
}
/** A Space Shipyard in low orbit over the first city (ships are built in orbit). */
export function withShipyard(s: GameState): GameState {
  const k = Math.max(0, s.blocks.findIndex((x) => x.district === "city"));
  return { ...s, orbit: s.orbit.map((o, i) => (i === k ? ["shipyard", o[1]] : o)) };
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
export const dropAll = (e: Empire): Empire => e.landers.reduce((x, l) => (l.drop === undefined && bestDrop(x, l.planet) >= 0 ? orderDrop(x, l.planet, bestDrop(x, l.planet)) : x), e);
/** `units` of your infantry in high orbit over `target`, ordered down next month. */
export const troopsDown = (e: Empire, target: number, units: number): Empire => ({ ...e, landers: [{ planet: target, units, troops: {}, drop: bestDrop(e, target) }] });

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
