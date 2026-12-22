// Trade tests: markets and prices, trade routes to foreign depots, settling deals, tariffs, relations, AI trade, saves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MARKET } from "./data.ts";
import { addRoute, asEmpire, checkRoute, colonyOn, powerSales, setPact, tickEmpire, withColony } from "./empire.ts";
import type { Colony, Empire } from "./empire.ts";
import { sysOf, travelTime } from "./galaxy.ts";
import { freightRate, routeStatus } from "./logistics.ts";
import type { Route } from "./logistics.ts";
import { market, quote, reserve, settleTrades, spare, tariff } from "./trade.ts";
import { aiTrade } from "./ai.ts";
import { richColony, openEmpire } from "./testkit.ts";
import type { Resource, Stock } from "./types.ts";

const orb = (e: Empire, p: number) => colonyOn(e, p)!.state.orbitStock;
const setOrbit = (e: Empire, p: number, s: Partial<Stock>) => withColony(e, p, { ...colonyOn(e, p)!.state, orbitStock: { ...orb(e, p), ...s } });
const theirs = (e: Empire, i = 0) => e.rivals[i].colonies[0];
const setTheirs = (e: Empire, s: Partial<Stock>, credits?: number, i = 0): Empire => ({
  ...e, rivals: e.rivals.map((r, k) => (k !== i ? r : { ...r, credits: credits ?? r.credits,
    colonies: r.colonies.map((c, j) => (j ? c : { ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, ...s } } })) })),
});
/** Your rich colony a, and the first rival met, surveyed and under a pact. */
function partners(relation = 20) {
  let { e, a } = richColony();
  const them = theirs(e).planet;
  e = { ...e, known: [...e.known, sysOf(them)], rivals: e.rivals.map((r, i) => (i ? r : { ...r, met: true, relation })) };
  e = setPact(e, e.rivals[0].id, true);
  e = setOrbit(e, a, { minerals: 100, alloys: 100, food: 60 }); // within the depot (400): a full depot sends goods down by itself
  e = setTheirs(e, { minerals: 600, alloys: 30, food: 300 }, 1000);
  return { e, a, them };
}
const route = (from: number, to: number, resource: Resource, side: "sell" | "buy", amount = 25): Omit<Route, "id" | "priority"> =>
  ({ from, to, resource, rule: { kind: "fixed", amount }, trade: { side } });
const run = (e: Empire, months: number) => { for (let k = 0; k < months; k++) e = tickEmpire(e); return e; };

test("markets: scarce goods cost more, gluts sell cheap, within the price band", () => {
  const { e } = partners();
  const c = theirs(e);
  const lean: Colony = { ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, alloys: 0 } } };
  const fat: Colony = { ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, alloys: 5000 } } };
  const p = (x: Colony) => market([x], true).alloys.price;
  assert.ok(p(lean) > MARKET.base.alloys! && p(fat) < MARKET.base.alloys!, `${p(lean)} > base > ${p(fat)}`);
  assert.ok(p(lean) <= MARKET.base.alloys! * MARKET.max && p(fat) >= MARKET.base.alloys! * MARKET.min);
  assert.ok((reserve(c.state, true).minerals ?? 0) >= MARKET.aiFloor.minerals!, "rivals keep their ship savings back");
  assert.equal(spare(c.state, "minerals", true), Math.floor(600 - reserve(c.state, true).minerals!));
});

test("tariffs fall as relations warm", () => {
  assert.ok(tariff(60) < tariff(10) && tariff(10) < tariff(-20));
});

