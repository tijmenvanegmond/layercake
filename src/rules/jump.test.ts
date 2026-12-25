// Jump fuel tests: who may jump, what it burns, freighters that jump for the starving, and rivals that jump.
import { test } from "node:test";
import assert from "node:assert/strict";
import { JUMP, SHIP_CLASSES, STRUT } from "./data.ts";
import { colonyOn, declareWar, tickEmpire, withColony } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, pid, sysOf, travelTime } from "./galaxy.ts";
import { aiStruts } from "./ai.ts";
import { check } from "./engine.ts";
import { charge, checkJump, fuelIn, jumpFleet, jumpFuel, jumpReady, lanesApart, strutReach } from "./jump.ts";
import type { GameState } from "./types.ts";
import { asksOf, convoys, dispatch, hullWhere, newHull } from "./logistics.ts";
import { groupLoose, sendFleet } from "./navy.ts";
import { richColony, withShipyard } from "./testkit.ts";
import { newWarship, overPlanet } from "./war.ts";

const withFuel = (e: Empire, a: number, fuel: number, techs: string[] = [JUMP.tech]): Empire => {
  const s = colonyOn(e, a)!.state;
  return withColony(e, a, { ...s, techs: [...new Set([...s.techs, ...techs])], orbitStock: { ...s.orbitStock, fuel } });
};
/** A rich colony with two frigates over it, a system next door and one two lanes away; no gates anywhere. */
function fleetAt() {
  const { e: e0, a } = richColony();
  const g = { ...e0.galaxy, gates: [] }, home = sysOf(a), near = laneNeighbours(g, home)[0];
  const far = g.systems.findIndex((_, s) => lanesApart(g, home, s) === 2);
  const e = groupLoose(g, { ...e0, galaxy: g, known: [home, near, far], warships: [newWarship(900, home, a, 1), newWarship(901, home, a, 1)] }, false);
  return { e, a, near, far, fleet: e.warships[0].fleet!, home };
}

test("a jump needs the Jump Drive, a charted system and fuel in the system it leaves", () => {
  const { e, a, near, far, fleet, home } = fleetAt(), need = 2 * SHIP_CLASSES.frigate.fuel;
  assert.match(checkJump(e, fleet, near)!, /Research the Jump Drive/);
  assert.match(checkJump(withFuel(e, a, need - 1), fleet, near)!, /Needs 4 jump fuel/);
  assert.equal(checkJump(withFuel(e, a, need), fleet, near), null);
  assert.match(checkJump(withFuel(e, a, need), fleet, far)!, /Needs 8/, "twice the lanes, twice the fuel");
  assert.match(checkJump(withFuel({ ...e, known: [home] }, a, 99), fleet, near)!, /Survey/);
  assert.match(checkJump(withFuel(e, a, 99), fleet, home)!, /inside a system/);
  const shut = withFuel(e, a, 99);
  assert.match(checkJump(withColony(shut, a, { ...colonyOn(shut, a)!.state, blockaded: true }), fleet, near)!, /there is 0/, "a blockaded depot fuels nobody");
});

test("a jump burns its fuel, charges a month in orbit and is there at once, where flying takes years", () => {
  const { e: e0, a, far, fleet, home } = fleetAt();
  let e = jumpFleet(withFuel(e0, a, 20), fleet, far, pid(far, 0));
  assert.equal(fuelIn(e.colonies, home), 20 - jumpFuel(e0.galaxy, home, far, e0.warships));
  assert.ok(e.warships.every((w) => w.jump && overPlanet(w) === a), "still in its slot, where it can be shot");
  assert.match(checkJump(e, fleet, far)!, /setting off/);
  for (let m = 0; m <= JUMP.charge; m++) e = tickEmpire(e);
  assert.ok(e.warships.every((w) => w.at === far && w.to === undefined && !w.jump), "arrived");
  const slow = sendFleet(e0, fleet, far, pid(far, 0));
  assert.ok(slow.warships[0].arrive! - e0.month >= 10 * JUMP.charge, "slow flight");
  assert.match(checkJump(withFuel(tickEmpire(tickEmpire(slow)), a, 99), fleet, far)!, /Under way/, "not from between the stars");
});

test("a depot with warships over it asks for fuel, once the Jump Drive is known", () => {
  const { e, a } = fleetAt(), ask = (x: Empire) => asksOf(x, x.colonies.find((c) => c.planet === a)!).keep.fuel ?? 0;
  assert.equal(ask(e), 0);
  assert.equal(ask(withFuel(e, a, 0)), 2 * SHIP_CLASSES.frigate.fuel * JUMP.ready);
});

