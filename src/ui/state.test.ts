import { test } from "node:test";
import assert from "node:assert/strict";
import { newEmpire } from "../rules/empire.ts";
import { sysOf } from "../rules/galaxy.ts";
import { knownTechs } from "../rules/research.ts";
import { FLIGHT } from "../rules/data.ts";
import { migrate, SAVE_VERSION } from "./state.ts";
import { landFirst, openEmpire, rockyPlanets, fly, withShip } from "../rules/testkit.ts";
import { isWorker } from "../rules/war.ts";
import { FACTION_KEYS, scoutAt, sendShip, spareShips, tickEmpire, withColony } from "../rules/empire.ts";

test("a version 9 save gains an empty research queue and keeps its techs", () => {
  let e = newEmpire(3);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  e = withColony(e, e.colonies[0].planet, { ...e.colonies[0].state, techs: ["deep_core", "orbital_logistics"] });
  const { research: _new, ...old } = e;
  const saved = JSON.parse(JSON.stringify({ version: 9, empire: old, colony: a }));
  const s = migrate(saved)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.research, { queue: [], progress: {} });
  assert.deepEqual(knownTechs(s.empire).sort(), ["deep_core", "orbital_logistics"]);
});

test("a version 13 save loads, and preview saves lose their small structures", () => {
  let e = newEmpire(4);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 13, empire: e, colony: a }));
  for (const c of old.empire.colonies) for (const b of c.state.blocks) b.small = "shrine";
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.ok(s.empire.colonies.every((c) => c.state.blocks.every((b) => !("small" in b))));
});

test("a version 15 save groups its warships into fleets", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const s0 = Math.floor(a / 100);
  const warships = [{ id: 1, at: s0, hp: 30, planet: a, layer: 2 }, { id: 2, at: s0, hp: 20, planet: a, layer: 2 }];
  const rivals = e.rivals.map((r, i) => (i === 0 ? { ...r, warships: [{ id: 9, at: 3, hp: 30 }] } : r));
  const s = migrate(JSON.parse(JSON.stringify({ version: 15, empire: { ...e, warships, rivals }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(s.empire.navy.length, 1);
  assert.ok(s.empire.warships.filter((w) => !isWorker(w)).every((w) => w.fleet === s.empire.navy[0].id));
  assert.equal(s.empire.rivals[0].navy[0].order.kind, "ai");
});

test("a version 16 save loads: survey satellites still up come down, the rest of orbit stays", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 16, empire: e, colony: a }));
  const st = old.empire.colonies[0].state;
  st.orbit[0] = ["depot", "satellite", "solar"];
  const m = st.orbitStock.minerals;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const o = s.empire.colonies[0].state;
  assert.deepEqual(o.orbit[0], ["depot", "solar"], "and (v21) the empty mid slot goes");
  assert.equal(o.orbitStock.minerals, m + 50);
});

test("a version 16 save loses energy as a good: its stock charges the batteries, routes and lifts of it go", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 16, empire: e, colony: a }));
  const st = old.empire.colonies[0].state;
  st.stock.energy = 500; st.orbitStock.energy = 30;
  st.lifts = [{ resource: "energy", amount: 5, up: true }, { resource: "minerals", amount: 5, up: true }];
  st.wants = { energy: 10, minerals: 4 };
  old.empire.routes = [{ id: 1, from: a, to: a + 1, resource: "energy", rule: { kind: "fixed", amount: 5 }, priority: 0 }];
  old.empire.fleet = [{ kind: "freight", from: a, to: a + 1, depart: 0, arrive: 3, hull: 1, path: [], cargo: { resource: "energy", amount: 10 } }];
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const c = s.empire.colonies[0].state;
  assert.ok(!("energy" in c.stock) && !("energy" in c.orbitStock));
  assert.equal(c.charge, 20, "500 stored energy fills the landing craft's cells (20)");
  assert.deepEqual(c.lifts.map((l) => l.resource), ["minerals"]);
  assert.deepEqual(c.wants, { minerals: 4 });
  assert.deepEqual(s.empire.routes, []);
  assert.equal(s.empire.fleet[0].cargo, undefined, "the freighter flies on empty");
  assert.equal(JSON.stringify(s.empire).includes('"energy":'), false);
});

