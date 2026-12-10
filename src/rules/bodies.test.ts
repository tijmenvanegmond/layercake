import { test } from "node:test";
import assert from "node:assert/strict";
import { BELT, BODIES, RING } from "./data.ts";
import { beltYield, minerIncome } from "./bodies.ts";
import { activeSynergies, apply, check, economy, extendCost, isCliff, launchCapacity, mateOf, newGame, order, territory } from "./engine.ts";
import { buildMiner, buildRing, checkAssignMiner, checkBuildMiner, checkBuildRing, checkSend, colonyOn, minersAt, newEmpire, recallFromBelt, sendMiner, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pid, planetOf } from "./galaxy.ts";
import { generateSystem } from "./system.ts";
import { build, richColony } from "./testkit.ts";
import type { SystemPlanet } from "./types.ts";

test("moons and belts: seeded, listed after the planets, which stay exactly as before", () => {
  let moons = 0, belts = 0, giantsWithMoons = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = generateSystem(seed), extra = s.planets.filter((p) => p.kind === "moon" || p.kind === "belt");
    for (const p of extra) {
      const { min, max } = BODIES[p.kind === "moon" ? "moon" : "belt"].size;
      assert.ok(p.size >= min && p.size <= max && p.size % 2 === 0, `${p.name} ${p.size}`);
      assert.doesNotThrow(() => newGame(p.seed, p.size, p.planetClass));
      if (p.kind === "moon") { moons++; assert.equal(s.planets[p.parent!].orbit, p.orbit, "a moon shares its planet's orbit"); }
      else belts++;
    }
    giantsWithMoons += s.planets.filter((p, k) => p.kind === "gas" && extra.some((m) => m.parent === k)).length;
  }
  assert.ok(moons > 100 && belts > 40 && giantsWithMoons > 50, `${moons} moons, ${belts} belts, ${giantsWithMoons} giants with moons`);
});

test("moons are settled like planets, with cheap launches; belts can't be settled", () => {
  const e = { ...newEmpire(3), known: Array.from({ length: 12 }, (_, i) => i) };
  const all = e.galaxy.systems.flatMap((s, si) => s.planets.map((p, k) => ({ p, id: pid(si, k) })));
  const moon = all.find((x) => x.p.kind === "moon")!, belt = all.find((x) => x.p.kind === "belt")!;
  assert.equal(checkSend(e, moon.id), null);
  assert.match(checkSend(e, belt.id)!, /can't be settled/);
  const m = newGame(moon.p.seed, moon.p.size, moon.p.planetClass), plain = newGame(1, 12, "barren");
  assert.equal(launchCapacity(m).up, launchCapacity(plain).up + BODIES.moon.liftUp);
  assert.equal(launchCapacity(m).energyPerUnit, launchCapacity(plain).energyPerUnit * BODIES.moon.liftPower);
});

const addBelt = (e: Empire, sys: number, size: number, seed: number) => {
  const body = { name: "Test Belt", orbit: 2, zone: "cold" as const, kind: "belt" as const, planetClass: "asteroid", size, seed };
  const belt = pid(sys, e.galaxy.systems[sys].planets.length);
  return { belt, body, e: { ...e, galaxy: { ...e.galaxy, systems: e.galaxy.systems.map((s, i) => (i === sys ? { ...s, planets: [...s.planets, body] } : s)) } } };
};

test("mining ships: built at a shipyard, assigned to a belt, ship its ore to the system's depot every month", () => {
  let { e, a } = richColony();
  let belt: number, body: SystemPlanet;
  ({ e, belt, body } = addBelt(e, Math.floor(a / 100), 4, 77));
  assert.match(checkAssignMiner(e, belt)!, /No idle mining ship/);
  assert.equal(checkBuildMiner(e, a), null);
  const before = colonyOn(e, a)!.state.orbitStock.alloys;
  e = buildMiner(e, a);
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, before - BELT.miner.alloys!);
  e = build(e);
  assert.deepEqual((e.miners ?? []).map((m) => m.belt), [undefined], "one idle ship");
  assert.equal(checkAssignMiner(e, belt), null);
  e = sendMiner(e, belt);
  const m = e.miners![0];
  assert.equal(m.belt, belt);
  assert.ok((m.arrive ?? 0) > e.month, "it has to fly there");
  // on the way it ships nothing; once there, the belt's yield lands in the depot each month
  while (e.month < m.arrive!) e = tickEmpire(e);
  const y = beltYield(body);
  assert.deepEqual(minerIncome(e.galaxy, e.miners!, e.month), y);
  const m0 = colonyOn(e, a)!.state, eco = economy(m0);
  const m1 = colonyOn(tickEmpire(e), a)!.state;
  assert.ok(Math.abs(m1.orbitStock.minerals + m1.stock.minerals - (m0.orbitStock.minerals + m0.stock.minerals + eco.net.minerals + eco.orbitNet.minerals + y.minerals!)) < 1.5);
  // recalled, it waits at the belt, idle
  e = recallFromBelt(e, belt);
  assert.deepEqual(e.miners![0], { id: m.id, at: belt });
});

