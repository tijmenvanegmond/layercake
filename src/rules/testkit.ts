// Shared helpers for the rule tests (not a test file itself).
import { COLONY_SHIP } from "./data.ts";
import { apply, check, economy } from "./engine.ts";
import { colonyOn, newEmpire, sendShip, tickEmpire, withColony } from "./empire.ts";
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
  for (let i = 0; i < s.blocks.length && s.scansLeft > 0; i += 5) s = apply(s, { kind: "scan", block: i });
  const site = s.blocks.findIndex((_, i) => !check(s, { kind: "land", block: i }));
  s = apply(s, { kind: "land", block: site });
  return withColony(e, planet, s);
}

/** Land on a, grow its city and fill its stock, ready to build a ship. */
export function richColony(seed = 1) {
  let e = newEmpire(seed);
  const [a, b] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s = colonyOn(e, a)!.state;
  const blocks = s.blocks.map((x) => (x.district === "city" ? { ...x, level: COLONY_SHIP.minCityLevel } : x));
  const lots = { minerals: 1000, energy: 100, food: 200, alloys: 200, research: 500 };
  const grown = { ...s, blocks, stock: lots, orbitStock: { ...lots, research: 0 } };
  e = withColony(e, a, withShipyard({ ...grown, pops: economy(grown).housing })); // a full city: pops to spare for colonists and crews
  return { e, a, b };
}
/** A Space Shipyard in mid orbit over the first city (ships are built in orbit). */
export function withShipyard(s: GameState): GameState {
  const k = Math.max(0, s.blocks.findIndex((x) => x.district === "city"));
  return { ...s, orbit: s.orbit.map((o, i) => (i === k ? [o[0], "shipyard", o[2]] : o)) };
}
