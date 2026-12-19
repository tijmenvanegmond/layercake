import { test } from "node:test";
import assert from "node:assert/strict";
import { ORBITALS, DIPLOMACY, GROUND, TECHS, WAR, WARSHIP } from "./data.ts";
import { apply, check, economy, setLift } from "./engine.ts";
import { buildWarship, shipyardsAt, warshipMonths, checkBuildWarship, checkMove, checkPeace, checkStation, checkTribute, colonyOn, payTribute, declareWar, moveFleet, offerPeace, station, tickEmpire, withColony } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, pathBetween, pid, sysOf } from "./galaxy.ts";
import { battle, besieging, fleetTime, heldAgainst, newWarship, warMonth } from "./war.ts";
import type { Warship } from "./war.ts";
import { build, richColony, withShipyard } from "./testkit.ts";

const ships = (n: number, at: number, from = 1): Warship[] => Array.from({ length: n }, (_, i) => newWarship(from + i, at));
const withRival = (e: Empire, patch: Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, ...patch } : r)) });
const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };
/** A system no colony of yours is in or next to. */
const farFrom = (e: Empire, s: number) => e.galaxy.systems.map((_, i) => i).find((i) => i !== s && !laneNeighbours(e.galaxy, s).includes(i)
  && !e.rivals.some((r) => r.colonies.some((c) => sysOf(c.planet) === i || laneNeighbours(e.galaxy, i).includes(sysOf(c.planet)))))!;

test("a shipyard builds warships from orbital goods", () => {
  let { e, a } = richColony();
  assert.equal(checkBuildWarship(e, a), null);
  const before = colonyOn(e, a)!.state.orbitStock.alloys;
  e = buildWarship(e, a);
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, before - WARSHIP.cost.alloys!);
  assert.equal(shipyardsAt(e, a).free, 0, "the slipway is busy (more would queue)");
  e = build(e);
  assert.equal(e.warships.length, 1);
  assert.equal(e.warships[0].at, sysOf(a));
  assert.equal(e.warships[0].hp, WARSHIP.hp);
});

test("battles over a planet: focused fire, the bigger fleet wins, defenders hit harder", () => {
  const hit = WARSHIP.attack * WAR.pace;
  let r = battle(ships(3, 5), ships(2, 5, 10), new Set(), new Set());
  assert.equal(r.b.length, 2, "a month of battle deals a share of the guns: fights last months (Tijmen 2026-12-19)");
  assert.equal(r.b.reduce((t, w) => t + w.hp, 0), 2 * WARSHIP.hp - 3 * hit, "focused on one ship");
  assert.equal(r.a.reduce((t, w) => t + w.hp, 0), 3 * WARSHIP.hp - 2 * hit);
  assert.deepEqual(r.fights.map(({ system, planet, lostA, lostB }) => ({ system, planet, lostA, lostB })), [{ system: 5, planet: pid(5, 0), lostA: 0, lostB: 0 }]);
  // the record for the show: every unit's hull before and the damage it took, matching the outcome
  assert.equal(r.fights[0].a.reduce((t, f) => t + f.dmg, 0), 2 * hit);
  let n = 1;
  while (r.b.length && n < 20) { r = battle(r.a, r.b, new Set(), new Set()); n++; }
  assert.equal(r.b.length, 0, "the bigger fleet wins");
  assert.ok(n >= 4 && r.a.length >= 2, `over months (${n}), losing little`);
  // two against two: the side defending a planet it has a colony on wins
  r = battle(ships(2, 5), ships(2, 5, 10), new Set([pid(5, 0)]), new Set());
  for (let k = 0; k < 20 && r.a.length && r.b.length; k++) r = battle(r.a, r.b, new Set([pid(5, 0)]), new Set());
  assert.equal(r.b.length, 0);
  assert.ok(r.a.length >= 1);
  // fleets in different systems, or over different planets of one system, don't fight
  r = battle(ships(2, 5), [...ships(2, 6, 10), newWarship(21, 5, pid(5, 1))], new Set(), new Set());
  assert.equal(r.fights.length, 0);
  // a ship spooling up for a jump is still there, and fights
  r = battle(ships(1, 5), [{ ...newWarship(20, 5, pid(5, 0)), to: 7, depart: 0, arrive: 3 }], new Set(), new Set());
  assert.equal(r.fights.length, 1);
});