test("trade routes need a pact, a surveyed system and a foreign colony", () => {
  const { e, a, them } = partners();
  assert.equal(checkRoute(e, route(a, them, "alloys", "sell")), null);
  const noPact = setPact(e, e.rivals[0].id, false);
  assert.match(checkRoute(noPact, route(a, them, "alloys", "sell"))!, /pact/);
  assert.match(checkRoute({ ...e, known: [0] }, route(a, them, "alloys", "sell"))!, /Survey/);
  assert.match(checkRoute(e, route(a, a, "alloys", "sell"))!, /another faction/);
  assert.match(checkRoute(e, { ...route(a, them, "alloys", "sell"), rule: { kind: "keep", level: 100 } })!, /rule/, "sell routes carry a fixed cargo");
  assert.equal(checkRoute(e, { ...route(a, them, "food", "buy"), rule: { kind: "keep", level: 100 } }), null, "buy routes can keep you stocked");
});

test("selling: the freighter carries goods there, is paid on delivery at their price less tariff, and flies home empty", () => {
  let { e, a, them } = partners();
  e = addRoute(e, route(a, them, "alloys", "sell"));
  const q = quote(e, e.routes[0])!;
  assert.equal(q.amount, 25);
  const alloys = orb(e, a).alloys, credits = e.credits;
  e = tickEmpire(e);
  const out = e.fleet.find((f) => f.kind === "trade")!;
  assert.ok(out && out.cargo?.amount === 25 && out.deal?.side === "sell", "a trade flight with cargo");
  assert.equal(orb(e, a).alloys, alloys - 25, "loaded at home");
  assert.equal(out.arrive - e.month, travelTime(e.galaxy, a, them));
  assert.match(routeStatus(e, e.routes[0]).text, /in flight/);
  for (let k = 0; k < 40 && !(e.deals ?? []).length; k++) e = tickEmpire(e);
  const d = e.deals![0];
  assert.equal(d.seller, "player"); assert.equal(d.amount, 25);
  assert.ok(e.credits > credits, "paid");
  // about the quoted price (their own builds draw on their alloys while it flies, so the price moves a little)
  assert.ok(Math.abs(d.price - q.unit) / q.unit < 0.3, "about the quoted price");
  const back = e.fleet.find((f) => f.kind === "freight" && f.from === them && f.to === a);
  assert.ok(back && !back.cargo, "flies home empty");
});

test("buying: the freighter flies out empty, pays on loading, and brings the goods home as freight", () => {
  let { e, a, them } = partners();
  e = addRoute(e, route(a, them, "food", "buy"));
  const credits = e.credits, food = orb(e, a).food;
  let sold = powerSales(e.colonies); // spare power earns credits every month too
  e = tickEmpire(e);
  const out = e.fleet.find((f) => f.kind === "trade")!;
  assert.ok(!out.cargo && out.deal?.side === "buy" && out.deal.amount === 25);
  for (let k = 0; k < 40 && !(e.deals ?? []).length; k++) { sold += powerSales(e.colonies); e = tickEmpire(e); }
  const d = e.deals![0];
  assert.equal(d.buyer, "player"); assert.equal(d.amount, 25);
  assert.ok(Math.abs(e.credits - (credits - 25 * d.price - 25 * freightRate(a, them) + sold)) < 0.05, "paid at their price plus tariff, and the lane fee");
  const back = e.fleet.find((f) => f.kind === "freight" && f.cargo?.resource === "food" && f.to === a)!;
  assert.equal(back.cargo!.amount, 25);
  assert.deepEqual(back.path, [...out.path!].reverse(), "same lanes home: war can intercept either leg");
  e = run(e, back.arrive - e.month);
  assert.ok(orb(e, a).food >= food + 25 - 5, "landed at home (less a little upkeep)");
});

