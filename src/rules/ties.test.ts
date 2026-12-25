// Any two sides can be friends or enemies: a rival's seat played by a person (Rival.person) next to you and an AI side.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DIPLOMACY, WAR } from "./data.ts";
import { atWarWith, checkPact, checkPeace, checkTribute, declareWar, factionOf, offerPeace, patchFaction, payTribute, setPact, setTie, tickEmpire, tieOf } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { sysOf } from "./galaxy.ts";
import { asFoe, enemiesOf, mainFoe } from "./ties.ts";
import { newWarship } from "./war.ts";
import { openEmpire, richColony, withShipyard } from "./testkit.ts";

const lots = { minerals: 2000, food: 2000, alloys: 2000, fuel: 0, research: 0 };
/** You, an AI rival with `n` frigates over a stocked home, and a second seat that a person plays, with a bare one on dry land: they have met. */
function three(n = 0) {
  const e = richColony().e, [ai, seat] = e.rivals.map((r) => r.id);
  const at = (r: Rival) => r.colonies[0].planet;
  const rich: Empire = { ...e, rivals: e.rivals.map((r) => ({ ...r, person: r.id === seat || undefined,
    warships: r.id === ai ? Array.from({ length: n }, (_, k) => newWarship(500 + k, sysOf(at(r)), at(r), 1)) : [],
    colonies: r.colonies.map((c) => ({ ...c, state: r.id === ai ? withShipyard({ ...c.state, orbitStock: lots, pops: 12 })
      : { ...c.state, orbit: c.state.orbit.map((): [null, null] => [null, null]),
          blocks: c.state.blocks.map((b) => (b.terrain === "water" ? { ...b, terrain: "plains" as const } : b)) } })) })) };
  return { e: setTie(rich, ai, seat, { met: true, metAt: 0, relation: 0, pact: false, war: null }), ai, seat };
}
const relate = (e: Empire, a: string, b: string, relation: number) => setTie(e, a, b, { ...tieOf(e, a, b), relation });

test("a solo game keeps no ties: rivals stay neutral or partners, and never fight", () => {
  let e = openEmpire(1);
  for (let k = 0; k < 24; k++) e = tickEmpire(e);
  const [a, b] = e.rivals.map((r) => r.id);
  assert.equal(e.ties, undefined);
  assert.equal(atWarWith(e, a, b), false);
  assert.equal(mainFoe(e, e.rivals[0]), "player");
  assert.equal(asFoe(e, e.rivals[0], "player"), e, "its plans see the empire as it is");
});

test("a tie reads back the same from both ends, yours too", () => {
  const { e, ai, seat } = three();
  for (const [a, b] of [[ai, seat], ["player", ai], [seat, "player"]]) for (const by of [a, b]) {
    const t = { met: true, metAt: 3, relation: -20, pact: false, offer: undefined, war: { since: 5, by, suing: a }, threat: undefined };
    const x = setTie(e, a, b, t);
    assert.deepEqual(tieOf(x, a, b), t);
    assert.deepEqual(tieOf(x, b, a), t);
    assert.ok(atWarWith(x, a, b) && atWarWith(x, b, a));
    assert.deepEqual(enemiesOf(x, a), [b]);
  }
});

test("a pact or a peace between two people takes both; an AI side answers at once", () => {
  let { e, ai, seat } = three();
  e = setTie(e, "player", seat, { ...tieOf(e, "player", seat), met: true });
  e = setPact(e, seat, true);
  assert.equal(tieOf(e, "player", seat).pact, false, "only an offer");
  assert.ok(checkPact(e, seat), "nothing more to do for you");
  e = setPact(e, "player", true, seat);
  assert.equal(tieOf(e, "player", seat).pact, true);

  e = declareWar(e, "player", seat);
  assert.deepEqual([tieOf(e, "player", seat).pact, atWarWith(e, "player", seat)], [false, true]);
  assert.ok(checkPeace(e, seat), "too soon");
  e = { ...e, month: e.month + WAR.minMonths };
  e = offerPeace(e, seat);
  assert.ok(atWarWith(e, "player", seat), "they have to want it too");
  e = offerPeace(e, "player", seat);
  assert.equal(atWarWith(e, "player", seat), false);

  e = setPact(relate(e, ai, seat, DIPLOMACY.pactMin), ai, true, seat);
  assert.equal(tieOf(e, ai, seat).pact, true, "the AI signs");
});

