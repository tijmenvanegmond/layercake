import { test } from "node:test";
import assert from "node:assert/strict";
import { aiRecruit } from "./ai.ts";
import { CLIFF, GROUND, POP, SHARED } from "./data.ts";
import { armyFood } from "./economy.ts";
import { larder } from "./logistics.ts";
import { check, economy, hoverOver, newGame, settle, TERRAIN_BY_ID, tick } from "./engine.ts";
import { boardAll, bombarding, breaching, buildWarship, checkBuildWarship, checkDrop, checkSend, colonyOn, dropOdds, dropTargets, exposedAt, landersOf, orderDrop, othersOn, sendShip, shellingOf, tickEmpire, withColony } from "./empire.ts";
import { members, sendFleet } from "./navy.ts";
import type { Drop, Empire } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { armyStrength, beaten, checkRecruit, flip, checkMove, recruit, fightMods, flakLosses, freeSites, garrisonCap, groundOrders, march, muster, musterSite, nextTarget, orderMove, raise, mergeStacks, routeOf, shell, shellsOf, splitStack, shieldOf, standDown, stepCost, strength, takeLosses, walkCost, trainingOn, cancelRecruit, TROOP_BY_ID, climbs, mechTarget } from "./ground.ts";
import type { GroundEvent } from "./ground.ts";
import { borders, freeLand, holders, syncRing } from "./shared.ts";
import type { GameState } from "./types.ts";
import { newWarship } from "./war.ts";
import { commandGround, dropAll, flatRing, fly, richColony, troopsDown, troopsOver, withShipyard, withShip } from "./testkit.ts";

const ring = flatRing;
/** You (city on 0) and the Veyl (city on 5) on one ring of 10: you hold 8..2, they hold 3..7. */
const pair = () => syncRing([{ by: "player", state: ring([0]) }, { by: "veyl", state: ring([5]) }]);

test("shared ring: each side sees the other's land as theirs, and borders stop where they meet", () => {
  const [you, them] = pair();
  assert.deepEqual(you.blocks.map((b) => (b.holder ? "V" : b.owned ? "Y" : ".")).join(""), "YYYVVVVVYY");
  assert.deepEqual(them.blocks.map((b) => (b.holder ? "P" : b.owned ? "V" : ".")).join(""), "PPPVVVVVPP");
  assert.equal(you.blocks[5].district, "city", "you see their city");
  assert.equal(check(you, { kind: "district", id: "farm", block: 4 }), "Held by enemy troops");
  assert.equal(economy(you).workersSupply, economy(ring([0])).workersSupply, "their city houses none of your workers");
  assert.deepEqual([...borders([{ by: "player", state: you }, { by: "veyl", state: them }])], [["player|veyl", 2]]);
  // a bigger city can't push its border into their land
  const grown = settle({ ...you, blocks: you.blocks.map((b, i) => (i === 0 ? { ...b, level: 3, border: 4 } : b)) });
  assert.equal(grown.blocks[3].owned, false);
  assert.equal(freeLand([{ by: "player", state: you }, { by: "veyl", state: them }], 10), 0);
});

test("two new claims on one block: a district beats bare reach", () => {
  const a = ring([0]), b = ring([4]);
  // both reach block 2 (0+2 and 4-2): the Veyl farm there wins it
  const withFarm = settle({ ...b, blocks: b.blocks.map((x, i) => (i === 2 ? { ...x, district: "farm" } : x)) });
  const who = holders([{ by: "player", state: a }, { by: "veyl", state: withFarm }]);
  assert.equal(who[2], 1);
  assert.equal(who[1], 0);
});

test("cities raise units up to their cap", () => {
  let s = ring([0]);
  assert.equal(garrisonCap(s), GROUND.cap);
  for (let k = 0; k < 40; k++) s = raise(s);
  assert.equal(s.units, GROUND.cap);
});

const war = () => true;
/** A month of ground war on the pair: stacks march, then the two views sync. */
function month(you: GameState, them: GameState): [GameState, GameState, GroundEvent[]] {
  const r = march([{ by: "player", state: you }, { by: "veyl", state: them }], war);
  const [a, b] = syncRing([{ by: "player", state: r.views[0].state }, { by: "veyl", state: r.views[1].state }]);
  return [a, b, r.events];
}

test("ground stacks: the garrison never attacks; a mustered stack walks, fights for each block, and takes the city", () => {
  let [you, them] = pair();
  you = { ...you, units: 30 }; them = { ...them, units: 2 };
  assert.deepEqual(nextTarget(you, "veyl"), { block: 3, cost: 1 });
  // the garrison alone does nothing
  for (let m = 0; m < 3; m++) [you, them] = month(you, them);
  assert.equal(you.blocks.filter((b) => b.owned).length, 5, "no automatic front");
  // muster at the city nearest the enemy, send it at their city
  assert.equal(musterSite(you), 0);
  you = muster(you, 30);
  assert.equal(you.units, 0);
  const id = you.stacks![0].id;
  assert.equal(checkMove(you, id, 5), null);
  you = orderMove(you, id, 5);
  let months = 0, fights = 0;
  while (!beaten(them) && months < 40) { let ev: GroundEvent[]; [you, them, ev] = month(you, them); fights += ev.length; months++; }
  assert.ok(beaten(them), "no city, no units");
  assert.ok(fights >= 3, "fought block by block");
  assert.equal(you.blocks[5].district, "city");
  assert.ok(you.blocks[5].owned && you.blocks[5].taken, "their city is yours, taken by force");
  assert.ok(months >= 5, "walk to the border, then three blocks, the city costing 2");
  assert.equal(you.stacks![0].block, 5, "the stack stands on the city it took");
  assert.equal(you.stacks![0].to, undefined, "arrived: no order left");
  // back on your land, a stack can stand down into the garrison
  you = standDown(you, you.stacks![0].id);
  assert.ok((you.units ?? 0) > 0 && !you.stacks);
});

