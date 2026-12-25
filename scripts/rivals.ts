// Headless rival-only long games: what rivals make of each system. Run: node scripts/rivals.ts (M=months SEEDS=1,2,3)
import { newEmpire, tickEmpire, landed } from "../src/rules/empire.ts";
import { isWorker } from "../src/rules/war.ts";
import { economy, levelOf, buildingsOn, isHub, isLandingSite } from "../src/rules/engine.ts";
import { planetOf } from "../src/rules/galaxy.ts";

const MONTHS = Number(process.env.M ?? 600), SEEDS = (process.env.SEEDS ?? "1,2,3,4").split(",").map(Number);
const agg: Record<string, number[]> = {};
const put = (k: string, v: number) => (agg[k] ??= []).push(v);
let msLate = 0, msN = 0;
for (const seed of SEEDS) {
  let e = newEmpire(seed);
  if (process.env.OPEN) e = { ...e, galaxy: { ...e.galaxy, gates: e.galaxy.lanes.flatMap(([a, b]) => [{ sys: a, toward: b, by: "player" }, { sys: b, toward: a, by: "player" }]) } };
  let brown = 0, colMonths = 0;
  for (let m = 1; m <= MONTHS; m++) {
    const t = performance.now();
    e = tickEmpire(e);
    const dt = performance.now() - t;
    if (m > MONTHS - 50) { msLate += dt; msN++; }
    if (m % 10 === 0) for (const r of e.rivals) for (const c of r.colonies) if (landed(c)) { colMonths++; const p = economy(c.state).power; if (p.load < p.demand - 0.01 || p.charge <= 0 && p.net < 0) brown++; }
  }
  for (const r of e.rivals) {
    const cs = r.colonies.filter(landed);
    const kinds = cs.map((c) => planetOf(e.galaxy, c.planet)!.kind);
    const blocks = cs.flatMap((c) => c.state.blocks.filter((b) => b.owned && !b.holder && b.district));
    const ds = blocks.filter((b) => b.district !== "city"), cities = blocks.filter((b) => b.district === "city");
    const orb = cs.flatMap((c) => c.state.orbit.flatMap((o) => o));
    put("colonies", cs.length); put("systems", new Set(cs.map((c) => Math.floor(c.planet / 100))).size); put("gates built", e.galaxy.gates.filter((g) => g.by === r.id).length); put("moons", kinds.filter((k) => k === "moon").length); put("rings", kinds.filter((k) => k === "ring").length);
    put("shared planets", cs.filter((c) => e.rivals.some((x) => x !== r && x.colonies.some((y) => y.planet === c.planet))).length);
    put("pops", Math.round(cs.reduce((t, c) => t + (c.state.pops ?? 0), 0)));
    put("alloys/mo", Math.round(cs.reduce((t, c) => t + economy(c.state).net.alloys + economy(c.state).orbitNet.alloys, 0)));
    put("research/mo", Math.round(cs.reduce((t, c) => t + economy(c.state).net.research, 0)));
    put("miners", r.miners.length); put("freighters", r.hulls.length); put("warships", r.warships.filter((w) => !isWorker(w)).length); put("credits", Math.round(r.credits));
    put("districts", ds.length); put("dist L2", ds.filter((b) => levelOf(b) === 2).length); put("dist L3", ds.filter((b) => levelOf(b) === 3).length);
    put("dist 2nd bldg", ds.filter((b) => buildingsOn(b).length === 2).length); put("dist no bldg", ds.filter((b) => buildingsOn(b).length === 0).length);
    put("landing sites", cities.filter(isLandingSite).length);
    put("cities", cities.length); put("city max lvl", Math.max(0, ...cities.map(levelOf))); put("city focus", cities.filter((b) => b.focus).length); put("hubs", blocks.filter(isHub).length);
    put("orbit low", orb.filter((_, i) => i % 2 === 0 && orb[i]).length); put("orbit high", orb.filter((_, i) => i % 2 === 1 && orb[i]).length);
    put("techs", (cs[0]?.state.techs ?? []).length);
    put("queue>5", cs.filter((c) => c.state.queue.length > 5).length);
    put("max ring use %", Math.round(100 * Math.max(0, ...cs.map((c) => c.state.blocks.filter((b) => b.owned && !b.holder && b.district).length / c.state.blocks.length))));
  }
  put("brownout % (colony-months)", Math.round((100 * brown) / Math.max(1, colMonths)));
}
for (const [k, v] of Object.entries(agg)) console.log(k.padEnd(28), (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1).padStart(7), " ", v.join(" "));
console.log("ms/month last 50".padEnd(28), (msLate / msN).toFixed(1));
