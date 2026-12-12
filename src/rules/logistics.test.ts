// Logistics tests: hulls, routes, the dispatcher, sharing, delivery, and the war hooks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FREIGHT, FREIGHTER, INTERSTELLAR_FREIGHT_MULT } from "./data.ts";
import { buildFreighter, buildShip, shipyardsAt, checkBuildFreighter, colonyOn, survey, surveyable, tickEmpire, withColony, sendShip } from "./empire.ts";
import { depotTarget, economy, exportReserve, importAsk, importLevel, launchCapacity, setPlan, setTarget } from "./engine.ts";
import type { Empire } from "./empire.ts";
import { pathBetween, pid, sysOf, travelTime } from "./galaxy.ts";
import { addRoute, available, requestsOf, checkRoute, deliver, deliveriesTo, dispatch, freightRate, hullsAt, logisticsReport, nearbyFor, removeRoute, routeStatus, routeThroughput, setPriority, systemOrbit, withNearby } from "./logistics.ts";
import { depotCapacity, depotUsed, order, tick } from "./engine.ts";
import { AUTO_LIFT, DEPOT, ORBITALS } from "./data.ts";
import { build, fly, landFirst, richColony, withShipyard } from "./testkit.ts";
import type { Stock } from "./types.ts";

const orb = (e: Empire, p: number) => colonyOn(e, p)!.state.orbitStock;
const setOrbit = (e: Empire, p: number, s: Partial<Stock>) => withColony(e, p, { ...colonyOn(e, p)!.state, orbitStock: { ...orb(e, p), ...s } });
const freights = (e: Empire) => e.fleet.filter((f) => f.kind === "freight");
/** A rich colony a, plus a landed colony far in the next system (for lane routes). */
function twoSystems() {
  let { e, a } = richColony();
  const target = surveyable(e)[0];
  e = fly(build(survey(build(buildShip(e, a)), a, target)));
  const rocky = e.galaxy.systems[target].planets.findIndex((p) => p.kind === "rocky");
  const far = pid(target, rocky);
  e = landFirst(fly(sendShip(e, far)), far);
  e = setOrbit(e, a, { food: 200, minerals: 300 });
  return { e, a, b: far };
}
/** Two landed colonies in the home system, a rich and a fresh one. */
function pair() {
  let { e, a, b } = richColony();
  e = landFirst(fly(sendShip(build(buildShip(e, a)), b)), b);
  e = withColony(e, b, withShipyard(colonyOn(e, b)!.state));
  return { e, a, b };
}
/** Total of one resource held in orbit plus flying, across the empire (goods must never appear or vanish). */
const total = (e: Empire, k: keyof Stock) => e.colonies.reduce((t, c) => t + c.state.orbitStock[k], 0) + freights(e).reduce((t, f) => t + (f.cargo!.resource === k ? f.cargo!.amount : 0), 0);


test("every new colony arrives with one freighter; more are built at its shipyard", () => {
  let { e, a, b } = pair();
  assert.equal(hullsAt(e, a).length, 1);
  assert.equal(hullsAt(e, b).length, 1);
  const none = setOrbit(setOrbit(e, b, { alloys: 0 }), a, { alloys: 0 });
  assert.match(checkBuildFreighter(none, b)!, /alloys/, "nothing anywhere in the system");
  const before = orb(e, a).alloys;
  e = buildFreighter(e, a);
  assert.equal(orb(e, a).alloys, before - FREIGHTER.cost.alloys!);
  assert.equal(shipyardsAt(e, a).free, 0, "the slipway is busy (more would queue)");
  e = build(e);
  assert.equal(hullsAt(e, a).length, 2);
  assert.ok(e.news.some((n) => /New freighter/.test(n.text)));
});

test("depots: each colony's orbit has a capacity; Orbital Depots add to it; launches stop when it is full", () => {
  let { e, a } = pair();
  const s = colonyOn(e, a)!.state;
  assert.equal(depotCapacity(s), DEPOT.base);
  assert.ok(ORBITALS.some((o) => o.id === "depot"));
  const full = { ...s, orbitStock: { minerals: DEPOT.base, food: 0, alloys: 0, research: 0 }, lifts: [{ resource: "minerals" as const, amount: 10, up: true }] };
  assert.equal(economy(full).launch.moved[0], 0, "no room: nothing goes up");
});

