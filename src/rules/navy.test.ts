import { test } from "node:test";
import assert from "node:assert/strict";
import { FLEET, GROUND, RECRUIT, WARSHIP } from "./data.ts";
import { board, boardGarrison, buildWarship, callTransports, checkBoard, checkBoardGarrison, checkCallTransports, checkLandFleet, landFleet, checkUnload, colonyOn, landersOf, tickEmpire, unload, withColony } from "./empire.ts";
import { addStack, checkRecruit, recruit, TROOP_BY_ID, trainingOn } from "./ground.ts";
import { ringDist } from "./engine.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, pathBetween, sysOf } from "./galaxy.ts";
import { checkDetach, checkMerge, checkOrder, checkScrap, checkTransfer, detachShip, fleetsForShip, scrapShip, shipName, transferShip, checkReturn, checkSendFleet, checkSplit, fleetPower, fleetStatus, fleetUpkeep, groupLoose, members, mergeFleets, mergeHere, orderFleet, plannedLegs, queueFleet, renameFleet, returnToBase, sendFleet, setStance, splitFleet, stanceOf } from "./navy.ts";
import type { Fleet } from "./navy.ts";
import { pid } from "./galaxy.ts";
import { fleetTime, newWarship } from "./war.ts";
import { navSegs, orbitRadius } from "./nav.ts";
import type { Warship } from "./war.ts";
import { build, richColony, withMilitary } from "./testkit.ts";

const months = (e: Empire, n: number) => { for (let k = 0; k < n; k++) e = tickEmpire(e); return e; };
const withRival = (e: Empire, patch: Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, ...patch } : r)) });
const allKnown = (e: Empire): Empire => ({ ...e, known: e.galaxy.systems.map((_, i) => i) });
/** A fresh fleet of n ships parked over planet p (high orbit), grouped by the rules. */
const fleetAt = (e: Empire, n: number, p: number, from = 1): Empire =>
  groupLoose(e.galaxy, { ...e, warships: [...e.warships, ...Array.from({ length: n }, (_, i) => newWarship(from + i, sysOf(p), p, 1))] }, false);
const ids = (e: Empire) => e.navy.map((f) => f.id);
const parkedAt = (ws: Warship[]) => [...new Set(ws.map((w) => (w.to === undefined ? w.at : -1)))];
/** Months until `ok` (at most n). */
const until = (e: Empire, ok: (x: Empire) => boolean, n = 24) => { for (let k = 0; k < n && !ok(e); k++) e = tickEmpire(e); return e; };
const arrived = (e: Empire, id: number, n = 30) => { for (let k = 0; k < n && members(e.warships, id).some((w) => w.to !== undefined); k++) e = tickEmpire(e); return e; };

const INFANTRY = TROOP_BY_ID.infantry.recruit;
test("new warships form a fleet; the first fleet takes the reinforcements", () => {
  let { e, a } = richColony();
  e = build(buildWarship(e, a));
  assert.equal(e.navy.length, 1);
  const f = e.navy[0];
  assert.equal(f.name, "1st Fleet");
  assert.equal(f.reinforce, true);
  assert.equal(f.stance, "evasive");
  assert.equal(e.warships[0].fleet, f.id);
  e = build(buildWarship(e, a));
  assert.equal(e.navy.length, 1, "the second ship joins the first fleet");
  assert.equal(members(e.warships, f.id).length, 2);
  // with reinforcements off, a new ship is a fleet of its own
  e = { ...e, navy: e.navy.map((x) => ({ ...x, reinforce: false })) };
  e = build(buildWarship(e, a));
  assert.equal(e.navy.length, 2);
  assert.equal(e.navy[1].name, "2nd Fleet");
});