test("ground stacks: a weaker stack is held off by the garrison; enemy stacks meet on open land; water stops a march", () => {
  let [you, them] = pair();
  you = muster({ ...you, units: 4 }, 4); them = { ...them, units: 20 };
  you = orderMove(you, you.stacks![0].id, 3);
  for (let m = 0; m < 6; m++) [you, them] = month(you, them);
  assert.ok(!you.blocks[3].owned, "their garrison holds the block");
  assert.ok(armyStrength(you) < 4, "and wears the stack down");
  // two stacks on free land: the bigger one wins the block it walks into
  let a = ring([0], 10), b = ring([6], 10);
  a = settle({ ...a, blocks: a.blocks.map((x) => ({ ...x, border: 0 })) }); b = settle({ ...b, blocks: b.blocks.map((x) => ({ ...x, border: 0 })) });
  [a, b] = syncRing([{ by: "player", state: a }, { by: "veyl", state: b }]);
  a = { ...a, stacks: [{ id: 1, block: 2, units: 12, troops: {}, to: 3 }] }; b = { ...b, stacks: [{ id: 1, block: 3, units: 3, troops: {} }] };
  for (let m = 0; m < 4; m++) [a, b] = month(a, b);
  assert.equal(a.stacks![0].block, 3, "walked in");
  assert.ok(!b.stacks || b.stacks.every((x) => x.block !== 3), "theirs fell back or fell");
  // open water is slow going: the long way round can be quicker
  const wet = { ...a, blocks: a.blocks.map((x, i) => (i === 1 ? { ...x, terrain: "water" } : x)) };
  assert.equal(walkCost(wet.blocks, 0, 1), 1 + GROUND.water);
  assert.deepEqual(routeOf(wet.blocks, 0, 2), [1, 2], "two blocks with a wade beat eight");
  const sea = { ...a, blocks: a.blocks.map((x, i) => (i >= 1 && i <= 3 ? { ...x, terrain: "water" } : x)) };
  assert.deepEqual(routeOf(sea.blocks, 0, 4), [9, 8, 7, 6, 5, 4], "three blocks of sea: round the other way");
  assert.equal(checkMove(sea, sea.stacks![0].id, 2), null, "troops may wade out onto the sea");
  assert.equal(walkCost(wet.blocks, 0, 9), 1);
});

test("artillery shells enemy troops next door: stacks first, else the garrison; range, cliffs, domes, peace", () => {
  const [you0, them0] = pair(); // you hold 8..2, the Veyl 3..7
  const views = (you: GameState, them: GameState) => [{ by: "player", state: you }, { by: "veyl", state: them }];
  const guns = { ...you0, stacks: [{ id: 1, block: 2, units: 4, troops: { artillery: 2 } }] };
  // their stack on block 3, next door: the guns hit it (2 guns x shell), not the garrison
  let them: GameState = { ...them0, units: 10, stacks: [{ id: 7, block: 3, units: 6, troops: {} }] };
  let sh = shellsOf(views(guns, them), war);
  assert.deepEqual(sh, [{ by: "player", foe: "veyl", from: 2, block: 3, guns: 2, power: 2 * GROUND.artillery.shell, stack: 7 }]);
  let r = shell(views(guns, them), war);
  assert.equal(r.views[1].state.stacks![0].units, 6 - 2 * GROUND.artillery.shell);
  assert.equal(r.views[1].state.units, 10, "the garrison is spared while troops stand in reach");
  // no troops in reach: the garrison holding block 3 takes the shells (softened before an assault)
  them = { ...them0, units: 10 };
  r = shell(views(guns, them), war);
  assert.equal(r.views[1].state.units, 10 - 2 * GROUND.artillery.shell);
  // range: two blocks off is out of reach, until Ground Forces
  const back = { ...guns, stacks: [{ id: 1, block: 1, units: 4, troops: { artillery: 2 } }] };
  assert.equal(shellsOf(views(back, them), war).length, 0);
  assert.equal(shellsOf(views({ ...back, techs: [...back.techs, GROUND.artillery.rangeTech] }, them), war)[0]?.block, 3);
  // up a cliff: half as hard; from above: harder
  const up = (h: number) => (x: GameState) => ({ ...x, blocks: x.blocks.map((b, i) => (i === 3 ? { ...b, height: h } : b)) });
  assert.equal(shellsOf(views(up(1 + 2)(guns), up(3)(them)), war)[0].power, 2 * GROUND.artillery.shell * GROUND.artillery.cliff);
  assert.equal(shellsOf(views(up(0)(guns), up(0)(them)), war)[0].power, 2 * GROUND.artillery.shell * (1 + GROUND.artillery.high));
  // nothing lands under their Shield Dome
  const domed = { ...them, blocks: them.blocks.map((b, i) => (i === 4 ? { ...b, district: "military", building: "shield_dome", level: 1 } : b)) };
  assert.equal(shellsOf(views(guns, domed), war).length, 0);
  // the garrison's guns fire from its own land at enemy troops in reach, never at the other garrison
  const home = { ...you0, troops: { artillery: 1 } };
  assert.equal(shellsOf(views(home, { ...them0, units: 10 }), war).length, 0);
  sh = shellsOf(views(home, { ...them0, stacks: [{ id: 3, block: 3, units: 5, troops: {} }] }), war);
  assert.deepEqual(sh.map((x) => [x.from, x.block, x.stack]), [[2, 3, 3]]);
  // at peace: silence
  assert.equal(shellsOf(views(guns, them), () => false).length, 0);
  // the guns are a soft target: lost right after the infantry
  assert.deepEqual(takeLosses({ units: 0, troops: { artillery: 2, armor: 1 } }, GROUND.artillery.shell * 2 / 2).troops, { artillery: 1, armor: 1 });
});

test("split a stack (half, or the guns with an escort); the parts stay apart until merged", () => {
  let [you, them] = pair();
  you = { ...you, stacks: [{ id: 1, block: 1, units: 9, troops: { artillery: 2, armor: 1 } }] };
  const half = splitStack(you, 1, "half");
  assert.deepEqual(half.stacks!.map((x) => [x.units, x.troops]), [[5, { artillery: 1, armor: 1 }], [4, { artillery: 1 }]]);
  const guns = splitStack(you, 1, "guns");
  assert.deepEqual(guns.stacks!.map((x) => [x.block, x.units, x.troops]), [[1, 7, { armor: 1 }], [1, 2, { artillery: 2 }]]);
  // a month standing on the same block: still two stacks
  [you, them] = month(guns, them);
  assert.equal(you.stacks!.length, 2, "not merged back");
  // the guns stay back while the rest marches off
  you = orderMove(you, 1, 2);
  [you, them] = month(you, them);
  assert.deepEqual(you.stacks!.map((x) => x.block).sort(), [1, 2]);
  assert.equal(you.stacks!.find((x) => x.block === 2)!.face, 1, "it faces the way it stepped");
  // walked back together and merged: one stack, everything in it
  you = orderMove(you, 1, 1);
  for (let m = 0; m < 2; m++) [you, them] = month(you, them);
  assert.equal(you.stacks!.find((x) => x.id === 1)!.face, -1, "and turned round on the way back");
  const one = mergeStacks(you, 1);
  assert.equal(one.stacks!.length, 1);
  assert.deepEqual([one.stacks![0].units, one.stacks![0].troops], [9, { armor: 1, artillery: 2 }]);
  // nothing to split off: a lone gun
  const lone = { ...you, stacks: [{ id: 1, block: 1, units: 0, troops: { artillery: 1 } }] };
  assert.equal(splitStack(lone, 1, "half"), lone);
});

