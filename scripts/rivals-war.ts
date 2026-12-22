// Rivals at war with a player played by the same planner: do they arm, gather troops, invade and fight on the ground?
// Run: node scripts/rivals-war.ts (M=months SEEDS=1,2 H=month they turn hostile)
import { newEmpire, tickEmpire, landed, sendShip, colonyOn, withColony, shellingOf, sharedViews } from "../src/rules/empire.ts";
import { aiMonth, aiLand } from "../src/rules/ai.ts";
import { fly, rockyPlanets, commandGround, dropAll } from "../src/rules/testkit.ts";
const M = Number(process.env.M ?? 400);
for (const seed of (process.env.SEEDS ?? "1,2,3,4").split(",").map(Number)) {
  let e = newEmpire(seed);
  if (process.env.OPEN) e = { ...e, galaxy: { ...e.galaxy, gates: e.galaxy.lanes.flatMap(([a, b]) => [{ sys: a, toward: b, by: "player" }, { sys: b, toward: a, by: "player" }]) } };
  const [a] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  e = withColony(e, a, aiLand(colonyOn(e, a)!.state));
  const seen = { war: -1, warships: 0, invasions: 0, drops: 0, fights: 0, stackMoves: 0, taken: 0, lost: 0, shells: 0, shellPower: 0, guns: 0 };
  const news: string[] = [];
  let t0 = performance.now();
  for (let m = 1; m <= M; m++) {
    if (m >= Number(process.env.H ?? 150)) e = { ...e, rivals: e.rivals.map((r) => (r.war ? r : { ...r, met: true, relation: -80 })) };
    const atWar = e.rivals.some((r) => r.war);
    e = { ...e, colonies: e.colonies.map((c) => (landed(c) ? { ...c, state: aiMonth(c.state, atWar) } : c)) };
    e = commandGround(dropAll(e));
    const before = new Set(e.rivals.flatMap((r) => r.colonies.map((c) => c.planet)));
    e = tickEmpire(e);
    if (seen.war < 0 && e.rivals.some((r) => r.war)) seen.war = m;
    seen.warships = Math.max(seen.warships, e.rivals.reduce((t, r) => t + r.warships.length, 0));
    seen.invasions += e.rivals.reduce((t, r) => t + r.fleet.filter((f) => f.kind === "troops" && f.depart === e.month - 1).length, 0);
    seen.fights += (e.groundFights ?? []).length;
    for (const p of sharedViews(e).keys()) for (const sh of shellingOf(e, p)) { seen.shells++; seen.shellPower += sh.power; }
    seen.guns = Math.max(seen.guns, [...e.colonies, ...e.rivals.flatMap((r) => r.colonies)].reduce((t, c) => t + (c.state.troops?.artillery ?? 0) + (c.state.stacks ?? []).reduce((u, x) => u + (x.troops.artillery ?? 0), 0), 0));
    for (const r of e.rivals) for (const c of r.colonies) for (const x of c.state.stacks ?? []) if (x.to !== undefined) seen.stackMoves++;
    for (const n of e.news ?? []) if (n.tick === e.month) news.push(n.text);
  }
  const yours = e.colonies.filter(landed).length;
  const onYours = e.rivals.flatMap((r) => r.colonies.filter((c) => e.colonies.some((y) => y.planet === c.planet)).map((c) => c.state.blocks.filter((b) => b.owned && !b.holder).length));
  console.log(`seed ${seed}: war from month ${seen.war}, warships max ${seen.warships}, troop ships ${seen.invasions}, ground fights ${seen.fights}, stack-months moving ${seen.stackMoves}, guns max ${seen.guns}, shells ${seen.shells} (${seen.shellPower.toFixed(0)} strength), your colonies ${yours}, rival footholds on your worlds ${JSON.stringify(onYours)}, ${((performance.now() - t0) / M).toFixed(1)} ms/mo`);
  const keys = ["declared war", "landed", "shot down", "invad", "took", "lost", "captured", "fell", "sue", "drop"];
  const hits: Record<string, number> = {};
  for (const n of news) for (const k of keys) if (n.toLowerCase().includes(k)) hits[k] = (hits[k] ?? 0) + 1;
  console.log("   news:", JSON.stringify(hits), "| last:", news.slice(-3).join(" / "));
}