test("a depot full of one good doesn't jam: goods nobody asked for go down to make room for what is lifted", () => {
  const { e, a } = pair();
  const s = colonyOn(e, a)!.state;
  // the jam Tijmen hit: the depot is full of one good (food here), and the minerals a build needs can't come up
  const jammed = { ...s, orbitStock: { minerals: 0, food: DEPOT.base, alloys: 0, research: 0 }, lifts: [{ resource: "minerals" as const, amount: 10, up: true }] };
  const eco = economy(jammed);
  assert.ok(eco.launch.moved[0] > 0, "minerals still go up");
  assert.ok((eco.launch.cleared.food ?? 0) >= eco.launch.moved[0], "food went down to make room");
  const t = tick(jammed);
  assert.ok(t.orbitStock.minerals > 0);
  assert.ok(depotUsed(t) <= depotCapacity(t), "never over capacity");
});

test("a depot over capacity sends goods nobody asked for down, but keeps what builds wait for", () => {
  const { e, a } = pair();
  const s = colonyOn(e, a)!.state;
  const over = { ...s, lifts: [], orbitStock: { minerals: 300, food: 300, alloys: 0, research: 0 },
    queue: [{ action: { kind: "orbital" as const, id: "solar", block: 0, layer: 0 as const }, left: 4, total: 4, paid: { surface: {}, orbit: {} }, waiting: { minerals: 300 } }] };
  const eco = economy(over);
  assert.equal(eco.launch.cleared.minerals ?? 0, 0, "minerals are waited for: they stay");
  assert.ok((eco.launch.cleared.food ?? 0) > 0, "food goes down");
});

test("the system's goods are one inventory: an orbital ordered where the goods aren't waits for freighters", () => {
  let { e, b } = pair();
  e = setOrbit(e, b, { alloys: 0, minerals: 0 });
  e = withNearby(e);
  const sb = colonyOn(e, b)!.state;
  assert.ok(nearbyFor(e, b).alloys >= 30, "b can count on a's alloys");
  const blk = sb.blocks.findIndex((x, i) => x.owned && !sb.orbit[i][0]);
  e = withColony(e, b, order(sb, { kind: "orbital", id: "solar", block: blk, layer: 0 }));
  const q = colonyOn(e, b)!.state.queue[0];
  assert.deepEqual(q.waiting, { alloys: 30 }, "waits for the alloys to arrive");
  const left = q.left;
  e = tickEmpire(e);
  assert.equal(colonyOn(e, b)!.state.queue[0]?.left, left, "no work before the goods arrive");
  const haul = deliveriesTo(e, b);
  assert.ok(haul.some((f) => f.cargo!.resource === "alloys"), "a freighter is bringing them");
  for (let k = 0; k < 30 && !colonyOn(e, b)!.state.orbit[blk][0]; k++) e = tickEmpire(e);
  assert.equal(colonyOn(e, b)!.state.orbit[blk][0], "solar", "built once the goods arrived and the work was done");
});

test("a shipyard job waits for goods hauled in from the rest of the system", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, b, { alloys: 0, minerals: 0 });
  e = buildFreighter(e, b);
  assert.ok(e.yards[0].waiting && e.yards[0].waiting.alloys === FREIGHTER.cost.alloys, "nothing at b yet");
  e = tickEmpire(e);
  assert.equal(e.yards[0].left, FREIGHTER.buildMonths, "no work while waiting");
  e = build(e);
  assert.equal(hullsAt(e, b).length, 2);
  assert.ok(orb(e, a).alloys < 200, "the alloys came from a");
});

test("a depot over capacity sends its overflow to the depot with most room", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, a, { minerals: DEPOT.base + 100, food: 0, alloys: 0 });
  e = setOrbit(e, b, { minerals: 0, food: 0, alloys: 0 });
  e = dispatch({ ...e, month: e.month + 1 });
  const f = freights(e).find((x) => x.from === a && x.to === b);
  assert.ok(f && f.cargo!.resource === "minerals", "overflow goes to b");
});

test("freighters fly home -> source -> destination -> home, and use the closest idle one", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, b, { alloys: 0 });
  e = buildFreighter(e, b);
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  const f = freights(e)[0];
  assert.equal(f.from, a);
  assert.equal(f.hull, hullsAt(e, a)[0].id, "a's own freighter is closest to the goods");
  assert.equal(f.depart, e.month, "already at the source");
  assert.equal(hullsAt(e, a)[0].busyUntil, e.month + 2 * travelTime(e.galaxy, a, b));
});

test("lane routes only run between systems; inside one, freighters haul by themselves", () => {
  const { e, a, b } = pair();
  assert.match(checkRoute(e, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 5 } })!, /by themselves/);
});