test("regression: a stack worn below one whole soldier is gone, not left as a 0 on the ring", () => {
  let [you, them] = pair();
  // a big garrison holds block 3: your small stack bleeds until nothing whole is left
  you = { ...you, stacks: [{ id: 1, block: 2, units: 2, troops: {}, to: 3 }] }; them = { ...them, units: 40 };
  for (let m = 0; m < 6 && you.stacks; m++) [you, them] = month(you, them);
  assert.equal(you.stacks, undefined, "no stack left");
  assert.ok(armyStrength(you) < 1);
});

test("terrain in ground fights: forts, domes and cities hold; high ground and cliffs help the defender; the sea hurts the attacker", () => {
  const flat = ring([0]).blocks;
  assert.deepEqual(fightMods(flat, 2, 3, true).why, [], "flat open ground: even");
  const T = GROUND.terrain;
  const bunker = flat.map((b, i) => (i === 3 ? { ...b, district: "military", building: "bunker" } : b));
  const fort = fightMods(bunker, 2, 3, true);
  assert.equal(Math.round(fort.def * 100), Math.round((1 + 3 * T.fort) * 100), "military district 1 + bunker 2");
  assert.ok(fightMods(bunker, 2, 3, true, true).def < fort.def, "engineers breach half of it");
  assert.equal(fightMods(bunker, 2, 3, false).def, 1, "forts only count for the side that holds the block");
  const hill = flat.map((b, i) => (i === 3 ? { ...b, height: 3 } : b));
  const up = fightMods(hill, 2, 3, false);
  assert.ok(up.def > 1 + T.heightMax, "high ground and a cliff");
  assert.ok(up.why.some((w) => w.what === "Up a cliff"));
  assert.ok(fightMods(hill, 3, 2, false).atk > 1, "attacking downhill helps");
  const sea = flat.map((b, i) => (i === 2 ? { ...b, terrain: "water", district: null } : b));
  assert.equal(fightMods(sea, 2, 3, false).atk, T.water, "out of the sea");
  // the same 12 take open ground against 10, but not a bunker
  const go = (fix: (b: (typeof flat)[number]) => (typeof flat)[number]) => {
    let [you, them] = pair();
    const at3 = (st: GameState) => ({ ...st, blocks: st.blocks.map((b, i) => (i === 3 ? fix(b) : b)) });
    you = { ...at3(you), stacks: [{ id: 1, block: 2, units: 12, troops: {}, to: 3 }] }; them = { ...at3(them), units: 10 };
    for (let m = 0; m < 8; m++) [you, them] = month(you, them);
    return you.blocks[3].owned;
  };
  assert.ok(go((b) => b), "open ground falls");
  assert.ok(!go((b) => ({ ...b, height: 3, district: "military", building: "bunker" })), "a bunker on a cliff holds");
});

test("stacks still walk on a ring you hold alone", () => {
  let { e, a } = richColony();
  let s: GameState = { ...colonyOn(e, a)!.state, units: 8 };
  s = muster(s, 4);
  const at = s.stacks![0].block, n = s.blocks.length, to = (at + 2) % n;
  e = withColony(e, a, orderMove(s, s.stacks![0].id, to));
  for (let m = 0; m < 12; m++) e = tickEmpire(e);
  assert.equal(colonyOn(e, a)!.state.stacks?.[0].block, to);
});

test("rival ground orders: they muster part of the garrison and only attack with the edge", () => {
  let [you, them] = pair();
  you = { ...you, units: 3 }; them = { ...them, units: 10 };
  const views = () => [{ by: "player", state: you }, { by: "veyl", state: them }];
  them = groundOrders(views(), "veyl", war);
  assert.equal(them.units, 4, "kept 40% home");
  assert.equal(them.stacks![0].units, 6);
  assert.equal(them.stacks![0].to, 3, "closes in on your nearest block, stopping at the border");
  // at the border: in only with the edge (your garrison of 3 is outmatched by 6, 30 is not)
  them = { ...them, units: 0, stacks: [{ ...them.stacks![0], block: 3, to: undefined }] };
  assert.equal(groundOrders(views(), "veyl", war).stacks![0].to, 2);
  you = { ...you, units: 30 };
  const held = groundOrders(views(), "veyl", war);
  assert.equal(held.stacks!.find((x) => x.to !== undefined), undefined);
});

/** You and the first rival, landed side by side on its home planet. */
function sideBySide(pact = false): { e: Empire; planet: number } {
  let { e } = richColony();
  const r = e.rivals[0], planet = r.colonies[0].planet;
  e = { ...withShip(e), known: [...e.known, sysOf(planet)], rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: 60, pact } : x)) };
  assert.equal(checkSend(e, planet), null, "you can settle beside them");
  e = fly(sendShip(e, planet));
  let s = colonyOn(e, planet)!.state;
  assert.ok(s.blocks.some((b) => b.holder === r.id), "you see their land from orbit");
  for (let i = 0; i < 15 && i < s.blocks.length; i += 5) s = { ...s, blocks: s.blocks.map((b, k) => (Math.abs(k - i) <= 2 ? { ...b, vision: Math.max(b.vision, 1) as 0 | 1 | 2 } : b)) };
  const site = s.blocks.findIndex((b, k) => !check(hoverOver(s, k), { kind: "land", block: k }));
  assert.ok(site >= 0);
  const theirs = s.blocks.findIndex((b) => b.holder);
  assert.equal(check(hoverOver(s, theirs), { kind: "land", block: theirs }), "Held by enemy troops");
  e = withColony(e, planet, { ...s, phase: "colony", blocks: s.blocks.map((b, k) => (k === site ? { ...b, district: "city", level: 1, border: 0 } : b)) });
  e = withColony(e, planet, settle(colonyOn(e, planet)!.state));
  return { e, planet };
}