test("rename, split and merge", () => {
  let { e, a } = richColony();
  e = fleetAt(e, 4, a);
  const id = e.navy[0].id;
  e = renameFleet(e, id, "  Home Guard  ");
  assert.equal(e.navy[0].name, "Home Guard");
  assert.equal(renameFleet(e, id, "   ").navy[0].name, "Home Guard", "blank names are ignored");
  assert.equal(renameFleet(e, id, "x".repeat(40)).navy[0].name.length, FLEET.nameMax);
  e = { ...e, warships: e.warships.map((w, i) => (i === 0 ? { ...w, hp: 5 } : i === 1 ? { ...w, hp: 12 } : w)) };
  e = splitFleet(e, id);
  assert.equal(e.navy.length, 2);
  const nid = e.navy[1].id;
  assert.deepEqual(members(e.warships, nid).map((w) => w.hp).sort((x, y) => x - y), [5, 12], "the most damaged half splits off");
  assert.equal(members(e.warships, id).length, 2);
  assert.match(checkSplit(fleetAt({ ...e, navy: [], warships: [] }, 1, a), 1)!, /two ships/);
  assert.match(checkMerge(e, id, id)!, /Same/);
  e = mergeFleets(e, id, nid);
  assert.deepEqual(ids(e), [id]);
  assert.equal(members(e.warships, id).length, 4);
});

test("one ship: detach into a fleet of its own, move into a fleet beside, scrap", () => {
  let { e, a } = richColony();
  e = fleetAt(e, 3, a);
  const id = e.navy[0].id, [s1, s2, s3] = members(e.warships, id).map((w) => w.id);
  assert.equal(shipName(e.warships[0]), `Frigate ${s1}`);
  e = detachShip(e, s1);
  assert.equal(e.navy.length, 2);
  const nid = e.navy[1].id;
  assert.deepEqual(members(e.warships, nid).map((w) => w.id), [s1], "it is a fleet of one");
  assert.equal(e.navy[1].stance, e.navy[0].stance);
  assert.match(checkDetach(e, s1)!, /on its own/);
  // back into the first fleet: the emptied fleet is struck off
  assert.deepEqual(fleetsForShip(e, s1).map((f) => f.id), [id]);
  assert.match(checkTransfer(e, s2, id)!, /already/);
  e = transferShip(e, s1, id);
  assert.deepEqual(ids(e), [id]);
  assert.equal(members(e.warships, id).length, 3);
  // a ship under way can't leave its fleet
  const flyingShip = { ...e, warships: e.warships.map((w) => (w.id === s2 ? { ...w, to: w.at, depart: 0, arrive: 5 } : w)) };
  assert.match(checkDetach(flyingShip, s2)!, /under way/);
  // scrapping: the ship and its upkeep are gone
  e = scrapShip(e, s3);
  assert.equal(members(e.warships, id).length, 2);
  e = scrapShip(e, s2);
  e = scrapShip(e, s1);
  assert.equal(e.navy.length, 0, "the empty fleet is struck off");
});

test("a fleet flies on its own; ships merged from afar fly over to join", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 2, a);
  e = fleetAt({ ...e, navy: e.navy.map((f) => ({ ...f, reinforce: false })) }, 1, a, 10);
  const [one, two] = ids(e);
  assert.equal(checkSendFleet(e, one, home), null, "inside its own system the move is instant");
  e = sendFleet(e, one, next);
  assert.ok(members(e.warships, one).every((w) => w.to === next));
  assert.ok(members(e.warships, two).every((w) => w.to === undefined), "the other fleet stays");
  const back = sendFleet(e, one, home);
  assert.equal(back.navy.find((f) => f.id === one)!.route, undefined);
  assert.ok(members(back.warships, one).every((w) => w.to === undefined && w.at === home), "spooling up: a new order calls the jump off (home: it just stays)");
  e = arrived(e, one);
  assert.deepEqual(parkedAt(members(e.warships, one)), [next]);
  // merging the home fleet into the one next door: its ship flies over and joins
  e = { ...e, navy: e.navy.map((f) => ({ ...f, stance: "aggressive" as const })) };
  e = mergeFleets(e, one, two);
  assert.deepEqual(ids(e), [one]);
  assert.ok(e.warships.find((w) => w.id === 10)!.joining);
  e = months(e, 1 + WARSHIP.perHop);
  const joined = e.warships.find((w) => w.id === 10)!;
  assert.equal(joined.at, next);
  assert.equal(joined.joining, undefined, "it has joined");
});

