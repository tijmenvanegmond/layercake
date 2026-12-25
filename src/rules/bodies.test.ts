import { test } from "node:test";
import assert from "node:assert/strict";
import { BELT, BODIES, DEBRIS, RING, SHIP_CLASSES } from "./data.ts";
import { beltYield, minerIncome, ringColony } from "./bodies.ts";
import { addDebris, driftDebris, goodsIn, takeDebris, wreckOf } from "./debris.ts";
import { apply, check, hoverOver, economy, extendCost, extendSlots, launchCapacity, mateOf, newGame, order, tick } from "./engine.ts";
import { buildMiner, buildRing, checkMinerJob, checkBuildMiner, orderMinerShip, checkBuildRing, checkSend, colonyOn, dropTargets, landersOf, minersAt, recallFromBelt, sendMiner, tickEmpire, withColony } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { pid, planetOf, sysOf } from "./galaxy.ts";
import { generateSystem } from "./system.ts";
import { build, commandGround, dropAll, richColony, troopsOver, withShipyard, openEmpire } from "./testkit.ts";
import { newWarship } from "./war.ts";
import type { GameState, SystemPlanet } from "./types.ts";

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
  const e = { ...openEmpire(3), known: Array.from({ length: 12 }, (_, i) => i) };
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

test("mining ships: built at a shipyard (on auto), sent to a belt, they fill their hold and haul it home", () => {
  let { e, a } = richColony();
  let belt: number, body: SystemPlanet;
  ({ e, belt, body } = addBelt(e, Math.floor(a / 100), 4, 77));
  const job = { kind: "belt" as const, at: belt };
  assert.match(checkMinerJob(e, job)!, /No idle mining ship/);
  assert.equal(checkBuildMiner(e, a), null);
  const before = colonyOn(e, a)!.state.orbitStock.alloys;
  e = buildMiner(e, a);
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, before - BELT.miner.alloys!);
  e = build(e);
  assert.equal(e.miners.length, 1);
  assert.ok(e.miners[0].auto, "a new ship starts on auto");
  // stopped, it is idle and can be sent
  e = orderMinerShip(e, e.miners[0].id, { job: null, auto: false });
  assert.equal(checkMinerJob(e, job), null);
  e = sendMiner(e, job);
  const m = e.miners[0];
  assert.deepEqual(m.job, job);
  assert.equal(m.auto, undefined, "a picked job turns auto off");
  assert.ok(m.to !== undefined && (m.arrive ?? 0) > e.month, "it has to fly (it finishes the trip it was on first)");
  // it digs into its hold until full, then flies the load home and unloads it into the depot
  const y = beltYield(body), months = Math.ceil(BELT.hold / goodsIn(y));
  while (!(e.miners[0].at === belt && e.miners[0].to === undefined) && e.month < 200) e = tickEmpire(e);
  let dug = 0;
  for (let k = 0; k < months + 1 && e.miners[0].to === undefined; k++) { e = tickEmpire(e); dug++; }
  assert.equal(e.miners[0].to, a, "full: it flies home");
  assert.ok(Math.abs(goodsIn(e.miners[0].hold) - BELT.hold) < 0.6, `hold ${goodsIn(e.miners[0].hold)}`);
  assert.ok(dug <= months + 1);
  const hold = e.miners[0].hold, m0 = colonyOn(e, a)!.state;
  const eco = economy(m0);
  while (e.miners[0].to === a) e = tickEmpire(e);
  // unloaded: the depot's minerals went up by the load (give or take what the colony made and used meanwhile)
  assert.equal(goodsIn(e.miners[0].hold) < BELT.hold / 2, true, "unloaded, and digging again or on its way back");
  const m1 = colonyOn(e, a)!.state;
  assert.ok(m1.orbitStock.minerals + m1.stock.minerals > m0.orbitStock.minerals + m0.stock.minerals + (hold.minerals ?? 0) * 0.5 + Math.min(0, eco.net.minerals + eco.orbitNet.minerals) * 10,
    "the load landed in the depot");
  assert.ok((minerIncome(e.galaxy, e.miners, []).minerals ?? 0) > 0);
  // recalled, it stops
  e = recallFromBelt(e, belt);
  assert.equal(e.miners[0].job, undefined);
});

