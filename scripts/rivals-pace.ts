// How fast do rivals come at you when nothing is forced? Player played by aiMonth from one colony; months of the
// first contact, first rival warship, first hostility, first warning (build-up), first war, first enemy warship over your colony, first blockade, first drop.
// Run: node scripts/rivals-pace.ts (M=months SEEDS=1,2,...)
import { newEmpire, tickEmpire, landed, sendShip, colonyOn, withColony } from "../src/rules/empire.ts";
import { aiLand } from "../src/rules/ai.ts";
import { fly, rockyPlanets, commandGround, dropAll } from "../src/rules/testkit.ts";
import { sysOf } from "../src/rules/galaxy.ts";
import { armed, isTransport } from "../src/rules/empire.ts";
import { expand, manage } from "./player.ts";
const M = Number(process.env.M ?? 300);
const EXPAND = process.env.EXPAND !== "0";
const rows: Record<string, number>[] = [];
for (const seed of (process.env.SEEDS ?? "1,2,3,4,5,6,7,8").split(",").map(Number)) {
  let e = newEmpire(seed);
  const [a] = rockyPlanets(e);
  // KNOW=1: you start with the whole map charted (a person scouts much faster than this bot)
  if (process.env.KNOW === "1") e = { ...e, known: e.galaxy.systems.map((_, k) => k) };
  e = fly(sendShip(e, a));
  e = withColony(e, a, aiLand(colonyOn(e, a)!.state));
  const first: Record<string, number> = { contact: -1, arming: -1, hostile: -1, warned: -1, war: -1, overYou: -1, blockade: -1, troops: -1, footing: -1, lost: -1 };
  const hit = (k: string, m: number) => { if (first[k] < 0) first[k] = m; };
  const start = e.month;
  for (let m = 1; m <= M; m++) {
    // H=month: from then on every rival you have met counts you as an enemy (to time what follows)
    if (process.env.H && m >= Number(process.env.H)) e = { ...e, rivals: e.rivals.map((r) => (r.war || !r.met ? r : { ...r, relation: Math.min(r.relation, -80) })) };
    const atWar = e.rivals.some((r) => r.war);
    e = manage(e, atWar, EXPAND);
    e = commandGround(dropAll(e));
    if (EXPAND) e = expand(e);
    e = tickEmpire(e);
    const mo = e.month - start;
    if (e.rivals.some((r) => r.met)) hit("contact", mo);
    if (e.rivals.some((r) => r.warships.some(armed))) hit("arming", mo);
    if (e.rivals.some((r) => r.relation < -50)) hit("hostile", mo);
    if (e.rivals.some((r) => r.threat || r.war)) hit("warned", mo); // the build-up warning (or war itself, if none came first)
    if (e.rivals.some((r) => r.war)) hit("war", mo);
    const mine = new Set(e.colonies.map((c) => sysOf(c.planet)));
    if (e.rivals.some((r) => r.war && r.warships.some((w) => w.to === undefined && mine.has(w.at)))) hit("overYou", mo);
    if (e.colonies.some((c) => c.state.blockaded)) hit("blockade", mo);
    if (e.rivals.some((r) => r.warships.some(isTransport))) hit("troops", mo);
    if (e.rivals.some((r) => r.colonies.some((c) => e.colonies.some((y) => y.planet === c.planet) && c.state.blocks.some((b) => b.owned && b.taken)))) hit("footing", mo);
    if (!e.colonies.some(landed)) hit("lost", mo);
  }
  rows.push(first);
  console.log(`seed ${seed}:`, Object.entries(first).map(([k, v]) => `${k} ${v < 0 ? "-" : v}`).join(", "), "| yours", e.colonies.filter(landed).length, "rivals", e.rivals.map((r) => r.colonies.length).join("/"), "| rel", e.rivals.map((r) => Math.round(r.relation)).join("/"));
}
const med = (k: string) => { const v = rows.map((r) => r[k]).filter((x) => x >= 0).sort((a, b) => a - b); return v.length ? `${v[Math.floor(v.length / 2)]} (${v.length}/${rows.length})` : "never"; };
console.log("median month (seeds that got there):", Object.keys(rows[0]).map((k) => `${k} ${med(k)}`).join(", "));
