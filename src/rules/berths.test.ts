import { test } from "node:test";
import assert from "node:assert/strict";
import { BERTH, DAMAGE, GROUND } from "./data.ts";
import { berth, bombStructures, bombTarget, colonyOn, dropOdds, gunShots, covers, coverRange, siegeOf, speedOf, skyFire, station, tickEmpire, withColony } from "./empire.ts";
import { aimFleet, sendFleet, setBombard } from "./navy.ts";
import type { Empire } from "./empire.ts";
import { ringDist } from "./engine.ts";
import { sysOf } from "./galaxy.ts";
import { flatRing, richColony } from "./testkit.ts";
import { newWarship } from "./war.ts";

const low = (e: Empire) => e.warships.filter((w) => w.layer === 0);

test("warships in low orbit take a slot each and spread out, in front of orbitals too; high orbit stacks", () => {
  let { e, a } = richColony();
  const st = colonyOn(e, a)!.state, n = st.blocks.length;
  const orbit = st.orbit.map((o, i) => (i === 0 ? ["shipyard", o[1]] : o));
  e = withColony(e, a, { ...st, orbit });
  e = { ...e, warships: [1, 2, 3, 4].map((i) => ({ ...newWarship(i, sysOf(a), a, 1), fleet: 1 })) };
  e = station(e, a, 1, a, 0);
  const slots = low(e).map((w) => w.slot!);
  assert.equal(new Set(slots).size, 4, "a slot each");
  const gap = Math.min(...slots.flatMap((s, i) => slots.filter((_, j) => j !== i).map((t) => ringDist(n, s, t))));
  assert.ok(gap >= Math.floor(n / 4) - 1, `spread out: closest pair ${gap} apart on ${n}`);
  // back up to high orbit: they climb where they are (Tijmen 2026-12-18 "move through orbits"), then gather as one stack
  e = station(e, a, 0, a, 1);
  assert.deepEqual(e.warships.map((w) => w.slot), slots, "straight up");
  for (let m = 0; m < n && new Set(e.warships.map((w) => w.slot)).size > 1; m++) e = berth(e, true);
  assert.equal(new Set(e.warships.map((w) => w.slot)).size, 1);
  // orbitals don't block slots (Tijmen 2026-12-12): with every low slot built, ships still park one a slot in front
  const full = st.orbit.map((o) => ["depot", o[1]]);
  let g = withColony({ ...e, warships: [1, 2, 3, 4].map((i) => newWarship(i, sysOf(a), a, 0)) }, a, { ...st, orbit: full });
  g = berth(g);
  assert.equal(low(g).length, 4, "all four stay low, over built slots");
  assert.equal(new Set(low(g).map((w) => w.slot)).size, 4);
  // and a high stack may sit on a high orbital
  const highFull = st.orbit.map((o) => [o[0], "solar"]);
  const h = berth(withColony({ ...e, warships: [1, 2].map((i) => ({ ...newWarship(i, sysOf(a), a, 1), fleet: 1, slot: 5 })) }, a, { ...st, orbit: highFull }));
  assert.deepEqual(h.warships.map((w) => w.slot), [5, 5], "the stack keeps its slot under a solar array");
  // more ships than slots: the rest stay in high orbit
  let f = berth({ ...e, warships: Array.from({ length: n + 2 }, (_, i) => newWarship(i + 1, sysOf(a), a, 0)) });
  assert.equal(low(f).length, n);
  assert.equal(f.warships.filter((w) => w.layer === 1).length, 2);
  // a ship keeps its slot from month to month
  const kept = berth(f);
  assert.deepEqual(kept.warships.map((w) => w.slot), f.warships.map((w) => w.slot));
});

test("bombs fall only on the block under the ship, as its order says", () => {
  const st = flatRing([0], 10);
  const blocks = st.blocks.map((b, i) => (i === 3 ? { ...b, owned: true, district: "military", level: 1, building: "flak_battery" } : i === 4 ? { ...b, owned: true, district: "farm", level: 2, building: null } : b));
  const s = { ...st, blocks };
  assert.deepEqual(bombTarget(s.blocks[3], "military"), { kind: "building", id: "flak_battery" });
  assert.equal(bombTarget(s.blocks[4], "military"), null, "a farm is no military target");
  assert.deepEqual(bombTarget(s.blocks[4], "all"), { kind: "level" });
  assert.equal(bombTarget(s.blocks[3], "off"), null);
  // a ship over block 2 hits nothing on 3 (not under it)
  assert.equal(bombStructures(s, [{ slot: 2, attack: 100, mode: "all" }]).fell, 0);
  // over block 3: it wears the flak battery down and knocks it out
  let x = s, months = 0;
  while (x.blocks[3].building && months < 20) { x = bombStructures(x, [{ slot: 3, attack: 10, mode: "military" }]).s; months++; }
  assert.equal(months, Math.ceil(DAMAGE.ruin / (10 * BERTH.wear)));
  assert.equal(x.blocks[3].district, "military", "the district stays");
  assert.equal(x.blocks[3].damage, DAMAGE.afterFall, "the block stays badly damaged");
  // over the farm: military leaves it untouched, all takes a level and then leaves the last level in ruins
  const spared = bombStructures(s, [{ slot: 4, attack: 200, mode: "military" }]);
  assert.equal(spared.fell, 0);
  assert.equal(spared.s.blocks[4].damage, undefined, "no damage where no bomb fell");
  const hit = bombStructures(s, [{ slot: 4, attack: DAMAGE.ruin / BERTH.wear, mode: "all" }]).s;
  assert.equal(hit.blocks[4].level, 1);
  const razed = bombStructures(hit, [{ slot: 4, attack: 500, mode: "all" }]);
  assert.equal(razed.fell, 0, "a level-1 district never falls");
  assert.equal(razed.s.blocks[4].damage, DAMAGE.ruin, "it stands in ruins");
});

