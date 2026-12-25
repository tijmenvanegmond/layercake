import { test } from "node:test";
import assert from "node:assert/strict";
import { apply } from "./engine.ts";
import { COLONY_SHIP, FREIGHTER, GALAXY, GATE, POP, TRAVEL, YARD_QUEUE } from "./data.ts";
import { generateGalaxy, laneNeighbours, pid, sysOf } from "./galaxy.ts";
import { hops, travelTime, buildGate, checkBuildGate, gateTargets, buildShip, buildFreighter, cancelYard, checkBuildFreighter, moveYard, shipMonths, yardQueue, shipyardsAt, checkBuildShip, checkPact, checkSend, checkSurvey, colonyOn, droneGoal, sendShip, setPact, shipInOrbit, spareShips, survey, surveyable, tickEmpire, withColony } from "./empire.ts";
import { build, fly, landFirst, richColony, rockyPlanets, openEmpire } from "./testkit.ts";
import type { Empire } from "./empire.ts";

test("a new empire has a system and no colonies", () => {
  const e = openEmpire(5);
  assert.equal(e.colonies.length, 0);
  assert.ok(e.galaxy.systems[0].planets.length > 0);
});

test("the colony ship can be redirected until it lands", () => {
  let e = openEmpire(1);
  const [b, a] = rockyPlanets(e);
  e = sendShip(e, a);
  assert.equal(e.colonies.length, 0, "spooling up first");
  const w = e.warships[0];
  assert.deepEqual([w.planet, w.dest], [pid(0, 0), a], "spooling up over the world it was waiting at");
  assert.match(checkSend(e, a)!, /on its way/);
  e = fly(e);
  assert.equal(shipInOrbit(e)?.planet, a);
  e = fly(sendShip(e, b));
  assert.equal(e.colonies.length, 1);
  assert.equal(e.colonies[0].planet, b, "redirected");
  e = landFirst(e, b);
  assert.equal(shipInOrbit(e), null);
  assert.match(checkSend(e, a)!, /No colony ship ready/);
  assert.equal(checkSend(e, b), "You already have a colony here");
});

test("gas giants can't be settled", () => {
  for (let seed = 1; seed < 50; seed++) {
    const e = openEmpire(seed);
    const g = e.galaxy.systems[0].planets.findIndex((p) => p.kind === "gas");
    if (g >= 0) { assert.match(checkSend(e, g)!, /Gas giants/); return; }
  }
  assert.fail("no gas giant in 50 systems");
});

test("tickEmpire advances landed colonies only", () => {
  let e = openEmpire(1);
  const [a] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  const orbiting = tickEmpire(e);
  assert.equal(orbiting.colonies[0].state.tick, 0);
  e = tickEmpire(tickEmpire(landFirst(e, a)));
  assert.equal(e.colonies[0].state.tick, 2);
});

test("shipyard queue: with every slipway busy a job waits its turn, moves up or down, and cancels with goods and crew back", () => {
  let { e, a } = richColony();
  e = withColony(e, a, { ...colonyOn(e, a)!.state, orbitStock: { ...colonyOn(e, a)!.state.orbitStock, alloys: 2000, minerals: 2000 } });
  e = buildFreighter(e, a);
  assert.equal(checkBuildFreighter(e, a), null, "a busy slipway still takes orders: they queue");
  e = buildShip(e, a);
  const q = yardQueue(e, a);
  assert.deepEqual(q.map((r) => [r.job.kind, r.active]), [["freighter", true], ["colony", false]]);
  assert.equal(q[1].eta, FREIGHTER.buildMonths + shipMonths(e), "starts once the freighter is done");
  e = tickEmpire(e);
  assert.equal(yardQueue(e, a)[1].job.left, shipMonths(e), "waiting, not worked on");
  const swapped = moveYard(e, q[1].index, -1);
  assert.equal(yardQueue(swapped, a)[0].job.kind, "colony");
  const pops = colonyOn(e, a)!.state.pops!, alloys = colonyOn(e, a)!.state.orbitStock.alloys;
  const back = cancelYard(e, yardQueue(e, a)[1].index);
  assert.equal(colonyOn(back, a)!.state.orbitStock.alloys, alloys + COLONY_SHIP.cost.alloys!, "paid goods back in the depot");
  assert.ok(colonyOn(back, a)!.state.pops! >= pops + POP.colonists - 0.01, "colonists back home");
  assert.equal(yardQueue(back, a).length, 1);
  for (let k = 1; k < YARD_QUEUE; k++) e = buildFreighter(e, a); // the colony ship already waits
  assert.match(checkBuildFreighter(e, a)!, /queue full/);
});