test("a version 18 save loads: fleet stances become aggressive (was hold) and evasive (was withdraw)", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const navy = [{ id: 1, name: "1st Fleet", order: { kind: "hold" }, stance: "hold" }, { id: 2, name: "2nd Fleet", order: { kind: "hold" }, stance: "withdraw" }];
  const rivals = e.rivals.map((r, i) => (i === 0 ? { ...r, navy: [{ id: 1, name: "1st Fleet", order: { kind: "ai" }, stance: "withdraw" }] } : r));
  const s = migrate(JSON.parse(JSON.stringify({ version: 18, empire: { ...e, navy, rivals }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.navy.map((f) => f.stance), ["aggressive", "evasive"]);
  assert.equal(s.empire.rivals[0].navy[0].stance, "evasive");
});

test("a version 19 save loads: districts keep one building slot, and stray upgrade fields on bare land are cleared", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const colonies = e.colonies.map((c) => ({ ...c, state: { ...c.state, blocks: c.state.blocks.map((b, i) => (i === 0 && !b.district ? { ...b, slots: 2, focus: "forge" } : b)) } }));
  const s = migrate(JSON.parse(JSON.stringify({ version: 19, empire: { ...e, colonies }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  const blocks = s.empire.colonies[0].state.blocks;
  assert.ok(blocks.every((b) => (b as { slots?: number }).slots === undefined && !b.focus && !b.building2));
  assert.equal(blocks.filter((b) => b.district).length, e.colonies[0].state.blocks.filter((b) => b.district).length);
});

test("a version 20 save loses mid orbit: stations move to a free low or high slot or are refunded, ships drop to low", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 20, empire: e, colony: a }));
  const st = old.empire.colonies[0].state;
  st.orbit = st.orbit.map(() => [null, null, null]);
  st.orbit[0] = ["depot", "shipyard", null];
  st.orbit[1] = [null, "habitat", "defence"];
  st.orbit[2] = ["elevator", "shipyard2", "solar"];
  st.orbitDamage = { "1-2": 7, "0-1": 3 };
  st.siege = 1; st.blockaded = true;
  st.queue = [
    { action: { kind: "orbital", id: "solar", block: 3, layer: 1 }, left: 2, total: 6, paid: { surface: {}, orbit: { alloys: 37 } } },
    { action: { kind: "orbital", id: "depot", block: 4, layer: 2 }, left: 2, total: 6, paid: { surface: {}, orbit: {} } },
    { action: { kind: "orbital", id: "depot", block: 4, layer: 1 }, left: 2, total: 6, paid: { surface: {}, orbit: {} } },
    { action: { kind: "orbital", id: "zero_g", block: 4, layer: 1 }, left: 2, total: 6, paid: { surface: {}, orbit: { alloys: 60 } } },
  ];
  const s0 = Math.floor(a / 100);
  old.empire.warships = [{ id: 1, at: s0, hp: 30, planet: a, layer: 1 }, { id: 2, at: s0, hp: 30, planet: a, layer: 2 }, { id: 3, at: s0, hp: 30, planet: a, layer: 0 }];
  old.empire.navy = [{ id: 1, name: "1st Fleet", order: { kind: "hold" }, stance: "evasive", route: [{ system: s0, layer: 2 }, { system: s0, layer: 1 }] }];
  const alloys = st.orbitStock.alloys, minerals = st.orbitStock.minerals;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const c = s.empire.colonies[0].state;
  assert.deepEqual(c.orbit[0], ["depot", "shipyard"], "low taken: the shipyard goes high");
  assert.deepEqual(c.orbit[1], ["habitat", "defence"], "the habitat goes low");
  assert.deepEqual(c.orbit[2], ["elevator", "solar"], "no room: the Drydock is scrapped");
  assert.ok(c.orbit.every((o) => o.length === 2));
  // the Drydock (shipyard 80m + 10a, drydock 60m + 60a) is refunded at the old mid price (x1.25), plus the refunded orders
  assert.equal(c.orbitStock.minerals, minerals + Math.round(80 * 1.25) + Math.round(60 * 1.25));
  assert.equal(c.orbitStock.alloys, alloys + Math.round(10 * 1.25) + Math.round(60 * 1.25) + 60);
  assert.deepEqual(c.orbitDamage, { "1-1": 7, "0-1": 3 });
  assert.equal(c.siege, 0, "a mid-orbit siege stopped the yards: low does that now");
  assert.deepEqual(c.queue.map((o) => [o.action.kind === "orbital" ? o.action.id : "", (o.action as { layer: number }).layer]),
    [["solar", 1], ["depot", 1], ["depot", 0]], "the zero-g order found no slot left and was refunded");
  assert.deepEqual(s.empire.warships.filter((w) => !isWorker(w)).map((w) => w.layer), [0, 1, 0]);
  assert.deepEqual(s.empire.navy[0].route!.map((x) => x.layer), [1, 0]);
});

test("a version 21 save loads: a foothold's garrison steps out onto its land as a ground stack; colonies keep theirs", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const st = e.colonies[0].state;
  const foothold = { ...st, beachhead: true, units: 12, troops: { armor: 1 }, blocks: st.blocks.map((b) => (b.district === "city" ? { ...b, district: null, level: 0 } : b)) };
  const s = migrate(JSON.parse(JSON.stringify({ version: 21, empire: { ...e, colonies: [{ planet: a, state: foothold }] }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  const got = s.empire.colonies[0].state;
  assert.equal(got.units, 0);
  assert.equal(got.stacks?.[0].units, 12);
  assert.equal(got.stacks?.[0].troops.armor, 1);
  assert.ok(got.blocks[got.stacks![0].block].owned);
  const kept = migrate(JSON.parse(JSON.stringify({ version: 21, empire: { ...e, colonies: [{ planet: a, state: { ...st, units: 5 } }] }, colony: a })))!;
  assert.equal(kept.empire.colonies[0].state.units, 5);
});

test("a version 22 save loads: you and every rival get every Faction field, and play on", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  // v22 left these out until they were first used
  const old = JSON.parse(JSON.stringify({ version: 22, empire: e, colony: a }));
  for (const k of ["warships", "avoid", "navy", "landers", "embargo", "miners"]) delete old.empire[k];
  for (const r of old.empire.rivals) for (const k of ["hulls", "nextId", "warships", "avoid", "navy", "landers", "credits", "routes", "partners", "embargo", "miners", "war"]) delete r[k];
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  for (const f of [s.empire, ...s.empire.rivals]) for (const k of FACTION_KEYS) assert.notEqual(f[k], undefined, k);
  assert.equal(s.empire.rivals[0].war, null);
  assert.deepEqual(s.empire.rivals[0].partners, []);
  assert.equal(s.empire.rivals[0].nextId, 1);
  let x = s.empire;
  for (let m = 0; m < 24; m++) x = tickEmpire(x);
  assert.equal(x.month, s.empire.month + 24);
});

test("regression: a rival's planet viewed from outside shows none of their troops as yours", async () => {
  const { ui } = await import("./state.ts");
  const e = newEmpire(5), r = e.rivals[0], p = r.colonies[0].planet;
  const st = { ...r.colonies[0].state, units: 9, stacks: [{ id: 1, block: 0, units: 12, troops: {} }] };
  ui.empire = { ...e, known: [...e.known, sysOf(p)], rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, colonies: x.colonies.map((c, k) => (k === 0 ? { ...c, state: st } : c)) } : x)) };
  ui.colony = p;
  assert.equal(ui.foreign, r.id);
  assert.equal(ui.state.stacks, undefined, "their stack is not drawn as yours");
  assert.equal(ui.state.units, 0);
});

