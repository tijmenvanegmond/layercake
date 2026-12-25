import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUND, WAR } from "./data.ts";
import { holdOf } from "./armies.ts";
import { aboard, armed, declareWar, isTransport, tickEmpire } from "./empire.ts";
import type { Empire, Rival } from "./empire.ts";
import { laneNeighbours, sysOf } from "./galaxy.ts";
import { roadTo } from "./offensives.ts";
import { newWarship } from "./war.ts";
import type { Warship } from "./war.ts";
import { richColony, withShipyard } from "./testkit.ts";

const lots = { minerals: 2000, food: 2000, alloys: 2000, research: 0, fuel: 0 };
const first = (e: Empire, fn: (r: Rival) => Partial<Rival>): Empire => ({ ...e, rivals: e.rivals.map((r, i) => (i === 0 ? { ...r, ...fn(r) } : r)) });
/** You (one rich colony) at war with a rival that has a stocked home with a shipyard and `n` frigates over it. */
function atWarWithRich(n: number) {
  const { e, a } = richColony();
  const x = first(e, (r) => ({ met: true, relation: -90, warships: Array.from({ length: n }, (_, k) => newWarship(500 + k, sysOf(r.colonies[0].planet), r.colonies[0].planet, 1)),
    colonies: r.colonies.map((c) => ({ ...c, state: withShipyard({ ...c.state, orbitStock: lots, pops: 12 }) })) }));
  return { e: declareWar(x, x.rivals[0].id), a };
}

test("a rival's invasion: troop ships and warships gather at its base, set off together, and the troops drop", () => {
  let { e, a } = atWarWithRich(4);
  const base = e.rivals[0].colonies[0].planet, by = e.rivals[0].id;
  e = tickEmpire(e);
  assert.equal(e.rivals[0].invasion?.target, a);
  assert.equal(e.rivals[0].invasion?.base, base);
  assert.ok(e.news.some((n) => /gathering an invasion fleet/.test(n.text)), "you are told");
  const raider = (w: Warship) => w.id === e.rivals[0].raid?.ship; // the one ship that may leave alone (raids.ts)
  for (let m = 0; m < 30 && e.rivals[0].invasion?.sent === undefined; m++) {
    assert.ok(e.rivals[0].warships.every((w) => raider(w) || w.at === sysOf(base) && w.to === undefined), "nobody leaves alone");
    e = tickEmpire(e);
  }
  const under = e.rivals[0].warships.filter((w) => w.to !== undefined && !raider(w)), sent = e.rivals[0].invasion!.sent!;
  assert.ok(under.filter(armed).length >= WAR.aiEscort && under.filter((w) => isTransport(w) && aboard(w) > 0).length >= 2, "escorts and loaded troop ships");
  assert.equal(new Set(under.map((w: Warship) => `${w.dest} ${w.arrive}`)).size, 1, "there at once");
  assert.ok(e.news.some((n) => /invasion fleet is on its way to/.test(n.text)));
  let landed = false;
  for (let m = 0; m < 30 && !landed; m++) { e = tickEmpire(e); landed = (e.drops ?? []).some((d) => d.by === by && d.planet === a); }
  assert.ok(landed && e.month > sent, "the troops drop after they arrive");
});

test("a rival leaves its troop ships home when too few warships can fly with them", () => {
  let { e } = atWarWithRich(WAR.aiReady);
  // no more alloys than the troop ships take
  e = first(e, (r) => ({ colonies: r.colonies.map((c) => ({ ...c, state: { ...c.state, orbitStock: { ...lots, alloys: 90 } } })), warships: r.warships.slice(0, 1) }));
  for (let m = 0; m < WAR.minMonths; m++) { e = tickEmpire(e); if (e.rivals[0].warships.filter(armed).length < WAR.aiEscort) assert.equal(e.rivals[0].invasion?.sent, undefined); }
});

test("a beaten landing ends the offensive, and the next one waits", () => {
  let { e } = atWarWithRich(4);
  e = tickEmpire(e);
  // it set off long ago, and nobody of it is left
  e = first(e, (r) => ({ warships: [], invasion: { ...r.invasion!, sent: e.month - 1 } }));
  e = tickEmpire(e);
  assert.equal(e.rivals[0].invasion, undefined);
  assert.ok(e.rivals[0].invadeAfter! >= e.month + GROUND.retryMonths - 1);
});

test("a hostile rival with no gate road to you doesn't threaten war: it builds the road first", () => {
  const { e: e0, a } = atWarWithRich(4);
  let e: Empire = { ...first(e0, () => ({ war: null, relation: -80 })), month: WAR.opening, galaxy: { ...e0.galaxy, gates: [] } };
  const home = sysOf(e.rivals[0].colonies[0].planet), step = roadTo(e.galaxy, new Set([home]), new Set([sysOf(a)]))!;
  assert.equal(step.at, home);
  assert.ok(laneNeighbours(e.galaxy, home).includes(step.next));
  for (let m = 0; m < 30 && !e.galaxy.gates.some((g) => g.sys === step.at && g.toward === step.next); m++) e = tickEmpire(e);
  assert.ok(e.galaxy.gates.some((g) => g.sys === step.at && g.toward === step.next && g.by === e.rivals[0].id), "a gate toward you");
  assert.equal(e.rivals[0].threat, undefined);
  assert.equal(e.rivals[0].war, null);
});

test("mechs take their four seats on a rival's troop ship", () => {
  let { e } = atWarWithRich(4);
  e = first(e, (r) => ({ colonies: r.colonies.map((c) => ({ ...c, state: { ...c.state, troops: { mech: 5 } } })) }));
  const hold = holdOf(e, e.rivals[0].id);
  let most = 0;
  for (let m = 0; m < 12; m++) {
    e = tickEmpire(e);
    for (const w of e.rivals[0].warships.filter(isTransport)) {
      assert.ok(aboard(w) <= hold, `${aboard(w)} seats taken of ${hold}`);
      most = Math.max(most, w.load?.troops.mech ?? 0);
    }
  }
  assert.equal(most, Math.floor(hold / 4), "as many mechs as fit, no more");
});