test("a fleet bombs per its order over enemy land; drop cover counts only ships that reach the block", () => {
  let { e } = richColony();
  const r = e.rivals[0], target = r.colonies[0].planet;
  e = { ...e, known: [...e.known, sysOf(target)], warships: [newWarship(900, sysOf(target), target, 0)],
    navy: [], rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e.month }, warships: [] } : x)) };
  e = tickEmpire(e);
  const ship = e.warships[0], n = e.rivals[0].colonies[0].state.blocks.length;
  assert.ok(ship.slot !== undefined, "berthed");
  const theirs = e.rivals[0].colonies[0].state;
  assert.ok(theirs.blocks[ship.slot!].owned, "it took a slot over their land");
  const far = [...Array(n).keys()].find((i) => !covers(n, ship.slot!, coverRange(ship), i))!;
  assert.ok(dropOdds(e, target, "player", ship.slot!).cover > 0);
  assert.equal(dropOdds(e, target, "player", far).cover, 0);
  // order it to hold fire: no wear builds up
  if (ship.fleet !== undefined) {
    const quiet = tickEmpire(setBombard(e, ship.fleet, "off"));
    const was = e.rivals[0].colonies[0].state.blocks;
    assert.ok(quiet.rivals[0].colonies[0].state.blocks.every((b, i) => (b.damage ?? 0) <= (was[i].damage ?? 0)), "no new damage");
  }
});

test("every city has a flak cannon: it hits enemy warships in low orbit a slot either side, harder the bigger the city", () => {
  const { e } = richColony();
  const target = e.rivals[0].colonies[0].planet, st = e.rivals[0].colonies[0].state, n = st.blocks.length;
  const c = st.blocks.findIndex((b) => b.district === "city" && b.owned);
  const at = (slot: number, level: number) => ({ ...e, warships: [{ ...newWarship(1, sysOf(target), target, 0), slot }],
    rivals: e.rivals.map((x, k) => (k === 0 ? { ...x, met: true, war: { since: 0 }, colonies: x.colonies.map((y) => (y.planet === target ? { ...y, state: { ...st, blocks: st.blocks.map((b, j) => (j === c ? { ...b, level } : b)) } } : y)) } : x)) });
  assert.deepEqual(gunShots(at(c, 1), "player", target).map((g) => [g.gun, g.attack]), [["city_flak", GROUND.cityGun.attack]]);
  assert.deepEqual(gunShots(at((c + 1) % n, 3), "player", target).map((g) => [g.gun, g.attack]), [["city_flak", GROUND.cityGun.attack * 3]]);
  assert.equal(gunShots(at((c + 2) % n, 3), "player", target).filter((g) => g.gun === "city_flak").length, 0, "out of its arc");
});

test("ground guns shoot up in an arc (flak and plasma 2 slots, rockets 4), plasma into high orbit too", () => {
  let { e } = richColony();
  const target = e.rivals[0].colonies[0].planet, st = e.rivals[0].colonies[0].state, n = st.blocks.length;
  const i = st.blocks.findIndex((b) => b.owned && !b.district);
  const on = (id: string) => ({ ...e, warships: [newWarship(1, sysOf(target), target, 0), newWarship(2, sysOf(target), target, 0), newWarship(3, sysOf(target), target, 1)]
    .map((w, k) => ({ ...w, slot: k === 0 ? i : k === 1 ? (i + 2) % n : i })),
    rivals: e.rivals.map((x, k) => (k === 0 ? { ...x, met: true, war: { since: 0 }, colonies: x.colonies.map((c) => (c.planet === target ? { ...c, state: { ...st, blocks: st.blocks.map((b, j) => (j === i ? { ...b, district: "military", level: 1, building: id } : b.district === "city" ? { ...b, district: "farm" } : b)) } } : c)) } : x)) });
  const dmg = (x: Empire) => skyFire(x).warships.map((w) => 30 - w.hp);
  assert.deepEqual(dmg(on("flak_battery")), [6, 0, 0], "flak: the weakest in its arc (ties: lowest id)");
  assert.deepEqual(dmg(on("rocket_battery")), [8, 0, 0], "rockets: one target in their arc, low only");
  assert.deepEqual(dmg(on("plasma_battery")), [14, 0, 0], "plasma: one shot, the weakest above (low first on ties by id)");
  const hurt = on("plasma_battery");
  const onlyHigh = { ...hurt, warships: hurt.warships.filter((w) => w.id === 3) };
  assert.deepEqual(dmg(onlyHigh), [14], "plasma reaches the stack in high orbit right above");
  assert.deepEqual(dmg({ ...onlyHigh, warships: onlyHigh.warships.map((w) => ({ ...w, slot: (i + 2) % n })) }), [14], "and 2 slots beside it (Tijmen 2026-12-12: +2 arc)");
  assert.deepEqual(dmg({ ...onlyHigh, warships: onlyHigh.warships.map((w) => ({ ...w, slot: (i + 3) % n })) }), [0], "but not 3");
  // the planet view's list of shots names the same gun, block and target skyFire hits
  assert.deepEqual(gunShots(on("rocket_battery"), "player", target).map((g) => [g.gun, g.block, g.ship, g.owner]), [["rocket_battery", i, 1, e.rivals[0].id]]);
  assert.deepEqual(siegeOf(on("flak_battery"), target).guns.map((g) => g.ship), [1]);
  // a switched-off battery is silent
  const off = on("flak_battery");
  const quiet = { ...off, rivals: off.rivals.map((x, k) => (k === 0 ? { ...x, colonies: x.colonies.map((c) => (c.planet === target ? { ...c, state: { ...c.state, off: [i] } } : c)) } : x)) };
  assert.deepEqual(dmg(quiet), [0, 0, 0], "switched off: no fire");
});