test("belt berths are shared by every faction", () => {
  let { e, a } = richColony();
  let belt: number;
  ({ e, belt } = addBelt(e, Math.floor(a / 100), 4, 5));
  e = { ...e, miners: [{ id: 90, at: a }], rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, miners: [1, 2, 3, 4].map((id) => ({ id, at: belt, belt, arrive: 0 })) } : r)) };
  assert.deepEqual(minersAt(e, belt), [{ by: e.rivals[0].id, n: 4 }]);
  assert.match(checkAssignMiner(e, belt)!, /No berths/);
});

test("rivals put mining ships on belts in systems they hold", () => {
  let e = newEmpire(2);
  const home = Math.floor(e.rivals[0].colonies[0].planet / 100);
  ({ e } = addBelt(e, home, 6, 9));
  e = { ...e, rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, colonies: x.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, alloys: 500, minerals: 500 } } })) } : x)) };
  for (let k = 0; k < 14; k++) e = tickEmpire(e);
  assert.ok((e.rivals[0].miners ?? []).length >= 1, "it bought a mining ship");
});

const withTech = (e: Empire, a: number, techs: string[]) => withColony(e, a, { ...colonyOn(e, a)!.state, techs: [...colonyOn(e, a)!.state.techs, ...techs] });

test("ring habitats: built at a shipyard, they join the system as a lived-in ring of 6", () => {
  let { e, a } = richColony();
  assert.match(checkBuildRing(e, a)!, /Habitat Rings/);
  e = withTech(e, a, [RING.tech]);
  e = withColony(e, a, { ...colonyOn(e, a)!.state, orbitStock: { minerals: 1000, alloys: 1000, food: 100, research: 0 } });
  assert.equal(checkBuildRing(e, a), null);
  const count = e.colonies.length;
  e = build(buildRing(e, a));
  assert.equal(e.colonies.length, count + 1);
  const ring = e.colonies[e.colonies.length - 1], p = planetOf(e.galaxy, ring.planet)!;
  assert.equal(p.kind, "ring");
  assert.equal(p.parent, a % 100);
  assert.equal(ring.state.blocks.length, 6);
  assert.equal(ring.state.phase, "colony");
  assert.ok(ring.state.blocks.every((b) => b.deposit === "none" && b.vision === 2 && b.height === 1), "made ground: level, nothing under it");
  assert.match(checkSend(e, ring.planet)!, /built, not settled/);
  // made ground: no mines, no digging; launches cost no power
  const s = ring.state;
  assert.match(check(s, { kind: "dig", block: 0 })!, /nothing to mine/);
  assert.equal(launchCapacity(s).energyPerUnit, 0);
  // no orbit: one hull slot per segment takes any station (a shipyard too), but no elevator and nothing higher up
  const city = s.blocks.findIndex((b) => b.district === "city"), rich = { ...s, orbitStock: { minerals: 2000, alloys: 2000, food: 0, research: 0 }, techs: [...s.techs, "elevator_theory"] };
  assert.equal(check(rich, { kind: "orbital", id: "shipyard", block: city, layer: 0 }), null);
  assert.match(check(rich, { kind: "orbital", id: "shipyard", block: city, layer: 1 })!, /no orbit/);
  assert.match(check(rich, { kind: "orbital", id: "elevator", block: city, layer: 0 })!, /No elevators/);
});

test("ring habitats grow two segments at a time, and every block keeps its lane partner", () => {
  const p = { seed: 4, size: 6, planetClass: "ring_habitat" };
  let s = apply(newGame(p.seed, p.size, p.planetClass), { kind: "scan", block: 0 });
  s = { ...s, blocks: s.blocks.map((b) => ({ ...b, vision: 2 as const })) };
  s = apply(s, { kind: "land", block: s.blocks.findIndex((_, i) => !check(s, { kind: "land", block: i })) });
  s = { ...s, stock: { ...s.stock, minerals: 5000, alloys: 5000 }, orbit: s.orbit.map((o, i) => (i === 1 ? ["solar", null, null] : i === 4 ? [null, null, "solar"] : o)) };
  const tagged = s.blocks.map((b, i) => ({ ...b, height: i % 3 }));
  s = { ...s, blocks: tagged };
  const n = s.blocks.length, pairs = Array.from({ length: n }, (_, i) => [s.blocks[i].height, s.blocks[mateOf(n, i)].height]);
  const c0 = extendCost(s);
  s = order(s, { kind: "extend" });
  assert.match(check(s, { kind: "extend" })!, /Already extending/);
  s = apply({ ...s, queue: [] }, { kind: "extend" }); // (the instant version of the order)
  assert.equal(s.blocks.length, n + 2);
  const m = s.blocks.length, old = (i: number) => (i < n / 2 ? i : i + 1);
  for (let i = 0; i < n; i++) assert.deepEqual([s.blocks[old(i)].height, s.blocks[mateOf(m, old(i))].height], pairs[i], `block ${i}`);
  assert.equal(s.orbit[1][0], "solar");
  assert.equal(s.orbit[5][2], "solar", "orbit moves with its block");
  assert.ok((extendCost(s).minerals ?? 0) > (c0.minerals ?? 0), "each extension costs more");
});
