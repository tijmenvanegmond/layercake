// Logistics tests: hulls, routes, the dispatcher, sharing, delivery, and the war hooks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FREIGHT, FREIGHTER, HULLS, INTERSTELLAR_FREIGHT_MULT } from "./data.ts";
import { buildFreighter, buildShip, shipyardsAt, checkBuildFreighter, colonyOn, survey, surveyable, tickEmpire, withColony, sendShip } from "./empire.ts";
import { armyFood, depotTarget, drainAsk, drainLevel, economy, feedReserve, launchCapacity, planOf, setPlan, setShare, setShares, shareOf } from "./engine.ts";
import type { Empire } from "./empire.ts";
import { pathBetween, pid, sysOf, travelTime } from "./galaxy.ts";
import { addRoute, asksOf, holdAt, hullDef, newestHull, newHull, outdated, refitHulls, dockOf, hullWhere, available, convoys, requestsOf, UPKEEP_MONTHS, checkRoute, deliver, deliveriesTo, dispatch, freightRate, hullsAt, colonyView, logisticsReport, nearbyFor, removeRoute, routeStatus, routeThroughput, setPriority, systemOrbit, withNearby } from "./logistics.ts";
import { depotCapacity, depotUsed, order, tick } from "./engine.ts";
import { DEPOT, ORBITALS } from "./data.ts";
import { build, fly, landFirst, richColony, withShipyard } from "./testkit.ts";
import { newWarship, warMonth } from "./war.ts";
import type { LogEntry, Stock } from "./types.ts";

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

