import { test } from "node:test";
import assert from "node:assert/strict";
import { HULLS, SURVEY_SHIP, TECH_BRANCHES, TECHS } from "./data.ts";
import { check, depotCapacity, launchCapacity, TECH_BY_ID } from "./engine.ts";
import { buildFreighter, checkBuildFreighter, colonyOn, shipMonths, surveyCost, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { chainFor, checkQueue, dequeueTech, knownTechs, queueEtas, queueTech, researchMonth, techDepth, techStatus } from "./research.ts";
import { build, richColony } from "./testkit.ts";

const setResearch = (e: Empire, planet: number, research: number, techs?: string[]) => {
  const s = colonyOn(e, planet)!.state;
  return withColony(e, planet, { ...s, stock: { ...s.stock, research }, ...(techs ? { techs } : {}) });
};
const queueOf = (e: Empire) => e.research.queue;

test("the tree is well formed: known branches, real requirements, no cycles, placeholders only where marked", () => {
  const branches = new Set(TECH_BRANCHES.map((b) => b.id));
  const depth = techDepth();
  for (const t of TECHS) {
    assert.ok(branches.has(t.branch), `${t.id} has a known branch`);
    for (const r of t.requires ?? []) assert.ok(TECH_BY_ID[r], `${t.id} requires ${r}, which exists`);
    for (const r of t.requires ?? []) assert.ok(depth[r] < depth[t.id], `${t.id} sits right of ${r}`);
    const soon = TECH_BRANCHES.find((b) => b.id === t.branch)!.soon;
    assert.equal(t.soon, soon, `${t.id}: placeholders exactly in the war and trade branches`);
  }
  assert.ok(TECHS.filter((t) => t.soon === "war").length >= 2 && TECHS.filter((t) => t.soon === "trade").length >= 2);
  for (const b of TECH_BRANCHES) if (!b.soon) assert.ok(TECHS.some((t) => t.branch === b.id && !t.requires?.length), `${b.name} has a starting tech`);
});

test("prerequisites: a tech is locked until its requirements are known; placeholders can't be researched", () => {
  let { e, a } = richColony();
  assert.equal(techStatus(e, "prospecting"), "available");
  assert.equal(techStatus(e, "deep_core"), "locked");
  assert.equal(techStatus(e, "war_siege"), "soon");
  const s = colonyOn(e, a)!.state;
  assert.match(check(s, { kind: "research", id: "core_tap" })!, /Needs Geothermal Taps and Crystal Lattices first/);
  assert.match(check(s, { kind: "research", id: "war_orbital_defence" })!, /Comes with war/);
  assert.match(checkQueue(e, "war_siege")!, /comes with war/);
  assert.match(checkQueue(e, "trade_exchanges")!, /comes with trade/);
  e = setResearch(e, a, 0, ["prospecting"]);
  assert.equal(techStatus(e, "deep_core"), "available");
});

test("queueing a locked tech queues what it needs first, in dependency order", () => {
  let { e } = richColony();
  e = queueTech(e, "core_tap");
  const q = queueOf(e);
  assert.deepEqual([...q].sort(), ["core_tap", "crystal_lattices", "deep_core", "deep_excavation", "geothermal_taps", "prospecting"]);
  q.forEach((id, i) => { for (const r of TECH_BY_ID[id].requires ?? []) assert.ok(q.indexOf(r) < i, `${r} before ${id}`); });
  assert.equal(techStatus(e, "core_tap"), "queued");
  assert.match(checkQueue(e, "core_tap")!, /Already queued/);
  // a second tech only adds what isn't queued yet
  e = queueTech(e, "soil_science");
  assert.deepEqual(chainFor(e, "vertical_farms"), ["arcology_project", "vertical_farms"]);
});

test("queue to the front, and dequeueing takes dependants with it", () => {
  let { e } = richColony();
  e = queueTech(queueTech(e, "ocean_platforms"), "geothermal_taps");
  assert.deepEqual(queueOf(e), ["ocean_platforms", "prospecting", "deep_excavation", "geothermal_taps"]);
  e = queueTech(e, "deep_excavation", true);
  assert.deepEqual(queueOf(e), ["prospecting", "deep_excavation", "ocean_platforms", "geothermal_taps"], "moves with its requirement");
  e = queueTech(e, "land_reclamation", true);
  assert.deepEqual(queueOf(e).slice(0, 2), ["ocean_platforms", "land_reclamation"]);
  e = dequeueTech(e, "prospecting");
  assert.deepEqual(queueOf(e), ["ocean_platforms", "land_reclamation"], "everything that needed prospecting goes too");
});

test("pooled research fills the queue in order, carries over, and every colony learns the tech", () => {
  let { e, a } = richColony();
  e = setResearch(e, a, 0);
  e = queueTech(queueTech(e, "prospecting"), "ocean_platforms"); // 40 + 40
  e = setResearch(e, a, 30);
  const news: { tick: number; text: string; kind?: string }[] = [];
  e = researchMonth(e, news as any, 1);
  assert.equal(e.research.progress.prospecting, 30);
  assert.equal(colonyOn(e, a)!.state.stock.research, 0, "research is spent from the colony");
  assert.equal(knownTechs(e).length, 0);
  e = setResearch(e, a, 25);
  e = researchMonth(e, news as any, 2);
  assert.deepEqual(knownTechs(e), ["prospecting"]);
  assert.equal(e.research.progress.ocean_platforms, 15, "the overflow goes to the next tech");
  assert.deepEqual(queueOf(e), ["ocean_platforms"]);
  assert.match(news.at(-1)!.text, /Researched Prospecting/);
});

test("with an empty queue research banks; partial progress survives dequeueing", () => {
  let { e, a } = richColony();
  e = setResearch(e, a, 20);
  e = researchMonth(e, [], 1);
  assert.equal(colonyOn(e, a)!.state.stock.research, 20, "banked");
  e = researchMonth(queueTech(e, "arcology_project"), [], 2);
  assert.equal(e.research.progress.arcology_project, 20);
  e = dequeueTech(e, "arcology_project");
  e = setResearch(e, a, 40);
  e = researchMonth(queueTech(e, "arcology_project"), [], 3);
  assert.ok(knownTechs(e).includes("arcology_project"), "20 kept + 40 new covers 60");
  assert.equal(colonyOn(e, a)!.state.stock.research, 0);
});

test("the empire tick researches, and the queue shows months to go", () => {
  let { e, a } = richColony();
  e = setResearch(e, a, 0);
  e = queueTech(e, "prospecting");
  const [eta] = queueEtas(e);
  assert.ok(Number.isFinite(eta) && eta > 0);
  for (let k = 0; k < eta; k++) e = tickEmpire(e);
  assert.ok(knownTechs(e).includes("prospecting"), `done after ${eta} months`);
  assert.deepEqual(queueOf(e), []);
});

test("techs that were known before the tree stay known, even without the new requirements", () => {
  let { e, a } = richColony();
  e = setResearch(e, a, 0, ["deep_core", "elevator_theory"]);
  assert.equal(techStatus(e, "deep_core"), "known");
  assert.equal(techStatus(e, "mass_drivers"), "available", "builds on what you have");
  assert.equal(techStatus(e, "crystal_lattices"), "available");
  e = researchMonth(queueTech(e, "prospecting"), [], 1);
  assert.ok(knownTechs(e).includes("deep_core"));
});

test("modifiers: depots, launches, survey ships, colony ships, bulk haulers", () => {
  let { e, a } = richColony();
  const s = colonyOn(e, a)!.state;
  const plain = { depot: depotCapacity(s), up: launchCapacity(s).up, survey: surveyCost(e).energy!, months: shipMonths(e) };
  assert.match(checkBuildFreighter(e, a, "bulk")!, /Bulk Haulers/);
  e = setResearch(e, a, 500, ["orbital_logistics", "compressed_storage", "elevator_theory", "mass_drivers", "bulk_haulers", "stellar_cartography", "colony_pods"]);
  const t = colonyOn(e, a)!.state;
  assert.equal(depotCapacity(t), Math.round(plain.depot * 1.5));
  assert.equal(launchCapacity(t).up, plain.up + 20);
  assert.equal(surveyCost(e).energy, Math.ceil(SURVEY_SHIP.cost.energy! / 2));
  assert.equal(shipMonths(e), plain.months - 2);
  assert.equal(checkBuildFreighter(e, a, "bulk"), null);
  e = build(buildFreighter(e, a, "bulk"));
  assert.ok(e.hulls.some((h) => h.home === a && h.hold === HULLS.find((x) => x.id === "bulk")!.hold));
});
