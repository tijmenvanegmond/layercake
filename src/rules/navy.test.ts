import { test } from "node:test";
import assert from "node:assert/strict";
import { FLEET, WARSHIP } from "./data.ts";
import { buildWarship, colonyOn, tickEmpire } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, pathBetween, sysOf } from "./galaxy.ts";
import { checkMerge, checkOrder, checkSendFleet, checkSplit, groupLoose, members, mergeFleets, orderFleet, renameFleet, sendFleet, setStance, splitFleet } from "./navy.ts";
import { newWarship } from "./war.ts";
import type { Warship } from "./war.ts";
import { build, richColony } from "./testkit.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };
const withRival = (e: Empire, patch: Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, ...patch } : r)) });
const allKnown = (e: Empire): Empire => ({ ...e, known: e.galaxy.systems.map((_, i) => i) });
/** A fresh fleet of n ships parked over planet p (high orbit), grouped by the rules. */
const fleetAt = (e: Empire, n: number, p: number, from = 1): Empire =>
  groupLoose(e.galaxy, { ...e, warships: [...(e.warships ?? []), ...Array.from({ length: n }, (_, i) => newWarship(from + i, sysOf(p), p, 2))] }, false);
const ids = (e: Empire) => (e.navy ?? []).map((f) => f.id);
const parkedAt = (ws: Warship[]) => [...new Set(ws.map((w) => (w.to === undefined ? w.at : -1)))];
const arrived = (e: Empire, id: number, n = 30) => { for (let k = 0; k < n && members(e.warships!, id).some((w) => w.to !== undefined); k++) e = tickEmpire(e); return e; };

test("new warships form a fleet; the first fleet takes the reinforcements", () => {
  let { e, a } = richColony();
  e = build(buildWarship(e, a));
  assert.equal(e.navy!.length, 1);
  const f = e.navy![0];
  assert.equal(f.name, "1st Fleet");
  assert.equal(f.reinforce, true);
  assert.equal(f.stance, "withdraw");
  assert.equal(e.warships![0].fleet, f.id);
  e = build(buildWarship(e, a));
  assert.equal(e.navy!.length, 1, "the second ship joins the first fleet");
  assert.equal(members(e.warships!, f.id).length, 2);
  // with reinforcements off, a new ship is a fleet of its own
  e = { ...e, navy: e.navy!.map((x) => ({ ...x, reinforce: false })) };
  e = build(buildWarship(e, a));
  assert.equal(e.navy!.length, 2);
  assert.equal(e.navy![1].name, "2nd Fleet");
});

test("rename, split and merge", () => {
  let { e, a } = richColony();
  e = fleetAt(e, 4, a);
  const id = e.navy![0].id;
  e = renameFleet(e, id, "  Home Guard  ");
  assert.equal(e.navy![0].name, "Home Guard");
  assert.equal(renameFleet(e, id, "   ").navy![0].name, "Home Guard", "blank names are ignored");
  assert.equal(renameFleet(e, id, "x".repeat(40)).navy![0].name.length, FLEET.nameMax);
  e = { ...e, warships: e.warships!.map((w, i) => (i === 0 ? { ...w, hp: 5 } : i === 1 ? { ...w, hp: 12 } : w)) };
  e = splitFleet(e, id);
  assert.equal(e.navy!.length, 2);
  const nid = e.navy![1].id;
  assert.deepEqual(members(e.warships!, nid).map((w) => w.hp).sort((x, y) => x - y), [5, 12], "the most damaged half splits off");
  assert.equal(members(e.warships!, id).length, 2);
  assert.match(checkSplit(fleetAt({ ...e, navy: [], warships: [] }, 1, a), 1)!, /two ships/);
  assert.match(checkMerge(e, id, id)!, /Same/);
  e = mergeFleets(e, id, nid);
  assert.deepEqual(ids(e), [id]);
  assert.equal(members(e.warships!, id).length, 4);
});

test("a fleet flies on its own; ships merged from afar fly over to join", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 2, a);
  e = fleetAt({ ...e, navy: e.navy!.map((f) => ({ ...f, reinforce: false })) }, 1, a, 10);
  const [one, two] = ids(e);
  assert.equal(checkSendFleet(e, one, home), null, "inside its own system the move is instant");
  e = sendFleet(e, one, next);
  assert.ok(members(e.warships!, one).every((w) => w.to === next));
  assert.ok(members(e.warships!, two).every((w) => w.to === undefined), "the other fleet stays");
  assert.match(checkSendFleet(e, one, home)!, /under way/);
  e = arrived(e, one);
  assert.deepEqual(parkedAt(members(e.warships!, one)), [next]);
  // merging the home fleet into the one next door: its ship flies over and joins
  e = { ...e, navy: e.navy!.map((f) => ({ ...f, stance: "hold" as const })) };
  e = mergeFleets(e, one, two);
  assert.deepEqual(ids(e), [one]);
  assert.ok(e.warships!.find((w) => w.id === 10)!.joining);
  e = months(e, 1 + WARSHIP.perHop);
  const joined = e.warships!.find((w) => w.id === 10)!;
  assert.equal(joined.at, next);
  assert.equal(joined.joining, undefined, "it has joined");
});

