// Look inside a save someone sent (a .lcsave file, a save code in a .txt, or plain JSON) and play it on headless.
// Prints what is in it (sides, colonies, war, what takes up the bytes), then runs months the way the game does (the
// same tickEmpire the worker runs) and times them, plus the page-side costs (saving, handing the empire to the worker,
// every colony's economy). A month that throws prints its stack: that is the bug.
// Run: node scripts/save.ts <file> [months=24]   (OUT=file writes the save after those months; TRACE=1 times each month)
import { readFileSync, writeFileSync } from "node:fs";
import { readSave, packSave } from "../src/ui/savefile.ts";
import { gameOver, landed, tickEmpire, TURN_FAILED } from "../src/rules/empire.ts";
import type { Empire, Faction } from "../src/rules/empire.ts";
import { economy } from "../src/rules/engine.ts";
import { planetOf } from "../src/rules/galaxy.ts";

const [file, monthsArg] = process.argv.slice(2);
if (!file) { console.error("usage: node scripts/save.ts <save file> [months]"); process.exit(2); }
const raw = readFileSync(file);
const text = raw.toString("utf8").trim();
// a text file holding a save code or JSON reads as text; anything else (gzip) as bytes
const s = await readSave(/^(LC1:|\{|[A-Za-z0-9+/=\s]+$)/.test(text.slice(0, 64)) ? text : new Uint8Array(raw));
const MONTHS = Number(monthsArg ?? 24);

const ms = (f: () => unknown) => { const t = performance.now(); f(); return performance.now() - t; };
const kb = (x: unknown) => `${(JSON.stringify(x ?? null).length / 1024).toFixed(0)} KB`;
const pops = (f: Faction) => Math.round(f.colonies.filter(landed).reduce((t, c) => t + (c.state.pops ?? 0), 0));
const side = (name: string, f: Faction, extra = "") =>
  console.log(`  ${name.padEnd(10)} ${String(f.colonies.filter(landed).length).padStart(3)} colonies ${String(pops(f)).padStart(5)} pops `
    + `${String(f.warships.length).padStart(4)} warships ${String(f.navy.length).padStart(3)} fleets ${String(f.warships.filter((w) => w.cls === "transport").length).padStart(2)} transports `
    + `${String(f.fleet.length).padStart(3)} in flight ${String(Math.round(f.credits)).padStart(7)} cr ${extra}`);

function summary(e: Empire) {
  console.log(`month ${e.month}, ${e.galaxy.systems.length} systems${gameOver(e) ? `, game over (${gameOver(e)!.kind})` : ""}`);
  side("you", e, `known ${e.known.length} systems`);
  for (const r of e.rivals) side(r.id, r, `${r.war ? `WAR since ${r.war.since}${r.war.theirs ? " (theirs)" : ""}` : r.threat ? `threat at ${r.threat.at}` : r.pact ? "pact" : `relation ${Math.round(r.relation)}`}${r.met ? "" : ", not met"}`);
}

console.log(`${file}: save v${s.version}${s.meta ? `, exported ${s.meta.exported} at month ${s.meta.month}` : ""}, viewing ${s.colony === null ? "nothing" : planetOf(s.empire.galaxy, s.colony)?.name ?? s.colony}`);
summary(s.empire);
const e0 = s.empire;
console.log(`size ${kb(e0)}: galaxy ${kb(e0.galaxy)}, your colonies ${kb(e0.colonies)}, `
  + e0.rivals.map((r) => `${r.id} ${kb(r)}`).join(", ") + `, news ${kb(e0.news)}`);
const big = [...e0.colonies.map((c) => ["you", c] as const), ...e0.rivals.flatMap((r) => r.colonies.map((c) => [r.id, c] as const))]
  .map(([who, c]) => ({ who, name: planetOf(e0.galaxy, c.planet)?.name ?? String(c.planet), bytes: JSON.stringify(c).length, blocks: c.state.blocks.length }))
  .sort((a, b) => b.bytes - a.bytes).slice(0, 5);
console.log(`biggest colonies: ${big.map((b) => `${b.name} (${b.who}, ${b.blocks} blocks, ${(b.bytes / 1024).toFixed(0)} KB)`).join(", ")}`);
console.log("last news:");
for (const n of (e0.news ?? []).slice(-8)) console.log(`  [${n.tick}] ${n.text}`);

// the page's own costs, on the loaded empire (once, then a warm second time)
const json = ms(() => JSON.stringify({ version: s.version, empire: e0, colony: s.colony }));
const clone = ms(() => structuredClone(e0));
const eco = ms(() => { for (const f of [e0, ...e0.rivals]) for (const c of f.colonies) if (landed(c)) economy({ ...c.state }); });
const gz = performance.now(); const packed = await packSave(e0, s.colony, ""); const gzMs = performance.now() - gz;
console.log(`page costs: save stringify ${json.toFixed(0)} ms, hand to worker (clone) ${clone.toFixed(0)} ms, all economies ${eco.toFixed(0)} ms, export ${gzMs.toFixed(0)} ms -> ${(packed.length / 1024).toFixed(0)} KB file`);

// play on
if (MONTHS > 0) {
  let e = e0;
  const times: { month: number; ms: number }[] = [];
  for (let k = 0; k < MONTHS; k++) {
    const before = e;
    try {
      const t = performance.now();
      e = tickEmpire(e);
      times.push({ month: e.month, ms: performance.now() - t });
    } catch (err) {
      console.log(`\nmonth ${before.month + 1} THREW (the game pauses here and keeps month ${before.month}):`);
      console.log(err instanceof Error ? err.stack : err);
      process.exitCode = 1;
      break;
    }
    if (process.env.TRACE) console.log(`  month ${e.month}: ${times[times.length - 1].ms.toFixed(0)} ms`);
    // a rival turn that throws is skipped, not fatal: it leaves a line in the news
    for (const n of e.news ?? []) if (n.tick === e.month && n.text.includes(TURN_FAILED)) { console.log(`  month ${e.month}: ${n.text}`); process.exitCode = 1; }
  }
  if (times.length) {
    const sorted = times.map((t) => t.ms).sort((a, b) => a - b);
    const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    console.log(`\n${times.length} months played: mean ${mean.toFixed(0)} ms, median ${sorted[sorted.length >> 1].toFixed(0)}, p95 ${sorted[Math.floor(sorted.length * 0.95)].toFixed(0)}, worst ${sorted[sorted.length - 1].toFixed(0)}`);
    console.log(`slowest: ${[...times].sort((a, b) => b.ms - a.ms).slice(0, 5).map((t) => `month ${t.month} ${t.ms.toFixed(0)} ms`).join(", ")}`);
    console.log("(a month slower than the clock's step, 1000 ms at speed 1, 333 ms at 3x, makes the clock wait for the worker)");
    summary(e);
  }
  if (process.env.OUT) {
    writeFileSync(process.env.OUT, await packSave(e, s.colony, new Date().toISOString()));
    console.log(`wrote ${process.env.OUT} (month ${e.month})`);
  }
}