test("belt berths are shared by every faction", () => {
  let { e, a } = richColony();
  let belt: number;
  ({ e, belt } = addBelt(e, Math.floor(a / 100), 4, 5));
  e = { ...e, miners: [{ id: 90, at: a, hold: {} }], rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, miners: [1, 2, 3, 4].map((id) => ({ id, at: belt, job: { kind: "belt" as const, at: belt }, hold: {} })) } : r)) };
  assert.deepEqual(minersAt(e, belt), [{ by: e.rivals[0].id, n: 4 }]);
  assert.match(checkMinerJob(e, { kind: "belt", at: belt })!, /No berths/);
});

test("debris fields: wrecks add up per planet, drift apart, and are taken out in proportion", () => {
  const w = wreckOf("cruiser");
  assert.equal(w.alloys, Math.round(SHIP_CLASSES.cruiser.cost.alloys! * DEBRIS.share));
  let f = addDebris([], 101, w, 3);
  f = addDebris(f, 101, wreckOf("frigate"), 4);
  assert.equal(f.length, 1, "one field per planet");
  assert.equal(f[0].since, 3);
  const total = goodsIn(f[0].goods);
  assert.ok(goodsIn(driftDebris(f)[0].goods) < total);
  const t = takeDebris(f, 101, 10);
  assert.ok(Math.abs(goodsIn(t.got) - 10) < 0.5);
  assert.ok(Math.abs(goodsIn(t.fields[0].goods) - (total - goodsIn(t.got))) < 0.5);
  assert.equal(takeDebris(f, 101, 1e9).fields.length, 0, "emptied: gone");
  let g = f;
  for (let k = 0; k < 600 && g.length; k++) g = driftDebris(g);
  assert.equal(g.length, 0, "left alone a field drifts away in the end");
});

test("battles leave debris; a mining ship salvages it and hauls it home (auto ships go for it first)", () => {
  let { e, a } = richColony();
  const r = e.rivals[0];
  // a battle over your colony: your two frigates against their cruiser
  e = { ...e, known: [...new Set([...e.known, sysOf(r.colonies[0].planet)])], warships: [newWarship(1, sysOf(a), a, 1), newWarship(2, sysOf(a), a, 1)],
    rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: 0 }, warships: [{ ...newWarship(1, sysOf(a), a, 1, "cruiser"), fleet: 1 }], navy: [{ id: 1, name: "1st Fleet", order: { kind: "ai" as const }, stance: "aggressive" as const }] } : x)) };
  let k = 0;
  while (!(e.debris ?? []).length && k++ < 12) e = tickEmpire(e);
  assert.ok((e.debris ?? []).some((d) => d.planet === a), "a field over the planet");
  // end the war so nothing else is shot; an auto mining ship parked at the colony goes for the field
  e = { ...e, warships: [], rivals: e.rivals.map((x) => ({ ...x, war: null, warships: [] })), miners: [{ id: 50, at: a, auto: true, hold: {} }] };
  const field = goodsIn(e.debris!.find((d) => d.planet === a)!.goods);
  const before = colonyOn(e, a)!.state.orbitStock.alloys;
  e = tickEmpire(e);
  assert.equal(e.miners[0].job?.kind, "salvage");
  for (let m = 0; m < 30 && (e.debris ?? []).some((d) => d.planet === a); m++) e = tickEmpire(e);
  assert.ok(!(e.debris ?? []).some((d) => d.planet === a), `cleared (field was ${field})`);
  for (let m = 0; m < 3; m++) e = tickEmpire(e);
  assert.ok(colonyOn(e, a)!.state.orbitStock.alloys > before, "salvaged alloys landed in the depot");
});

test("mining ships in a system an enemy fleet holds are caught, and leave a little debris", () => {
  let { e, a } = richColony();
  e = { ...e, avoid: [sysOf(a)], miners: [{ id: 7, at: a, hold: { minerals: 10 } }] };
  const news: { text: string }[] = [];
  e = tickEmpire(e);
  for (const n of e.news) news.push(n);
  assert.equal(e.miners.length, 0);
  assert.ok((e.debris ?? []).some((d) => d.planet === a));
  assert.ok(news.some((n) => /mining ship/.test(n.text)));
});

test("rivals put mining ships on belts in systems they hold", () => {
  let e = openEmpire(2);
  const home = Math.floor(e.rivals[0].colonies[0].planet / 100);
  ({ e } = addBelt(e, home, 6, 9));
  e = { ...e, rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, colonies: x.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: { ...c.state.orbitStock, alloys: 500, minerals: 500 } } })) } : x)) };
  for (let k = 0; k < 14; k++) e = tickEmpire(e);
  assert.ok(e.rivals[0].miners.length >= 1, "it bought a mining ship");
});

