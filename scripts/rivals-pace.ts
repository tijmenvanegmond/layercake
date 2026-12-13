// How fast do rivals come at you when nothing is forced? Player played by aiMonth from one colony; months of the
// first contact, first rival warship, first hostility, first warning (build-up), first war, first enemy warship over your colony, first blockade, first drop.
// Run: node scripts/rivals-pace.ts (M=months SEEDS=1,2,...)
import { newEmpire, tickEmpire, landed, sendShip, colonyOn, withColony, checkSend, checkBuildShip, buildShip, shipsLeft, surveyable, checkSurvey, survey } from "../src/rules/empire.ts";
import type { Empire } from "../src/rules/empire.ts";
import { aiExport, aiMonth, aiLand, aiShipyard } from "../src/rules/ai.ts";
import { check, order } from "../src/rules/engine.ts";
import { CITY, COLONY_SHIP } from "../src/rules/data.ts";
import { addStock } from "../src/rules/factions.ts";
import type { GameState } from "../src/rules/types.ts";
import { travelTime } from "../src/rules/galaxy.ts";
import { fly, rockyPlanets, commandGround, dropAll } from "../src/rules/testkit.ts";
import { sysOf } from "../src/rules/galaxy.ts";
const M = Number(process.env.M ?? 300);
const EXPAND = process.env.EXPAND !== "0";
/** A player who expands like a person would: a yard, a survey a year, the nearest free world (rival systems included). */
function expand(e: Empire): Empire {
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
  if (yard && shipsLeft(e) <= 0 && !e.yards.some((y) => (y.kind ?? "colony") === "colony")) e = buildShip(e, yard.planet);
  // a person expands faster than this bot can save up: a free colony ship every GIFT months (0: none)
  const gift = Number(process.env.GIFT ?? 24);
  if (gift && e.month % gift === 0) e = { ...e, ships: e.ships + 1 };
  if (process.env.DBG) console.log(e.month, checkBuildShip(e, home.planet), shipsLeft(e), e.yards.map((y) => y.kind), home.state.blocks.filter((b) => b.district === "city").map((b) => b.level), Math.round(home.state.stock.minerals), home.state.queue.map((o) => o.action.kind));
  if (shipsLeft(e) > 0) {
    const t = e.known.flatMap((s) => e.galaxy.systems[s].planets.map((_, k) => s * 100 + k)).filter((id) => !checkSend(e, id))
      .sort((x, y) => travelTime(e.galaxy, home.planet, x) - travelTime(e.galaxy, home.planet, y))[0];
    if (t !== undefined) e = sendShip(e, t);
  }
  return e;
}
const rows: Record<string, number>[] = [];
for (const seed of (process.env.SEEDS ?? "1,2,3,4,5,6,7,8").split(",").map(Number)) {
  let e = newEmpire(seed);
  const [a] = rockyPlanets(e);
  // KNOW=1: you start with the whole map charted (a person scouts much faster than this bot)
  if (process.env.KNOW === "1") e = { ...e, known: e.galaxy.systems.map((_, k) => k) };
  e = fly(sendShip(e, a));
  e = withColony(e, a, aiLand(colonyOn(e, a)!.state));
  const first: Record<string, number> = { contact: -1, arming: -1, hostile: -1, warned: -1, war: -1, overYou: -1, blockade: -1, troops: -1, footing: -1, lost: -1 };
  const hit = (k: string, m: number) => { if (first[k] < 0) first[k] = m; };
  const start = e.month;
  for (let m = 1; m <= M; m++) {
    // H=month: from then on every rival you have met counts you as an enemy (to time what follows)
    if (process.env.H && m >= Number(process.env.H)) e = { ...e, rivals: e.rivals.map((r) => (r.war || !r.met ? r : { ...r, relation: Math.min(r.relation, -80) })) };
    const atWar = e.rivals.some((r) => r.war);
    // like a rival, the first colony saves for its first city upgrade (colony ships need a grown city)
    const plan = (st: GameState, first: boolean) => {
      const grown = st.blocks.some((b) => b.district === "city" && b.level >= COLONY_SHIP.minCityLevel) || st.queue.some((o) => o.action.kind === "upgrade");
      if (!first || !EXPAND) return aiMonth(st, atWar);
      const keep = grown ? Math.max(0, (COLONY_SHIP.cost.minerals ?? 0) - st.orbitStock.minerals) : CITY.upgradeCost[COLONY_SHIP.minCityLevel];
      const held = Math.min(keep, st.stock.minerals);
      return aiExport(addStock(aiMonth(addStock(st, "minerals", -held), atWar), "minerals", held));
    };
    e = { ...e, colonies: e.colonies.map((c, k) => ({ ...c, state: plan(c.state, k === 0) })) };
    e = commandGround(dropAll(e));
    if (EXPAND) e = expand(e);
    e = tickEmpire(e);
    const mo = e.month - start;
    if (e.rivals.some((r) => r.met)) hit("contact", mo);
    if (e.rivals.some((r) => r.warships.length)) hit("arming", mo);
    if (e.rivals.some((r) => r.relation < -50)) hit("hostile", mo);
    if (e.rivals.some((r) => r.threat || r.war)) hit("warned", mo); // the build-up warning (or war itself, if none came first)
    if (e.rivals.some((r) => r.war)) hit("war", mo);
    const mine = new Set(e.colonies.map((c) => sysOf(c.planet)));
    if (e.rivals.some((r) => r.war && r.warships.some((w) => w.to === undefined && mine.has(w.at)))) hit("overYou", mo);
    if (e.colonies.some((c) => c.state.blockaded)) hit("blockade", mo);
    if (e.rivals.some((r) => r.fleet.some((f) => f.kind === "troops"))) hit("troops", mo);
    if (e.rivals.some((r) => r.colonies.some((c) => e.colonies.some((y) => y.planet === c.planet) && c.state.blocks.some((b) => b.owned && b.taken)))) hit("footing", mo);
    if (!e.colonies.some(landed)) hit("lost", mo);
  }
  rows.push(first);
  console.log(`seed ${seed}:`, Object.entries(first).map(([k, v]) => `${k} ${v < 0 ? "-" : v}`).join(", "), "| yours", e.colonies.filter(landed).length, "rivals", e.rivals.map((r) => r.colonies.length).join("/"), "| rel", e.rivals.map((r) => Math.round(r.relation)).join("/"));
}
const med = (k: string) => { const v = rows.map((r) => r[k]).filter((x) => x >= 0).sort((a, b) => a - b); return v.length ? `${v[Math.floor(v.length / 2)]} (${v.length}/${rows.length})` : "never"; };
console.log("median month (seeds that got there):", Object.keys(rows[0]).map((k) => `${k} ${med(k)}`).join(", "));