test("settle beside a rival on its planet: both views agree on who holds what", () => {
  let { e, planet } = sideBySide();
  for (let m = 0; m < 3; m++) e = tickEmpire(e);
  const you = colonyOn(e, planet)!.state, them = othersOn(e, planet)[0].state;
  you.blocks.forEach((b, i) => {
    if (b.owned) assert.equal(them.blocks[i].holder, "player", `block ${i}`);
    if (them.blocks[i].owned) assert.equal(b.holder, e.rivals[0].id, `block ${i}`);
  });
  assert.ok(e.news.some((n) => /shared/.test(n.text)));
});

test("shared borders: a pact trades research across them, no pact breeds tension", () => {
  for (const pact of [false, true]) {
    let { e, planet } = sideBySide(pact);
    // grow your city until the borders meet
    const s = colonyOn(e, planet)!.state;
    e = withColony(e, planet, settle({ ...s, blocks: s.blocks.map((b) => (b.district === "city" && !b.holder ? { ...b, level: 4, border: 9 } : b)) }));
    const views = [{ by: "player", state: colonyOn(e, planet)!.state }, ...othersOn(e, planet)];
    const edges = borders(views).get(["player", e.rivals[0].id].sort().join("|")) ?? 0;
    assert.ok(edges > 0, "borders touch");
    const before = e.rivals[0].relation;
    const e2 = tickEmpire(e);
    if (pact) assert.ok(e2.rivals[0].relation >= before);
    else assert.ok(e2.rivals[0].relation <= before - SHARED.tension * edges + 0.001);
  }
});

test("at peace, colonies sharing a planet don't fight", () => {
  let { e, planet } = sideBySide();
  e = withColony(e, planet, { ...colonyOn(e, planet)!.state, units: 50 });
  const theirs = othersOn(e, planet)[0].state.blocks.filter((b) => b.owned).length;
  for (let m = 0; m < 6; m++) e = tickEmpire(e);
  assert.ok(othersOn(e, planet)[0].state.blocks.filter((b) => b.owned).length >= theirs);
});

/** You at war with the first rival, with a fleet holding its home orbit and plenty of goods. */
const withRival = (e: Empire, planet: number, state: GameState): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) } : r)) });
function siege(): { e: Empire; a: number; target: number } {
  let { e, a } = richColony();
  // a grown home: a level-4 city with a farm and a generator, full of pops, with a big standing garrison (troop ships draw on it first, then on the pops)
  const home = colonyOn(e, a)!.state;
  const spots = home.blocks.map((b, i) => (b.owned && !b.district ? i : -1)).filter((i) => i >= 0).slice(0, 2);
  // and a military district (where armies are recruited) on the next block out, inside the grown city's reach
  const ci = home.blocks.findIndex((b) => b.district === "city"), n = home.blocks.length;
  const mil = [2, 3, -2, -3].map((d) => (ci + d + n) % n).find((i) => !spots.includes(i) && home.blocks[i].terrain !== "water" && !home.blocks[i].district)!;
  const blocks = home.blocks.map((b, i) => (b.district === "city" ? { ...b, level: 4 } : spots.includes(i) ? { ...b, district: i === spots[0] ? "farm" : "energy" }
    : i === mil ? { ...b, owned: true, district: "military", level: 1 } : b));
  e = withColony(e, a, { ...home, blocks, pops: 10, units: 60 });
  const r = e.rivals[0], target = r.colonies[0].planet;
  e = { ...e, known: [...e.known, sysOf(target)], warships: [0, 1, 2, 3, 4].map((i) => newWarship(i + 900, sysOf(target), target, 0)),
    rivals: e.rivals.map((x, i) => (i === 0 ? { ...x, met: true, relation: -90, war: { since: e.month }, warships: [] } : x)) };
  return { e: tickEmpire(e), a, target };
}

test("you can invade an enemy colony whose orbit you hold: a beachhead, then the planet", () => {
  let { e, a, target } = siege();
  const drops: Drop[] = [];
  let held = false;
  assert.equal(e.rivals[0].colonies[0].state.blockaded, true);
  const mil = colonyOn(e, a)!.state.blocks.findIndex((b) => b.district === "military");
  let m = 0;
  for (; m < 200 && e.rivals[0].colonies.some((c) => c.planet === target); m++) {
    // by hand: recruit on the military district, build transports, board, fly over, wait for two loads, drop
    const home = colonyOn(e, a)!.state;
    if (!checkRecruit(home, mil)) e = withColony(e, a, recruit(home, mil));
    if (!e.yards.length && e.warships.filter((w) => w.cls === "transport").length < 2 && !checkBuildWarship(e, a, "transport")) e = buildWarship(e, a, "transport");
    e = boardAll(e, a);
    const group = e.navy.find((f) => members(e.warships, f.id).every((w) => w.cls === "transport" && w.to === undefined && w.planet === a && w.load));
    if (group) e = sendFleet(e, group.id, sysOf(target), target, 1);
    const empty = e.navy.find((f) => members(e.warships, f.id).every((w) => w.cls === "transport" && w.to === undefined && w.planet === target && !w.load));
    if (empty) e = sendFleet(e, empty.id, sysOf(a), a, 1);
    e = tickEmpire(commandGround(e));
    if (landersOf(e).some((l) => l.planet === target && l.units >= 20)) e = dropAll(e);
    drops.push(...(e.drops ?? []));
    // troops pushed off every block wait for the next ship, which lands a new beachhead
    if (colonyOn(e, target)?.state.blocks.some((b) => b.taken)) held = true;
  }
  console.log("CONQ", m);
  assert.ok(held, "a beachhead");
  assert.ok(drops.length >= 1 && drops.every((d) => d.planet === target && d.by === "player" && d.lost >= 0 && d.lost <= d.units), "landings are recorded for the UI");
  assert.ok(colonyOn(e, target), "the planet is yours");
  assert.ok(!e.rivals[0].colonies.some((c) => c.planet === target));
  assert.ok(colonyOn(e, target)!.state.blocks.some((b) => b.district === "city" && b.owned));
  assert.ok(e.news.some((n) => /colony was conquered/.test(n.text)));
  const after = colonyOn(e, target)!.state;
  assert.ok(!after.stacks?.length, "no stacks left eating the new colony: they fill the garrison or board again");
  assert.ok((after.units ?? 0) > 0, "the garrison is filled from the invasion");
});

