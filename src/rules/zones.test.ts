import { test } from "node:test";
import assert from "node:assert/strict";
import { BRIDGEHEAD, ZONE } from "./data.ts";
import { economy, ringDist } from "./engine.ts";
import { berth, bestDrop, bridgeheadAt, checkBridgehead, claims, colonyOn, dropOdds, dropTargets, exposedAt, holds, occupiedOf, orderBridgehead, setColony, tickEmpire, zonesMonth } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { richColony } from "./testkit.ts";
import { freeSites } from "./ground.ts";
import { newWarship, warMonth } from "./war.ts";

/** You at war with the first rival, its first colony the target; the target's orbit and blocks as given. */
function atWar(): { e: Empire; target: number; n: number; a: number } {
  const { e: e0, a } = richColony();
  const r = e0.rivals[0], target = r.colonies[0].planet;
  const e: Empire = { ...e0, known: [...e0.known, sysOf(target)], navy: [], warships: [],
    rivals: e0.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e0.month }, warships: [], landers: [] } : x)) };
  return { e, target, n: r.colonies[0].state.blocks.length, a };
}
const theirs = (e: Empire) => e.rivals[0].colonies[0].state;
const ship = (id: number, target: number, layer: 0 | 1, slot: number) => ({ ...newWarship(id, sysOf(target), target, layer), slot });

test("a warship holds its slot and one either side; enemy orbitals there are switched off, armed ones hold out", () => {
  let { e, target } = atWar();
  const st = theirs(e);
  // their solar array in high orbit over block 3, a defence platform beside it over block 5
  const orbit = st.orbit.map((o, i) => [o[0], i === 3 ? "solar" : i === 5 ? "defence" : null]);
  e = setColony(e, e.rivals[0].id, target, { ...st, orbit });
  const power0 = economy(theirs(e)).power.supply;
  e = { ...e, warships: [ship(900, target, 1, 2)] };
  const cl = claims(e, target);
  assert.ok(holds(e, cl, "player", 1, 1) && holds(e, cl, "player", 1, 2) && holds(e, cl, "player", 1, 3), "its slot and one either side");
  assert.ok(!holds(e, cl, "player", 1, 4) && !holds(e, cl, "player", 0, 2), "no further, and only in its own layer");
  assert.equal(ZONE.reach, 1);
  e = zonesMonth(e);
  assert.deepEqual(theirs(e).occupied, ["3-1"], "the solar array is occupied");
  assert.ok(economy(theirs(e)).power.supply < power0, "and gives no power");
  // the defence platform holds its own zone: a ship beside it contests, it doesn't occupy
  e = zonesMonth({ ...e, warships: [ship(900, target, 1, 4)] });
  assert.deepEqual(occupiedOf(e, e.rivals[0].id, target), ["3-1"]);
  assert.ok(!theirs(e).occupied?.includes("5-1"));
  // once the ship is gone the orbital works again
  e = zonesMonth({ ...e, warships: [] });
  assert.equal(theirs(e).occupied, undefined);
  assert.equal(economy(theirs(e)).power.supply, power0);
});

test("a bridgehead: only in a low slot you hold over an enemy colony, paid from a depot, built while the slot is held", () => {
  let { e, target, n, a } = atWar();
  assert.match(checkBridgehead(e, "player", target, 0) ?? "", /Hold that low-orbit slot/);
  e = berth({ ...e, warships: [ship(900, target, 0, 4)] });
  const slot = e.warships[0].goal ?? e.warships[0].slot!;
  e = { ...e, warships: e.warships.map((w) => ({ ...w, slot, goal: undefined })) };
  assert.equal(checkBridgehead(e, "player", target, slot), null);
  assert.equal(checkBridgehead(e, "player", target, (slot + 3) % n) !== null, true, "out of its zone");
  const alloys = colonyOn(e, a)!.state.orbitStock.alloys;
  e = orderBridgehead(e, "player", target, slot);
  assert.equal(colonyOn(e, a)!.state.orbitStock.alloys, alloys - BRIDGEHEAD.cost.alloys!, "paid from your depot");
  assert.match(checkBridgehead(e, "player", target, slot) ?? "", /already/);
  // it waits while the slot is lost
  const lost = zonesMonth({ ...e, warships: [] });
  assert.equal(lost.bridgeheads[0].left, BRIDGEHEAD.months, "no progress without the slot");
  // it holds its own zone once it stands, so it keeps building on its own
  for (let m = 0; m < BRIDGEHEAD.months; m++) e = zonesMonth(e);
  assert.ok(bridgeheadAt(e, "player", target), "built");
  assert.ok(holds(e, claims({ ...e, warships: [] }, target), "player", 0, slot), "it holds its own slot");
});

