import { test } from "node:test";
import assert from "node:assert/strict";
import { GATE, NAV, SHIP_CLASSES, TRAVEL } from "./data.ts";
import { gated, gateRoad, generateGalaxy, hops, laneMonths, laneNeighbours, pathBetween, pid } from "./galaxy.ts";
import { allGates } from "./testkit.ts";
import { navAt, navMonths, navSegs, orbitRadius, paceOf, reroute } from "./nav.ts";

const g = allGates(generateGalaxy(5));

test("galaxy: the same seed makes the same galaxy, and every system is reachable", () => {
  assert.deepEqual(allGates(generateGalaxy(5)), g);
  assert.notDeepEqual(generateGalaxy(6).lanes, g.lanes);
  for (let s = 1; s < g.systems.length; s++) assert.ok(pathBetween(g, 0, s).length, `system ${s}`);
});

test("jump gates: a new galaxy has none, so every lane is slow; a gate is one-way, the way back needs its own", () => {
  const shut = generateGalaxy(5), [a, b] = shut.lanes[0];
  assert.deepEqual(shut.gates, []);
  assert.equal(laneMonths(shut, a, b, 4), 4 * TRAVEL.slow);
  assert.deepEqual(gateRoad(shut, a, b), []);
  const one = { ...shut, gates: [{ sys: a, toward: b, by: "player" }] };
  assert.ok(gated(one, a, b) && !gated(one, b, a));
  assert.deepEqual([laneMonths(one, a, b, 4), laneMonths(one, b, a, 4)], [GATE.lane, 4 * TRAVEL.slow]);
  assert.deepEqual(gateRoad(one, a, b), [a, b]);
  assert.deepEqual(gateRoad(one, b, a), [], "no way back yet");
  const both = { ...one, gates: [...one.gates, { sys: b, toward: a, by: "osk" }] };
  assert.deepEqual(gateRoad(both, b, a), [b, a], "anyone's gate at the far end opens the way back");
  const [c] = laneNeighbours(one, b).filter((x) => x !== a);
  assert.deepEqual(gateRoad(one, a, c), [], "the next lane on needs its own gate");
});

test("pathBetween: ends at both systems, follows lanes, and routes round systems to avoid", () => {
  const far = 6, p = pathBetween(g, 0, far);
  assert.equal(p[0], 0);
  assert.equal(p.at(-1), far);
  for (let i = 0; i + 1 < p.length; i++) assert.ok(laneNeighbours(g, p[i]).includes(p[i + 1]));
  assert.equal(hops(g, 0, far), p.length - 1);
  assert.deepEqual(pathBetween(g, 3, 3), [3]);
  // close every system next to home: nothing gets out
  assert.deepEqual(pathBetween(g, 0, far, laneNeighbours(g, 0)), []);
  assert.equal(hops(g, 0, far, laneNeighbours(g, 0)), Infinity);
});

test("orbitRadius: planets sit between the inner and outer orbits; an unknown one sits at the typical radius", () => {
  for (const [s, sys] of g.systems.entries()) for (const k of sys.planets.keys()) {
    const r = orbitRadius(g, pid(s, k));
    assert.ok(r >= NAV.orbitMin - 1e-9 && r <= NAV.orbitMax + 1e-9, `${s}/${k}: ${r}`);
  }
  assert.equal(orbitRadius(g, pid(0, 99)), NAV.typicalR);
});

test("navSegs: a trip across systems is planet -> jump, lanes and crossings, jump -> planet, back to back", () => {
  const p = pathBetween(g, 0, 4);
  assert.ok(p.length >= 3, "the test wants a crossing on the way");
  const { segs, total } = navSegs(g, p, pid(0, 0), pid(4, 0));
  assert.deepEqual(segs[0].a, { kind: "planet", planet: pid(0, 0) });
  assert.equal(segs.at(-1)!.b.kind, "planet");
  assert.deepEqual(segs.filter((s) => s.gate).map((s) => [s.sys, s.gate]), p.slice(1).flatMap((n, i) => [[p[i], "in"], [n, "out"]]), "through the ring at both ends of every hop");
  assert.ok(segs.every((s) => s.sys !== null), "with a gate nobody flies between the stars");
  assert.equal(segs.filter((s) => !s.gate && s.a.kind === "jump" && s.b.kind === "jump").length, p.length - 2, "one crossing per system on the way");
  for (let i = 1; i < segs.length; i++) assert.equal(segs[i].t0, segs[i - 1].t1);
  assert.equal(segs.at(-1)!.t1, total);
  assert.deepEqual(navSegs(g, []), { segs: [], total: 0 });
});

test("navSegs: inside one system it is one hop, and cruisers set a slower pace for the whole group", () => {
  const ps = g.systems[0].planets, inner = pid(0, 0), outer = pid(0, ps.length - 1);
  const one = navSegs(g, [0], inner, outer);
  assert.equal(one.segs.length, 1);
  assert.ok(one.total > 0);
  assert.equal(paceOf([]), 1);
  assert.ok(paceOf([{}, { cls: "cruiser" }]) > 1);
  const slow = navSegs(g, [0], inner, outer, [{}, { cls: "cruiser" }]);
  assert.ok(Math.abs(slow.total - one.total * paceOf([{ cls: "cruiser" }])) < 1e-9);
});