test("a rival holding your orbit sends troops by the same rules", () => {
  let { e, a } = richColony();
  const lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 }, warships: [0, 1, 2].map((k) => newWarship(500 + k, sysOf(a), a, 0)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots, pops: 10 }) })) } : r)) };
  for (let m = 0; m < 8 && !e.rivals[0].yards.some((y) => y.cls === "transport"); m++) e = tickEmpire(e);
  assert.ok(e.rivals[0].yards.some((y) => y.cls === "transport"), "it builds transports");
  // loads them at home and comes down on its own once they are over your planet
  let landed = false;
  for (let m = 0; m < 40 && !landed; m++) { e = tickEmpire(e); landed = (e.drops ?? []).some((d) => d.by === e.rivals[0].id && d.planet === a); }
  assert.ok(landed, "the rival dropped its troops");
});

test("a rival's landing brings its guns: they shell your land, and your garrison's guns shell back", () => {
  let { e, a } = richColony();
  const lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 }, warships: [0, 1, 2].map((k) => newWarship(500 + k, sysOf(a), a, 0)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots, pops: 10, troops: { artillery: 2 } }) })) } : r)) };
  e = withColony(e, a, { ...colonyOn(e, a)!.state, units: 30, troops: { artillery: 2 } });
  const by = e.rivals[0].id, fired = new Set<string>();
  for (let m = 0; m < 80 && fired.size < 2; m++) { e = tickEmpire(e); for (const sh of shellingOf(e, a)) fired.add(sh.by); }
  assert.ok(fired.has(by), "their guns came down with the troops and fire");
  assert.ok(fired.has("player"), "your garrison's guns fire back at their stack");
});

test("city defences shoot down landing troops: more with bigger cities and flak batteries, commandos never", () => {
  const s = newGame(3, 12, "continental");
  const at = (levels: number[], building: string | null = null) => ({ ...s, phase: "colony" as const,
    blocks: s.blocks.map((b, i) => (i < levels.length ? { ...b, owned: true, district: "city", level: levels[i], building: i === 0 ? building : null } : b)) });
  const lost = (st: GameState, n: number, t = {}) => flakLosses(st, n, t).lost;
  assert.equal(lost(at([]), 10), 0, "no cities, no flak");
  assert.ok(lost(at([1]), 10) <= lost(at([3, 3]), 10));
  assert.ok(lost(at([3, 3]), 10) >= 1);
  assert.equal(lost(at([5, 5, 5, 5, 5, 5]), 10), 5, "capped at half");
  assert.ok(lost(at([5, 5, 5, 5, 5, 5], "flak_battery"), 10) > 5, "batteries push past half");
  assert.ok(lost(at([3], "flak_battery"), 10) > lost(at([3]), 10));
  const f = flakLosses(at([5, 5, 5, 5, 5, 5]), 2, { commando: 4, armor: 2 });
  assert.equal(f.lost, 2, "commandos can't be hit: half of the 4 others");
  assert.equal(f.infantry, 2, "infantry is hit first");
});

test("troop types: strength, losses infantry first, armor pushes, engineers cross cliffs, bunkers and domes hold", () => {
  assert.equal(strength({ units: 4, troops: { armor: 2, engineer: 1, commando: 1 } }), 4 + 6 + 1 + 2);
  const hurt = takeLosses({ units: 2, troops: { armor: 2, engineer: 1 } }, 6);
  assert.equal(hurt.units, 0); assert.equal(hurt.troops?.engineer, 0); assert.equal(hurt.troops?.armor, 1);
  // a ring: you on 0-2, the enemy on 3-5; block 3 is up a cliff and has a bunker
  let you = newGame(3, 6, "continental");
  you = { ...you, phase: "colony", blocks: you.blocks.map((b, i) => ({ ...b, vision: 2, terrain: "plains", height: i === 3 ? 3 : 1, owned: i < 3, district: i === 0 ? "city" : null, level: i === 0 ? 1 : 0,
    holder: i >= 3 ? "osk" : undefined, building: i === 3 ? "bunker" : null })) };
  assert.equal(stepCost(you.blocks, 2, 3), 1 + GROUND.cliffExtra + 2, "cliff and bunker");
  assert.equal(stepCost(you.blocks, 2, 3, true), 1, "engineers ignore both");
  const domed = you.blocks.map((b, i) => (i === 4 ? { ...b, district: "city", level: 1, building: "shield_dome" } : b));
  assert.equal(stepCost(domed, 2, 3), 1 + GROUND.cliffExtra + 2 + 1, "a shield dome next door adds a month");
  // a dome on your own block works while its district is lit; switched off it is down (Tijmen 2026-12-12)
  const mine: GameState = { ...you, blocks: you.blocks.map((b, i) => (i === 1 ? { ...b, district: "military", level: 1, building: "shield_dome" } : b)) };
  assert.equal(shieldOf(mine, 1), 3, "a dome reaches 3 blocks either side");
  const dark: GameState = { ...mine, off: [1] };
  assert.equal(shieldOf(dark, 1), -1, "switched off: no dome");
  assert.equal(stepCost(dark, 3, 2), stepCost(mine, 3, 2) - 1, "and its month is gone");
  // Barracks make more room in the garrison
  const t: GameState = { ...you, blocks: you.blocks.map((b, i) => (i === 0 ? { ...b, building: "barracks" } : b)) };
  assert.ok(garrisonCap(t) > garrisonCap(you));
});

/** A ring of plains, all yours, with a military district on block 1 holding `buildings`, and plenty to recruit with. */
function barracksWorld(...ids: string[]): GameState {
  const s = newGame(3, 8, "continental"), lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  return { ...s, phase: "colony", pops: 40, stock: lots, orbitStock: lots, techs: ["war_mechs"],
    blocks: s.blocks.map((b, i) => ({ ...b, vision: 2, terrain: "plains", height: 1, owned: true, holder: undefined, district: i === 0 ? "city" : i === 1 ? "military" : null,
      level: i === 0 ? 5 : i === 1 ? 3 : 0, building: i === 1 ? ids[0] ?? null : null, building2: i === 1 ? ids[1] : undefined })) };
}