test("no credits, no deal; a host short of credits buys only what it can pay for", () => {
  let { e, a, them } = partners();
  e = addRoute({ ...e, credits: 0 }, route(a, them, "food", "buy"));
  assert.match(routeStatus(e, e.routes[0]).text, /credits/);
  e = tickEmpire(e);
  assert.ok(!e.fleet.some((f) => f.kind === "trade"), "nothing flies");
  let p = partners();
  let f = addRoute(setTheirs(p.e, {}, 0), route(p.a, p.them, "alloys", "sell"));
  assert.match(routeStatus(f, f.routes[0]).text, /can't pay/);
});

test("a pact torn up mid-flight: the freighter is turned away and brings its cargo home", () => {
  let { e, a, them } = partners();
  e = addRoute(e, route(a, them, "alloys", "sell"));
  e = tickEmpire(e);
  e = setPact(e, e.rivals[0].id, false);
  const alloys = orb(e, a).alloys;
  for (let k = 0; k < 40 && !e.news.some((n) => /turned away/.test(n.text)); k++) e = tickEmpire(e);
  const back = e.fleet.find((f) => f.kind === "freight" && f.to === a && f.cargo?.resource === "alloys")!;
  assert.equal(back.cargo!.amount, 25);
  assert.equal((e.deals ?? []).length, 0);
  e = run(e, back.arrive - e.month);
  assert.ok(orb(e, a).alloys >= alloys + 25 - 1);
});

test("deals warm relations, and goods and credits are conserved between the two sides", () => {
  let { e, a, them } = partners();
  e = addRoute(e, route(a, them, "alloys", "sell"));
  e = tickEmpire(e);
  const f = e.fleet.find((x) => x.kind === "trade")!;
  const at = { ...e, month: f.arrive };
  const rel = at.rivals[0].relation, total = at.credits + at.rivals[0].credits;
  const theirAlloys = theirs(at).state.orbitStock.alloys;
  const next = settleTrades(at, []);
  assert.equal(next.rivals[0].relation, rel + MARKET.warmth);
  assert.ok(Math.abs(next.credits + next.rivals[0].credits - total) < 0.01, "credits only change hands");
  assert.equal(theirs(next).state.orbitStock.alloys, theirAlloys + 25);
});

test("your embargo keeps rival buyers away from that good", () => {
  let { e, a } = partners();
  e = setOrbit(e, a, { food: 200 });
  const view = (x: Empire) => asEmpire(x, x.rivals[0]);
  const wantsFood = (x: Empire) => aiTrade(view(setTheirs(x, { food: 0 }))).routes.some((r) => r.trade?.side === "buy" && r.resource === "food" && r.to === a);
  assert.ok(wantsFood(e), "they come to buy your spare food");
  assert.ok(!wantsFood({ ...e, embargo: ["food"] }), "not when you embargo it");
});

test("AI factions never sell into your depots unasked, and drop routes that stop paying", () => {
  let { e } = partners();
  const x = aiTrade(asEmpire(e, e.rivals[0]));
  assert.ok(!x.routes.some((r) => r.trade?.side === "sell" && colonyOn(e, r.to)));
  assert.ok(x.routes.filter((r) => r.trade).length <= MARKET.aiRoutes);
});

test("rivals meet, sign their own pact, and trade over a long game", () => {
  let e = openEmpire(1);
  for (let k = 0; k < 480 && !(e.deals ?? []).length; k++) e = tickEmpire(e);
  assert.ok(e.rivals.every((r) => r.partners.length), "they found each other");
  assert.ok((e.deals ?? []).some((d) => d.buyer !== "player" && d.seller !== "player"), "and traded");
  assert.ok(e.rivals.every((r) => r.hulls.length >= 1), "rivals have freighters");
  assert.ok(e.rivals.every((r) => r.credits >= 0));
});

test("saves from before trade migrate: treasuries, rival routes and a freighter for every rival", async () => {
  const { migrate, SAVE_VERSION } = await import("../ui/state.ts");
  const e = openEmpire(5);
  const old = { version: 9, colony: null, empire: { ...e, credits: undefined, deals: undefined,
    rivals: e.rivals.map((r) => ({ ...r, hulls: [], nextId: 1, credits: undefined, routes: undefined, partners: undefined })) } };
  const s = migrate(JSON.parse(JSON.stringify(old)))!;
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(s.empire.credits, MARKET.startCredits);
  for (const r of s.empire.rivals) { assert.equal(r.hulls.length, 1); assert.deepEqual(r.routes, []); assert.equal(r.credits, MARKET.startCredits); }
});
