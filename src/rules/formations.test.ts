import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIP_CLASSES, SIGHT, WAR } from "./data.ts";
import { berth, colonyOn, tickEmpire } from "./empire.ts";
import { ringDist } from "./engine.ts";
import type { Empire, Rival } from "./empire.ts";
import { coverMask, entrySlot, highPosts, incoming, inRange, sightMask, sightOf, speedOf, stepToward } from "./formations.ts";
import { pathBetween, sysOf } from "./galaxy.ts";
import { groupLoose, setStance } from "./navy.ts";
import { battle, newWarship, sieges } from "./war.ts";
import type { Warship } from "./war.ts";
import { richColony } from "./testkit.ts";

const withRival = (e: Empire, patch: Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, ...patch } : r)) });
const atWar = (e: Empire) => withRival(e, { war: { since: 0 }, relation: -80 });
/** n frigates of yours over planet p in high orbit, as one fleet, all on slot `slot`. */
const fleetAt = (e: Empire, n: number, p: number, slot: number, from = 1): Empire =>
  groupLoose(e.galaxy, { ...e, warships: [...e.warships, ...Array.from({ length: n }, (_, i) => ({ ...newWarship(from + i, sysOf(p), p, 1), slot }))] }, false);
const ship = (id: number, p: number, slot: number, layer: 0 | 1 = 1): Warship => ({ ...newWarship(id, sysOf(p), p, layer), slot });
const slotsOf = (ws: readonly Warship[]) => ws.map((w) => w.slot!);
const n0 = (e: Empire, a: number) => colonyOn(e, a)!.state.blocks.length;

test("cover: each ship covers a few blocks either side of its slot (not the opposite lane), wider in high orbit and for bigger hulls", () => {
  const n = 24;
  const low = coverMask([ship(1, 0, 0, 0)], n), high = coverMask([ship(1, 0, 0, 1)], n);
  const r = SHIP_CLASSES.frigate.cover;
  assert.equal(low.filter(Boolean).length, 2 * r[0] + 1, "low: its slot, either side");
  assert.equal(high.filter(Boolean).length, 2 * r[1] + 1, "high orbit covers wider");
  assert.ok(low[0] && !low[12], "the opposite block is open");
  const bs = coverMask([{ ...ship(2, 0, 0, 1), cls: "battleship" }], n);
  assert.ok(bs.filter(Boolean).length > high.filter(Boolean).length, "a battleship covers more");
});

test("a blockade holds once it seals the colony's land, and only from low orbit if low orbit seals it alone", () => {
  const { e, a } = richColony();
  const st = colonyOn(e, a)!.state, n = st.blocks.length;
  const one = sieges(e.colonies, [], [ship(1, a, 0, 1)]);
  const land = st.blocks.map((b, i) => (b.owned ? i : -1)).filter((i) => i >= 0);
  const sealedBy = (ws: Warship[]) => { const m = coverMask(ws, n); return land.every((i) => m[i]); };
  assert.equal(one.has(a), sealedBy([ship(1, a, 0, 1)]), "a lone ship leaves gaps (unless the land is tiny)");
  // enough ships in high orbit, spread out: sealed from high orbit
  const ring = Array.from({ length: n }, (_, i) => ship(10 + i, a, i, 1));
  assert.equal(sieges(e.colonies, [], ring).get(a), 1);
  // the same in low orbit: the deepest blockade
  assert.equal(sieges(e.colonies, [], ring.map((w) => ({ ...w, layer: 0 as const }))).get(a), 0);
  // a defender that covers a block back keeps the ring from being sealed
  assert.ok(!sieges(e.colonies, [ship(99, a, land[0], 1)], ring).has(a));
});

