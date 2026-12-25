import { test } from "node:test";
import assert from "node:assert/strict";
import { RAID, WAR } from "./data.ts";
import { colonyOn, tickEmpire, withColony } from "./empire.ts";
import type { Empire, Flight } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { hullWhere, newHull } from "./logistics.ts";
import { raidMonth } from "./raids.ts";
import { richColony } from "./testkit.ts";
import type { LogEntry } from "./types.ts";
import { armed, newWarship, overPlanet, rivalWar } from "./war.ts";

/** Your freighters 1..n of colony `a`, each about to unload 20 x its id alloys over it, and `guns` enemy frigates there. */
function traffic(n: number, guns: number) {
  const { e, a, b } = richColony(), month = 40;
  const fleet: Flight[] = Array.from({ length: n }, (_, k) => ({ kind: "freight", from: b, to: a, depart: month - 5, arrive: month, hull: k + 1, path: [sysOf(a)], cargo: { resource: "alloys", amount: 20 * (k + 1) } }));
  const enemy = Array.from({ length: guns }, (_, k) => newWarship(500 + k, sysOf(a), a, 1));
  const x: Empire = { ...e, month, fleet, hulls: fleet.map((f) => ({ ...newHull(f.hull!, a), busyUntil: month + 4 })), rivals: e.rivals.map((r, i) => (i ? r : { ...r, met: true, relation: -90, war: { since: 0 }, warships: enemy })) };
  return { e: x, a, b };
}

test("one raider catches one freighter a month, the fullest: its cargo is adrift, the ship goes for repairs", () => {
  const { e, a } = traffic(3, 1), news: LogEntry[] = [], x = raidMonth(e, news);
  assert.deepEqual(x.fleet.map((f) => f.hull), [1, 2]);
  assert.equal(x.debris!.find((d) => d.planet === a)!.goods.alloys, 60);
  assert.deepEqual([x.hulls.length, x.hulls[2].busyUntil, hullWhere(x.hulls[2], x.month)], [3, e.month + RAID.repair, { planet: a, loaded: false, left: RAID.repair }]);
  assert.deepEqual(x.raids, [{ planet: a, by: e.rivals[0].id, on: "player", n: 1, goods: { alloys: 60 } }]);
  assert.match(news[0].text, /raided a freighter of yours over/);
  assert.equal(raidMonth({ ...x, fleet: [] }, []).raids, undefined, "gone the month after");
});

test("a warship or a defence platform over the depot keeps a raider busy each; peace and flying are safe", () => {
  const { e, a } = traffic(3, 2);
  const guard = (n: number): Empire => ({ ...e, warships: Array.from({ length: n }, (_, k) => newWarship(700 + k, sysOf(a), a)) });
  assert.deepEqual([0, 1, 2, 3].map((n) => 3 - raidMonth(guard(n), []).fleet.length), [2, 1, 0, 0]);
  const s = colonyOn(e, a)!.state, orbit = s.orbit.map((o) => [...o]);
  orbit[orbit.findIndex((o) => !o[1])][1] = "defence";
  assert.equal(raidMonth(withColony(e, a, { ...s, orbit }), []).fleet.length, 2, "one post, one raider busy");
  assert.equal(raidMonth({ ...e, rivals: e.rivals.map((r) => ({ ...r, war: null })) }, []).fleet.length, 3);
  assert.equal(raidMonth({ ...e, fleet: e.fleet.map((f) => ({ ...f, arrive: e.month + 3 })) }, []).fleet.length, 3, "still flying");
  assert.equal(raidMonth({ ...e, fleet: e.fleet.map((f) => ({ ...f, from: a, to: a + 1, depart: e.month - 1, arrive: e.month + 3 })) }, []).fleet.length, 1, "caught where they loaded");
});

test("your warships raid a rival's freighters by the same rule", () => {
  let { e } = traffic(0, 0);
  const r = e.rivals[0], p = r.colonies[0].planet, news: LogEntry[] = [];
  e = { ...e, warships: [newWarship(1, sysOf(p), p)], rivals: e.rivals.map((x) => (x === r ? { ...x, hulls: [{ ...newHull(1, p), busyUntil: 50 }], fleet: [{ kind: "freight", from: p, to: p, depart: 30, arrive: 40, hull: 1, cargo: { resource: "food", amount: 30 } }] } : x)) };
  const x = raidMonth(e, news);
  assert.deepEqual([x.rivals[0].fleet.length, x.rivals[0].hulls.length, x.raids![0].by], [0, 1, "player"]);
  assert.match(news[0].text, /Your warships raided/);
});

test("a rival at war sends one raider to an unguarded depot, and calls it back when a warship turns up or its time is over", () => {
  const { e: e0, a } = traffic(2, 0), r0 = e0.rivals[0], home = a + 1;
  // a big enough fleet, near enough: over another world of your system
  const ws = Array.from({ length: WAR.aiReady + 1 }, (_, k) => newWarship(500 + k, sysOf(a), home));
  const e = { ...e0, fleet: [] }, r = { ...r0, warships: ws }, news: LogEntry[] = [];
  const sent = rivalWar(e, r, news);
  assert.equal(sent.raid?.target, a);
  assert.deepEqual(sent.warships.filter((w) => w.dest === a).map((w) => w.id), [sent.raid!.ship]);
  assert.ok(news.some((n) => /raider/.test(n.text)));
  const there = { ...sent, warships: sent.warships.map((w) => (w.id === sent.raid!.ship ? { ...newWarship(w.id, sysOf(a), a) } : w)) };
  const stays = rivalWar({ ...e, month: e.month + 2 }, there, []);
  assert.equal(overPlanet(stays.warships.find((w) => w.id === sent.raid!.ship)!), a);
  assert.equal(stays.warships.find((w) => w.id === sent.raid!.ship)!.to, undefined, "it stays, in high orbit");
  for (const x of [{ ...e, warships: [newWarship(1, sysOf(a), a)] }, { ...e, month: sent.raid!.until }]) {
    const back = rivalWar(x, there, []);
    assert.equal(back.raid!.ship, -1);
    assert.equal(back.raid!.until, sent.raid!.until, "and none goes for a while");
  }
  assert.equal(rivalWar(e, { ...r, warships: ws.slice(1) }, []).raid, undefined, "a small fleet stays together");
});

test("a year under one raider costs some cargo, not the economy", () => {
  let { e, a } = traffic(3, 1);
  for (let k = 0; k < 12; k++) e = tickEmpire({ ...e, rivals: e.rivals.map((r, i) => (i ? r : { ...r, warships: [newWarship(500, sysOf(a), a, 1)] })) });
  assert.equal(e.hulls.filter((h) => h.home === a).length >= 3, true, "no freighter lost");
  assert.ok(e.rivals[0].warships.every(armed));
});