test("patrol: a loop of systems, a few months at each", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), next = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 2, a);
  const id = e.navy[0].id;
  assert.match(checkOrder(e, id, { kind: "patrol", systems: [home], leg: 0 })!, /two systems/);
  e = orderFleet(e, id, { kind: "patrol", systems: [home, next], leg: 0 });
  const seen = new Set<number>();
  for (let k = 0; k < 30; k++) { e = tickEmpire(e); for (const s of parkedAt(members(e.warships, id))) if (s >= 0) seen.add(s); }
  assert.deepEqual([...seen].sort(), [home, next].sort(), "it visits both stops");
  assert.ok(members(e.warships, id).every((w) => w.to !== undefined || w.layer === 1), "parked in high orbit");
});

test("guard: answers an enemy fleet at a colony system near its post, then goes back", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const home = sysOf(a), post = laneNeighbours(e.galaxy, home)[0];
  e = fleetAt(e, 4, a);
  const id = e.navy[0].id;
  e = setStance(e, id, "aggressive");
  e = orderFleet(e, id, { kind: "guard", system: post });
  e = arrived(e, id);
  assert.deepEqual(parkedAt(members(e.warships, id)), [post]);
  // an enemy raider turns up over your colony: the guard comes home and destroys it
  e = withRival(e, { war: { since: e.month }, relation: -80, warships: [newWarship(500, home, a, 0)] });
  e = months(e, 1);
  assert.ok(members(e.warships, id).every((w) => w.to === home), "it heads home at once");
  e = months(e, WARSHIP.perHop + 3);
  assert.equal(e.rivals[0].warships.filter((w) => w.at === home && w.to === undefined).length, 0, "the raider is gone");
  e = months(e, WARSHIP.perHop + 2);
  assert.deepEqual(parkedAt(members(e.warships, id)), [post], "and back at its post");
});

test("blockade order: down to low orbit over an enemy colony; a fleet that withdraws pulls back when outgunned, repairs, and goes back", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const r = e.rivals[0], target = r.colonies.find((c) => c.state.phase === "colony")!.planet;
  assert.ok(pathBetween(e.galaxy, sysOf(a), sysOf(target)).length, "a lane route to the rival");
  e = fleetAt(e, 3, a);
  const id = e.navy[0].id;
  assert.match(checkOrder(e, id, { kind: "blockade", planet: a })!, /another faction/);
  e = withRival(e, { war: { since: 0 }, relation: -80 });
  e = orderFleet(e, id, { kind: "blockade", planet: target });
  e = arrived(e, id);
  e = months(e, 1);
  assert.ok(members(e.warships, id).every((w) => w.planet === target && w.layer === 0), "in low orbit over the target");
  assert.equal(e.rivals[0].colonies.find((c) => c.planet === target)!.state.siege, 0, "the deepest blockade");
  // a much bigger enemy fleet arrives over the target: ours takes a beating and pulls back home
  e = withRival(e, { warships: Array.from({ length: 4 }, (_, i) => newWarship(700 + i, sysOf(target), target, 0)) });
  e = months(e, 1);
  assert.equal(e.navy[0].repairing, true);
  assert.ok(members(e.warships, id).every((w) => w.to === sysOf(a)), "pulling back to the home system");
  // the enemy goes home; ours repairs and returns to the blockade
  e = withRival(e, { warships: [] });
  for (let k = 0; k < 40 && e.navy[0].repairing; k++) e = tickEmpire(e);
  assert.equal(e.navy[0].repairing, false);
  assert.ok(members(e.warships, id).every((w) => w.hp >= WARSHIP.hp * FLEET.repairedAt - 1e-9));
  e = arrived(months(e, 1), id);
  assert.ok(members(e.warships, id).every((w) => w.at === sysOf(target)), "back at the target");
  assert.ok(colonyOn(e, a));
});

test("old ships with no fleet are grouped by where they are", () => {
  const { e, a } = richColony();
  const loose = { ...e, warships: [newWarship(1, sysOf(a), a, 1), newWarship(2, sysOf(a), a, 1), newWarship(3, sysOf(a), a, 0)] };
  const g = groupLoose(e.galaxy, loose, false);
  // the first fleet takes the reinforcements, so the low-orbit ship joins it once in the same system
  assert.equal(g.navy.length, 1);
  assert.ok(g.warships.every((w) => w.fleet === g.navy[0].id));
});

// ------------------------------------------------------------------ command: queued moves, attack orders, stances, armies
/** Two lanes out from home, along a line: [home, next, far]. */
function line(e: Empire, home: number): [number, number, number] {
  for (const n of laneNeighbours(e.galaxy, home)) {
    const f = laneNeighbours(e.galaxy, n).find((x) => x !== home && !laneNeighbours(e.galaxy, home).includes(x));
    if (f !== undefined) return [home, n, f];
  }
  throw new Error("no line");
}