test("any world can be looked at: one nobody you know holds is its own ring, all fog, and gives nothing away", async () => {
  const { ui, viewable } = await import("./state.ts");
  const e = newEmpire(5), r = e.rivals[0], p = r.colonies[0].planet;
  ui.empire = { ...e, known: e.known.filter((k) => k !== sysOf(p)) };
  ui.colony = p;
  assert.equal(ui.foreign, "wild", "a rival in a system you haven't found is not shown");
  assert.ok(ui.state.blocks.length >= 8, "its own ring");
  assert.ok(ui.state.blocks.every((b) => b.vision === 0 && !b.owned && !b.holder), "all fog");
  assert.equal(ui.state, ui.state, "the view is kept, not rebuilt every frame");
  const kinds = e.galaxy.systems.flatMap((x) => x.planets);
  assert.ok(kinds.filter((q) => q.kind === "rocky" || q.kind === "moon").every(viewable));
  assert.ok(!kinds.some((q) => (q.kind === "gas" || q.kind === "belt") && viewable(q)), "gas giants and belts have no ground to show");
});

test("a version 22 save loads with district levels: a two-slot district becomes level 3, the rest at least level 1", () => {
  let e = newEmpire(5);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const city = e.colonies[0].state.blocks.findIndex((b) => b.district === "city");
  const n = e.colonies[0].state.blocks.length;
  const ind = (city + 1) % n, farm = (city + 2) % n;
  const blocks = e.colonies[0].state.blocks.map((b, i) => (i === city ? { ...b, level: 2, slots: 2, focus: "forge" }
    : i === ind ? { ...b, district: "industry", level: 0, slots: 2, building2: "recycler" } : i === farm ? { ...b, district: "farm", level: 0 } : b));
  const queue = [{ action: { kind: "expand", block: farm }, left: 3 }];
  const colonies = [{ ...e.colonies[0], state: { ...e.colonies[0].state, blocks, queue } }];
  const s = migrate(JSON.parse(JSON.stringify({ version: 22, empire: { ...e, colonies }, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  const got = s.empire.colonies[0].state;
  assert.deepEqual([got.blocks[city].level, got.blocks[city].focus], [3, "foundry"], "the old Forge City is a Foundry City (v41)");
  assert.deepEqual([got.blocks[ind].level, got.blocks[ind].building2], [3, "recycler"]);
  assert.equal(got.blocks[farm].level, 1);
  assert.ok(got.blocks.every((b) => !("slots" in b)));
  assert.deepEqual(got.queue[0].action, { kind: "upgrade", block: farm });
});

test("a version 24 save loads with pop happiness: every landed colony starts calm, and plays on", () => {
  let e = newEmpire(7);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 24, empire: e, colony: a }));
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  for (const c of [...s.empire.colonies, ...s.empire.rivals.flatMap((r) => r.colonies)]) if (c.state.phase === "colony") assert.deepEqual([c.state.unrest, c.state.scars], [0, 0]);
  let x = s.empire;
  for (let m = 0; m < 12; m++) x = tickEmpire(x);
  assert.equal(x.month, s.empire.month + 12);
});

test("a version 25 save loads with conquered cities that start fading now", () => {
  let e = newEmpire(7);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const c = e.colonies.find((x) => x.planet === a)!;
  const city = c.state.blocks.findIndex((b) => b.district === "city");
  const blocks = c.state.blocks.map((b, i) => (i === city ? { ...b, taken: true } : b));
  e = { ...e, colonies: e.colonies.map((x) => (x.planet === a ? { ...x, state: { ...x.state, tick: 40, blocks } } : x)) };
  const s = migrate(JSON.parse(JSON.stringify({ version: 25, empire: e, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  const got = s.empire.colonies.find((x) => x.planet === a)!.state;
  assert.equal(got.blocks[city].takenAt, 40);
  assert.equal(got.blocks.filter((b) => b.takenAt !== undefined).length, 1, "only taken blocks get a date");
});

test("a version 26 save loads with depot shares: importers drain, exporters feed, old targets go", () => {
  let e = newEmpire(7);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  e = { ...e, colonies: e.colonies.map((x) => (x.planet === a ? { ...x, state: { ...x.state, targets: { food: 250 }, plan: { minerals: "import", food: "export" } } as any } : x)) };
  const s = migrate(JSON.parse(JSON.stringify({ version: 26, empire: e, colony: a })))!;
  assert.equal(s.version, SAVE_VERSION);
  const got = s.empire.colonies.find((x) => x.planet === a)!.state as any;
  assert.deepEqual(got.plan, { minerals: "drain" });
  assert.equal(got.targets, undefined);
});


test("a version 27 save loads: mining ships keep their belt as their job (rivals' on auto), and there is no debris yet", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const belt = a + 50; // any id: the step only reshapes the ships
  const old = JSON.parse(JSON.stringify({ version: 27, empire: e, colony: a }));
  Object.assign(old.empire, { warships: [], probes: [] });
  old.empire.miners = [{ id: 1, at: a }, { id: 2, at: a, belt, arrive: old.empire.month + 2 }, { id: 3, at: a, belt, arrive: 0 }];
  old.empire.rivals[0].miners = [{ id: 9, at: belt, belt, arrive: 0 }];
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const [idle, flying] = s.empire.miners, ship = (id: number) => s.empire.warships.find((w) => w.id === id)!;
  assert.deepEqual(idle, { id: 1, hold: {} });
  assert.deepEqual(flying.job, { kind: "belt", at: belt });
  assert.deepEqual([ship(1).planet, ship(2).dest, ship(3).planet], [a, belt, belt]);
  assert.equal(s.empire.rivals[0].miners[0].auto, true);
  assert.deepEqual(s.empire.debris, []);
});

test("a version 28 save loads: a queued ring extension grows where it always did, and ring ground is flat", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 28, empire: e, colony: a }));
  const st = old.empire.colonies.find((x: any) => x.planet === a).state, n = st.blocks.length;
  const planet = { ...st, blocks: st.blocks.map((b: any, i: number) => ({ ...b, height: i % 3 })) };
  old.empire.colonies = old.empire.colonies.map((x: any) => (x.planet === a ? { ...x, state: { ...planet, planetClass: "ring_habitat",
    queue: [{ action: { kind: "extend" }, left: 3, total: 6, paid: {} }] } } : x));
  old.empire.colonies.push({ planet: a + 1, state: planet });
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const ring = s.empire.colonies.find((x) => x.planet === a)!.state;
  assert.deepEqual(ring.queue[0].action, { kind: "extend", block: n / 2 - 1 });
  assert.ok(ring.blocks.every((b) => b.height === 1));
  assert.ok(s.empire.colonies.find((x) => x.planet === a + 1)!.state.blocks.some((b) => b.height !== 1), "planets keep their hills");
});