test("under a bridgehead troops come down safe (domes don't stop them), and troop ships wait unharmed", () => {
  let { e, target, n } = atWar();
  e = { ...e, warships: [ship(900, target, 0, 0)] };
  // (domes left out: freeSites/dropSites with breach count every block, so the ones under it are open whatever stands there)
  const free = freeSites(theirs(e), true).filter((i) => ringDist(n, i, 0) <= BRIDGEHEAD.cover);
  e = { ...e, bridgeheads: [{ id: 77, planet: target, slot: 0, hp: BRIDGEHEAD.hp, left: 0 }] };
  for (const i of free) assert.ok(dropTargets(e, target).includes(i), `block ${i} under it is open`);
  const under = dropTargets(e, target).find((i) => ringDist(n, i, 0) <= BRIDGEHEAD.cover)!;
  assert.ok(under !== undefined);
  assert.equal(dropOdds(e, target, "player", under).share, 0, "nothing lost under it");
  assert.equal(dropOdds(e, target, "player", under).safe, true);
  assert.ok(ringDist(n, bestDrop(e, target), 0) <= BRIDGEHEAD.cover, "troops go down under it");
  // an enemy warship over the planet: troop ships with no escort but the bridgehead aren't exposed
  const r = e.rivals[0];
  const hot: Empire = { ...e, warships: [], rivals: e.rivals.map((x) => (x.id === r.id ? { ...x, warships: [ship(950, target, 1, n >> 1)] } : x)) };
  assert.equal(exposedAt(hot, target), false);
  assert.equal(exposedAt({ ...hot, bridgeheads: [] }, target), true);
});

test("a bridgehead fights like a platform and can be shot down", () => {
  let { e, target } = atWar();
  const r = e.rivals[0];
  e = { ...e, bridgeheads: [{ id: 77, planet: target, slot: 0, hp: 20, left: 0 }],
    rivals: e.rivals.map((x) => (x.id === r.id ? { ...x, warships: [0, 1, 2].map((k) => ship(950 + k, target, 0, k)) } : x)) };
  const news: { text: string }[] = [];
  const after = warMonth(e, news as never);
  assert.equal(after.bridgeheads.length, 0, "destroyed");
  assert.ok(news.some((x) => /bridgehead .* destroyed/.test(x.text)));
});

test("rivals at war build a bridgehead over the world they blockade", () => {
  let { e, target } = atWar();
  // the rival invades your colony: its ships in low orbit over it
  const mine = e.colonies[0].planet, r = e.rivals[0];
  const st = r.colonies[0].state;
  e = { ...e, rivals: e.rivals.map((x) => (x.id === r.id ? { ...x, warships: [ship(950, mine, 0, 2)], colonies: [{ ...x.colonies[0], state: { ...st, orbitStock: { ...st.orbitStock, alloys: 500, minerals: 500 } } }, ...x.colonies.slice(1)] } : x)) };
  e = berth(e);
  let months = 0;
  while (!e.rivals[0].bridgeheads.length && months < 3) { e = zonesMonth(e); months++; }
  assert.equal(e.rivals[0].bridgeheads.length, 1, "it began one");
  assert.equal(e.rivals[0].bridgeheads[0].planet, mine);
  void target;
  // and the month runs with it
  e = tickEmpire(e);
  assert.ok(e.month > 0);
});