test("siegeOf lists the ships bombing a planet, each over the block under its slot, as bombardment hits them", () => {
  let { e } = richColony();
  const target = e.rivals[0].colonies[0].planet;
  e = { ...e, known: [...e.known, sysOf(target)], warships: [newWarship(900, sysOf(target), target, 0, "battleship")],
    navy: [], rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e.month }, warships: [] } : x)) };
  e = tickEmpire(e);
  const ship = e.warships[0], { bombs } = siegeOf(e, target);
  assert.deepEqual(bombs.map((b) => [b.by, b.ship, b.block, b.cls]), [["player", ship.id, ship.slot, "battleship"]]);
  // at peace: nothing fires
  const calm = { ...e, rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, war: null, relation: 0 } : x)) };
  assert.deepEqual(siegeOf(calm, target), { bombs: [], guns: [] });
});

test("a fleet aimed at a tile takes the low slots nearest it, the first right above, orbitals or not", () => {
  let { e, a } = richColony();
  const st = colonyOn(e, a)!.state, n = st.blocks.length, tile = 5;
  e = withColony(e, a, { ...st, orbit: st.orbit.map((o, i) => [i === tile + 1 ? "depot" : null, o[1]]) });
  e = { ...e, warships: [1, 2, 3].map((i) => ({ ...newWarship(i, sysOf(a), a, 1), fleet: 1 })),
    navy: [{ id: 1, name: "1st Fleet", order: { kind: "hold" }, stance: "evasive" }] };
  e = aimFleet(e, 1, a, tile);
  const goals = e.warships.map((w) => w.goal ?? w.slot!).sort((x, y) => x - y);
  assert.ok(e.warships.every((w) => w.layer === 0));
  assert.deepEqual(goals, [tile - 1, tile, tile + 1], "right above, then the nearest ones (in front of the depot too; ties: the lower block)");
  // they walk there along the orbit (Tijmen 2026-12-18 "move through orbits"), a few slots a month
  const before = e.warships.map((w) => w.slot!);
  for (let m = 0; m < n && e.warships.some((w) => w.goal !== undefined); m++) {
    const next = berth(e, true);
    next.warships.forEach((w, k) => assert.ok(ringDist(n, w.slot!, e.warships[k].slot!) <= speedOf(n), "no more than speedOf a month"));
    e = next;
  }
  assert.deepEqual(e.warships.map((w) => w.slot!).sort((x, y) => x - y), [tile - 1, tile, tile + 1], "and get there");
  assert.ok(before.some((s, k) => s !== e.warships[k].slot), "they started elsewhere");
  assert.ok(n > tile + 2);
  // a plain move afterwards lets the aim go
  e = sendFleet(e, 1, sysOf(a), a, 1);
  assert.equal(e.navy[0].aim, undefined);
});

test("a fleet aimed at a tile in high orbit goes there as one stack, a few slots a month, and holds", () => {
  let { e, a } = richColony();
  const n = colonyOn(e, a)!.state.blocks.length;
  e = { ...e, warships: [1, 2].map((i) => ({ ...newWarship(i, sysOf(a), a, 1), fleet: 1, slot: 0 })),
    navy: [{ id: 1, name: "1st Fleet", order: { kind: "hold" }, stance: "evasive" }] };
  const tile = Math.floor(n / 2);
  e = aimFleet(e, 1, a, tile, 1);
  assert.ok(e.warships.every((w) => w.layer === 1), "stays in high orbit");
  for (let m = 0; m < n && e.warships.some((w) => w.slot !== tile); m++) e = berth(e, true);
  assert.deepEqual(e.warships.map((w) => w.slot), [tile, tile], "over the tile, stacked");
  assert.deepEqual(berth(e, true).warships.map((w) => w.slot), [tile, tile], "and holds");
});