test("two people at war with an AI side can share it: war with one is not war with the other", () => {
  const { e, ai, seat } = three();
  const x = declareWar(e, ai, seat);
  assert.deepEqual([atWarWith(x, ai, seat), atWarWith(x, "player", ai), atWarWith(x, "player", seat)], [true, false, false]);
});

test("fleets of two rivals' sides fight over a colony, and a blockade holds there", () => {
  let { e, ai, seat } = three(4);
  const target = factionOf(e, seat)!.colonies[0].planet;
  e = declareWar(e, ai, seat);
  const n = factionOf(e, seat)!.colonies[0].state.blocks.length; // spread, so together they cover the whole ring
  e = patchFaction(e, ai, (f) => ({ warships: f.warships.map((w, i, all) => ({ ...w, at: sysOf(target), planet: target, layer: 0 as const, slot: Math.floor((i * n) / all.length) })) }));
  e = patchFaction(e, seat, () => ({ warships: [newWarship(900, sysOf(target), target, 1)] }));
  const news = e.news?.length ?? 0;
  e = tickEmpire(e);
  assert.ok(factionOf(e, seat)!.warships.every((w) => w.hp < newWarship(1, 0).hp), "the defender took hits");
  let blockaded = false;
  for (let k = 0; k < 8; k++) { e = tickEmpire(e); blockaded ||= !!factionOf(e, seat)!.colonies[0].state.blockaded; }
  assert.ok(blockaded);
  assert.ok(!(e.news ?? []).slice(news).some((n) => /Your (fleet|blockade)/.test(n.text)), "not your fleet, not your news");
});

test("an AI side turns on the person's seat: it threatens, declares, lays siege and lands", () => {
  let { e, ai, seat } = three(5);
  e = { ...relate(e, ai, seat, -90), month: Math.max(WAR.opening, WAR.afterContact) + 1 };
  assert.equal(mainFoe(e, e.rivals[0]), seat);
  let threatened = false, declared = 0, landed = 0;
  for (let k = 0; k < 90 && !landed; k++) {
    // (with hardly a garrison there: a rival doesn't land where it would lose)
    e = tickEmpire(patchFaction(relate(e, ai, seat, -90), seat, (f) => ({ colonies: f.colonies.map((c) => ({ ...c, state: { ...c.state, units: 1 } })) })));
    const t = tieOf(e, ai, seat);
    if (t.threat && !threatened) {
      threatened = true;
      assert.equal(t.threat.by, ai);
      const rich = patchFaction(e, seat, () => ({ credits: 10000 }));
      assert.equal(checkTribute(rich, ai, seat), null);
      const paid = payTribute(rich, ai, seat);
      assert.deepEqual([tieOf(paid, ai, seat).threat, factionOf(paid, seat)!.credits, paid.credits], [undefined, 10000 - t.threat.tribute, e.credits], "their own credits");
    }
    if (t.war && !declared) { declared = e.month; assert.equal(t.war.by, ai); }
    if ((e.drops ?? []).some((d) => d.by === ai && factionOf(e, seat)!.colonies.some((c) => c.planet === d.planet))) landed = e.month;
  }
  assert.ok(threatened && declared, "threat, then war");
  assert.ok(landed >= declared + WAR.siege, "siege first, then troops");
  assert.equal(tieOf(e, "player", ai).war, null, "and you stayed out of it");
});