test("colonyView: a colony's state with its system's spare as it is now, one object per empire, the state itself when up to date", () => {
  let { e, a, b } = pair();
  e = withNearby(e);
  const c = colonyOn(e, b)!;
  assert.equal(colonyView(e, c), c.state, "nearby already up to date: the state itself (its economy is shared)");
  // a's depot changes: b's view has the new spare (a new object, once per empire)
  const e2 = setOrbit(e, a, { alloys: orb(e, a).alloys + 50 });
  const c2 = colonyOn(e2, b)!, v = colonyView(e2, c2);
  assert.notEqual(v, c2.state);
  assert.deepEqual(v.nearby, nearbyFor(e2, b));
  assert.equal(colonyView(e2, c2), v);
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

test("haulers are always over a planet: loading at the source and spooling up, then over the destination, then home", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, b, { alloys: 0 });
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  const f = freights(e)[0], h = e.hulls.find((x) => x.id === f.hull)!, t = travelTime(e.galaxy, a, b);
  assert.deepEqual(hullWhere(h, e.month), { planet: a, jumping: true, to: b, loaded: true, left: t });
  assert.deepEqual(hullWhere(h, f.arrive), { planet: b, jumping: true, to: a, loaded: false, left: t }, "unloaded, spooling home");
  assert.deepEqual(hullWhere(h, h.busyUntil), { planet: a, jumping: false, loaded: false, left: 0 }, "docked at home");
  assert.ok(dockOf(colonyOn(e, a)!.state) === null || typeof dockOf(colonyOn(e, a)!.state)!.slot === "number");
  const s = colonyOn(e, a)!.state;
  assert.deepEqual(dockOf({ ...s, orbit: s.orbit.map((o, i) => (i === 3 ? [o[0], "depot"] : [null, null])) }), { slot: 3, layer: 1 }, "it docks at the depot");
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
  e = { ...e, hulls: [...e.hulls, { id: 99, home: a, busyUntil: 0 }] };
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

test("depot shares: a depot's room is split per good (at most 100% together); a fed share is not a request", () => {
  const { e, a, b } = pair();
  let s = colonyOn(e, b)!.state;
  assert.equal(shareOf(s, "minerals"), DEPOT.shares.minerals);
  assert.equal(depotTarget(s, "minerals"), Math.floor((depotCapacity(s) * DEPOT.shares.minerals!) / 100));
  s = setShare(s, "food", 90);
  assert.equal(shareOf(s, "food"), 100 - shareOf(s, "minerals") - shareOf(s, "alloys"), "clamped so the shares fit");
  s = setShare(setShare(s, "minerals", 0), "food", 63);
  assert.equal(shareOf(s, "food"), 65, "in steps");
  assert.equal(planOf(s, "food"), "feed", "every good feeds by default");
  const all = setShares(s, { minerals: 50, alloys: 25, food: 25 });
  assert.deepEqual([shareOf(all, "minerals"), shareOf(all, "alloys"), shareOf(all, "food")], [50, 25, 25], "the bar sets all three at once");
  assert.throws(() => setShares(s, { minerals: 60, alloys: 30, food: 30 }), /more than 100/);
  assert.equal(requestsOf(withColony(e, b, s), { ...colonyOn(e, b)!, state: s }).food ?? 0, 0, "feeding asks the system for nothing");
  assert.ok(a !== b);
});

test("a fed depot share fills from the surface; a drained one from depots that feed it, and goes down to the surface", () => {
  let { e, a, b } = pair();
  const sa = colonyOn(e, a)!.state, sb = colonyOn(e, b)!.state;
  e = withColony(e, a, { ...sa, stock: { ...sa.stock, minerals: 600 }, orbitStock: { ...sa.orbitStock, minerals: 0, alloys: 100, food: 100 } });
  e = withColony(e, b, setPlan({ ...sb, stock: { ...sb.stock, minerals: 0 }, orbitStock: { ...sb.orbitStock, minerals: 0 } }, "minerals", "drain"));
  const tb = depotTarget(colonyOn(e, b)!.state, "minerals"), level = drainLevel(economy(colonyOn(e, b)!.state).surfaceUse, "minerals");
  assert.equal(drainAsk(colonyOn(e, b)!.state).minerals, tb + level, "the drain asks for its share and a stocked surface");
  assert.equal(withNearby(e).colonies.find((c) => c.planet === b)!.state.wants?.minerals ?? 0, 0, "a drained share is never kept up");
  let landed = 0, fed = 0;
  for (let m = 0; m < 12; m++) {
    landed += economy(colonyOn(e, b)!.state).launch.imported.minerals ?? 0;
    fed += economy(colonyOn(e, a)!.state).launch.auto.filter((x) => x.resource === "minerals" && x.why === "feeds the depot").reduce((t, x) => t + x.amount, 0);
    e = tickEmpire(e);
  }
  assert.ok(fed >= 20, `a fed its share from the surface (${fed})`);
  assert.ok(landed >= 10, `minerals came down at the draining world (${landed})`);
  assert.ok(colonyOn(e, b)!.state.stock.minerals >= 10, "its surface gets stocked");
  assert.ok(colonyOn(e, a)!.state.stock.minerals >= feedReserve(economy(colonyOn(e, a)!.state).surfaceUse, "minerals") - 1e-6, "the feeder keeps its reserve");
});

test("feeding never lifts past the share or below the surface reserve; draining keeps what orbit's own build needs", () => {
  const { e, a } = pair();
  const s0 = colonyOn(e, a)!.state;
  const fd = { ...s0, stock: { ...s0.stock, food: 500 }, orbitStock: { ...s0.orbitStock, minerals: depotTarget(s0, "minerals"), alloys: depotTarget(s0, "alloys"), food: 0 }, lifts: [] };
  const eco = economy(fd);
  const up = eco.launch.auto.filter((x) => x.resource === "food").reduce((t, x) => t + x.amount, 0);
  assert.ok(up >= 1 && up <= Math.min(eco.launch.capUp, depotTarget(fd, "food")), "food goes up within capacity and its share");
  const lean = { ...fd, stock: { ...fd.stock, food: 60 } };
  const el = economy(lean);
  assert.ok(lean.stock.food + el.net.food >= feedReserve(el.surfaceUse, "food") - 1e-6, "never below the reserve");
  assert.equal(el.launch.held.food?.why, "surface keeps", "and it says why the rest stays down");
  // a drainer with goods its own build waits for keeps those in orbit
  const dr = setPlan({ ...s0, stock: { ...s0.stock, minerals: 0 }, orbitStock: { ...s0.orbitStock, minerals: 300, food: 0, alloys: 0 }, wants: { minerals: 250 }, lifts: [] }, "minerals", "drain");
  const ed = economy(dr);
  assert.ok((ed.launch.imported.minerals ?? 0) >= 1, "some comes down");
  assert.ok(dr.orbitStock.minerals + ed.orbitNet.minerals >= 250, "what the build waits for stays up");
  assert.ok(dr.stock.minerals + ed.net.minerals <= drainLevel(ed.surfaceUse, "minerals") + 1e-6, "only up to the drain level");
  assert.ok(!ed.launch.auto.some((x) => x.resource === "minerals"), "a drained good never goes up");
});

test("a build may draw on another depot's fed share; a drain never takes from another drainer", () => {
  let { e, a, b } = pair();
  e = setOrbit(e, a, { alloys: 60 });
  e = setOrbit(e, b, { alloys: 0 });
  assert.equal(checkBuildFreighter(e, b), null, "b can count on a's share for a freighter");
  e = buildFreighter(e, b);
  e = dispatch({ ...withNearby(e), month: e.month + 1 });
  assert.equal(freights(e).filter((f) => f.cargo!.resource === "alloys").reduce((t, f) => t + f.cargo!.amount, 0), FREIGHTER.cost.alloys, "just what the yard needs");
  // both drain food: neither feeds the other
  let { e: e2, a: a2, b: b2 } = pair();
  e2 = withColony(e2, a2, setPlan({ ...colonyOn(e2, a2)!.state, orbitStock: { ...colonyOn(e2, a2)!.state.orbitStock, food: 50 } }, "food", "drain"));
  e2 = withColony(e2, b2, setPlan({ ...colonyOn(e2, b2)!.state, orbitStock: { ...colonyOn(e2, b2)!.state.orbitStock, food: 0 } }, "food", "drain"));
  e2 = dispatch({ ...withNearby(e2), month: e2.month + 1 });
  assert.ok(!freights(e2).some((f) => f.cargo!.resource === "food"));
});

test("Freight Lines adds half again to every colony's launch capacity", () => {
  const { e, a } = pair();
  const s = colonyOn(e, a)!.state;
  const before = launchCapacity(s).up;
  assert.equal(launchCapacity({ ...s, techs: [...s.techs, "freight_lines"] }).up, Math.round(before * 1.5));
});

test("convoys: a drained depot with no feeder in its system pulls from your other systems by itself, over open lanes", () => {
  let { e, a, b } = twoSystems();
  const sb = colonyOn(e, b)!.state;
  e = withColony(e, b, setPlan({ ...sb, orbitStock: { ...sb.orbitStock, food: 0 } }, "food", "drain"));
  e = setOrbit(e, a, { food: 300 });
  const ask = drainAsk(colonyOn(e, b)!.state).food!;
  assert.ok(ask >= FREIGHT.convoyMin);
  const cr0 = e.credits, all = total(e, "food");
  let d = dispatch(withNearby({ ...e, month: e.month + 1 }));
  const c = convoys(d), sent = (x: Empire) => convoys(x).reduce((t, f) => t + f.cargo!.amount, 0);
  assert.ok(c.length >= 1, "convoys fly, no route needed");
  assert.ok(c.every((f) => f.from === a && f.to === b && f.cargo!.resource === "food" && f.route === undefined));
  assert.deepEqual(c[0].path, pathBetween(e.galaxy, sysOf(a), sysOf(b)), "they fly the lanes");
  assert.ok(sent(d) <= ask);
  assert.ok(Math.abs(cr0 - d.credits - sent(d) * freightRate(a, b)) < 1e-9, "they pay the lane fee");
  assert.equal(total(d, "food"), all, "nothing appears or vanishes");
  // Freight Lines halves the fee
  const fl = withColony(e, a, { ...colonyOn(e, a)!.state, techs: [...colonyOn(e, a)!.state.techs, "freight_lines"] });
  d = dispatch(withNearby({ ...fl, month: e.month + 1 }));
  assert.ok(Math.abs(cr0 - d.credits - sent(d) * freightRate(a, b) / 2) < 1e-9, "Freight Lines: half the fee");
  // small asks wait for a load; an enemy-held destination system gets nothing
  assert.equal(convoys(dispatch(withNearby({ ...setOrbit(e, a, { food: FREIGHT.convoyMin - 1 }), month: e.month + 1 }))).length, 0, "too little to send");
  assert.equal(convoys(dispatch(withNearby({ ...e, avoid: [sysOf(b)], month: e.month + 1 }))).length, 0, "no open lane, no convoy");
  // a feeding depot never asks: with b feeding food, nothing flies
  assert.equal(convoys(dispatch(withNearby({ ...withColony(e, b, setPlan(colonyOn(e, b)!.state, "food", "feed")), month: e.month + 1 }))).length, 0);
});

test("convoys over months: food shipped in fills a drained depot and lands on the surface", () => {
  let { e, a, b } = twoSystems();
  const sb = colonyOn(e, b)!.state;
  e = withColony(e, b, setPlan({ ...sb, stock: { ...sb.stock, food: 0 }, orbitStock: { ...sb.orbitStock, food: 0 } }, "food", "drain"));
  let landed = 0;
  for (let m = 0; m < 24; m++) {
    e = setOrbit(e, a, { food: 300 });
    landed += economy(colonyOn(e, b)!.state).launch.imported.food ?? 0;
    e = tickEmpire(e);
  }
  assert.ok(landed >= 10, `food came down at the far world (${landed})`);
  assert.ok(orb(e, b).food + landed >= 60, `and fills its drained share (${orb(e, b).food} in orbit)`);
});

test("troops eat food: a colony with an army asks its depot for months of rations, which convoys bring", () => {
  let { e, a, b } = twoSystems();
  const sb = colonyOn(e, b)!.state;
  e = withColony(e, b, { ...sb, units: 20, orbitStock: { ...sb.orbitStock, food: 0 } });
  const eat = armyFood(colonyOn(e, b)!.state);
  assert.ok(eat > 0);
  assert.ok((asksOf(e, colonyOn(e, b)!).need.food ?? 0) >= eat * UPKEEP_MONTHS - 1e-9, "rations are a need, not a drain");
  e = setOrbit(e, a, { food: 300 });
  const d = dispatch(withNearby({ ...e, month: e.month + 1 }));
  assert.ok(convoys(d).some((f) => f.to === b && f.cargo!.resource === "food"), "a feeding depot elsewhere sends rations");
});

// ------------------------------------------------------------------ freighter classes
const PATH_TECHS = ["orbital_logistics", "bulk_haulers", "freight_lines", "jump_clippers", "ironclads"];
/** Every colony knows these techs. */
const knowing = (e: Empire, techs: string[]): Empire => ({ ...e, colonies: e.colonies.map((c) => ({ ...c, state: { ...c.state, techs } })) });

test("freighter classes: each research replaces the last one, in the yard and with new colonies", () => {
  assert.deepEqual(PATH_TECHS.map((_, i) => newestHull(PATH_TECHS.slice(0, i + 1)).id), ["freighter", "bulk", "bulk", "clipper", "ironclad"]);
  let { e, a } = richColony();
  assert.match(checkBuildFreighter(e, a, "clipper")!, /Needs Jump Clippers/);
  e = setOrbit(knowing(e, PATH_TECHS.slice(0, 4)), a, { alloys: 500 });
  assert.match(checkBuildFreighter(e, a, "freighter")!, /replaced/);
  assert.match(checkBuildFreighter(e, a, "bulk")!, /replaced/);
  e = build(buildFreighter(e, a));
  assert.equal(hullDef(e.hulls.at(-1)!).id, "clipper", "the yard builds the newest");
});

test("refits: older freighters become the newest class where they dock, one a month, from what their depot can spare", () => {
  let { e, a } = pair();
  e = { ...e, hulls: [...e.hulls.filter((h) => h.home === a), newHull(90, a), { ...newHull(91, a), busyUntil: e.month + 5 }] };
  e = setOrbit(knowing(e, PATH_TECHS.slice(0, 2)), a, { alloys: 0 });
  const news: LogEntry[] = [];
  assert.equal(refitHulls(e, news), e, "no alloys: nothing happens");
  const cost = HULLS[1].refit.alloys!;
  assert.equal(asksOf(e, colonyOn(e, a)!).need.alloys, cost, "the depot asks for the alloys");
  e = refitHulls(setOrbit(e, a, { alloys: 100 }), news);
  assert.equal(orb(e, a).alloys, 100 - cost);
  assert.deepEqual(e.hulls.map((h) => hullDef(h).id).sort(), ["bulk", "freighter", "freighter"], "one at a time");
  assert.equal(holdAt(e, a), 150);
  e = refitHulls(e, news);
  assert.equal(outdated(e, colonyOn(e, a)!).length, 1, "the one under way waits until it is home");
  assert.equal(refitHulls(e, news), e);
  e = refitHulls({ ...e, month: e.month + 5 }, news);
  assert.equal(outdated(e, colonyOn(e, a)!).length, 0);
  assert.deepEqual(news.map((n) => n.text), ["Your freighters are becoming Bulk Haulers, one by one as they dock at home", "All your freighters are Bulk Haulers now"]);
  // straight from the first class to the last
  e = refitHulls(setOrbit(knowing({ ...e, hulls: [newHull(1, a)] }, PATH_TECHS), a, { alloys: 100 }), []);
  assert.equal(hullDef(e.hulls[0]).id, "ironclad");
});

test("clippers cross lanes in half the time, there and back", () => {
  let { e, a, b } = twoSystems();
  const trip = (kind?: string) => {
    let x = addRoute({ ...e, credits: 1000, hulls: [newHull(1, a, kind)] }, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 200 } });
    x = dispatch(x);
    return { f: freights(x)[0], months: x.hulls[0].busyUntil - x.month, rate: routeThroughput(x, x.routes[0]) };
  };
  const plain = trip(), clipper = trip("clipper"), bulk = trip("bulk");
  assert.equal(plain.f.cargo!.amount, 100);
  assert.equal(bulk.f.cargo!.amount, 150);
  assert.equal(bulk.months, plain.months);
  assert.equal(plain.months - clipper.months, 4, "two months a lane saved each way");
  assert.ok(clipper.rate > bulk.rate && bulk.rate > plain.rate);
});