test("high orbit screens low orbit", () => {
  const low = newWarship(1, 5, pid(5, 0), 0), high = newWarship(2, 5, pid(5, 0), 1);
  const r = battle([{ ...low, hp: 5 }, high], ships(1, 5, 10), new Set(), new Set());
  assert.deepEqual(r.a.map((w) => [w.id, w.hp]), [[1, 5], [2, WARSHIP.hp - WARSHIP.attack * WAR.pace]], "the high ship takes the fire, the weak low one is safe");
  // fleets in high orbit hold the system against flights; fleets lower down don't
  assert.deepEqual([...heldAgainst(ships(1, 5), ships(1, 6, 10))], [6]);
  assert.deepEqual([...heldAgainst([], [newWarship(3, 6, pid(6, 0), 0)])], []);
});

test("the blockade goes as deep as the enemy fleet sits: high cuts freight, low also stops the yards and launches and raids", () => {
  let { e, a } = richColony();
  const home = sysOf(a);
  e = withColony(e, a, setLift({ ...colonyOn(e, a)!.state, orbitStock: { minerals: 50, food: 0, alloys: 100, research: 0 } }, { resource: "minerals", amount: 10, up: true }));
  const at = (layer: 0 | 1) => {
    // the war's month alone: on its own turn a rival goes straight down from an undefended high orbit to lay a siege
    const x = warMonth(withRival(e, { war: { since: 0 }, relation: -80, warships: [newWarship(500, home, a, layer)] }), []);
    return { x, s: colonyOn(x, a)!.state };
  };
  const hi = at(1), lo = at(0);
  assert.equal(hi.s.blockaded, true);
  assert.equal(hi.s.siege, 1);
  assert.ok(economy(hi.s).launch.usedUp > 0, "launches still run under a high blockade");
  assert.equal(checkBuildWarship(hi.x, a), null, "and the shipyard works");
  assert.deepEqual(hi.x.avoid, [home], "high orbit interdicts the system");
  assert.match(checkBuildWarship(lo.x, a)!, /shipyards/);
  assert.deepEqual(lo.x.avoid, [], "a fleet lower down doesn't");
  assert.equal(economy(lo.s).launch.usedUp, 0, "launches stop");
  assert.ok(lo.s.orbitStock.minerals < hi.s.orbitStock.minerals, "raided");
});

test("defence platforms fight for their planet and keep it from being blockaded until they fall", () => {
  let { e, a } = richColony();
  const s = colonyOn(e, a)!.state, k = s.blocks.findIndex((b) => b.owned);
  assert.match(check(s, { kind: "orbital", id: "defence", block: k, layer: 1 })!, /Needs Orbital Defence/);
  const armed = { ...s, techs: [...s.techs, "war_orbital_defence"], orbitStock: { ...s.orbitStock, alloys: 1000, minerals: 1000 } };
  e = withColony(e, a, apply(armed, { kind: "orbital", id: "defence", block: k, layer: 1 }));
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: [newWarship(500, sysOf(a), a, 0)] });
  e = tickEmpire(e);
  assert.ok(!colonyOn(e, a)!.state.blockaded, "the platform contests the orbit");
  assert.equal(e.rivals[0].warships[0].hp, WARSHIP.hp - ORBITALS[ORBITALS.findIndex((o) => o.id === "defence")].guns!.attack * (1 + WAR.defence) * WAR.pace - WARSHIP.attrition, "hit by the platform (it defends its home), and out of supply");
  assert.equal(colonyOn(e, a)!.state.orbitDamage![`${k}-1`], WARSHIP.attack * WAR.pace);
  const raider = e.rivals[0].warships[0];
  assert.ok(raider.to !== undefined && raider.to !== sysOf(a), "outgunned by the platform, the lone raider spools up to pull back and repair");
  assert.equal(e.rivals[0].navy[0].repairing, true);
  e = months(e, raider.arrive! - e.month + 1);
  assert.ok(!e.rivals[0].warships.some((w) => w.at === sysOf(a)), "gone: jumped away, or shot down while it spooled");
  e = months(e, 5);
  assert.equal(colonyOn(e, a)!.state.orbitDamage![`${k}-1`] ?? 0, 0, "and the platform repairs");
  // five ships take it down, then hold the orbit
  e = withRival(e, { warships: [0, 1, 2, 3, 4].map((i) => newWarship(600 + i, sysOf(a), a, 0)) });
  e = months(e, 6);
  assert.equal(colonyOn(e, a)!.state.orbit[k][1], null, "the platform fell");
  assert.ok(e.news.some((n) => /defence platform/.test(n.text)));
  assert.equal(colonyOn(e, a)!.state.blockaded, true);
});