test("lane routes are checked: real cargo, known rules, no duplicates, a cap per colony", () => {
  let { e, a, b } = twoSystems();
  assert.match(checkRoute(e, { from: a, to: a, resource: "food", rule: { kind: "fixed", amount: 5 } })!, /another/);
  assert.match(checkRoute(e, { from: a, to: b, resource: "research", rule: { kind: "fixed", amount: 5 } })!, /cargo/);
  assert.match(checkRoute(e, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 7 } })!, /rule/);
  e = addRoute(e, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 5 } });
  assert.match(checkRoute(e, { from: a, to: b, resource: "food", rule: { kind: "keep", level: FREIGHT.keepLevels[0] } })!, /already/);
  for (const k of ["minerals", "alloys"] as const) e = addRoute(e, { from: a, to: b, resource: k, rule: { kind: "fixed", amount: 5 } });
  e = addRoute(e, { from: b, to: a, resource: "food", rule: { kind: "fixed", amount: 5 } });
  assert.match(checkRoute(e, { from: a, to: b, resource: "food", rule: { kind: "keep", level: FREIGHT.keepLevels[1] } })!, /At most|already/);
  e = removeRoute(e, e.routes[0].id);
  assert.equal(e.routes.length, 3);
});

test("a lane route flies one cargo per trip along its path, pays more, and delivers on arrival", () => {
  let { e, a, b } = twoSystems();
  e = addRoute(e, { from: a, to: b, resource: "minerals", rule: { kind: "fixed", amount: 10 } });
  const m0 = orb(e, a).minerals, cr0 = e.credits, all = total(e, "minerals");
  e = dispatch({ ...e, month: e.month + 1 });
  const f = freights(e).find((x) => x.route === e.routes[0].id)!;
  assert.equal(f.cargo!.amount, 10);
  assert.equal(orb(e, a).minerals, m0 - 10);
  assert.ok(Math.abs(cr0 - e.credits - 10 * freightRate(a, b)) < 1e-9, "the fee is paid in credits");
  assert.equal(freightRate(a, b), FREIGHT.creditsPerUnit * INTERSTELLAR_FREIGHT_MULT);
  assert.equal(freightRate(a, a), 0, "hauls inside a system are free");
  assert.deepEqual(f.path, pathBetween(e.galaxy, sysOf(a), sysOf(b)));
  assert.equal(total(e, "minerals"), all, "nothing appears or vanishes");
  assert.match(routeStatus(e, e.routes[0]).text, /in flight/);
  assert.ok(routeThroughput(e, e.routes[0]) < 5);
  const b0 = orb(e, b).minerals;
  assert.equal(orb(deliver(e, f), b).minerals, b0 + 10);
});

test("a keep route tops the destination up to its level, counting cargo on the way", () => {
  let { e, a, b } = twoSystems();
  e = setOrbit(e, b, { food: FREIGHT.keepLevels[0] - 10 });
  e = addRoute(e, { from: a, to: b, resource: "food", rule: { kind: "keep", level: FREIGHT.keepLevels[0] } });
  e = dispatch({ ...e, month: e.month + 1 });
  assert.equal(freights(e).find((f) => f.route)!.cargo!.amount, 10, "just the gap");
  e = { ...e, hulls: [...e.hulls, { id: 99, home: a, hold: FREIGHTER.hold, busyUntil: 0 }] };
  e = dispatch(e);
  assert.equal(freights(e).filter((f) => f.route).length, 1, "the second freighter sees the 10 on the way");
});

test("lane routes take freighters by priority; stalled routes say why", () => {
  let { e, a, b } = twoSystems();
  e = addRoute(e, { from: a, to: b, resource: "minerals", rule: { kind: "fixed", amount: 5 } });
  e = addRoute(e, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 5 } });
  e = setPriority(e, e.routes[1].id, 5);
  e = { ...e, hulls: e.hulls.filter((h) => h.home !== a || h.id === hullsAt(e, a)[0].id) };
  e = dispatch({ ...e, month: e.month + 1 });
  assert.equal(freights(e).filter((f) => f.route).length, 1);
  assert.equal(freights(e).find((f) => f.route)!.cargo!.resource, "food", "higher priority first");
  assert.match(logisticsReport(e).stalled[0].text, /busy/);
  let dry = setOrbit(e, a, { minerals: 0 });
  dry = { ...dry, fleet: [], hulls: dry.hulls.map((h) => ({ ...h, busyUntil: 0 })) };
  assert.match(routeStatus(dry, dry.routes[0]).text, /nothing to carry/);
  const noHull = { ...dry, hulls: dry.hulls.filter((h) => h.home !== a) };
  assert.match(routeStatus(noHull, noHull.routes[1]).text, /no freighter/);
});