test("freighters fly, but one jumps ahead with food when troops would starve first", () => {
  const { e: e0, a, near } = fleetAt(), b = pid(near, e0.galaxy.systems[near].planets.findIndex((p) => p.kind === "rocky"));
  const src = colonyOn(e0, a)!, s = src.state;
  const front = { planet: b, state: { ...s, units: 300, stock: { ...s.stock, food: 5 }, orbitStock: { ...s.orbitStock, food: 0 }, orbit: s.orbit } };
  let e: Empire = { ...e0, colonies: [src, front], credits: 5000, warships: [], navy: [], hulls: [1, 2, 3].map((id) => newHull(id, a, "clipper")), fleet: [] };
  e = withFuel(e, a, 50); e = withColony(e, a, { ...colonyOn(e, a)!.state, orbitStock: { ...colonyOn(e, a)!.state.orbitStock, food: 3000 } });
  e = { ...e, colonies: e.colonies.map((c) => ({ ...c, state: { ...c.state, techs: colonyOn(e, a)!.state.techs } })) };
  assert.ok(travelTime(e.galaxy, a, b) > 10, "a long way without a gate");
  const food = (x: Empire) => convoys(x).filter((f) => f.to === b && f.cargo!.resource === "food");
  const d = dispatch(e), jumped = food(d).filter((f) => f.jump);
  assert.equal(jumped.length, 1, "one jumps, the rest fly");
  assert.ok(food(d).length > 1);
  assert.equal(jumped[0].arrive - e.month, (jumped[0].depart - e.month) + JUMP.charge);
  assert.equal(fuelIn(d.colonies, sysOf(a)), 50 - 4);
  assert.ok(hullWhere(d.hulls.find((h) => h.trip?.jump)!, e.month).jump);
  assert.equal(food(dispatch({ ...e, jumpFreight: false })).filter((f) => f.jump).length, 0, "not when you keep the fuel for your fleets");
  assert.equal(food(dispatch(withFuel(e, a, 3))).filter((f) => f.jump).length, 0, "nor without the fuel");
  const fed = withColony(e, b, { ...colonyOn(e, b)!.state, stock: { ...s.stock, food: 5000 } });
  assert.equal(food(dispatch(fed)).filter((f) => f.jump).length, 0, "nor when there is time to fly");
});

test("a rival at war with the Jump Drive makes fuel, and jumps its army in without a road", () => {
  const { e: e0, a } = richColony();
  const fill = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  const first = (e: Empire, fn: (r: Rival) => Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, ...fn(r) } : r)) });
  let e = first({ ...e0, galaxy: { ...e0.galaxy, gates: [] } }, (r) => ({ met: true, relation: -90,
    warships: Array.from({ length: 5 }, (_, k) => newWarship(500 + k, sysOf(r.colonies[0].planet), r.colonies[0].planet, 1)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, techs: [...c.state.techs, JUMP.tech], orbitStock: fill, pops: 12 }) })) }));
  e = declareWar(e, e.rivals[0].id);
  const refuel = (x: Empire) => first(x, (r) => ({ colonies: r.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, fuel: JUMP.tank } } })) }));
  assert.equal(tickEmpire(e).rivals[0].invasion, undefined, "no road and no fuel: no offensive");
  for (let m = 0; m < 40 && e.rivals[0].invasion?.sent === undefined; m++) e = tickEmpire(refuel(e));
  const v = e.rivals[0].invasion!, under = e.rivals[0].warships.filter((w) => w.jump);
  assert.equal(v?.target, a);
  assert.ok(under.length >= 3 && under.every((w) => w.arrive === v.sent), "all at once");
  assert.ok(e.news.some((n) => /charging to jump/.test(n.text)), "you are told");
  assert.ok(fuelIn(e.rivals[0].colonies, sysOf(v.base)) < JUMP.tank, "and it paid for it");
});

test("charging ships over one world leaves the rest alone", () => {
  const { e, a, near } = fleetAt(), x = withFuel(e, a, 20), out = charge(x, x.warships.slice(0, 1), pid(near, 0), x.month, x.galaxy);
  assert.deepEqual(out.warships.map((w) => !!w.jump), [true, false]);
});

/** The colony as a ring habitat of 12 segments with this many struts in its inner orbit, and power for them. */
const asRing = (s: GameState, struts: number): GameState => ({ ...s, planetClass: "ring_habitat", techs: [...new Set([...s.techs, JUMP.tech])], charge: 0,
  blocks: s.blocks.slice(0, 12).map((b) => ({ ...b, owned: true, holder: undefined })),
  orbit: s.blocks.slice(0, 12).map((_, i) => [i < struts ? "strut" : null, i < 8 ? "solar3" : null]) });

