// News says what it is about (LogEntry.at), so that clicking a notification can go there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWarship, colonyOn, declareWar, tickEmpire, TURN_FAILED } from "./empire.ts";
import type { Empire } from "./empire.ts";
import { planetOf, sysOf } from "./galaxy.ts";
import type { LogEntry } from "./types.ts";
import { richColony } from "./testkit.ts";
import { newWarship } from "./war.ts";

/** The news of `months` months, with the empire it came in. */
function run(e: Empire, months: number, each: (n: LogEntry, e: Empire) => void) {
  for (let m = 0; m < months; m++) {
    const was = new Set(e.news);
    e = tickEmpire(e);
    for (const n of e.news) if (!was.has(n)) each(n, e);
  }
  return e;
}

test("every line of news names a place that exists, through a war", () => {
  const { e: e0, a } = richColony(7);
  let lines = 0;
  // every rival at war with you, the first one's warships already over your colony
  const e: Empire = { ...buildWarship(e0, a), rivals: e0.rivals.map((r, i) => ({ ...r, met: true, relation: -90, war: { since: 0 },
    warships: i ? r.warships : [0, 1, 2].map((k) => newWarship(500 + k, sysOf(a), a, 0)) })) };
  run(e, 170, (n, now) => {
    if (n.text.includes(TURN_FAILED)) return;
    lines++;
    const at = n.at;
    assert.ok(at && Object.values(at).some((v) => v !== undefined), `no place: ${n.text}`);
    if (at.planet !== undefined) assert.ok(planetOf(now.galaxy, at.planet), n.text);
    if (at.sys !== undefined) assert.ok(now.galaxy.systems[at.sys], n.text);
    if (at.side !== undefined) assert.ok(now.rivals.some((r) => r.id === at.side), n.text);
    // a world you have not charted is never given away
    if (at.planet !== undefined) assert.ok(now.known.includes(sysOf(at.planet)) || colonyOn(now, at.planet), `uncharted: ${n.text}`);
  });
  assert.ok(lines > 5, `${lines} lines`);
});

test("a new warship's news points at that ship, a war's at the faction", () => {
  const { e: e0, a } = richColony();
  const seen: LogEntry[] = [];
  const e = run(buildWarship(e0, a), 24, (n) => { if (n.text.startsWith("New frigate")) seen.push(n); });
  assert.equal(seen.length, 1);
  assert.ok(e.warships.some((w) => w.id === seen[0].at?.ship));
  assert.equal(seen[0].at?.planet, a);
  const r = e.rivals[0], met = { ...e, rivals: e.rivals.map((x) => (x.id === r.id ? { ...x, met: true } : x)) };
  assert.equal(declareWar(met, r.id).news.at(-1)?.at?.side, r.id);
});
