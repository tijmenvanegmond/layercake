import { test } from "node:test";
import assert from "node:assert/strict";
import { ZONE } from "./data.ts";
import { economy } from "./engine.ts";
import { claims, holds, occupiedOf, setColony, zonesMonth } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { richColony } from "./testkit.ts";
import { newWarship } from "./war.ts";

/** You at war with the first rival, its first colony the target; the target's orbit and blocks as given. */
function atWar(): { e: Empire; target: number; n: number; a: number } {
  const { e: e0, a } = richColony();
  const r = e0.rivals[0], target = r.colonies[0].planet;
  const e: Empire = { ...e0, known: [...e0.known, sysOf(target)], navy: [], warships: [],
    rivals: e0.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e0.month }, warships: [] } : x)) };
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


test("a warship sitting right in an enemy orbital's slot captures it after a while, if its side has a colony on the ring", () => {
  let { e, target } = atWar();
  const st = theirs(e);
  const orbit = st.orbit.map((o, i) => [o[0], i === 3 ? "solar" : null]);
  e = setColony(e, e.rivals[0].id, target, { ...st, orbit });
  // beside it: occupied (switched off) but never taken
  let x: Empire = { ...e, warships: [ship(900, target, 1, 2)], colonies: [...e.colonies, { planet: target, state: { ...st, orbit: st.orbit.map(() => [null, null]) } }] };
  for (let k = 0; k < ZONE.capture + 2; k++) x = zonesMonth({ ...x, month: x.month + 1 });
  assert.equal(theirs(x).orbit[3][1], "solar", "a ship beside it only switches it off");
  // right over it, with no colony of yours on the ring: nowhere to run it
  let y = zonesMonth({ ...e, warships: [ship(900, target, 1, 3)] });
  for (let k = 0; k < ZONE.capture + 2; k++) y = zonesMonth({ ...y, month: y.month + 1 });
  assert.equal(theirs(y).orbit[3][1], "solar");
  // right over it, and you share the ring: after ZONE.capture months it is yours
  x = { ...x, warships: [ship(900, target, 1, 3)] };
  x = zonesMonth(x);
  assert.ok(theirs(x).seized?.["3-1"] !== undefined, "the clock starts");
  for (let k = 0; k < ZONE.capture; k++) x = zonesMonth({ ...x, month: x.month + 1 });
  assert.equal(theirs(x).orbit[3][1], null, "gone from theirs");
  assert.equal(x.colonies.find((c) => c.planet === target)!.state.orbit[3][1], "solar", "and running in yours");
  assert.equal(theirs(x).seized, undefined);
});