test("ironclads fly past enemy warships and through a high-orbit blockade, not a low one", () => {
  let { e, a, b } = twoSystems();
  e = addRoute({ ...e, credits: 1000 }, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 50 } });
  const under = (siege: 0 | 1, kind: string): Empire => ({ ...e, avoid: [sysOf(b)], hulls: [newHull(1, a, kind)],
    colonies: e.colonies.map((c) => (c.planet === b ? { ...c, state: { ...c.state, blockaded: true, siege } } : c)) });
  assert.equal(freights(dispatch(under(1, "clipper"))).length, 0);
  assert.match(routeStatus(under(1, "clipper"), e.routes[0]).text, /blockaded/);
  assert.equal(routeStatus(under(1, "ironclad"), e.routes[0]).text, "loading");
  assert.equal(freights(dispatch(under(1, "ironclad"))).length, 1);
  assert.equal(freights(dispatch(under(0, "ironclad"))).length, 0, "nothing docks under guns in low orbit");
  // an enemy fleet over the far world sinks a clipper that arrives there and lets an ironclad by
  const target = b, rival = e.rivals[0];
  for (const [kind, left] of [["clipper", 0], ["ironclad", 1]] as const) {
    let x: Empire = { ...e, routes: [], hulls: [{ ...newHull(1, a, kind), busyUntil: e.month + 9 }],
      fleet: [{ kind: "freight", from: a, to: target, depart: e.month - 9, arrive: e.month + 1, hull: 1, path: [sysOf(a), sysOf(target)], cargo: { resource: "food", amount: 50 } }],
      rivals: e.rivals.map((r) => (r === rival ? { ...r, war: { since: e.month }, warships: Array.from({ length: 4 }, (_, i) => newWarship(900 + i, sysOf(target), target, 1, "cruiser")) } : r)) };
    x = warMonth(x, []);
    assert.equal(x.hulls.length, left, kind);
    assert.equal(x.fleet.length, left, kind);
  }
});