test("recruiting: buildings unlock units, orders queue on a district, cancelling pays back", () => {
  const bare = barracksWorld(), wf = barracksWorld("war_factory", "artillery_park");
  assert.equal(checkRecruit(bare, 1, "infantry"), null);
  assert.match(checkRecruit(bare, 1, "armor")!, /War Factory/);
  assert.match(checkRecruit({ ...wf, techs: [] }, 1, "mech")!, /Mech Walkers/);
  let s = recruit(recruit(wf, 1, "armor"), 1, "mech");
  assert.deepEqual(trainingOn(s, 1).map((x) => x.unit), ["armor", "mech"]);
  assert.equal(cancelRecruit(s, 1, 1).stock.alloys, wf.stock.alloys - TROOP_BY_ID.armor.recruit.cost.alloys!, "the mech's goods came back");
  for (let m = 0; m < TROOP_BY_ID.armor.recruit.months; m++) s = raise({ ...s, tick: s.tick + 1 });
  assert.deepEqual(s.stacks?.map((x) => [x.block, x.units, x.troops.armor]), [[1, 0, TROOP_BY_ID.armor.recruit.size]], "tanks first, alone");
  assert.equal(trainingOn(s, 1)[0].left, TROOP_BY_ID.mech.recruit.months, "the mech waited its turn");
  for (let m = 0; m < TROOP_BY_ID.mech.recruit.months; m++) s = raise({ ...s, tick: s.tick + 1 });
  assert.equal(s.stacks?.[0].troops.mech, 1);
  assert.equal(s.troops?.armor ?? 0, 0, "nothing drips into the garrison any more");
});

test("mechs: walk over cliffs alone, take a cliff's cover away, and take damage before they fall", () => {
  const mech = { units: 0, troops: { mech: 1 } };
  assert.ok(climbs(mech) && !climbs({ units: 5, troops: { mech: 1 } }), "infantry can't follow");
  const base = barracksWorld(), hill: GameState = { ...base, blocks: base.blocks.map((b, i) => ({ ...b, height: i === 3 ? 1 + CLIFF : 1 })) };
  assert.ok(walkCost(hill.blocks, 2, 3, climbs(mech)) < walkCost(hill.blocks, 2, 3));
  assert.ok(fightMods(hill, 2, 3, false, false, true).def < fightMods(hill, 2, 3, false).def);
  // damage adds up on it, month by month, and is mended
  let x: { units: number; troops: { mech?: number }; wear?: number } = mech;
  for (let k = 0; k < 7; k++) x = takeLosses(x, 1);
  assert.equal(x.troops.mech, 1); assert.equal(strength(x), 1);
  assert.equal(takeLosses(x, 1).troops.mech, 0);
  assert.equal(raise({ ...base, stacks: [{ id: 1, block: 2, units: 0, troops: { mech: 1 }, wear: 1 }] }).stacks![0].wear, 1 - GROUND.mend);
  // the damage is the mech's: guns that join it don't pay for it
  assert.equal(takeLosses({ units: 0, troops: { mech: 1, artillery: 4 }, wear: 5 }, 0.5).troops.artillery, 3);
  // detached from its escort, it climbs, and shells hit it twice as hard
  const s = splitStack({ ...base, stacks: [{ id: 1, block: 2, units: 6, troops: { mech: 1 }, wear: 2 }] }, 1, "mechs");
  assert.deepEqual(s.stacks!.map((y) => [y.units, y.troops.mech ?? 0, y.wear ?? 0]), [[6, 0, 0], [0, 1, 2]]);
  assert.equal(mechTarget(mech), GROUND.artillery.mech); assert.equal(mechTarget({ units: 9 }), 1);
});

test("rivals recruit what their buildings unlock, into the garrison, up to a few of each", () => {
  let s = barracksWorld("war_factory", "artillery_park");
  for (let m = 0; m < 60; m++) s = raise({ ...aiRecruit(s), tick: s.tick + 1, pops: 40 });
  s = aiRecruit(s);
  assert.deepEqual(s.troops, { artillery: 2, armor: 2, mech: 2 });
  assert.equal(s.stacks, undefined);
});

test("rivals at war fortify: defences and barracks go up", () => {
  let { e } = siege();
  // their cities scan past their borders, so before the war they may have spent their stock on an outpost: give them some to fortify with
  e = { ...e, rivals: e.rivals.map((x, i) => (i ? x : { ...x, colonies: x.colonies.map((c) => ({ ...c, state: { ...c.state, stock: { ...c.state.stock, minerals: c.state.stock.minerals + 300 } } })) })) };
  const DEF = ["bunker", "flak_battery", "war_factory", "barracks", "shield_dome", "commando_school"];
  const fortified = (x: Empire) => x.rivals[0].colonies.some((c) => c.state.blocks.some((b) => b.building && DEF.includes(b.building)) || c.state.queue.some((o) => (o.action.kind === "building" && DEF.includes(o.action.id)) || (o.action.kind === "district" && o.action.id === "military")));
  for (let m = 0; m < 24 && !fortified(e); m++) e = tickEmpire(e);
  assert.ok(fortified(e));
});

test("regression: a landing shot down to the last pod captures nothing and nothing 'falls'", () => {
  let { e, target } = siege();
  // heavy defences: flak batteries on big cities
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => (c.planet === target ? { ...c, state: { ...c.state,
    blocks: c.state.blocks.map((b) => (b.owned && !b.holder ? { ...b, level: b.district === "city" ? 8 : b.level, building: "flak_battery" } : b)) } } : c)) } : r)) };
  e = { ...e, warships: e.warships.map((w) => ({ ...w, layer: 1 as const })) }; // no cover from low orbit
  e = troopsDown(e, target, 1);
  const before = e.news.length;
  e = tickEmpire(e);
  const d = (e.drops ?? []).find((x) => x.planet === target)!;
  assert.ok(d && d.lost === 1 && d.units === 1, "the one pod was shot down");
  assert.ok(!colonyOn(e, target), "no beachhead");
  assert.ok(e.rivals[0].colonies.some((c) => c.planet === target), "their colony stands");
  const fresh = e.news.slice(before).map((n) => n.text).join(" | ");
  assert.match(fresh, /shot down/);
  assert.doesNotMatch(fresh, /fell|conquered|landed 0/);
});

test("regression: a beachhead wiped out says so, not that a colony fell", () => {
  let { e, target } = siege();
  // their colony is strong on the ground; two of your troops get through and are wiped out
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => (c.planet === target ? { ...c, state: { ...c.state, units: 40 } } : c)) } : r)) };
  e = troopsDown(e, target, 3);
  const before = e.news.length;
  for (let m = 0; m < 12; m++) e = tickEmpire(e);
  const fresh = e.news.slice(before).map((n) => n.text).join(" | ");
  assert.ok(!colonyOn(e, target), "the beachhead is gone");
  assert.match(fresh, /landing force was wiped out/);
  assert.doesNotMatch(fresh, /colony fell/);
});