test("a version 29 save loads: bomb wear turns into block damage on the 0..100 scale", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 29, empire: e, colony: a }));
  old.empire.colonies = old.empire.colonies.map((x: any) => (x.planet === a ? { ...x, state: { ...x.state, bombed: { 2: 30 } } } : x));
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const st = s.empire.colonies.find((x) => x.planet === a)!.state;
  assert.equal(st.blocks[2].damage, 50);
  assert.equal((st as any).bombed, undefined);
  assert.equal(st.blocks[3].damage, undefined);
});

test("a version 30 save loads: invasion campaigns came and went, none on any side", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 30, empire: e, colony: a }));
  delete old.empire.campaigns;
  for (const r of old.empire.rivals) delete r.campaigns;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.equal((s.empire as any).campaigns, undefined);
  assert.ok(s.empire.rivals.every((r: any) => r.campaigns === undefined));
});

test("a version 31 save loads: every body learns its sunlight, colonies get their air and warmth, the sea stays put", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 31, empire: e, colony: a }));
  old.empire.galaxy.systems = old.empire.galaxy.systems.map((x: any) => ({ ...x, planets: x.planets.map(({ sun: _s, ...p }: any) => p) }));
  old.empire.colonies = old.empire.colonies.map((x: any) => { const { climate: _c, ...st } = x.state; return { ...x, state: st }; });
  const before = old.empire.colonies.find((x: any) => x.planet === a).state.blocks;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.ok(s.empire.galaxy.systems.every((x) => x.planets.every((p) => typeof p.sun === "number")));
  const st = s.empire.colonies.find((x) => x.planet === a)!.state;
  assert.equal(st.climate!.sea, 1);
  assert.deepEqual(st.blocks.map((b) => b.terrain), before.map((b: any) => b.terrain), "no ground floods or dries");
});