test("a front under a high-orbit blockade is still fed by ironclads", () => {
  let { e, a, b } = twoSystems();
  e = setOrbit({ ...e, credits: 1000 }, a, { food: 2000 });
  e = { ...e, colonies: e.colonies.map((c) => (c.planet === b ? { ...c, state: { ...c.state, units: 60, blockaded: true, siege: 1 as const, orbitStock: { ...c.state.orbitStock, food: 0 } } } : c)), avoid: [sysOf(b)] };
  const sent = (kind: string) => convoys(dispatch({ ...e, hulls: [newHull(1, a, kind), newHull(2, a, kind)] })).filter((f) => f.to === b && f.cargo!.resource === "food").length;
  assert.equal(sent("clipper"), 0);
  assert.ok(sent("ironclad") > 0);
});

test("no jump gate back: routes and top-ups don't fly, a needed load does and its freighter stays to serve there", () => {
  let { e, a, b } = twoSystems();
  const out = { sys: sysOf(a), toward: sysOf(b), by: "player" }, back = { sys: sysOf(b), toward: sysOf(a), by: "player" };
  const gates = (e: Empire, ...g: typeof out[]): Empire => ({ ...e, galaxy: { ...e.galaxy, gates: g } });
  e = gates({ ...e, credits: 1000, hulls: [newHull(1, a), newHull(2, a)] }, out);
  const routed = addRoute(e, { from: a, to: b, resource: "food", rule: { kind: "fixed", amount: 25 } });
  assert.equal(dispatch(routed).fleet.filter((f) => f.route !== undefined).length, 0);
  assert.match(routeStatus(routed, routed.routes[0]).text, /no jump gate back/);
  // troops over there: food goes, and the freighter's home is there from now on
  let front = setOrbit(setOrbit(e, a, { food: 2000 }), b, { food: 0 });
  front = { ...front, colonies: front.colonies.map((c) => (c.planet === b ? { ...c, state: { ...c.state, units: 60 } } : c)) };
  const news: LogEntry[] = [];
  const sent = dispatch(front, news), gone = sent.hulls.filter((h) => h.home === b);
  assert.ok(gone.length > 0);
  assert.equal(news.filter((n) => /no jump gate leads back/.test(n.text)).length, 1, "said once");
  assert.equal(hullWhere(gone[0], sent.month).planet, a, "drawn where it loads");
  assert.ok(gone.every((h) => Number.isFinite(h.busyUntil) && h.busyUntil === h.trip!.arrive));
  // other needs never take a colony's last freighter
  const needy = { ...setOrbit(setOrbit(e, a, { minerals: 500 }), b, { food: 0, minerals: 0 }), yards: [{ planet: b, left: 3, kind: "miner" as const, waiting: { minerals: 100 } }] };
  assert.equal(dispatch(needy).hulls.filter((h) => h.home === a).length, 1);
  // a gate back: the freighter hauls for its new home, fetching goods from the old one
  let linked = gates({ ...needy, hulls: gone.slice(0, 1), month: gone[0].busyUntil }, out, back);
  linked = dispatch(linked);
  const f = freights(linked).find((x) => x.hull === gone[0].id)!;
  assert.equal(f.from, a); assert.equal(f.to, b);
  assert.equal(linked.hulls[0].home, b);
  assert.equal(linked.hulls[0].busyUntil, f.arrive);
});

test("regression: a depot full of alloys over their share makes room for the food it is short of", () => {
  const { e, a } = richColony();
  const s0 = colonyOn(e, a)!.state, cap = depotCapacity(s0);
  let s = { ...s0, stock: { ...s0.stock, food: 5000 }, orbitStock: { minerals: depotTarget(s0, "minerals"), food: 0, alloys: cap - depotTarget(s0, "minerals"), research: 0 } };
  const l = economy(s).launch;
  assert.ok((l.cleared.alloys ?? 0) >= 1, "alloys beyond their share go down");
  assert.ok(l.auto.some((x) => x.resource === "food" && x.amount >= 1), "food goes up in their place");
  for (let m = 0; m < 24; m++) s = tick(s);
  assert.ok(s.orbitStock.food >= depotTarget(s, "food") * 0.9, `food fills its share (${s.orbitStock.food})`);
  assert.ok(s.orbitStock.alloys >= depotTarget(s, "alloys") - 1, "alloys keep theirs");
});
