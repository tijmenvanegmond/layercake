// Late-game month cost: per-month tick time (mean, p95, worst) and what a save costs (size, stringify time). The month
// runs in a worker (src/ui/ahead.ts), so this is how far behind the clock it can fall, not a frame time.
// Run: node scripts/lag.ts (M=months SEEDS=1,2 H=month rivals turn hostile, TRACE=1 prints the last 30 months)
import { newEmpire, tickEmpire, landed, sendShip, colonyOn, withColony } from "../src/rules/empire.ts";
import { aiMonth, aiLand } from "../src/rules/ai.ts";
import { fly, rockyPlanets, commandGround, dropAll } from "../src/rules/testkit.ts";
const M = Number(process.env.M ?? 600);
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
for (const seed of (process.env.SEEDS ?? "1,2").split(",").map(Number)) {
  let e = newEmpire(seed);
  const [a] = rockyPlanets(e);
  e = fly(sendShip(e, a));
  e = withColony(e, a, aiLand(colonyOn(e, a)!.state));
  const ticks: number[] = [], saves: number[] = [];
  let size = 0;
  for (let m = 1; m <= M; m++) {
    if (m >= Number(process.env.H ?? 200)) e = { ...e, rivals: e.rivals.map((r) => (r.war ? r : { ...r, met: true, relation: -80 })) };
    const atWar = e.rivals.some((r) => r.war);
    e = { ...e, colonies: e.colonies.map((c) => (landed(c) ? { ...c, state: aiMonth(c.state, atWar) } : c)) };
    e = commandGround(dropAll(e));
    const t = performance.now();
    e = tickEmpire(e);
    if (m > M - 100) ticks.push(performance.now() - t);
    if (process.env.TRACE && m > M - 30) console.log(m, (performance.now() - t).toFixed(0), e.rivals.flatMap((r) => r.colonies.map((c) => (c.state.tick + c.state.seed) % 3)).join(""));
    if (m > M - 100 && m % 3 === 0) { const s0 = performance.now(); size = JSON.stringify({ version: 27, empire: e }).length; saves.push(performance.now() - s0); }
  }
  const avg = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
  console.log(`seed ${seed} months ${M - 99}-${M}: tick mean ${avg(ticks).toFixed(1)} p95 ${pct(ticks, 0.95).toFixed(1)} worst ${Math.max(...ticks).toFixed(1)} ms | save ${(size / 1024).toFixed(0)} KB, stringify mean ${avg(saves).toFixed(1)} worst ${Math.max(...saves).toFixed(1)} ms | colonies you ${e.colonies.length} rivals ${e.rivals.map((r) => r.colonies.length).join("/")}`);
}
