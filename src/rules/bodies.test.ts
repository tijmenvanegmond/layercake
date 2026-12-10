import { test } from "node:test";
import assert from "node:assert/strict";
import { BELT, BODIES, RING } from "./data.ts";
import { beltState, chunkYield } from "./bodies.ts";
import { activeSynergies, apply, check, economy, extendCost, isCliff, launchCapacity, mateOf, newGame, order, territory } from "./engine.ts";
import { buildRig, buildRing, checkBuildRig, checkBuildRing, checkSend, colonyOn, newEmpire, rigsAt, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pid, planetOf } from "./galaxy.ts";
import { generateSystem } from "./system.ts";
import { build, richColony } from "./testkit.ts";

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

test("belt chunks: gaps cut synergies and slow borders like cliffs", () => {
  const s = newGame(5, 30, "asteroid");
  const gaps = s.blocks.map((b, i) => (b.gap ? i : -1)).filter((i) => i >= 0);
  assert.ok(gaps.length >= s.blocks.length / 3 && gaps.length < s.blocks.length, `${gaps.length} gaps`);
  for (const i of gaps) assert.ok(isCliff(s.blocks, i));
  // two mines side by side with a gap between: no link; same chunk: linked
  const flat = s.blocks.map((b) => ({ ...b, terrain: "ore", height: 1, district: "mine", vision: 2 as const, gap: false }));
  const n = flat.length;
  const cut = flat.map((b) => ({ ...b, gap: true }));
  assert.equal(activeSynergies(cut).filter((x) => Math.abs(x.a - x.b) === 1 || Math.abs(x.a - x.b) === n - 1).length, 0);
  const city = cut.map((b, i) => (i === 0 ? { ...b, district: "city", level: 3, border: 9 } : b));
  assert.ok(territory(city).filter(Boolean).length < territory(city.map((b) => ({ ...b, gap: false }))).filter(Boolean).length);
});

test("mining rigs: paid from a depot in the system, ship their chunk every month, one per chunk for everyone", () => {
  let { e, a } = richColony();
  const sys = Math.floor(a / 100);
  // put a belt in the home system for the test
  const belt = pid(sys, e.galaxy.systems[sys].planets.length);
  const body = { name: "Test Belt", orbit: 2, zone: "cold" as const, kind: "belt" as const, planetClass: "asteroid", size: 24, seed: 77 };
  e = { ...e, galaxy: { ...e.galaxy, systems: e.galaxy.systems.map((s, i) => (i === sys ? { ...s, planets: [...s.planets, body] } : s)) } };
  const chunk = beltState(body).blocks.findIndex((b) => b.terrain === "ore");
  assert.ok(chunk >= 0);
  assert.equal(checkBuildRig(e, belt, chunk), null);
  const before = colonyOn(e, a)!.state.orbitStock.alloys;
  e = buildRig(e, belt, chunk);
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, before - BELT.rig.alloys!);
  assert.match(checkBuildRig(e, belt, chunk)!, /already/);
  // a rival's rig on another chunk shows, and blocks that chunk for you
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, rigs: [{ belt, chunk: (chunk + 1) % 24 }] } : r)) };
  assert.match(checkBuildRig(e, belt, (chunk + 1) % 24)!, /Someone else/);
  assert.equal(rigsAt(e, belt).length, 2);
  // a month later the chunk's ore is in the depot (the rival's rig has no depot in this system: it ships nothing)
  const y = chunkYield(beltState(body).blocks[chunk]);
  const m0 = colonyOn(e, a)!.state;
  const next = tickEmpire(e), m1 = colonyOn(next, a)!.state;
  const eco = economy(m0);
  assert.ok(Math.abs(m1.orbitStock.minerals + m1.stock.minerals - (m0.orbitStock.minerals + m0.stock.minerals + eco.net.minerals + eco.orbitNet.minerals + y.minerals!)) < 1.5);
});

test("rivals rig free chunks of belts in systems they hold", () => {
  let e = newEmpire(2);
  const r = e.rivals[0], home = Math.floor(r.colonies[0].planet / 100);
  const body = { name: "Their Belt", orbit: 2, zone: "cold" as const, kind: "belt" as const, planetClass: "asteroid", size: 20, seed: 9 };
  e = { ...e, galaxy: { ...e.galaxy, systems: e.galaxy.systems.map((s, i) => (i === home ? { ...s, planets: [...s.planets, body] } : s)) } };
  e = { ...e, rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, colonies: x.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, alloys: 500, minerals: 500 } } })) } : x)) };
  for (let k = 0; k < 14; k++) e = tickEmpire(e);
  assert.ok((e.rivals[0].rigs ?? []).length >= 1, "it rigged a chunk");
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
