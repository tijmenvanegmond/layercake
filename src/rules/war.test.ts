import { test } from "node:test";
import assert from "node:assert/strict";
import { DIPLOMACY, WAR, WARSHIP } from "./data.ts";
import { economy, setLift } from "./engine.ts";
import { buildWarship, checkBuildWarship, checkMove, checkPeace, colonyOn, declareWar, moveFleet, offerPeace, tickEmpire, withColony } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, pathBetween, pid, sysOf } from "./galaxy.ts";
import { battle, fleetTime, heldAgainst, newWarship } from "./war.ts";
import type { Warship } from "./war.ts";
import { build, richColony } from "./testkit.ts";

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
  assert.match(checkBuildWarship(e, a)!, /busy/);
  e = build(e);
  assert.equal(e.warships!.length, 1);
  assert.equal(e.warships![0].at, sysOf(a));
  assert.equal(e.warships![0].hp, WARSHIP.hp);
});

test("battles: focused fire, the bigger fleet wins, defenders hit harder", () => {
  let r = battle(ships(3, 5), ships(2, 5, 10), new Set(), new Set());
  assert.equal(r.b.length, 1, "30 damage kills one 30-hull ship");
  assert.equal(r.a.length, 3);
  assert.equal(r.a.reduce((t, w) => t + w.hp, 0), 3 * WARSHIP.hp - 2 * WARSHIP.attack);
  assert.deepEqual(r.fights, [{ system: 5, lostA: 0, lostB: 1 }]);
  r = battle(r.a, r.b, new Set(), new Set());
  assert.equal(r.b.length, 0);
  // two against two: the side defending its own system kills one, the attacker kills none
  r = battle(ships(2, 5), ships(2, 5, 10), new Set([5]), new Set());
  assert.equal(r.b.length, 1);
  assert.equal(r.a.length, 2);
  // fleets in different systems don't fight, and flying ships don't fight
  r = battle(ships(2, 5), [...ships(2, 6, 10), { ...newWarship(20, 5), to: 7, depart: 0, arrive: 3 }], new Set(), new Set());
  assert.equal(r.fights.length, 0);
  assert.deepEqual([...heldAgainst(ships(1, 5), ships(1, 6, 10))], [6]);
});

test("fleets fly along lanes and park at their target", () => {
  let { e, a } = richColony();
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = { ...e, warships: ships(2, home), known: [...e.known, next] };
  assert.equal(checkMove(e, home, home), "Already there");
  e = moveFleet(e, home, next);
  assert.ok(e.warships!.every((w) => w.to === next));
  e = months(e, fleetTime(e.galaxy, home, next));
  assert.ok(e.warships!.every((w) => w.at === next && w.to === undefined));
});

test("an enemy fleet alone in your system blockades and raids your colony", () => {
  let { e, a } = richColony();
  const home = sysOf(a);
  e = withColony(e, a, setLift(colonyOn(e, a)!.state, { resource: "minerals", amount: 10, up: true }));
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: ships(1, home, 500) });
  const minerals = colonyOn(e, a)!.state.orbitStock.minerals;
  e = tickEmpire(e);
  const s = colonyOn(e, a)!.state;
  assert.equal(s.blockaded, true);
  assert.ok(s.orbitStock.minerals <= minerals * (1 - WAR.raid) + 1, "raided");
  assert.equal(economy(s).launch.usedUp, 0, "launches stop");
  assert.ok(e.news.some((n) => /blockaded/.test(n.text)));
  assert.equal(e.rivals[0].warships![0].hp, WARSHIP.hp, "the raiders live off the raid");
  assert.deepEqual(e.avoid, [home]);
  // a fleet of yours there lifts it: battle first, and the blockade ends once they're gone
  e = { ...e, warships: ships(3, home) };
  e = months(e, 2);
  assert.equal(e.rivals[0].warships!.length, 0);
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
  e = { ...e, warships: [{ ...newWarship(1, home), hp: 10 }, newWarship(2, far)] };
  const energy = colonyOn(e, a)!.state.orbitStock.energy;
  e = tickEmpire(e);
  const [h, f] = e.warships!;
  assert.equal(h.hp, 10 + WARSHIP.repair);
  assert.equal(f.hp, WARSHIP.hp - WARSHIP.attrition);
  assert.ok(colonyOn(e, a)!.state.orbitStock.energy < energy, "upkeep paid from the depot");
  e = months(e, Math.ceil(WARSHIP.hp / WARSHIP.attrition));
  assert.equal(e.warships!.length, 1, "the stranded ship is lost");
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
  const lots = { minerals: 2000, energy: 2000, food: 500, alloys: 2000, research: 0 };
  e = withRival(e, { relation: WAR.aiArmBelow - 5 });
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: lots } })) } : r)) };
  e = months(e, 2);
  assert.ok((e.rivals[0].yards ?? []).some((y) => y.kind === "warship") || (e.rivals[0].warships ?? []).length > 0);
});

test("a hostile, armed rival declares war and sends its fleet at your colonies", () => {
  let { e, a } = richColony();
  const theirs = sysOf(e.rivals[0].colonies[0].planet);
  e = withRival(e, { relation: DIPLOMACY.hostile - 10, warships: ships(WAR.aiReady, theirs, 500) });
  e = tickEmpire(e);
  assert.ok(e.rivals[0].war, "war declared");
  assert.ok(e.news.some((n) => /declared war/.test(n.text)));
  e = tickEmpire(e);
  assert.ok(e.rivals[0].warships!.every((w) => w.to === sysOf(a)), "striking your system");
  e = months(e, fleetTime(e.galaxy, theirs, sysOf(a)));
  assert.equal(colonyOn(e, a)!.state.blockaded, true);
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