const withTech = (e: Empire, a: number, techs: string[]) => withColony(e, a, { ...colonyOn(e, a)!.state, techs: [...colonyOn(e, a)!.state.techs, ...techs] });

test("ring habitats: built at a shipyard, they join the system as a lived-in ring of 6", () => {
  let { e, a } = richColony();
  assert.match(checkBuildRing(e, a)!, /Habitat Rings/);
  e = withTech(e, a, [RING.tech]);
  e = withColony(e, a, { ...colonyOn(e, a)!.state, orbitStock: { minerals: 1000, alloys: 1000, food: 100, research: 0, fuel: 0 } });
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
  // two orbits outside the rim like anywhere else, but no elevators
  const city = s.blocks.findIndex((b) => b.district === "city"), rich = { ...s, orbitStock: { minerals: 2000, alloys: 2000, food: 0, research: 0, fuel: 0 }, techs: [...s.techs, "elevator_theory"] };
  assert.equal(check(rich, { kind: "orbital", id: "shipyard", block: city, layer: 0 }), null);
  assert.equal(check(rich, { kind: "orbital", id: "shipyard", block: city, layer: 1 }), null);
  assert.match(check(rich, { kind: "orbital", id: "elevator", block: city, layer: 0 })!, /No elevators/);
});

test("ring habitats grow two segments where you pick, and every block keeps its lane partner", () => {
  const p = { seed: 4, size: 6, planetClass: "ring_habitat" };
  let s0 = apply(newGame(p.seed, p.size, p.planetClass), { kind: "scan", block: 0 });
  s0 = { ...s0, blocks: s0.blocks.map((b) => ({ ...b, vision: 2 as const })) };
  const site = s0.blocks.findIndex((_, i) => !check(hoverOver(s0, i), { kind: "land", block: i }));
  s0 = apply(hoverOver(s0, site), { kind: "land", block: site });
  s0 = { ...s0, stock: { ...s0.stock, minerals: 9000, alloys: 9000 }, orbit: s0.orbit.map((o, i) => (i === 1 ? ["solar", null, null] : i === 4 ? [null, null, "solar"] : o)) };
  s0 = { ...s0, blocks: s0.blocks.map((b, i) => ({ ...b, growth: 100 + i })) }; // a tag to follow each block by
  const n = s0.blocks.length, tag = (s: GameState, i: number) => s.blocks[i].growth;
  for (let pick = 0; pick < n; pick++) {
    let s = order(s0, { kind: "extend", block: pick });
    assert.match(check(s, { kind: "extend", block: pick })!, /Already extending/);
    s = apply({ ...s, queue: [] }, { kind: "extend", block: pick }); // (the instant version of the order)
    const m = s.blocks.length;
    assert.equal(m, n + 2);
    const fresh = s.blocks.map((b, i) => (b.growth === 0 ? i : -1)).filter((i) => i >= 0);
    assert.deepEqual(fresh, extendSlots(n, pick), `pick ${pick}`);
    assert.equal(mateOf(m, fresh[0]), fresh[1], "the new pair shares a lane");
    const after = (t: number) => s.blocks.findIndex((b) => b.growth === t);
    assert.ok(fresh.includes(after(100 + pick) + 1), "a new segment sits right after the picked block");
    assert.ok(s.blocks.every((b) => b.height === 1), "flat");
    for (let i = 0; i < n; i++) assert.equal(tag(s, mateOf(m, after(100 + i))), 100 + mateOf(n, i), `pick ${pick}, block ${i} keeps its partner`);
    assert.equal(s.orbit[after(101)][0], "solar", "orbit moves with its block");
    assert.equal(s.orbit[after(104)][2], "solar", "orbit moves with its block");
  }
  const grown = apply(s0, { kind: "extend", block: 0 });
  assert.ok((extendCost(grown).minerals ?? 0) > (extendCost(s0).minerals ?? 0), "each extension costs more");
});