test("a version 35 save loads: armies in orbit, troop flights and troop ship jobs become transports; bridgeheads go", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 35, empire: e, colony: a }));
  const rp = old.empire.rivals[0].colonies[0].planet;
  old.empire.landers = [{ planet: a, units: 14, troops: { tanks: 2 }, drop: 3 }];
  old.empire.fleet = [...old.empire.fleet, { kind: "troops", from: a, to: rp, units: 5, troops: {}, depart: 0, arrive: 4, path: [] }];
  old.empire.yards = [{ id: 99, kind: "troops", planet: a, left: 5, units: 6, pops: 1, target: rp }];
  old.empire.bridgeheads = [{ id: 7, planet: rp, slot: 0, hp: 80, left: 0 }];
  old.empire.rivals[0].landers = [{ planet: rp, units: 8, troops: {} }];
  old.empire.rivals[0].bridgeheads = [];
  const units0 = old.empire.colonies.find((x: any) => x.planet === a).state.units ?? 0;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const em: any = s.empire;
  assert.equal(em.landers, undefined);
  assert.equal(em.bridgeheads, undefined);
  assert.ok(em.rivals.every((r: any) => r.landers === undefined && r.bridgeheads === undefined));
  const tr = em.warships.filter((w: any) => w.cls === "transport");
  const held = (ws: any[]) => ws.reduce((t: number, w: any) => t + (w.load?.units ?? 0), 0);
  assert.equal(held(tr.filter((w: any) => w.planet === a)), 19, "the 14 waiting and the 5 in flight, over where they were");
  assert.ok(tr.every((w: any) => w.load.units + Object.values(w.load.troops).reduce((t: number, v: any) => t + v, 0) <= 10), "ten seats a ship");
  assert.ok(tr.some((w: any) => w.load.troops.tanks === 2 && w.drop === 3), "specialists and the drop order kept");
  assert.equal(held(em.rivals[0].warships.filter((w: any) => w.cls === "transport")), 8);
  assert.ok(!em.fleet.some((x: any) => x.kind === "troops"));
  assert.deepEqual(em.yards.map((y: any) => [y.kind, y.cls, y.left]), [["warship", "transport", 2]]);
  assert.equal(em.colonies.find((x: any) => x.planet === a).state.units, units0 + 6, "the crew went home");
  assert.ok(new Set(em.warships.map((w: any) => w.id)).size === em.warships.length, "fresh ids");
});