test("patrol: a loop of systems, a few months at each", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 2, a);
  const id = e.navy![0].id;
  assert.match(checkOrder(e, id, { kind: "patrol", systems: [home], leg: 0 })!, /two systems/);
  e = orderFleet(e, id, { kind: "patrol", systems: [home, next], leg: 0 });
  const seen = new Set<number>();
  for (let k = 0; k < 30; k++) { e = tickEmpire(e); for (const s of parkedAt(members(e.warships!, id))) if (s >= 0) seen.add(s); }
  assert.deepEqual([...seen].sort(), [home, next].sort(), "it visits both stops");
  assert.ok(members(e.warships!, id).every((w) => w.to !== undefined || w.layer === 2), "parked in high orbit");
});

test("guard: answers an enemy fleet at a colony system near its post, then goes back", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), post = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 4, a);
  const id = e.navy![0].id;
  e = setStance(e, id, "hold");
  e = orderFleet(e, id, { kind: "guard", system: post });
  e = arrived(e, id);
  assert.deepEqual(parkedAt(members(e.warships!, id)), [post]);
  // an enemy raider turns up over your colony: the guard comes home and destroys it
  e = withRival(e, { war: { since: e.month }, relation: -80, warships: [newWarship(500, home, a, 0)] });
  e = months(e, 1);
  assert.ok(members(e.warships!, id).every((w) => w.to === home), "it heads home at once");
  e = months(e, WARSHIP.perHop + 3);
  assert.equal(e.rivals[0].warships!.filter((w) => w.at === home && w.to === undefined).length, 0, "the raider is gone");
  e = months(e, WARSHIP.perHop + 2);
  assert.deepEqual(parkedAt(members(e.warships!, id)), [post], "and back at its post");
});

test("blockade order: down to low orbit over an enemy colony; a fleet that withdraws pulls back when outgunned, repairs, and goes back", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const r = e.rivals[0], target = r.colonies.find((c) => c.state.phase === "colony")!.planet;
  assert.ok(pathBetween(e.galaxy, sysOf(a), sysOf(target)).length, "a lane route to the rival");
  e = fleetAt(e, 3, a);
  const id = e.navy![0].id;
  assert.match(checkOrder(e, id, { kind: "blockade", planet: a })!, /another faction/);
  e = withRival(e, { war: { since: 0 }, relation: -80 });
  e = orderFleet(e, id, { kind: "blockade", planet: target });
  e = arrived(e, id);
  e = months(e, 1);
  assert.ok(members(e.warships!, id).every((w) => w.planet === target && w.layer === 0), "in low orbit over the target");
  assert.equal(e.rivals[0].colonies.find((c) => c.planet === target)!.state.siege, 0, "the deepest blockade");
  // a much bigger enemy fleet arrives over the target: ours takes a beating and pulls back home
  e = withRival(e, { warships: Array.from({ length: 4 }, (_, i) => newWarship(700 + i, sysOf(target), target, 0)) });
  e = months(e, 1);
  assert.equal(e.navy![0].repairing, true);
  assert.ok(members(e.warships!, id).every((w) => w.to === sysOf(a)), "pulling back to the home system");
  // the enemy goes home; ours repairs and returns to the blockade
  e = withRival(e, { warships: [] });
  for (let k = 0; k < 40 && e.navy![0].repairing; k++) e = tickEmpire(e);
  assert.equal(e.navy![0].repairing, false);
  assert.ok(members(e.warships!, id).every((w) => w.hp >= WARSHIP.hp * FLEET.repairedAt - 1e-9));
  e = arrived(months(e, 1), id);
  assert.ok(members(e.warships!, id).every((w) => w.at === sysOf(target)), "back at the target");
  assert.ok(colonyOn(e, a));
});

test("old ships with no fleet are grouped by where they are", () => {
  const { e, a } = richColony();
  const loose = { ...e, warships: [newWarship(1, sysOf(a), a, 2), newWarship(2, sysOf(a), a, 2), newWarship(3, sysOf(a), a, 0)] };
  const g = groupLoose(e.galaxy, loose, false);
  // the first fleet takes the reinforcements, so the low-orbit ship joins it once in the same system
  assert.equal(g.navy!.length, 1);
  assert.ok(g.warships!.every((w) => w.fleet === g.navy![0].id));
});