test("queued moves: shift-click adds stops, the fleet flies them in turn and then holds", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [home, next, far] = line(e, sysOf(a));
  e = fleetAt(e, 2, a);
  const id = e.navy[0].id;
  e = queueFleet(e, id, next);
  assert.ok(members(e.warships, id).every((w) => w.to === next), "the first stop starts at once");
  e = queueFleet(e, id, far);
  e = queueFleet(e, id, home);
  assert.equal(e.navy[0].route!.length, 2);
  const legs = plannedLegs(e, id);
  assert.deepEqual(legs.map((l) => l.to), [next, far, home]);
  assert.ok(legs[0].arrive < legs[1].arrive && legs[1].arrive < legs[2].arrive, "ETAs add up");
  const seen: number[] = [home];
  for (let k = 0; k < 40; k++) { e = tickEmpire(e); const at = members(e.warships, id)[0].at; if (seen.at(-1) !== at) seen.push(at); }
  assert.deepEqual(seen, [home, next, far, home]);
  assert.equal(e.navy[0].route, undefined);
  assert.equal(fleetStatus(e, id), "idle");
  // a plain move clears the queue
  e = queueFleet(queueFleet(e, id, next), id, far);
  e = sendFleet(e, id, next);
  assert.equal(e.navy[0].route, undefined);
  assert.ok(members(e.warships, id).every((w) => w.to === next));
});

test("attack order: hunt an enemy fleet down; at peace it is refused", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [, next] = line(e, sysOf(a));
  e = fleetAt(e, 4, a);
  const id = e.navy[0].id;
  e = setStance(e, id, "aggressive");
  const prey = groupLoose(e.galaxy, { ...e.rivals[0], warships: [newWarship(900, next, pid(next, 0), 1)] }, true);
  e = withRival(e, { warships: prey.warships, navy: prey.navy, relation: -80 });
  const target = { kind: "attack" as const, side: e.rivals[0].id, fleet: prey.navy[0].id };
  assert.match(checkOrder(e, id, target)!, /war/);
  e = withRival(e, { war: { since: 0 } });
  e = orderFleet(e, id, target);
  assert.ok(members(e.warships, id).every((w) => w.to === next), "it goes for the enemy");
  assert.equal(fleetStatus(e, id), "attack");
  for (let k = 0; k < 20 && e.navy[0].order.kind === "attack"; k++) e = tickEmpire(e);
  assert.equal(e.navy[0].order.kind, "hold", "the hunt ends once the enemy fleet is gone");
  assert.ok(!e.rivals[0].warships.some((w) => w.id === 900));
});

test("stances: passive pulls back from any armed enemy; aggressive goes for enemies elsewhere in its system", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [home, next] = line(e, sysOf(a));
  e = fleetAt(e, 3, pid(next, 0));
  const id = e.navy[0].id;
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: [newWarship(901, next, pid(next, 0), 1, "cruiser")] });
  const evasive = months(e, 1);
  assert.ok(!evasive.navy[0].repairing, "evasive stays: it is not outgunned");
  e = months(setStance(e, id, "passive"), 1);
  assert.equal(e.navy[0].repairing, true, "passive pulls back");
  assert.ok(members(e.warships, id).every((w) => w.to === home));
  // aggressive: an enemy over another planet of the system draws it in
  let g = richColony().e;
  g = allKnown(g);
  const other = g.galaxy.systems[sysOf(a)].planets.findIndex((_, k) => pid(sysOf(a), k) !== a);
  g = fleetAt(g, 3, a);
  g = withRival(g, { war: { since: 0 }, relation: -80, warships: [newWarship(902, sysOf(a), pid(sysOf(a), other), 1)] });
  const stay = months(g, 1);
  assert.ok(members(stay.warships, id).every((w) => w.planet === a), "evasive keeps its post");
  g = months(setStance(g, id, "aggressive"), 1);
  assert.ok(members(g.warships, id).every((w) => w.dest === pid(sysOf(a), other)), "aggressive spools up to engage");
  g = months(g, members(g.warships, id)[0].arrive! - g.month);
  assert.ok(members(g.warships, id).every((w) => w.planet === pid(sysOf(a), other)), "and jumps there");
  assert.equal(stanceOf({ stance: "hold" } as unknown as Fleet), "aggressive", "old saves' stances read right");
});