test("colony ships are built at a grown city and found a second colony", () => {
  let { e, a, b } = richColony();
  const small = withColony(e, a, { ...colonyOn(e, a)!.state, blocks: colonyOn(e, a)!.state.blocks.map((x) => ({ ...x, level: 1 })) });
  assert.match(checkBuildShip(small, a)!, /city of level/);
  assert.equal(checkBuildShip(e, a), null);
  e = buildShip(e, a);
  assert.equal(spareShips(e).length, 0, "still on the slipway");
  assert.equal(shipyardsAt(e, a).free, 0, "the slipway is busy (more would queue)");
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, 200 - COLONY_SHIP.cost.alloys!, "paid from orbit");
  e = build(e);
  assert.equal(spareShips(e).length, 1);
  e = fly(sendShip(e, b));
  assert.equal(e.colonies.length, 2, "a spare ship founds a new colony instead of redirecting");
  e = landFirst(e, b);
  const ta = colonyOn(e, a)!.state.tick;
  e = tickEmpire(e);
  assert.equal(colonyOn(e, a)!.state.tick, ta + 1);
  assert.equal(colonyOn(e, b)!.state.tick, 1);
});

test("research is shared across colonies", () => {
  let { e, a, b } = richColony();
  e = landFirst(fly(sendShip(build(buildShip(e, a)), b)), b);
  const s = apply(colonyOn(e, a)!.state, { kind: "research", id: "ocean_platforms" });
  e = withColony(e, a, s);
  assert.ok(colonyOn(e, b)!.state.techs.includes("ocean_platforms"));
});

test("survey drones sent from the yard reveal systems along FTL lanes, and ships can then settle there", () => {
  let { e, a } = richColony();
  const next = surveyable(e);
  assert.ok(next.length >= 2, "at least both ring neighbours");
  const far = e.galaxy.systems.findIndex((_, s) => s !== 0 && !next.includes(s));
  assert.match(checkSurvey(e, a, far)!, /No FTL lane/);
  const target = next[0];
  const rocky = e.galaxy.systems[target].planets.findIndex((p) => p.kind === "rocky");
  e = build(buildShip(e, a));
  assert.match(checkSend(e, pid(target, rocky))!, /Survey/);
  e = survey(e, a, target);
  assert.ok(!e.known.includes(target), "the survey ship has to get there first");
  assert.match(checkSurvey(e, a, target)!, /on its way/);
  e = build(e);
  const sv = e.warships.find((w) => w.cls === "probe" && w.to !== undefined)!;
  assert.equal(sv.dest, droneGoal(e, target));
  assert.equal(sv.arrive! - sv.depart!, travelTime(e.galaxy, a, sv.dest!), "readied at the yard, then flies");
  e = fly(e);
  assert.ok(e.known.includes(target));
  assert.ok(e.probes.some((d) => d.planet === sv.dest), "the drone stays there, sweeping the world");
  assert.equal(checkSend(e, pid(target, rocky)), null);
  e = landFirst(fly(sendShip(e, pid(target, rocky))), pid(target, rocky));
  assert.equal(colonyOn(e, pid(target, rocky))!.state.phase, "colony", "settled in the surveyed system");
});

test("galaxies are seeded rings of systems with every system reachable", () => {
  const g = generateGalaxy(9);
  assert.deepEqual(g, generateGalaxy(9));
  assert.equal(g.systems.length, GALAXY.systems);
  assert.equal(new Set(g.systems.map((s) => s.name)).size, g.systems.length, "unique names");
  const seen = new Set([0]), todo = [0];
  while (todo.length) for (const n of laneNeighbours(g, todo.pop()!)) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  assert.equal(seen.size, g.systems.length);
  assert.ok(g.lanes.length > g.systems.length, "some long lanes across");
});

