import { test } from "node:test";
import assert from "node:assert/strict";
import { DRONE, SHIP_CLASSES, WAR } from "./data.ts";
import { apply, check } from "./engine.ts";
import { buildShip, checkSend, colonyOn, declareWar, factionOf, patchFaction, scoutAt, sendShip, spareShips, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { checkMerge, members, mergeFleets, sendFleet } from "./navy.ts";
import { build, fly, landFirst, openEmpire, richColony, rockyPlanets, withShip } from "./testkit.ts";
import { fleetTime, isColonyShip, jumping, newWarship, overPlanet } from "./war.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };
const ship = (e: Empire) => e.warships.find(isColonyShip)!;
/** At war with the first rival, which has `n` frigates over `planet` (and nothing else flying). */
function hunted(e: Empire, planet: number, n: number): Empire {
  const id = e.rivals[0].id, met = { ...e, rivals: e.rivals.map((r) => ({ ...r, met: true })) };
  return patchFaction(declareWar(met, id), id, () => ({ warships: Array.from({ length: n }, (_, k) => newWarship(900 + k, sysOf(planet), planet)) }));
}

test("a colony ship from the yard waits in orbit in a fleet of its own, spools up and is there", () => {
  let { e, a, b } = richColony();
  e = build(buildShip(e, a));
  const w = ship(e);
  assert.deepEqual([overPlanet(w), w.hp, jumping(w)], [a, SHIP_CLASSES.colony.hp, false]);
  assert.deepEqual(members(e.warships, w.fleet!).map((x) => x.id), [w.id]);
  e = months(e, 12);
  assert.equal(ship(e).hp, SHIP_CLASSES.colony.hp, "held in reserve it costs nothing and wears down nowhere");
  const trip = fleetTime(e.galaxy, sysOf(a), sysOf(b), [w], a, b);
  e = sendShip(e, b);
  assert.deepEqual([overPlanet(ship(e)), ship(e).arrive! - e.month], [a, trip], "still over its yard while it charges");
  e = months(e, trip);
  assert.equal(scoutAt(e, b)?.id, w.id);
  assert.equal(colonyOn(e, b)!.state.phase, "orbit");
  e = landFirst(e, b);
  assert.equal(ship(e), undefined, "the ship is the city now");
  assert.ok(!e.navy.some((f) => f.id === w.fleet));
});

test("a trip can be called off or changed while the ship spools up", () => {
  let { e, a, b } = richColony();
  e = sendShip(tickEmpire(withShip(e)), b); // (in a fleet after a tick)
  assert.equal(ship(e).dest, b);
  e = sendFleet(e, ship(e).fleet!, sysOf(a), a);
  assert.ok(!jumping(ship(e)), "sent back to where it is: the jump is off");
  assert.equal(checkSend(e, b), null);
});

test("while it scouts, the ship is where its flight has it, and ordering a landing calls off its jump", () => {
  let e = openEmpire(4);
  const [a, b] = rockyPlanets(e);
  e = tickEmpire(fly(sendShip(e, a)));
  let s = apply(colonyOn(e, a)!.state, { kind: "altitude", low: true });
  s = apply(s, { kind: "fly", block: (s.ship!.at + 5) % s.blocks.length });
  e = tickEmpire(withColony(e, a, s));
  assert.deepEqual([ship(e).slot, ship(e).layer], [colonyOn(e, a)!.state.ship!.at, 0]);
  assert.equal(e.probes.length, DRONE.carried);
  e = sendShip(e, b);
  assert.ok(jumping(ship(e)));
  assert.equal(colonyOn(e, a)!.state.ship!.low, false, "it charges in high orbit");
  s = colonyOn(e, a)!.state;
  const block = s.blocks.findIndex((_, k) => !check(s, { kind: "fly", block: k, land: true }));
  assert.ok(!jumping(ship(withColony(e, a, apply(s, { kind: "fly", block, land: true })))));
  // flown on to the next world, it doesn't hand out its drones again
  e = fly(e);
  assert.equal(scoutAt(e, b)?.id, ship(e).id);
  assert.equal(e.probes.length, DRONE.carried);
});

test("an enemy fleet shoots a colony ship down: its world closes and the colonists are lost; escorts are shot first", () => {
  let e = openEmpire(4);
  const [a] = rockyPlanets(e);
  e = hunted(fly(sendShip(e, a)), a, 14);
  const alone = months(e, Math.ceil(4 / WAR.pace));
  assert.equal(ship(alone), undefined);
  assert.equal(colonyOn(alone, a), null);
  assert.ok(alone.news.some((n) => /colony ship was destroyed/.test(n.text)));
  assert.ok(alone.charts[a].some((v) => v > 0), "what it saw stays on the chart");
  // with a cruiser alongside, the guns go for the cruiser first
  const escorted = tickEmpire({ ...e, warships: [...e.warships, { ...newWarship(800, sysOf(a), a, 1, "cruiser"), slot: ship(e).slot }] });
  assert.ok(ship(escorted) && ship(escorted).hp === SHIP_CLASSES.colony.hp);
});

test("an escort: merged into a fleet it flies at the ship's pace, and goes its own way over the world it settles", () => {
  let { e, a, b } = richColony();
  e = tickEmpire({ ...withShip(e), warships: [...withShip(e).warships, newWarship(700, sysOf(a), a)] });
  const war = e.warships.find((w) => w.id === 700)!.fleet!, w = ship(e);
  assert.notEqual(war, w.fleet);
  assert.equal(checkMerge(e, war, w.fleet!), null);
  e = sendFleet(mergeFleets(e, war, w.fleet!), war, sysOf(b), b);
  assert.equal(new Set(e.warships.map((x) => x.arrive)).size, 1);
  e = fly(e);
  assert.equal(scoutAt(e, b)?.id, w.id);
  assert.deepEqual(members(e.warships, war).map((x) => x.id), [700]);
  assert.ok(e.warships.every((x) => overPlanet(x) === b));
});

test("a rival's colony ship charges and jumps by the same rules, and is lost when you shoot it", () => {
  let { e } = richColony();
  const id = e.rivals[0].id, home = e.rivals[0].colonies[0].planet;
  const sys = sysOf(home), to = e.galaxy.systems[sys].planets.findIndex((p, k) => p.kind === "rocky" && sys * 100 + k !== home);
  const target = sys * 100 + to;
  const give = (planet: number) => patchFaction(e, id, (f) => ({ warships: [newWarship(f.nextId, sys, planet, 1, "colony")], nextId: f.nextId + 1 }));
  const settled = months(give(target), 2);
  assert.ok(factionOf(settled, id)!.colonies.some((c) => c.planet === target && c.state.phase === "colony"), "over a free world it lands");
  assert.equal(spareShips(factionOf(settled, id)!).length, 0);
  const met = { ...give(home), rivals: give(home).rivals.map((r) => ({ ...r, met: true })) };
  const fleet = Array.from({ length: 8 }, (_, k) => newWarship(700 + k, sys, home, 1, "battleship"));
  const after = months({ ...declareWar(met, id), warships: fleet, known: [...e.known, sys] }, 4);
  assert.ok(!factionOf(after, id)!.warships.some(isColonyShip));
});

test("losing a colony doesn't hand you a colony ship, and taking one doesn't use one up", () => {
  let { e, a } = richColony();
  assert.equal(spareShips(e).length, 0);
  assert.equal(spareShips({ ...e, colonies: e.colonies.filter((c) => c.planet !== a) }).length, 0);
  e = withShip(e);
  assert.equal(spareShips({ ...e, colonies: [...e.colonies, ...e.rivals[0].colonies] }).length, 1);
});