test("fleet panel: power, upkeep, return to base, merge everything here", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [home, next] = line(e, sysOf(a));
  e = fleetAt(e, 2, a);
  e = fleetAt({ ...e, navy: e.navy.map((f) => ({ ...f, reinforce: false })) }, 1, a, 10);
  const [one, two] = ids(e);
  assert.equal(fleetPower(members(e.warships, one)), Math.round(2 * Math.sqrt(WARSHIP.attack * WARSHIP.hp)));
  assert.ok(fleetUpkeep(members(e.warships, one)) > 0);
  e = mergeHere(e, one);
  assert.deepEqual(ids(e), [one]);
  assert.match(checkReturn(e, one)!, /Already/);
  e = arrived(sendFleet(e, one, next), one);
  e = returnToBase(e, one);
  assert.ok(members(e.warships, one).every((w) => w.to === home));
  void two;
});

test("armies: recruited at a military district, carried by transports, unloaded onto a block or into the garrison", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [, next] = line(e, sysOf(a));
  const m = withMilitary(colonyOn(e, a)!.state);
  e = withColony(e, a, m.s);
  // recruit: paid now, drafted and standing on the district INFANTRY.months later
  assert.match(checkRecruit(colonyOn(e, a)!.state, colonyOn(e, a)!.state.blocks.findIndex((b) => b.district === "city"))!, /military/);
  assert.equal(checkRecruit(colonyOn(e, a)!.state, m.k), null);
  e = withColony(e, a, recruit(colonyOn(e, a)!.state, m.k));
  let full = colonyOn(e, a)!.state;
  full = { ...full, pops: 99, stock: { ...full.stock, minerals: 999, food: 999 } };
  while (trainingOn(full, m.k).length < RECRUIT.queue) full = recruit(full, m.k);
  assert.match(checkRecruit(full, m.k)!, /queue full/);
  e = months(e, INFANTRY.months);
  const army = colonyOn(e, a)!.state.stacks!.find((x) => x.block === m.k)!;
  assert.equal(army.units, INFANTRY.size, "a new army stands on the district");
  // no transport yet: nothing to board
  assert.match(checkBoard(e, a, army.id)!, /No transports/);
  e = build(buildWarship(e, a, "transport"));
  const t = e.warships.find((w) => w.cls === "transport")!;
  const tf = e.navy.find((f) => f.id === t.fleet)!;
  assert.match(tf.name, /Transports/, "transports form a group of their own, not the war fleet");
  // the transport sits in high orbit over the yard: troops only board from low orbit right over them
  assert.match(checkBoard(e, a, army.id)!, /low orbit/);
  e = callTransports(e, a, army.id);
  e = until(e, (x) => !!landersOf(x).some((l) => l.planet === a));
  const tr = e.warships.find((w) => w.id === t.id)!;
  assert.equal(tr.layer, 0, "it came down to low orbit");
  assert.ok(ringDist(colonyOn(e, a)!.state.blocks.length, tr.slot!, army.block) <= GROUND.pickup, "right over the troops");
  assert.equal(landersOf(e).find((l) => l.planet === a)?.units, INFANTRY.size, "the army is aboard, in orbit");
  assert.ok(!colonyOn(e, a)!.state.stacks?.some((x) => x.id === army.id), "and off the ground");
  assert.match(checkScrap(e, t.id)!, /aboard/);
  // the transport group flies like any fleet, troops and all
  const dest = pid(next, 0);
  e = arrived(sendFleet(e, tf.id, next, dest), tf.id);
  assert.equal(landersOf(e).find((l) => l.planet === dest)?.units, INFANTRY.size);
  assert.match(checkUnload(e, dest, null)!, /colony of yours/);
  // back home: down onto a block as a stack, then up again and into the garrison
  e = arrived(sendFleet(e, tf.id, sysOf(a), a), tf.id);
  const land = colonyOn(e, a)!.state.blocks.findIndex((b) => b.owned && !b.holder && b.terrain !== "water");
  assert.match(checkUnload(e, a, null)!, /low orbit/, "into the garrison only from low orbit");
  e = unload(e, a, land);
  e = until(e, (x) => !landersOf(x).length);
  assert.equal(landersOf(e).length, 0);
  const down = colonyOn(e, a)!.state.stacks!.find((x) => x.block === land)!;
  assert.equal(down.units, INFANTRY.size);
  e = board(e, a, down.id);
  const g0 = colonyOn(e, a)!.state.units ?? 0;
  e = unload(e, a, null);
  assert.ok((colonyOn(e, a)!.state.units ?? 0) >= g0 + INFANTRY.size - 1e-9, "into the garrison");
  // the garrison boards in one go, as many as there are seats
  assert.equal(checkBoardGarrison(e, a), null);
  const g1 = colonyOn(e, a)!.state.units ?? 0;
  e = boardGarrison(e, a);
  const up = landersOf(e).find((l) => l.planet === a)!;
  assert.ok(up.units + Object.values(up.troops).reduce((t, v) => t + (v ?? 0), 0) <= 10 && up.units >= 1, "one transport's seats filled");
  assert.ok(Math.abs((colonyOn(e, a)!.state.units ?? 0) + up.units - g1) < 1e-6, "taken from the garrison");
  assert.match(checkBoardGarrison(e, a) ?? "", /full|No troops/);
});