test("battle at the edges: only ships within reach of an enemy fire and take hits", () => {
  const p = 0, n = 24;
  // your line of 6 frigates spread round the ring, their stack of 3 on slot 0
  const mine = [0, 4, 8, 12, 16, 20].map((s, i) => ship(1 + i, p, s, 1)), theirs = [100, 101, 102].map((id) => ship(id, p, 0, 1));
  const res = battle(mine, theirs, new Set(), new Set(), () => n);
  const f = res.fights[0];
  assert.ok(f, "a fight at the edge");
  const r = SHIP_CLASSES.frigate.cover[1];
  const engaged = f.a.filter((x) => x.foes?.length).map((x) => x.slot!);
  assert.deepEqual(engaged.sort((x, y) => x - y), [0, 4, 8, 12, 16, 20].filter((s) => ringDist(n, s, 0) <= r).sort((x, y) => x - y), "only your ships within reach of their stack fire");
  assert.ok(f.a.filter((x) => x.dmg > 0).every((x) => ringDist(n, x.slot!, 0) <= r), "and only those are hit");
  // without a ring size everyone reaches everyone (the old whole-fleet battle)
  assert.equal(battle(mine, theirs, new Set(), new Set()).fights[0].a.filter((x) => x.foes?.length).length, 6);
  // nobody in reach: no battle at all
  assert.equal(battle([ship(1, p, 12, 1)], theirs, new Set(), new Set(), () => n).fights.length, 0);
});

test("high orbit: a fleet is always one stack; with nobody to fight it holds", () => {
  let { e, a } = richColony();
  const n = n0(e, a);
  e = fleetAt(e, 4, a, 3);
  for (let k = 0; k < 3; k++) e = berth(e, true);
  assert.deepEqual(slotsOf(e.warships), [3, 3, 3, 3]);
  assert.ok(highPosts(e, a).every((p) => p.role === "hold"));
  // a fleet split over slots (an old save) closes up on its first ship
  e = berth({ ...e, warships: e.warships.map((w, i) => ({ ...w, slot: (3 + i) % n })) }, true);
  assert.equal(new Set(slotsOf(e.warships)).size, 1);
  // a step is at most speedOf(n) slots, the short way round
  assert.equal(stepToward(n, 0, Math.floor(n / 2) - 1), speedOf(n));
  assert.equal(stepToward(n, 0, n - 1), n - 1);
});

test("Blockade stance: the fleet spreads evenly round high orbit and holds there", () => {
  let { e, a } = richColony();
  const n = n0(e, a);
  e = fleetAt(e, 4, a, 3);
  e = setStance(e, e.navy[0].id, "blockade");
  for (let k = 0; k < 5; k++) e = berth(e, true);
  const done = slotsOf(e.warships).sort((x, y) => x - y), gaps = done.map((s, i) => ringDist(n, s, done[(i + 1) % 4]));
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `evenly: ${done} on ${n}`);
  assert.ok(done.includes(3), "the first ship holds where it was, so the spread doesn't drift");
  assert.ok(highPosts(e, a).every((p) => p.role === "blockade" && p.to === p.from), "and holds");
});

test("Auto: the stack closes on the enemy stack until in reach (both sides); ships that came in this month hold", () => {
  let { e, a } = richColony();
  const n = n0(e, a), c = (Math.floor(n / 2) + 2) % n;
  e = atWar(fleetAt(e, 4, a, 0));
  e = withRival(e, { warships: [200, 201].map((id) => ship(id, a, c, 1)) });
  const posts = highPosts(e, a).filter((p) => p.side === "player"), r = SHIP_CLASSES.frigate.cover[1];
  assert.ok(posts.every((p) => p.role === "engage"));
  assert.equal(new Set(posts.map((p) => p.to)).size, 1, "as one stack");
  assert.equal(ringDist(n, posts[0].to, c), r, "just within reach of theirs");
  assert.ok(highPosts(e, a).filter((p) => p.side !== "player").every((p) => p.role === "engage" && ringDist(n, p.to, 0) === r), "they close on yours too");
  const moved = berth(e, true);
  assert.equal(new Set(slotsOf(moved.warships)).size, 1);
  assert.ok(ringDist(n, moved.warships[0].slot!, 0) <= speedOf(n), "a step at a time");
  // in reach already: it stays put
  const near = withRival(e, { warships: [200, 201].map((id) => ship(id, a, r, 1)) });
  assert.ok(highPosts(near, a).filter((p) => p.side === "player").every((p) => p.to === 0));
  // ships that just came in stay where they came in this month
  const fresh = berth({ ...e, warships: e.warships.map((w) => ({ ...w, came: 5 })) }, true);
  assert.deepEqual(slotsOf(fresh.warships), slotsOf(e.warships));
  assert.ok(fresh.warships.every((w) => w.came === undefined), "and forget where they came from");
});