test("fees that can't be paid shrink the trip, and never go negative", () => {
  let { e, a, b } = twoSystems();
  e = { ...e, credits: 1 };
  e = addRoute(e, { from: a, to: b, resource: "minerals", rule: { kind: "fixed", amount: 25 } });
  e = dispatch({ ...e, month: e.month + 1 });
  const f = freights(e).find((x) => x.route)!;
  assert.equal(f.cargo!.amount, Math.floor(1 / freightRate(a, b)));
  assert.ok(e.credits >= 0);
});

test("the system inventory adds up every depot plus cargo flying between them", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, b, { alloys: 0 });
  e = buildFreighter(e, b);
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  const inv = systemOrbit(e, sysOf(a));
  assert.equal(inv.depots.length, 2);
  assert.equal(inv.capacity, 2 * DEPOT.base);
  const flying = freights(e).filter((f) => f.cargo!.resource === "alloys").reduce((t, f) => t + f.cargo!.amount, 0);
  assert.equal(inv.moving.alloys, flying);
  assert.equal(flying, FREIGHTER.cost.alloys, "two trips: a full hold and the rest");
  assert.equal(inv.held.alloys, orb(e, a).alloys + orb(e, b).alloys);
  assert.ok(available(e, b).alloys >= orb(e, b).alloys);
});

test("cargo for a colony that no longer exists is lost, not duplicated", () => {
  const { e, a, b } = pair();
  const f = { kind: "freight" as const, from: a, to: b, depart: 0, arrive: 1, cargo: { resource: "food" as const, amount: 5 } };
  const gone = { ...e, colonies: e.colonies.filter((c) => c.planet !== b) };
  assert.deepEqual(deliver(gone, f).colonies, gone.colonies);
});

test("the overview lists routes, freighters, goods being waited for, and shortages", () => {
  let { e, b } = pair();
  e = setOrbit(e, b, { alloys: 0 });
  e = buildFreighter(e, b);
  const r = logisticsReport(e);
  assert.equal(r.hulls.total, 2);
  assert.ok(r.waiting.some((w) => w.planet === b && w.resource === "alloys"));
  assert.ok(Array.isArray(r.shortages));
});

test("a long run conserves goods: freight never creates or loses any", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, a, { minerals: DEPOT.base + 200 });
  for (let m = 0; m < 24; m++) {
    const before = total(e, "minerals");
    e = dispatch({ ...e, month: e.month + 1 });
    for (const f of freights(e).filter((x) => x.arrive <= e.month)) e = { ...deliver(e, f), fleet: e.fleet.filter((x) => x !== f) };
    assert.ok(Math.abs(total(e, "minerals") - before) < 1e-6, `month ${m}`);
  }
  assert.ok(orb(e, b).minerals > 0, "the overflow moved");
});

test("depot targets: every depot keeps a target per good, and asks the rest of the system to fill it", () => {
  let { e, a, b } = pair();
  assert.throws(() => setTarget(colonyOn(e, b)!.state, "minerals", 33), /Unknown target/);
  e = setOrbit(e, a, { food: 400, minerals: 100, alloys: 100 });
  e = setOrbit(e, b, { minerals: 0, food: 0 });
  const s = { ...colonyOn(e, b)!.state, stock: { ...colonyOn(e, b)!.state.stock, food: 0 } };
  e = withColony(e, b, setTarget(s, "food", 250));
  assert.equal(depotTarget(colonyOn(e, b)!.state, "food"), 250);
  assert.equal(depotTarget(colonyOn(e, b)!.state, "minerals"), AUTO_LIFT.buffer.minerals, "the rest keep the default");
  assert.equal(requestsOf(e, colonyOn(e, b)!).food, 250);
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  const food = freights(e).filter((f) => f.from === a && f.to === b && f.cargo!.resource === "food");
  assert.ok(food.length, "food flies from a to fill b's target");
  assert.ok(orb(e, a).food >= depotTarget(colonyOn(e, a)!.state, "food"), "but never from below a's own target");
  assert.ok(!freights(e).some((f) => f.cargo!.resource === "minerals"), "a's minerals are all its own target: nothing to share");
  // back to the default
  e = withColony(e, b, setTarget(colonyOn(e, b)!.state, "food", undefined));
  assert.equal(requestsOf(e, colonyOn(e, b)!).food, AUTO_LIFT.buffer.food);
});

