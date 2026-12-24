// The stand-in player of the rival benches: runs its colonies with the rivals' planner, expands like a person, and
// (guard) keeps a home fleet.
import { landed, withColony, checkSend, sendShip, checkBuildShip, buildShip, spareShips, surveyable, checkSurvey, survey, gateTargets, checkBuildGate, buildGate, checkBuildWarship, buildWarship, armed } from "../src/rules/empire.ts";
import type { Empire } from "../src/rules/empire.ts";
import { aiExport, aiMonth, aiShipyard } from "../src/rules/ai.ts";
import { check, order } from "../src/rules/engine.ts";
import { CITY, COLONY_SHIP } from "../src/rules/data.ts";
import { addStock } from "../src/rules/factions.ts";
import { withShip } from "../src/rules/testkit.ts";
import type { GameState } from "../src/rules/types.ts";
import { travelTime } from "../src/rules/galaxy.ts";
/** A player who expands like a person would: a yard, a survey a year, the nearest free world (rival systems included). */
export function expand(e: Empire): Empire {
  const home = e.colonies.find(landed);
  if (!home) return e;
  let st = aiShipyard(home.state);
  const city = st.blocks.findIndex((x, b) => x.district === "city" && !x.holder && x.level < COLONY_SHIP.minCityLevel && !check(st, { kind: "upgrade", block: b }));
  if (city >= 0 && !st.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel)) st = order(st, { kind: "upgrade", block: city });
  e = withColony(e, home.planet, st);
  if (e.month % 6) return e;
  const next = surveyable(e)[0];
  if (next !== undefined && !checkSurvey(e, home.planet, next)) e = survey(e, home.planet, next);
  const yard = e.colonies.filter(landed).find((c) => !checkBuildShip(e, c.planet));
  if (yard && !spareShips(e).length && !e.yards.some((y) => (y.kind ?? "colony") === "colony")) e = buildShip(e, yard.planet);
  // a person expands faster than this bot can save up: a free colony ship every GIFT months (0: none)
  const gift = Number(process.env.GIFT ?? 24);
  if (gift && e.month % gift === 0) e = withShip(e);
  if (spareShips(e).length) {
    const t = e.known.flatMap((s) => e.galaxy.systems[s].planets.map((_, k) => s * 100 + k)).filter((id) => !checkSend(e, id))
      .sort((x, y) => travelTime(e.galaxy, home.planet, x) - travelTime(e.galaxy, home.planet, y))[0];
    if (t !== undefined) e = sendShip(e, t);
  }
  return e;
}
/** A month of building on every colony. `grow`: the first colony saves for a grown city and colony ships. */
export function manage(e: Empire, atWar: boolean, grow: boolean): Empire {
  // like a rival, the first colony saves for its first city upgrade (colony ships need a grown city)
  const plan = (st: GameState, first: boolean) => {
    const grown = st.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel) || st.queue.some((o) => o.action.kind === "upgrade");
    if (!first || !grow) return aiMonth(st, atWar);
    const keep = grown ? Math.max(0, (COLONY_SHIP.cost.minerals ?? 0) - st.orbitStock.minerals) : CITY.upgradeCost[COLONY_SHIP.minCityLevel];
    const held = Math.min(keep, st.stock.minerals);
    return aiExport(addStock(aiMonth(addStock(st, "minerals", -held), atWar), "minerals", held));
  };
  return { ...e, colonies: e.colonies.map((c, k) => ({ ...c, state: plan(c.state, k === 0) })) };
}
/** Jump gates to unsurveyed neighbours, and warships up to `n` (built at any free yard; they stay home). */
export function buildUp(e: Empire, n: number): Empire {
  for (const c of e.colonies.filter(landed)) {
    if (e.yards.length >= 2) break;
    const to = gateTargets(e, c.planet).find((s) => !checkBuildGate(e, c.planet, s));
    if (to !== undefined && !e.yards.some((y) => y.kind === "gate")) e = buildGate(e, c.planet, to);
    else if (e.warships.filter(armed).length + e.yards.filter((y) => y.kind === "warship").length < n && !checkBuildWarship(e, c.planet)) e = buildWarship(e, c.planet);
  }
  return e;
}