test("ships change layer at once, and jump to another planet of the system after spooling up", () => {
  let { e, a } = richColony();
  const home = sysOf(a), other = pid(home, a % 100 === 0 ? 1 : 0);
  e = { ...e, warships: [newWarship(1, home, a, 1), newWarship(2, home, a, 1)] };
  assert.equal(checkStation(e, a, 1, a, 1), "Already there");
  assert.match(checkStation(e, a, 0, a, 1)!, /No warships/);
  assert.match(checkStation(e, a, 1, pid((home + 1) % 12, 0), 1)!, /same system/);
  const down = station(e, a, 1, a, 0);
  assert.ok(down.warships.every((w) => w.planet === a && w.layer === 0), "down to low orbit at once");
  e = station(e, a, 1, other, 1);
  assert.ok(e.warships.every((w) => w.planet === a && w.layer === 1 && w.dest === other && w.arrive! > e.month), "spooling up in high orbit where they are");
  e = months(e, e.warships[0].arrive! - e.month);
  assert.ok(e.warships.every((w) => w.planet === other && w.layer === 1 && w.to === undefined));
});

test("fleets fly along lanes and park at their target", () => {
  let { e, a } = richColony();
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = { ...e, warships: ships(2, home), known: [...e.known, next] };
  assert.equal(checkMove(e, home, home), "Already there");
  e = moveFleet(e, home, next);
  assert.ok(e.warships.every((w) => w.to === next));
  assert.ok(Math.abs(e.warships[0].arrive! - e.month - fleetTime(e.galaxy, home, next)) <= 1, "about the estimate (the real trip knows its planets)");
  e = months(e, e.warships[0].arrive! - e.month);
  assert.ok(e.warships.every((w) => w.at === next && w.to === undefined));
});

test("an enemy fleet alone in your system blockades and raids your colony", () => {
  let { e, a } = richColony();
  const home = sysOf(a);
  e = withColony(e, a, setLift(colonyOn(e, a)!.state, { resource: "minerals", amount: 10, up: true }));
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: [newWarship(500, home, a, 0)] });
  const minerals = colonyOn(e, a)!.state.orbitStock.minerals;
  e = tickEmpire(e);
  const s = colonyOn(e, a)!.state;
  assert.equal(s.blockaded, true);
  assert.ok(s.orbitStock.minerals <= minerals * (1 - WAR.raid) + 1, "raided");
  assert.equal(economy(s).launch.usedUp, 0, "launches stop");
  assert.ok(e.news.some((n) => /blockaded/.test(n.text)));
  // no attrition (they live off the raid): only the city's own flak cannon hits them (Tijmen 2026-12-18)
  const cityLevel = Math.max(...colonyOn(e, a)!.state.blocks.filter((b) => b.district === "city").map((b) => b.level));
  assert.equal(e.rivals[0].warships[0].hp, WARSHIP.hp - GROUND.cityGun.attack * cityLevel, "the raiders live off the raid");
  // a fleet of yours there lifts it: battle first, and the blockade ends once they're gone
  e = { ...e, warships: ships(3, home) };
  e = months(e, 2);
  assert.equal(e.rivals[0].warships.length, 0);
  assert.equal(colonyOn(e, a)!.state.blockaded, false);
});

test("freighters flying through an enemy-held system are destroyed", () => {
  let { e, a } = richColony();
  const home = sysOf(a), path = pathBetween(e.galaxy, home, (home + 2) % 12);
  assert.equal(path.length, 3);
  const hull = e.hulls[0];
  e = { ...e, hulls: [{ ...hull, busyUntil: 99 }],
    fleet: [{ kind: "freight", from: a, to: pid(path[2], 0), depart: 0, arrive: 10, cargo: { resource: "alloys", amount: 25 }, hull: hull.id, path }] };
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: ships(1, path[1], 500) });
  e = months(e, 6);
  assert.equal(e.fleet.length, 0);
  assert.equal(e.hulls.length, 0, "the hull is lost with its cargo");
  assert.ok(e.news.some((n) => /destroyed/.test(n.text)));
  // new civilian paths go around it
  assert.ok(!pathBetween(e.galaxy, home, path[2], e.avoid).includes(path[1]));
});