test("jump struts only fit the inner orbit of a ring habitat", () => {
  const { e, a } = fleetAt(), s = colonyOn(e, a)!.state, ring = { ...asRing(s, 0), orbitStock: { ...s.orbitStock, alloys: 500, minerals: 500 } };
  assert.match(check({ ...s, techs: [...s.techs, JUMP.tech] }, { kind: "orbital", id: "strut", block: 0, layer: 0 })!, /only fit a ring habitat/);
  assert.equal(check(ring, { kind: "orbital", id: "strut", block: 0, layer: 0 }), null);
  assert.ok(check(ring, { kind: "orbital", id: "strut", block: 9, layer: 1 }));
  assert.match(check({ ...ring, techs: [] }, { kind: "orbital", id: "strut", block: 0, layer: 0 })!, /Jump Drive/);
});

test("enough struts open the middle of a ring: ships over it jump as far as they reach, without fuel", () => {
  const { e: e0, a, near, far, fleet, home } = fleetAt(), s = colonyOn(e0, a)!.state;
  const ring = (n: number, extra: Partial<GameState> = {}) => withColony(e0, a, { ...asRing(s, n), orbitStock: { ...s.orbitStock, fuel: 0 }, ...extra });
  const reach = (n: number, extra: Partial<GameState> = {}) => strutReach(colonyOn(ring(n, extra), a)!.state);
  assert.deepEqual([STRUT.min - 1, STRUT.min, STRUT.min + 1, STRUT.min + 2].map((n) => reach(n)), [0, 2, 2, 3]);
  assert.equal(checkJump(ring(4), fleet, far), null);
  assert.match(checkJump(ring(3), fleet, near)!, /jump fuel/, "too few struts: only on fuel");
  const beyond = e0.galaxy.systems.findIndex((_, t) => lanesApart(e0.galaxy, home, t) === 3);
  assert.match(checkJump({ ...ring(4), known: [home, beyond] }, fleet, beyond)!, /struts reach 2 lanes, this is 3/);
  let e = jumpFleet(ring(4, { orbitStock: { ...s.orbitStock, fuel: 30 } }), fleet, far, pid(far, 0));
  assert.equal(fuelIn(e.colonies, home), 30, "no fuel burnt");
  assert.ok(e.warships.every((w) => w.jump && w.mid));
  for (let m = 0; m <= JUMP.charge; m++) e = tickEmpire(e);
  assert.ok(e.warships.every((w) => w.at === far && !w.jump && !w.mid), "there");
  assert.match(checkJump({ ...e, known: [home, far] }, fleet, home)!, /jump fuel/, "the way back is on its own");
  // an enemy beside a strut switches it off, and so does a lack of power: the way is shut
  assert.equal(reach(4, { occupied: ["0-0"] }), 0);
  assert.equal(reach(4, { orbit: s.blocks.slice(0, 12).map((_, i) => [i < 4 ? "strut" : null, null]), blocks: asRing(s, 0).blocks.map((b) => ({ ...b, district: undefined, building: undefined, building2: undefined })) as never }), 0);
});

test("ships over another world of the system don't jump from the ring", () => {
  const { e, a, near, fleet } = fleetAt(), x = withColony(e, a, asRing(colonyOn(e, a)!.state, 4)), there = pid(sysOf(a), (a % 100) + 1);
  assert.match(checkJump({ ...x, warships: x.warships.map((w) => ({ ...w, planet: there })) }, fleet, near)!, /jump fuel/);
});

test("a rival puts struts on its ring, and then its army can jump without fuel", () => {
  const { e, a, far } = fleetAt(), s0 = colonyOn(e, a)!.state;
  let s = asRing({ ...s0, orbitStock: { ...s0.orbitStock, alloys: 5000, minerals: 5000, fuel: 0 } }, 0);
  s = aiStruts(s);
  assert.equal(s.queue.filter((o) => o.action.kind === "orbital" && o.action.id === "strut").length, 1);
  assert.equal(aiStruts(s), s, "one at a time");
  assert.equal(aiStruts(s0), s0, "nothing on a planet");
  const cols = (n: number) => [{ planet: a, state: asRing({ ...s0, orbitStock: { ...s0.orbitStock, fuel: 0 } }, n) }];
  assert.equal(jumpReady(e.galaxy, cols(3), [far]), false);
  assert.equal(jumpReady(e.galaxy, cols(4), [far]), true);
});