test("armies by right-click: a stack calls the nearest transports up and boards when they come; a fleet lands its troops on a block", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [, next] = line(e, sysOf(a));
  const m = withMilitary(colonyOn(e, a)!.state);
  e = withColony(e, a, m.s);
  e = build(buildWarship(e, a, "transport"));
  const tf = e.navy.find((f) => /Transports/.test(f.name))!;
  // the transports are away: the stack calls them, they fly back, it boards
  e = arrived(sendFleet(e, tf.id, next, pid(next, 0)), tf.id);
  const st = colonyOn(e, a)!.state, land = st.blocks.findIndex((b) => b.owned && !b.holder && b.terrain !== "water");
  e = withColony(e, a, addStack(st, land, 8, {}));
  const x = colonyOn(e, a)!.state.stacks!.find((y) => y.block === land)!;
  assert.equal(checkCallTransports(e, a, x.id), null);
  e = callTransports(e, a, x.id);
  assert.ok(colonyOn(e, a)!.state.stacks!.find((y) => y.id === x.id)!.embark, "waiting to go up");
  e = until(arrived(e, tf.id), (y) => !!landersOf(y).length);
  assert.equal(landersOf(e).find((l) => l.planet === a)?.units, 8, "aboard once the transports came down over them");
  assert.ok(members(e.warships, tf.id).every((w) => w.layer === 0));
  assert.ok(!colonyOn(e, a)!.state.stacks?.some((y) => y.id === x.id));
  // right-click the fleet on another block of yours: they fly along low orbit over it and land there
  const n = colonyOn(e, a)!.state.blocks.length;
  const other = colonyOn(e, a)!.state.blocks.findIndex((b, i) => ringDist(n, i, land) > GROUND.pickup && b.owned && !b.holder && b.terrain !== "water");
  assert.ok(other >= 0);
  assert.equal(checkLandFleet(e, tf.id, a, other), null);
  e = landFleet(e, tf.id, a, other);
  assert.ok(!colonyOn(e, a)!.state.stacks?.some((y) => y.block === other), "not from where they are");
  e = until(e, (y) => !!colonyOn(y, a)!.state.stacks?.some((z) => z.block === other));
  assert.equal(colonyOn(e, a)!.state.stacks!.find((y) => y.block === other)?.units, 8);
  assert.match(checkLandFleet(e, tf.id, a, other)!, /No troops/);
  // from far away: the fleet flies over with the order and lands the month after it arrives
  e = board(e, a, colonyOn(e, a)!.state.stacks!.find((y) => y.block === other)!.id);
  e = arrived(sendFleet(e, tf.id, next, pid(next, 0)), tf.id);
  e = landFleet(e, tf.id, a, land);
  e = until(arrived(e, tf.id), (y) => !!colonyOn(y, a)!.state.stacks?.some((z) => z.block === land));
  assert.equal(colonyOn(e, a)!.state.stacks!.find((y) => y.block === land)?.units, 8, "landed on the block it was told");
  // open ground outside your borders is fine too (Tijmen 2026-12-19); another side's land is not
  const outside = colonyOn(e, a)!.state.blocks.findIndex((b) => !b.owned && !b.holder && b.terrain !== "water");
  assert.ok(outside >= 0);
  e = board(e, a, colonyOn(e, a)!.state.stacks!.find((y) => y.block === land)!.id);
  assert.equal(checkLandFleet(e, tf.id, a, outside), null);
  e = until(landFleet(e, tf.id, a, outside), (y) => !!colonyOn(y, a)!.state.stacks?.some((z) => z.block === outside));
  assert.ok(colonyOn(e, a)!.state.stacks!.some((z) => z.block === outside), "landed outside the borders");
  e = board(e, a, colonyOn(e, a)!.state.stacks!.find((y) => y.block === outside)!.id);
  const st2 = colonyOn(e, a)!.state;
  const held = withColony(e, a, { ...st2, blocks: st2.blocks.map((b, i) => (i === outside ? { ...b, holder: "r0" } : b)) });
  assert.match(checkLandFleet(held, tf.id, a, outside)!, /another side/);
});