test("a build may draw on another depot's target stock; filling a target never does", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, a, { alloys: depotTarget(colonyOn(e, a)!.state, "alloys") });
  e = setOrbit(e, b, { alloys: 0 });
  assert.equal(checkBuildFreighter(e, b), null, "b can count on a's target stock for a freighter");
  e = buildFreighter(e, b);
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  assert.equal(freights(e).filter((f) => f.cargo!.resource === "alloys").reduce((t, f) => t + f.cargo!.amount, 0), FREIGHTER.cost.alloys, "just what the yard needs");
});

test("a farm world feeds a forge world: exports go up, freighters carry them, imports come down", () => {
  let { e, a, b } = pair();
  const sa = colonyOn(e, a)!.state, sb = colonyOn(e, b)!.state;
  e = withColony(e, a, setPlan({ ...sa, stock: { ...sa.stock, minerals: 600 }, orbitStock: { ...sa.orbitStock, minerals: 100, alloys: 100, food: 100 } }, "minerals", "export"));
  e = withColony(e, b, setPlan({ ...sb, stock: { ...sb.stock, minerals: 0 }, orbitStock: { ...sb.orbitStock, minerals: 0 } }, "minerals", "import"));
  const level = importLevel(economy(colonyOn(e, b)!.state).surfaceUse, "minerals");
  assert.equal(importAsk(colonyOn(e, b)!.state).minerals, level, "the importer's depot asks for a full surface");
  assert.equal(withNearby(e).colonies.find((c) => c.planet === b)!.state.wants?.minerals ?? 0, 0, "imports aren't kept in orbit");
  const before = total(e, "minerals") + colonyOn(e, a)!.state.stock.minerals + colonyOn(e, b)!.state.stock.minerals;
  let landed = 0;
  for (let m = 0; m < 12; m++) { landed += economy(colonyOn(e, b)!.state).launch.imported.minerals ?? 0; e = tickEmpire(e); }
  assert.ok(landed >= 10, `minerals came down at the forge world (${landed})`);
  assert.ok(colonyOn(e, b)!.state.stock.minerals >= 10, "its surface gets stocked");
  const ra = exportReserve(economy(colonyOn(e, a)!.state).surfaceUse, "minerals");
  assert.ok(colonyOn(e, a)!.state.stock.minerals >= ra - 1e-6 && colonyOn(e, a)!.state.stock.minerals < 600, "the exporter keeps its reserve and lifts the rest");
  assert.ok(before > 0);
});

test("an exporter lifts its surplus above the reserve; an importer brings down only what orbit doesn't need", () => {
  const { e, a } = pair();
  const s0 = colonyOn(e, a)!.state;
  const ex = setPlan({ ...s0, stock: { ...s0.stock, food: 500 }, orbitStock: { ...s0.orbitStock, minerals: 100, alloys: 100, food: 0 }, lifts: [] }, "food", "export");
  const eco = economy(ex);
  const up = eco.launch.auto.filter((x) => x.resource === "food").reduce((t, x) => t + x.amount, 0);
  assert.equal(up, eco.launch.capUp, "food goes up as far as capacity allows");
  assert.ok(ex.stock.food + eco.net.food >= exportReserve(eco.surfaceUse, "food") - 1e-6, "never below the reserve");
  // an importer with goods its own build waits for keeps those in orbit
  const im = setPlan({ ...s0, stock: { ...s0.stock, minerals: 0 }, orbitStock: { ...s0.orbitStock, minerals: 300, food: 0, alloys: 0 }, wants: { minerals: 250 }, lifts: [] }, "minerals", "import");
  const ei = economy(im);
  assert.ok((ei.launch.imported.minerals ?? 0) >= 1, "some comes down");
  assert.ok(im.orbitStock.minerals + ei.orbitNet.minerals >= 250, "what the build waits for stays up");
  assert.ok(im.stock.minerals + ei.net.minerals <= importLevel(ei.surfaceUse, "minerals") + 1e-6, "only up to the import level");
  assert.ok(!ei.launch.auto.some((x) => x.resource === "minerals"), "an importer never lifts what it imports");
});

test("Freight Lines adds half again to every colony's launch capacity", () => {
  const { e, a } = pair();
  const s = colonyOn(e, a)!.state;
  const before = launchCapacity(s).up;
  assert.equal(launchCapacity({ ...s, techs: [...s.techs, "freight_lines"] }).up, Math.round(before * 1.5));
});