test("navMonths and navAt: short hops are instant, trips take whole months, and progress runs from start to end", () => {
  assert.equal(navMonths(NAV.instant / 2, true), 0);
  assert.equal(navMonths(NAV.instant / 2, false), 1, "leaving the system always takes a month");
  assert.equal(navMonths(2.1, false), 2);
  const plan = navSegs(g, pathBetween(g, 0, 3), pid(0, 0), pid(3, 0));
  assert.equal(navAt({ segs: [], total: 0 }, 1, 2), null);
  const start = navAt(plan, 0, 5)!, end = navAt(plan, 5, 5)!, late = navAt(plan, 9, 5)!;
  assert.equal(start.seg, plan.segs[0]);
  assert.equal(start.f, 0);
  assert.equal(end.seg, plan.segs.at(-1));
  assert.equal(end.f, 1);
  assert.deepEqual(late, end, "past the end it stays at the end");
  let last = -1;
  for (let t = 0; t <= 5; t += 0.25) { const at = navAt(plan, t, 5)!, pos = at.seg.t0 + at.f * (at.seg.t1 - at.seg.t0); assert.ok(pos >= last - 1e-9); last = pos; }
});

test("the quickest way takes the gates, even the long way round", () => {
  const bare = generateGalaxy(5), n = bare.systems.length, ring = [...bare.systems.keys()];
  // gates all the way round the ring but the short way between 0 and 1
  const g2 = { ...bare, gates: ring.slice(1).map((s) => ({ sys: s, toward: (s + 1) % n, by: "player" })) };
  const p = pathBetween(g2, 1, 0);
  assert.ok(p.length > 2, "a dozen gates beat one lane without");
  assert.deepEqual(pathBetween(g2, 0, 1), [0, 1], "there is none that way");
});

test("gates: going through takes the lane's month, half in each ring, and without one the lane is flown", () => {
  const bare = generateGalaxy(5), [a, b] = bare.lanes[0], one = { ...bare, gates: [{ sys: a, toward: b, by: "player" }] };
  const out = navSegs(one, [a, b], pid(a, 0), pid(b, 0)).segs, back = navSegs(one, [b, a], pid(b, 0), pid(a, 0)).segs;
  assert.deepEqual(out.map((s) => [s.sys, s.gate]), [[a, undefined], [a, "in"], [b, "out"], [b, undefined]]);
  assert.ok(Math.abs(out[2].t1 - out[1].t0 - laneMonths(one, a, b, 1.5)) < 1e-9);
  assert.deepEqual(out[1].a, { kind: "jump", toward: b });
  assert.deepEqual(out[2].a, { kind: "jump", toward: a }, "it comes out at the jump point that leads back");
  assert.deepEqual(back.map((s) => [s.sys, s.gate]), [[b, undefined], [null, undefined], [a, undefined]], "one-way: the far end's exit takes nobody in");
  // a fleet still in the first ring can turn back to a world of its own system
  const plan = navSegs(one, [a, b], pid(a, 0), pid(b, 0)), months = navMonths(plan.total, false), month = plan.segs[1].t0 / plan.total * months + 0.05;
  const home = reroute(one, { path: [a, b], from: pid(a, 0), dest: pid(b, 0), depart: 0, arrive: months }, a, pid(a, 0), [], month);
  assert.deepEqual(home.path, [a]);
});

test("reroute: ships turn from where they are: back along a lane they just entered, on along one they are nearly out of", () => {
  const bare = generateGalaxy(5), [a, b] = bare.lanes[0], frigate = [{ cls: "frigate" as const }];
  const months = navMonths(navSegs(bare, [a, b], pid(a, 0), pid(b, 0), frigate).total, false), was = { path: [a, b], from: pid(a, 0), dest: pid(b, 0), depart: 0, arrive: months };
  const early = reroute(bare, was, a, pid(a, 0), frigate, 2), late = reroute(bare, was, b, pid(b, 0), frigate, months - 2);
  assert.deepEqual([early.path[0], early.path.at(-1)], [b, a], "turned round in the lane");
  assert.ok(early.arrive - 2 <= 4, `as far back as it had come (${early.arrive - 2})`);
  assert.ok(Math.abs(late.arrive - months) <= 1, "the same place again: no time lost");
  // carrying on from the spot it is at
  const at = navAt(navSegs(bare, early.path, early.from, early.dest, frigate), 2 - early.depart, early.arrive - early.depart)!;
  const before = navAt(navSegs(bare, was.path, was.from, was.dest, frigate), 2, months)!;
  assert.deepEqual([at.seg.lane, before.seg.lane], [[b, a], [a, b]]);
  assert.ok(Math.abs(at.f - (1 - before.f)) < 0.15);
  assert.ok(SHIP_CLASSES.frigate.perHop * TRAVEL.slow > 2);
});