test("a version 33 save loads: a colony ship in orbit flies now, its satellites kept as battery; the old count goes", () => {
  let e = newEmpire(6);
  const [a, b] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  e = fly(sendShip(withShip(e), b));
  const old = JSON.parse(JSON.stringify({ version: 33, empire: e, colony: a }));
  old.empire.colonies = old.empire.colonies.map((x: any) => { const { ship: _s, ...st } = x.state; return { ...x, state: { ...st, scansLeft: x.state.phase === "orbit" ? 2 : 0 } }; });
  delete old.empire.probes; delete old.empire.charts;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const flying = s.empire.colonies.find((x) => x.planet === b)!.state, landed = s.empire.colonies.find((x) => x.planet === a)!.state;
  assert.deepEqual([flying.ship!.at, flying.ship!.to, flying.ship!.battery], [0, null, FLIGHT.battery]);
  assert.equal(landed.ship, undefined);
  assert.ok(s.empire.colonies.every((x) => !("scansLeft" in x.state)));
  assert.deepEqual([s.empire.probes, s.empire.charts], [[], {}]);
});

test("a version 34 save from before survey drones loads: every side gets no drones and no charts", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  const old = JSON.parse(JSON.stringify({ version: 34, empire: e, colony: a }));
  delete old.empire.probes; delete old.empire.charts;
  for (const r of old.empire.rivals) { delete r.probes; delete r.charts; }
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual([s.empire.probes, s.empire.charts], [[], {}]);
  assert.ok(s.empire.rivals.every((r) => Array.isArray(r.probes) && typeof r.charts === "object"));
  assert.ok(s.empire.colonies[0].state.ship, "the colony ship in orbit is kept");
});

test("a version 36 save loads: running Invade orders are dropped, the troops stay put", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 36, empire: e, colony: a }));
  old.empire.campaigns = [{ target: 905, since: 0, drop: true, march: true }];
  for (const r of old.empire.rivals) r.campaigns = [];
  const units = old.empire.colonies[0].state.units;
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.equal((s.empire as any).campaigns, undefined);
  assert.ok(s.empire.rivals.every((r: any) => r.campaigns === undefined));
  assert.equal(s.empire.colonies[0].state.units, units);
});

test("a version 37 save loads: warships in flight are back over the planet they left, spooling up for the same jump", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 37, empire: e, colony: a }));
  old.empire.warships = [{ id: 5, at: sysOf(a), hp: 30, to: 3, depart: 0, arrive: 9, path: [sysOf(a), 3], from: a, dest: 301 }, { id: 6, at: sysOf(a), hp: 30, planet: a, layer: 0 }];
  old.empire.rivals[0].warships = [{ id: 7, at: 2, hp: 30, to: 3, depart: 0, arrive: 4, path: [2, 3] }];
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const em: any = s.empire;
  assert.deepEqual(em.warships[0], { id: 5, at: sysOf(a), hp: 30, to: 3, depart: 0, arrive: 9, path: [sysOf(a), 3], dest: 301, planet: a, layer: 1 });
  assert.deepEqual(em.warships[1], { id: 6, at: sysOf(a), hp: 30, planet: a, layer: 0 }, "parked ships untouched");
  assert.equal(em.rivals[0].warships[0].planet, 200, "no planet it left: the system's first");
});