test("rivals wait after a failed landing before sending troops again", () => {
  let { e, a } = richColony();
  const lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, met: true, relation: -90, war: { since: 0 }, invadeAfter: e.month + 12, warships: [0, 1, 2].map((k) => newWarship(500 + k, sysOf(a), a, 0)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots }) })) } : r)) };
  for (let m = 0; m < 8; m++) { e = tickEmpire(e); assert.ok(!e.rivals[0].yards.some((y) => y.cls === "transport"), `month ${m}: still waiting`); }
});

test("regression: one line for a landing beaten as it touches down, and no troops linger off the ring", () => {
  let { e, target } = siege();
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((c) => (c.planet === target ? { ...c, state: { ...c.state, units: 40 } } : c)) } : r)) };
  e = troopsDown(e, target, 9);
  for (let m = 0; m < 12; m++) {
    const before = e.news.length;
    e = tickEmpire(e);
    const month = e.news.slice(before).map((n) => n.text);
    if (month.some((t) => /wiped out/.test(t))) assert.ok(!month.some((t) => /landed|took/.test(t)), month.join(" | "));
    const c = colonyOn(e, target);
    assert.ok(!c || c.state.blocks.some((b) => b.owned && !b.holder), `month ${m}: a foothold with no land left is gone`);
  }
  assert.ok(!colonyOn(e, target));
  assert.doesNotMatch(e.news.map((n) => n.text).join(" | "), /colony fell/);
});

test("regression: a foothold that took a city and was then thrown back is a failed landing, not a fallen colony", () => {
  let { e, target } = siege();
  e = troopsDown(e, target, 6);
  e = tickEmpire(e);
  const c = colonyOn(e, target)!;
  assert.ok(c && c.state.beachhead, "landed");
  assert.ok(c.state.stacks?.length && !c.state.units, "the landed troops stand on the ring as a stack");
  // say the foothold holds a city now; then the defenders rally and throw it back
  e = withColony(e, target, { ...c.state, units: 0, troops: {}, blocks: c.state.blocks.map((b) => (b.owned && !b.holder ? { ...b, district: "city", level: 1 } : b)) });
  e = { ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, colonies: r.colonies.map((x) => (x.planet === target ? { ...x, state: { ...x.state, units: 80 } } : x)) } : r)) };
  const before = e.news.length;
  for (let m = 0; m < 40 && colonyOn(e, target); m++) e = tickEmpire(e);
  const fresh = e.news.slice(before).map((n) => n.text).join(" | ");
  assert.ok(!colonyOn(e, target), "thrown back: " + fresh);
  assert.match(fresh, /landing force was wiped out/);
  assert.doesNotMatch(fresh, /colony fell/);
});

test("armies wait aboard their transports in high orbit until you pick a block; low-orbit cover and bombardment, transports shot at", () => {
  let { e, target } = siege();
  const theirs = () => e.rivals[0].colonies.find((c) => c.planet === target)!.state;
  // a loaded transport over the planet waits: nothing lands on its own
  e = tickEmpire(troopsOver(e, target, 10));
  assert.equal(landersOf(e).length, 1);
  assert.equal(landersOf(e)[0].units, 10);
  assert.ok(!colonyOn(e, target) && !(e.drops ?? []).length, "waiting, not landed");
  // more transports there: one army
  e = tickEmpire(troopsOver(e, target, 20));
  assert.equal(landersOf(e).length, 1);
  assert.equal(landersOf(e)[0].units, 20);
  assert.equal(landersOf(e)[0].ships.length, 2);
  // cover: ships in low orbit cut the share shot down; with them in high instead, more is lost
  const covered = dropOdds(e, target).share;
  const bare = dropOdds({ ...e, warships: e.warships.map((w) => ({ ...w, layer: 1 as const })) }, target).share;
  assert.ok(covered < bare, `cover helps: ${covered} < ${bare}`);
  // pick a block: cities and our own nonsense are refused, a drop site is fine
  const sites = dropTargets(e, target);
  const city = theirs().blocks.findIndex((b) => b.owned && b.district === "city");
  assert.ok(city >= 0 && !sites.includes(city));
  assert.ok(checkDrop(e, target, city));
  const pick = sites[sites.length - 1];
  e = orderDrop(e, target, pick);
  e = tickEmpire(e);
  const d = (e.drops ?? []).find((x) => x.planet === target)!;
  assert.ok(d && d.block === pick, "came down where you picked");
  assert.ok(colonyOn(e, target)?.state.blocks[pick].owned, "the beachhead is that block");
  assert.equal(landersOf(e).length, 0);
  assert.equal(e.warships.filter((w) => w.cls === "transport").length, 2, "the empty transports stay in orbit");
  // bombardment from low orbit wears their troops down
  const fresh = siege().e;
  let b: Empire = { ...fresh, warships: fresh.warships.map((w) => ({ ...w, layer: 0 as const })) }; // low orbit (siege() already parks them there)
  b = withRival(b, target, { ...fresh.rivals[0].colonies.find((c) => c.planet === target)!.state, units: 20 });
  assert.ok(bombarding(b, target));
  const t0 = strength(b.rivals[0].colonies.find((c) => c.planet === target)!.state);
  b = tickEmpire(b);
  const t1 = strength(b.rivals[0].colonies.find((c) => c.planet === target)!.state);
  assert.ok(t1 < t0, `bombarded: ${t1} < ${t0}`);
  // waiting in high orbit next to enemy warships, unescorted: the transports are shot down with the troops aboard
  let x: Empire = troopsOver({ ...fresh, warships: [],
    rivals: fresh.rivals.map((r, i) => (i === 0 ? { ...r, warships: [77, 78].map((id) => newWarship(id, sysOf(target), target, 1)) } : r)) }, target, 30);
  assert.ok(exposedAt(x, target));
  for (let k = 0; k < 6; k++) x = tickEmpire(x);
  assert.ok((landersOf(x)[0]?.units ?? 0) < 30, "transports lost, and the troops aboard");
  assert.ok(x.news.some((n) => /went down with their transports/.test(n.text)));
});

