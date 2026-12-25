// Rivals against a player who expands like a person: do wars start, do troop ships gather, jump in and land, and who
// ends up with what?
// Run: node scripts/rivals-war.ts (M=months SEEDS=1,2 H=month they turn hostile (once), NAVY=warships the player keeps,
// GIFT=months per free colony ship for the player, V=1: print the war news)
import { newEmpire, tickEmpire, landed, sendShip, colonyOn, withColony, isTransport, aboard, armed, gone, checkPeace, offerPeace, TURN_FAILED } from "../src/rules/empire.ts";
import { aiLand } from "../src/rules/ai.ts";
import { fly, rockyPlanets, commandGround, dropAll } from "../src/rules/testkit.ts";
import { buildUp, expand, manage } from "./player.ts";
const M = Number(process.env.M ?? 500), H = Number(process.env.H ?? 150), NAVY = Number(process.env.NAVY ?? 3);
for (const seed of (process.env.SEEDS ?? "1,2,3,4").split(",").map(Number)) {
  let e = newEmpire(seed);
  const [a] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  e = withColony(e, a, aiLand(colonyOn(e, a)!.state));
  const seen = { wars: 0, firstWar: -1, gathered: 0, sailed: 0, landings: 0, firstLanding: -1, beaten: 0, taken: new Set<number>(), lost: new Set<number>(), fights: 0, failed: 0 };
  const calm = new Set<string>(); // each rival is pushed into hostility once
  const t0 = performance.now();
  let m = 1;
  for (; m <= M && e.colonies.some(landed); m++) {
    if (m >= H) e = { ...e, rivals: e.rivals.map((r) => { if (r.war) calm.add(r.id); return calm.has(r.id) ? r : { ...r, met: true, relation: -80 }; }) };
    const atWar = e.rivals.some((r) => r.war);
    e = buildUp(expand(manage(e, atWar, true)), NAVY);
    for (const r of e.rivals) if (r.war && !checkPeace(e, r.id)) e = offerPeace(e, r.id);
    e = commandGround(dropAll(e));
    const mine = e.colonies.filter(landed).map((c) => c.planet), were = e.rivals;
    e = tickEmpire(e);
    for (const c of mine) if (!e.colonies.some((x) => x.planet === c)) { seen.lost.add(c); if (e.rivals.some((r) => r.colonies.some((x) => x.planet === c))) seen.taken.add(c); }
    for (const [k, r] of e.rivals.entries()) {
      if (r.war && !were[k].war) { seen.wars++; if (seen.firstWar < 0) seen.firstWar = m; }
      if (r.invasion && !were[k].invasion) seen.gathered++;
      if (r.invasion?.sent !== undefined && were[k].invasion?.sent === undefined) seen.sailed++;
    }
    for (const d of e.drops ?? []) if (d.by !== "player") { seen.landings++; if (seen.firstLanding < 0) seen.firstLanding = m; if (Math.round(d.units) <= d.lost) seen.beaten++; }
    seen.fights += (e.groundFights ?? []).length;
    seen.failed += e.news.filter((n) => n.tick === e.month && n.text.includes(TURN_FAILED)).length;
    if (process.env.V) {
      for (const n of e.news) if (n.tick === e.month && /war|raid|troop|blockad|took|peace|falls|fell|abandon|mass|invasion|gate|shot down/i.test(n.text)) console.log(`  ${m} ${n.text}`);
      if (m % 50 === 0) for (const r of e.rivals) console.log(`  ${m} [${r.id}] colonies ${r.colonies.length}, warships ${r.warships.filter(armed).length}, troop ships ${r.warships.filter(isTransport).map((w) => Math.round(aboard(w))).join("/") || 0}, yards ${r.yards.map((y) => y.cls ?? y.kind).join("/")}, ${JSON.stringify({ war: r.war, threat: r.threat, invasion: r.invasion, after: r.invadeAfter, rel: Math.round(r.relation) })}`);
    }
  }
  const { wars, firstWar, gathered, sailed, landings, firstLanding, beaten, taken, lost, fights } = seen;
  console.log(`seed ${seed}: ${wars} wars (first month ${firstWar}), invasions gathered ${gathered}, set off ${sailed}; landings ${landings} (first month ${firstLanding}, ${beaten} shot down whole), ground fights ${fights}; your worlds lost ${lost.size} (${taken.size} to them); end month ${m - 1}: you ${e.colonies.filter(landed).length}, rivals ${e.rivals.map((r) => (gone(r) ? "gone" : r.colonies.length)).join("/")}; ${((performance.now() - t0) / m).toFixed(1)} ms/mo${seen.failed ? `; ${seen.failed} TURNS FAILED` : ""}`);
}