test("a version 38 save loads: every lane a side already uses gets a jump gate, the rest stay shut", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 38, empire: e, colony: a }));
  delete old.empire.galaxy.gates;
  const home = sysOf(a), [n] = e.galaxy.lanes.filter(([x, y]) => x === home || y === home).map(([x, y]) => (x === home ? y : x));
  old.empire.warships = [{ id: 5, at: n, hp: 30, planet: n * 100, layer: 1 }];
  old.empire.rivals = old.empire.rivals.map((r: any) => ({ ...r, colonies: [], warships: [], fleet: [], probes: [] }));
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  const gates = s.empire.galaxy.gates;
  assert.deepEqual(gates.map((g) => [g.sys, g.toward]).sort(), [[home, n], [n, home]].sort(), "only the lane the warship came out by, both ways");
  assert.ok(gates.every((g) => g.by === "player"));
});

test("a version 39 save loads: armies in training are infantry, yours and the rivals'", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 39, empire: e, colony: a }));
  old.empire.colonies[0].state.training = [{ block: 2, left: 3 }];
  const rc = old.empire.rivals.flatMap((r: any) => r.colonies)[0];
  rc.state.training = [{ block: 1, left: 1 }];
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.colonies[0].state.training, [{ block: 2, left: 3, unit: "infantry" }]);
  assert.deepEqual(s.empire.rivals.flatMap((r) => r.colonies)[0].state.training, [{ block: 1, left: 1, unit: "infantry" }]);
});

test("a version 40 save loads: city foci are specializations now, and what stands stays standing", () => {
  let e = newEmpire(6);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old = JSON.parse(JSON.stringify({ version: 40, empire: e, colony: a }));
  const st = old.empire.colonies[0].state, at = ["market", "academy", "citadel", undefined];
  at.forEach((focus, i) => { st.blocks[i] = { ...st.blocks[i], owned: true, district: "city", level: 3, building: "lab", building2: null, focus }; });
  st.queue = [{ action: { kind: "focus", id: "forge", block: 3 }, left: 1 }];
  const rc = old.empire.rivals.flatMap((r: any) => r.colonies)[0];
  rc.state.blocks[0].focus = "forge";
  const s = migrate(old)!, got = s.empire.colonies[0].state;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(got.blocks.slice(0, 4).map((b) => b.focus), ["market", "science", "citadel", undefined]);
  assert.ok(got.blocks.slice(0, 4).every((b) => b.building === "lab"));
  assert.deepEqual(got.queue[0].action, { kind: "focus", id: "foundry", block: 3 });
  assert.equal(s.empire.rivals.flatMap((r) => r.colonies)[0].state.blocks[0].focus, "foundry");
});

test("a version 41 save loads: colony ships waiting, in flight and in orbit become real ships, and the one in flight arrives when it would have", () => {
  let e = openEmpire(6);
  const [a, b, c] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  e = fly(sendShip(withShip(e), b));
  const old: any = JSON.parse(JSON.stringify({ version: 41, empire: e, colony: a }));
  const flying = { kind: "colony", from: a, to: c, depart: e.month, arrive: e.month + 3, path: [0] };
  Object.assign(old.empire, { ships: 5, warships: [], navy: [], fleet: [flying] }); // two spare, one in flight, one in orbit, one landed
  delete old.empire.colonies[1].ship;
  for (const r of old.empire.rivals) r.ships = 1;
  const s = migrate(old)!, em = s.empire;
  assert.equal(s.version, SAVE_VERSION);
  assert.ok(!("ships" in em) && em.rivals.every((r) => !("ships" in r)));
  assert.deepEqual([em.warships.filter((w) => !isWorker(w)).length, spareShips(em).length, scoutAt(em, b)?.planet, em.fleet.length], [4, 2, b, 0]);
  assert.ok(em.warships.every((w) => isWorker(w) || em.navy.some((f) => f.id === w.fleet)), "each in a fleet, to be given orders");
  assert.equal(em.rivals.flatMap((r) => r.warships).length, 0, "rivals had none to spare");
  let next = em;
  for (let k = 0; k < 3; k++) next = tickEmpire(next);
  assert.equal(next.colonies.find((x) => x.planet === c)?.state.phase, "orbit", "there on time");
});