test("troops can drop on free land beside an enemy colony, not on water or blocked ground", () => {
  let { e, target } = siege();
  const theirs = () => e.rivals[0].colonies.find((c) => c.planet === target)!.state;
  e = troopsOver(e, target, 30);
  const free = freeSites(theirs());
  assert.ok(free.length, "the siege planet has free land");
  for (const i of free) assert.ok(!theirs().blocks[i].owned && theirs().blocks[i].terrain !== "water");
  const water = theirs().blocks.findIndex((b) => !b.owned && !b.holder && b.terrain === "water");
  if (water >= 0) assert.ok(checkDrop(e, target, water));
  const pick = free[0];
  assert.ok(dropTargets(e, target).includes(pick));
  assert.equal(checkDrop(e, target, pick), null);
  e = tickEmpire(orderDrop(e, target, pick));
  assert.ok(colonyOn(e, target)?.state.blocks[pick].owned, "a beachhead on the free block");
  assert.equal(theirs().blocks[pick].holder, "player", "they see it as yours");
});

test("warships in low orbit hold Shield Domes down, so drops can land under them", () => {
  let { e, target } = siege();
  const st = e.rivals[0].colonies.find((c) => c.planet === target)!.state;
  const city = st.blocks.findIndex((b) => b.owned && b.district === "city");
  e = withRival(e, target, { ...st, blocks: st.blocks.map((b, i) => (i === city ? { ...b, building: "shield_dome" } : b)) });
  e = troopsOver(e, target, 30);
  const n = st.blocks.length, beside = [(city + 1) % n, (city + n - 1) % n].filter((i) => st.blocks[i].terrain !== "water" && !TERRAIN_BY_ID[st.blocks[i].terrain].blocker);
  assert.ok(beside.length, "land beside the city");
  const high: Empire = { ...e, warships: e.warships.map((w) => ({ ...w, layer: 1 as const })) };
  assert.ok(!breaching(high, target) && breaching(e, target));
  for (const i of beside) {
    assert.ok(!dropTargets(high, target).includes(i), "dome up: no drop beside the city");
    assert.ok(dropTargets(e, target).includes(i), "dome held down from low orbit");
  }
});

test("a city taken keeps most of its people and its share of the food store", () => {
  const [you, them] = pair();
  const loser = { ...them, pops: 10, stock: { ...them.stock, food: 100 } }, winner = { ...you, pops: 0, stock: { ...you.stock, food: 0 } };
  const [w, l] = flip(winner, loser, "player", 5);
  assert.equal(w.pops, 10 * (1 - POP.cityDeaths));
  assert.ok(POP.cityDeaths <= 0.2);
  assert.equal(w.stock.food, 100, "its only city: all of the store");
  assert.equal(l.stock.food, 0);
});

test("armies eat: from the depot first, pods land with rations, and hungry stacks wear down", () => {
  const base = { ...ring([0]), pops: 4, stacks: [{ id: 1, block: 1, units: 60, troops: {} }] };
  const fed = { ...base, stock: { ...base.stock, food: 0 }, orbitStock: { ...base.orbitStock, food: 50 } };
  assert.ok(armyFood(fed) > 0);
  assert.ok(economy(fed).orbitNet.food <= -armyFood(fed) + 1e-9, "the depot feeds the troops");
  const t = tick(fed);
  assert.equal(t.stacks![0].units, 60, "fed troops keep their strength");
  const starving = { ...base, stock: { ...base.stock, food: 0 }, orbitStock: { ...base.orbitStock, food: 0 } };
  assert.ok(economy(starving).shortages.includes("food"));
  assert.ok(tick(starving).stacks![0].units < 60, "hungry troops lose strength");
  // a drop brings GROUND.rations months of food
  let { e, target } = siege();
  e = tickEmpire(troopsDown(e, target, 30));
  const foothold = colonyOn(e, target)!.state;
  assert.ok(foothold.stock.food > 0, "rations came down with the pods");
  assert.ok(foothold.orbitStock.food > foothold.stock.food, "and the transports left more in the depot");
});

test("hungry troops: who holds low orbit decides whether they eat from the depot, and starving pops don't starve fed troops", () => {
  const base = { ...ring([0]), pops: 4, stacks: [{ id: 1, block: 1, units: 60, troops: {} }] };
  const stocked = { ...base, stock: { ...base.stock, food: 0 }, orbitStock: { ...base.orbitStock, food: 100 } };
  assert.equal(economy(stocked).upkeep.unfed, 0);
  const high = tick({ ...stocked, blockaded: true, siege: 1 as const });
  assert.equal(high.stacks![0].units, 60, "a blockade from high orbit only stops freighters");
  const low = { ...stocked, blockaded: true, siege: 0 as const };
  assert.ok(economy(low).upkeep.unfed > 0, "low orbit cuts them off from the depot");
  assert.ok(tick(low).stacks![0].units < 60);
  // a taken city full of hungry people next to troops that eat from the depot
  const crowded = { ...stocked, pops: 40 };
  assert.ok(economy(crowded).shortages.includes("food"), "the pops go hungry");
  assert.equal(tick(crowded).stacks![0].units, 60, "the troops don't");
});

test("an invasion 4 lanes from home stays fed for years, and starves without freighters", () => {
  const land = (hulls: number) => {
    let { e, a, target } = siege();
    const s = colonyOn(e, a)!.state;
    e = withColony(e, a, { ...s, stock: { ...s.stock, food: 4000 }, orbitStock: { ...s.orbitStock, food: 3000, alloys: 3000 } });
    e = { ...e, credits: 5000, hulls: Array.from({ length: hulls }, (_, i) => ({ ...e.hulls[0], id: 700 + i })) };
    e = tickEmpire(troopsDown(e, target, 40));
    return { e, target, start: armyStrength(colonyOn(e, target)!.state) };
  };
  let { e, target, start } = land(8);
  assert.ok(start >= 30);
  for (let m = 0; m < 60; m++) {
    // the enemy city is left standing: a long siege, no fights
    e = tickEmpire(e);
    assert.equal(larder(e, target)!.hungry, false, `month ${m}: fed`);
  }
  assert.equal(armyStrength(colonyOn(e, target)!.state), start, "nobody starved in five years");
  ({ e, target, start } = land(0));
  assert.match(larder(e, target)!.why!, /no freighters/);
  const months = larder(e, target)!.months;
  assert.ok(months >= 18 && months < 60, `the stores last ${months} months`);
  for (let m = 0; m <= months + 1; m++) e = tickEmpire(e);
  assert.ok(armyStrength(colonyOn(e, target)!.state) < start, "then they starve");
});