test("supply: warships pay upkeep and repair at home, and wither far away", () => {
  let { e, a } = richColony();
  const home = sysOf(a), far = farFrom(e, home);
  // two fleets that fight to the last (no pulling back home)
  e = { ...e, warships: [{ ...newWarship(1, home), hp: 10, fleet: 1 }, { ...newWarship(2, far), fleet: 2 }],
    navy: [1, 2].map((id) => ({ id, name: `${id}`, order: { kind: "hold" as const }, stance: "aggressive" as const })) };
  const alloys = colonyOn(e, a)!.state.orbitStock.alloys;
  e = tickEmpire(e);
  const [h, f] = e.warships;
  assert.equal(h.hp, 10 + WARSHIP.repair);
  assert.equal(f.hp, WARSHIP.hp - WARSHIP.attrition);
  assert.ok(colonyOn(e, a)!.state.orbitStock.alloys < alloys, "upkeep paid from the depot");
  e = months(e, Math.ceil(WARSHIP.hp / WARSHIP.attrition));
  assert.equal(e.warships.length, 1, "the stranded ship is lost");
});

test("war and peace: declaring, and peace only after a while", () => {
  let { e } = richColony();
  e = withRival(e, { relation: 20, pact: true });
  e = declareWar(e, e.rivals[0].id);
  const r = e.rivals[0];
  assert.deepEqual(r.war, { since: e.month });
  assert.equal(r.pact, false);
  assert.ok(r.relation <= DIPLOMACY.hostile);
  assert.match(checkPeace(e, r.id)!, /won't talk/);
  e = { ...e, month: e.month + WAR.minMonths, rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, warships: ships(2, 9, 500) } : x)) };
  assert.match(checkPeace(e, r.id)!, /winning/);
  e = { ...e, warships: ships(3, 0) };
  assert.equal(checkPeace(e, r.id), null);
  e = offerPeace(e, r.id);
  assert.equal(e.rivals[0].war, null);
  assert.ok(e.rivals[0].relation >= WAR.peaceRelation);
});

test("a hostile rival arms itself by the same shipyard rules", () => {
  let { e } = richColony();
  const lots = { minerals: 2000, food: 500, alloys: 2000, research: 0 };
  e = withRival(e, { relation: WAR.aiArmBelow - 5 });
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots }) })) } : r)) };
  e = months(e, 2);
  assert.ok(e.rivals[0].yards.some((y) => y.kind === "warship") || e.rivals[0].warships.length > 0);
});

test("a hostile, armed rival masses its fleet and demands tribute for a year, then declares war and strikes", () => {
  let { e, a } = richColony();
  const theirs = sysOf(e.rivals[0].colonies[0].planet);
  e = { ...withRival(e, { relation: DIPLOMACY.hostile - 10, warships: ships(WAR.aiReady, theirs, 500) }), month: WAR.opening };
  e = tickEmpire(e);
  const t = e.rivals[0].threat!;
  assert.ok(t, "a build-up first, not war");
  assert.equal(e.rivals[0].war, null);
  assert.equal(t.staging, theirs);
  assert.ok(e.news.some((n) => /massing warships .* demand ¢/.test(n.text)));
  e = months(e, WAR.warning - WAR.lastCall);
  assert.equal(e.rivals[0].war, null);
  assert.ok(e.news.some((n) => /Last call/.test(n.text)));
  e = months(e, WAR.lastCall);
  assert.ok(e.rivals[0].war, "war declared when the warning runs out");
  assert.equal(e.rivals[0].threat, undefined);
  assert.ok(besieging(e.rivals[0], e.month) && !besieging(e.rivals[0], e.month + WAR.siege), "it blockades for a while before troops go in");
  e = tickEmpire(e);
  assert.ok(e.rivals[0].warships.every((w) => w.to === sysOf(a)), "striking your system: spooling up at home first");
  assert.ok(e.rivals[0].warships.every((w) => w.at === theirs && w.slot !== undefined), "still in orbit there while it spools");
  e = months(e, e.rivals[0].warships[0].arrive! - e.month);
  assert.ok(e.rivals[0].warships.every((w) => w.at === sysOf(a)), "then there at once");
  // they come in where the lane does and walk along low orbit to seal the ring (Tijmen 2026-12-18 "move through orbits")
  e = months(e, 2);
  assert.equal(colonyOn(e, a)!.state.blockaded, true);
});

test("no rival war in the opening years or soon after meeting you", () => {
  let { e } = richColony();
  const theirs = sysOf(e.rivals[0].colonies[0].planet);
  e = withRival(e, { relation: -100, warships: ships(WAR.aiReady, theirs, 500) });
  e = months(e, 24);
  assert.equal(e.rivals[0].war, null);
  assert.equal(e.rivals[0].threat, undefined, "not even a threat this early");
  e = { ...e, month: WAR.opening, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, metAt: WAR.opening - 1 } : r)) };
  e = months(e, WAR.afterContact - 2);
  assert.equal(e.rivals[0].threat, undefined, "just met: it waits");
  e = months(e, 3);
  assert.ok(e.rivals[0].threat);
});