// ------------------------------------------------------------------ system navigation
test("system navigation: out to the jump point, along the lane, across each system on the way, in to the planet", () => {
  const { e, a } = richColony();
  const [home, next, far] = line(e, sysOf(a));
  const { segs, total } = navSegs(e.galaxy, [home, next, far], a, pid(far, 0));
  assert.deepEqual(segs.map((s) => [s.sys, s.gate]), [[home, undefined], [home, "in"], [next, "out"], [next, undefined], [next, "in"], [far, "out"], [far, undefined]]);
  assert.equal(segs[3].a.kind, "jump");
  assert.ok(segs[3].t1 > segs[3].t0, "crossing the middle system takes time");
  assert.ok(Math.abs(total - segs[segs.length - 1].t1) < 1e-9);
  // a cruiser is slower than a frigate on the same trip
  assert.ok(navSegs(e.galaxy, [home, next], a, undefined, [{ cls: "cruiser" }]).total > navSegs(e.galaxy, [home, next], a).total);
  // inside one system: a short hop is instant, the far side of the system takes a month
  const ps = e.galaxy.systems[home].planets.map((_, k) => pid(home, k));
  const near = [...ps].sort((x, y) => Math.abs(orbitRadius(e.galaxy, x) - orbitRadius(e.galaxy, a)) - Math.abs(orbitRadius(e.galaxy, y) - orbitRadius(e.galaxy, a)))[1];
  const byOrbit = [...ps].sort((x, y) => orbitRadius(e.galaxy, x) - orbitRadius(e.galaxy, y)), outer = byOrbit[byOrbit.length - 1], inner = byOrbit[0];
  assert.equal(fleetTime(e.galaxy, home, home, [], inner, inner), 0);
  assert.ok(fleetTime(e.galaxy, home, home, [], inner, outer) >= 1, "across the whole system");
  void near;
  let f = fleetAt(allKnown(e), 2, inner);
  const id = f.navy[0].id;
  f = sendFleet(f, id, home, outer);
  assert.ok(members(f.warships, id).every((w) => w.to === home), "flying across its own system");
  f = arrived(f, id);
  assert.ok(members(f.warships, id).every((w) => w.planet === outer));
});

test("jumps: nothing is between systems, so an enemy fleet on the way doesn't stop you", () => {
  let { e, a } = richColony();
  e = allKnown(e);
  const [, next, far] = line(e, sysOf(a));
  e = fleetAt(e, 5, a);
  const id = e.navy[0].id;
  e = withRival(e, { war: { since: 0 }, relation: -80, warships: [newWarship(950, next, pid(next, 0), 1)] });
  e = sendFleet(e, id, far);
  const due = members(e.warships, id)[0].arrive!;
  assert.ok(members(e.warships, id).every((w) => w.at === sysOf(a) && w.layer === 1 && w.slot !== undefined), "spooling up in high orbit at home");
  e = months(e, due - e.month);
  assert.ok(members(e.warships, id).every((w) => w.at === far && w.to === undefined), "there at once, past the enemy in between");
  assert.ok(e.rivals[0].warships.some((w) => w.id === 950));
});