test("Auto after winning: the stack goes to meet an enemy fleet where it comes in", () => {
  let { e, a } = richColony();
  e = atWar({ ...e, known: e.galaxy.systems.map((_, i) => i) });
  const n = n0(e, a), home = sysOf(a);
  const from = e.galaxy.systems.map((_, i) => i).find((s) => s !== home && pathBetween(e.galaxy, s, home).length === 2)!;
  e = fleetAt(e, 6, a, 0);
  // one enemy frigate due next month from the next system
  const comer: Warship = { ...newWarship(300, from), to: home, depart: e.month - 1, arrive: e.month + 2, path: [from, home], dest: a, destLayer: 1 };
  e = withRival(e, { warships: [comer] });
  const inc = incoming(e, "player", a);
  assert.equal(inc.length, 1);
  assert.equal(inc[0].slot, entrySlot(e.galaxy, n, a, from));
  const posts = highPosts(e, a).filter((p) => p.side === "player");
  assert.ok(posts.every((p) => p.role === "intercept" && p.to === inc[0].slot), "the whole stack, to where it comes in");
  // it comes in where the lane points, and meets the group there
  let t = berth(berth(e, true), true), fight;
  for (let k = 0; k < 3 && !fight; k++) { t = tickEmpire(t); fight = t.battles?.find((b) => b.planet === a); }
  assert.ok(fight, "a battle where it came in");
  assert.ok(fight!.theirs.every((f) => f.slot === inc[0].slot));
  assert.ok(fight!.mine.filter((f) => f.foes?.length).every((f) => ringDist(n, f.slot!, inc[0].slot) <= SHIP_CLASSES.frigate.cover[1]));
});

test("sight: half the planet from high orbit, a strip from low; nobody fires past what it sees", () => {
  const p = 0, n = 12;
  assert.equal(sightOf(n, 1), Math.floor(n * SIGHT.high));
  assert.equal(sightOf(n, 0), SIGHT.low);
  const seen = sightMask([ship(1, p, 0, 1)], n);
  assert.equal(seen.filter(Boolean).length, 2 * sightOf(n, 1) + 1, "about half the ring");
  assert.ok(seen[0] && !seen[6], "not the far side");
  // a cruiser reaches 4 slots in high orbit but sees only 3 of a ring of 12
  const c = { ...ship(2, p, 0, 1), cls: "cruiser" as const };
  assert.ok(SHIP_CLASSES.cruiser.cover[1] > sightOf(n, 1));
  assert.ok(inRange(n, c, ship(3, p, 3, 1)) && !inRange(n, c, ship(4, p, 4, 1)));
});

test("battleships fire a salvo every few months, at the heaviest enemy anywhere over the planet", () => {
  const p = 0, n = 24, every = SHIP_CLASSES.battleship.salvo!;
  const bb = { ...ship(1, p, 0, 1), cls: "battleship" as const, hp: SHIP_CLASSES.battleship.hp };
  // the enemy across the planet, far out of anyone's sight
  const far = [ship(100, p, 12, 1), { ...ship(101, p, 12, 1), cls: "cruiser" as const, hp: SHIP_CLASSES.cruiser.hp }];
  const months = [...Array(every).keys()].map((m) => battle([bb], far, new Set(), new Set(), () => n, m));
  const fired = months.filter((r) => r.fights.length);
  assert.equal(fired.length, 1, "one salvo every few months, nothing in between");
  const f = fired[0].fights[0];
  assert.ok(f.a[0].salvo, "marked for the show");
  assert.deepEqual(f.b.filter((x) => x.dmg > 0).map((x) => x.what), ["cruiser"], "the heaviest hull takes it");
  assert.equal(f.b.find((x) => x.what === "cruiser")!.dmg, Math.min(SHIP_CLASSES.cruiser.hp, SHIP_CLASSES.battleship.attack * WAR.pace * every), "months of fire at once");
});