test("a version 42 save loads: no jump fuel yet anywhere, and what was on its way arrives when it would have", () => {
  let e = openEmpire(6);
  const [a, , c] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old: any = JSON.parse(JSON.stringify({ version: 42, empire: e, colony: a })), m = e.month;
  // spooling up in high orbit for another system, as every trip was
  const to = e.galaxy.lanes.find(([x, y]) => x === 0 || y === 0)!.find((s) => s !== 0)!;
  old.empire.warships = [{ id: 900, at: 0, hp: 60, planet: a, layer: 1, to, dest: to * 100, destLayer: 1, depart: m - 4, arrive: m + 2, path: [0, to] }];
  old.empire.hulls = [{ id: 901, home: a, busyUntil: m + 3, trip: { from: a, to: a, depart: m - 2, arrive: m - 1, base: c } }];
  delete old.empire.jumpFreight;
  for (const x of [old.empire, ...old.empire.rivals]) for (const col of x.colonies) { delete col.state.stock.fuel; delete col.state.orbitStock.fuel; }
  const s = migrate(old)!, em = s.empire;
  assert.equal(s.version, SAVE_VERSION);
  assert.ok([em, ...em.rivals].every((f) => f.jumpFreight === true && f.colonies.every((x) => x.state.stock.fuel === 0 && x.state.orbitStock.fuel === 0)));
  assert.ok(!("base" in em.hulls[0].trip!));
  let next = em;
  for (let k = 0; k < 3; k++) next = tickEmpire(next);
  assert.deepEqual([next.warships[0].at, next.warships[0].to], [to, undefined], "there on time");
});

test("a version 43 save loads: mining ships and drones become real ships, and those under way arrive when they would have", () => {
  let e = openEmpire(6);
  const [a, b] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  const old: any = JSON.parse(JSON.stringify({ version: 43, empire: e, colony: a })), m = e.month, belt = b; // any body will do
  const to = e.galaxy.lanes.find(([x, y]) => x === 0 || y === 0)!.find((s) => s !== 0)!, far = to * 100, drone = e.probes[0];
  old.empire.miners = [{ id: 900, at: a, hold: { minerals: 12 }, home: a }, { id: 901, at: a, to: belt, depart: m - 1, arrive: m + 2, path: [0], job: { kind: "belt", at: belt }, hold: {} },
    { id: 902, at: belt, to: a, depart: m - 3, arrive: m, path: [0], hold: {} }];
  old.empire.probes = [{ ...drone, id: 901 }, { ...drone, id: 904, trip: { to: far, depart: m, arrive: m + 3, path: [0, to] } }];
  Object.assign(old.empire, { warships: [], nextId: 950 });
  old.empire.rivals[0].miners = [{ id: 7, at: old.empire.rivals[0].colonies[0].planet, auto: true, hold: {} }];
  const s = migrate(old)!, em = s.empire, ship = (id: number) => em.warships.find((w) => w.id === id)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(em.miners.map((x) => x.id), [900, 901, 902]);
  assert.deepEqual(em.probes.map((x) => x.id), [950, 904], "a drone whose id was taken has a new one");
  assert.deepEqual([ship(900).planet, ship(902).planet, ship(950).slot], [a, a, drone.ship.at]);
  assert.deepEqual([ship(901).dest, ship(901).flying, ship(904).dest, ship(904).planet], [belt, true, far, drone.planet]);
  assert.ok(em.warships.length === 5 && [...em.miners, ...em.probes].every((x) => !("at" in x) && !("trip" in x)));
  assert.deepEqual(em.rivals[0].warships.filter((w) => w.cls === "miner").map((w) => w.id), [7]);
  let next = em;
  for (let k = 0; k < 2; k++) next = tickEmpire(next);
  assert.equal(next.warships.find((w) => w.id === 901)!.planet, belt, "there on time");
  next = tickEmpire(next);
  assert.equal(next.probes[1].planet, far);
  assert.ok(next.known.includes(to), "and the drone surveys the system it was sent to");
});