test("rivals start landed far around the ring and expand on their own", () => {
  let e = openEmpire(3);
  assert.equal(e.rivals.length, 2);
  for (const r of e.rivals) {
    assert.ok(r.colonies[0].planet >= 100, "not in your home system");
    assert.equal(r.colonies[0].state.phase, "colony");
  }
  for (let m = 0; m < 240; m++) e = tickEmpire(e);
  const grown = e.rivals.filter((r) => r.colonies.length > 1 || r.known.length > 1);
  assert.ok(grown.length >= 1, "at least one rival surveyed or settled in 20 years");
  assert.ok(e.rivals.every((r) => r.colonies.every((c) => c.state.tick > 0)));
});

test("contact, pacts and their research, and rival planets can be shared", () => {
  let e = openEmpire(3);
  const r = e.rivals[0], home = sysOf(r.colonies[0].planet);
  assert.equal(checkPact(e, r.id), "You haven't met them");
  e = { ...e, known: [...e.known, home] };
  e = tickEmpire(e);
  assert.ok(e.rivals[0].met, "surveying their system makes contact");
  assert.ok(e.news.some((n) => /First contact/.test(n.text)));
  assert.doesNotMatch(checkSend(e, r.colonies[0].planet) ?? "", /Settled by|already/, "free land beside them can be settled");
  e = setPact(e, r.id, true);
  assert.ok(e.rivals[0].pact);
  const rel = e.rivals[0].relation;
  e = tickEmpire(e);
  assert.ok(e.rivals[0].relation > rel, "a pact warms relations");
});

test("colonies near a rival cause border friction", () => {
  let { e, a } = richColony(3);
  const r = e.rivals[0];
  // pretend the rival settled next door to you
  const fake = { ...r.colonies[0], planet: pid(0, e.galaxy.systems[0].planets.length - 1) };
  e = { ...e, rivals: [{ ...r, met: true, colonies: [...r.colonies, fake] }, ...e.rivals.slice(1)] };
  assert.ok(colonyOn(e, a));
  const before = e.rivals[0].relation;
  e = tickEmpire(e);
  assert.ok(e.rivals[0].relation < before);
});

test("travel: flights take longer across lanes than inside a system", () => {
  const e = openEmpire(4);
  const [a, b] = rockyPlanets(e);
  const inside = travelTime(e.galaxy, a, b);
  const far = e.galaxy.systems.findIndex((_, s) => hops(e.galaxy, 0, s) === 2);
  const out = travelTime(e.galaxy, a, pid(far, 0));
  assert.ok(out > inside && out <= inside + 2 * GATE.lane + 12, "a month a lane through the gates, and the way out to the edge");
  const slow = travelTime({ ...e.galaxy, gates: [] }, a, pid(far, 0));
  assert.equal(slow - out, 2 * (TRAVEL.perHop * TRAVEL.slow - GATE.lane), "years without them");
  assert.equal(hops(e.galaxy, 0, 0), 0);
});


test("jump gates: with no gate the next system is very far; a shipyard builds one toward it, then it is close", () => {
  const { e: open, a } = richColony();
  let e: Empire = { ...open, galaxy: { ...open.galaxy, gates: [] } };
  const [n] = gateTargets(e, a);
  assert.ok(n !== undefined, "a lane out with no gate");
  assert.equal(checkSurvey(e, a, n), null, "a drone can go anyway");
  const far = travelTime(e.galaxy, a, pid(n, 0));
  assert.equal(checkBuildGate(e, a, n), null);
  e = buildGate(e, a, n);
  assert.match(checkBuildGate(e, a, n) ?? "", /already being built/);
  e = build(e);
  assert.deepEqual(e.galaxy.gates, [{ sys: sysOf(a), toward: n, by: "player" }]);
  assert.ok(!gateTargets(e, a).includes(n));
  assert.match(checkBuildGate(e, a, n) ?? "", /already a gate here/);
  assert.ok(travelTime(e.galaxy, a, pid(n, 0)) < far / 3);
});