/** You built a ring at your home; it becomes the first rival's, at war with you, with your fleet in its low orbit. */
function enemyRing() {
  let { e, a } = richColony();
  const home = colonyOn(e, a)!.state;
  e = withColony(e, a, { ...home, techs: [...home.techs, RING.tech], orbitStock: { minerals: 3000, alloys: 3000, food: 100, research: 0, fuel: 0 }, units: 60, pops: 10 });
  e = build(buildRing(e, a));
  const ring = e.colonies[e.colonies.length - 1], target = ring.planet;
  e = { ...e, colonies: e.colonies.filter((c) => c !== ring), warships: [0, 1, 2, 3, 4].map((i) => newWarship(i + 900, sysOf(target), target, 0)),
    rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: [...r.colonies, ring], met: true, relation: -90, war: { since: e.month }, warships: [] } : r)) };
  return { e: tickEmpire(e), a, target };
}

test("ring habitats are invaded from the inside: pods come over the rim onto its inner face, by the same rules as a planet", () => {
  let { e, target } = enemyRing();
  assert.equal(planetOf(e.galaxy, target)!.kind, "ring");
  assert.equal(e.rivals[0].colonies.find((c) => c.planet === target)!.state.blockaded, true, "your low orbit holds the ring");
  assert.ok(dropTargets(e, target).length > 0, "its land takes pods (no docks needed)");
  let landed = false, m = 0;
  for (; m < 120 && e.rivals[0].colonies.some((c) => c.planet === target); m++) {
    // a transport's worth of troops arrives every few months (how they get there: armies.ts, tested in navy.test.ts)
    if (m % 3 === 0 && !landersOf(e).length) e = troopsOver(e, target, 10);
    e = tickEmpire(commandGround(e));
    if (landersOf(e).some((l) => l.units >= 10)) e = dropAll(e);
    landed ||= (e.drops ?? []).some((d) => d.planet === target && d.by === "player");
  }
  assert.ok(landed, "your pods came down on the ring");
  const won = colonyOn(e, target);
  assert.ok(won, "the ring is yours");
  assert.ok(won.state.blocks.every((b) => b.deposit === "none" && b.height === 1), "still made ground: flat, nothing to mine");
});

test("rivals invade your ring habitats too", () => {
  let { e, a } = richColony();
  const home = colonyOn(e, a)!.state;
  e = withColony(e, a, { ...home, techs: [...home.techs, RING.tech], orbitStock: { minerals: 3000, alloys: 3000, food: 100, research: 0, fuel: 0 } });
  e = build(buildRing(e, a));
  const target = e.colonies[e.colonies.length - 1].planet;
  const lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 }, warships: [0, 1, 2].map((k) => newWarship(500 + k, sysOf(target), target, 0)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots, pops: 10 }) })) } : r)) };
  let landed = false;
  for (let m = 0; m < 60 && !landed; m++) { e = tickEmpire(e); landed = (e.drops ?? []).some((d) => d.by === e.rivals[0].id && d.planet === target); }
  assert.ok(landed, "the rival dropped onto your ring");
});

test("a grown rival builds ring habitats: the finished ring joins the galaxy and is lived in", () => {
  let e = openEmpire(2);
  const r0 = e.rivals[0], home = r0.colonies[0];
  const lots = { minerals: 5000, food: 500, alloys: 5000, research: 0, fuel: 0 };
  // four colonies' worth (copies of its home), Habitat Rings known, goods in orbit
  const state = withShipyard({ ...home.state, techs: [...home.state.techs, RING.tech], orbitStock: lots });
  const others = e.galaxy.systems[Math.floor(home.planet / 100)].planets.map((_, k) => Math.floor(home.planet / 100) * 100 + k).filter((p) => p !== home.planet).slice(0, 3);
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: [{ ...home, state }, ...others.map((planet) => ({ planet, state }))] } : r)) };
  let ring: number | undefined;
  for (let m = 0; m < 40 && ring === undefined; m++) {
    e = tickEmpire(e);
    ring = e.rivals[0].colonies.find((c) => planetOf(e.galaxy, c.planet)?.kind === "ring")?.planet;
  }
  assert.ok(ring !== undefined, "it built a ring, and the galaxy knows it");
  for (let m = 0; m < 12; m++) e = tickEmpire(e);
  assert.ok(e.rivals[0].colonies.some((c) => c.planet === ring && c.state.phase === "colony"));
});

test("ring ground stays flat: no tremor lifts made ground, and no vein turns up in it", () => {
  let s = { ...ringColony({ name: "R", orbit: 1, zone: "temperate", kind: "ring", planetClass: "ring_habitat", size: 12, seed: 3, parent: 0 }, []), nextEvent: 1 };
  for (let t = 0; t < 600; t++) s = tick(s);
  assert.ok(s.blocks.every((b) => b.height === 1 && b.deposit === "none"));
});
