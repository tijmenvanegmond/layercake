import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV } from "./data.ts";
import { gated, generateGalaxy, hops, laneNeighbours, pathBetween, pid } from "./galaxy.ts";
import { allGates } from "./testkit.ts";
import { navAt, navMonths, navSegs, orbitRadius, paceOf } from "./nav.ts";

const g = allGates(generateGalaxy(5));

test("galaxy: the same seed makes the same galaxy, and every system is reachable", () => {
  assert.deepEqual(allGates(generateGalaxy(5)), g);
  assert.notDeepEqual(generateGalaxy(6).lanes, g.lanes);
  for (let s = 1; s < g.systems.length; s++) assert.ok(pathBetween(g, 0, s).length, `system ${s}`);
});

test("jump gates: a new galaxy has none, so no lane can be flown; a gate is one-way, the way back needs its own", () => {
  const shut = generateGalaxy(5), [a, b] = shut.lanes[0];
  assert.deepEqual(shut.gates, []);
  assert.deepEqual(pathBetween(shut, a, b), []);
  const one = { ...shut, gates: [{ sys: a, toward: b, by: "player" }] };
  assert.ok(gated(one, a, b) && !gated(one, b, a));
  assert.deepEqual(pathBetween(one, a, b), [a, b]);
  assert.deepEqual(pathBetween(one, b, a), [], "no way back yet");
  const both = { ...one, gates: [...one.gates, { sys: b, toward: a, by: "osk" }] };
  assert.deepEqual(pathBetween(both, b, a), [b, a], "anyone's gate at the far end opens the way back");
  const [c] = laneNeighbours(one, b).filter((x) => x !== a);
  assert.deepEqual(pathBetween(one, a, c), [], "the next lane on needs its own gate");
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
  assert.equal(segs.filter((s) => s.sys === null).length, p.length - 1, "one lane per hop");
  assert.equal(segs.filter((s) => s.sys !== null && s.a.kind === "jump" && s.b.kind === "jump").length, p.length - 2, "one crossing per system on the way");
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