test("paying the tribute, or mending relations, stands a massing rival down", () => {
  let { e } = richColony();
  const theirs = sysOf(e.rivals[0].colonies[0].planet);
  e = { ...withRival(e, { relation: DIPLOMACY.hostile - 10, warships: ships(WAR.aiReady, theirs, 500) }), month: WAR.opening };
  e = tickEmpire(e);
  const id = e.rivals[0].id, due = e.rivals[0].threat!.tribute;
  assert.equal(checkTribute({ ...e, credits: due - 1 }, id), `Needs ¢${due}`);
  const paid = payTribute({ ...e, credits: due + 5 }, id);
  assert.equal(paid.credits, 5);
  assert.equal(paid.rivals[0].threat, undefined);
  assert.ok(paid.rivals[0].relation >= DIPLOMACY.hostile);
  assert.equal(months(paid, WAR.warning + 2).rivals[0].war, null, "no war after paying");
  // or relations climb back above hostile on their own: it stands down
  const mended = tickEmpire({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, relation: DIPLOMACY.hostile + 5 } : r)) });
  assert.equal(mended.rivals[0].threat, undefined);
  assert.ok(mended.news.some((n) => /stood their fleet down/.test(n.text)));
});

test("old saves migrate to war (no fleets, nobody at war)", async () => {
  const { migrate, SAVE_VERSION } = await import("../ui/state.ts");
  const { e } = richColony();
  const old = JSON.parse(JSON.stringify({ version: 9, empire: { ...e, warships: undefined, rivals: e.rivals.map((r) => ({ ...r, warships: undefined, war: undefined })) }, colony: null }));
  const s = migrate(old)!;
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.warships, []);
  assert.ok(s.empire.rivals.every((r) => Array.isArray(r.warships) && r.war === null));
});

test("old saves migrate to the orbit layers (three in v11, two since v21), with a shipyard for every colony that could build ships", async () => {
  const { migrate, SAVE_VERSION } = await import("../ui/state.ts");
  const { e, a } = richColony();
  const s = colonyOn(e, a)!.state;
  const k = s.blocks.findIndex((b) => b.owned && b.district !== "city");
  // a v10 colony: an unlimited stack over block k, and a queued orbital without a layer
  const stacks = s.blocks.map((_, i) => (i === k ? ["solar", "elevator", "habitat", "zero_g"] : []));
  const old = JSON.parse(JSON.stringify({ version: 10, colony: a, empire: { ...e, colonies: e.colonies.map((c) => (c.planet === a
    ? { ...c, state: { ...c.state, orbit: stacks, queue: [{ action: { kind: "orbital", id: "depot", block: k }, left: 4, total: 4, paid: { surface: {}, orbit: { minerals: 60 } } }] } } : c)) } }));
  const m = migrate(old)!;
  assert.equal(m.version, SAVE_VERSION);
  const t = m.empire.colonies.find((c) => c.planet === a)!.state;
  assert.deepEqual(t.orbit[k], ["elevator", "solar"]);
  assert.equal(t.orbitStock.alloys, s.orbitStock.alloys + 60 + 50, "the Habitat and Zero-G Foundry that didn't fit are refunded");
  assert.equal(t.queue.length, 0, "the queued depot found no free slot that fits it: refunded");
  assert.equal(t.orbitStock.minerals, s.orbitStock.minerals + 60);
  assert.equal(t.orbit.flat().filter((x) => x === "shipyard").length, 1, "a shipyard in orbit");
  assert.equal(checkBuildWarship(m.empire, a), null, "so it still builds ships");
  assert.ok(m.empire.rivals.every((r) => r.colonies.every((c) => c.state.orbit.every((o) => o.length === 2))));
});

test("military research: Siege Doctrine speeds up warships, Ground Forces adds troop units", () => {
  let { e, a } = richColony();
  const before = warshipMonths(e);
  e = withColony(e, a, { ...colonyOn(e, a)!.state, techs: [...colonyOn(e, a)!.state.techs, "war_siege", "war_ground_forces"] });
  assert.equal(warshipMonths(e), before - 1);
  assert.ok(TECHS.find((t) => t.id === "war_ground_forces")!.mods!.troopUnits! > 0);
});
