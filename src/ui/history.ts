// A rolling record of the last two years of each colony's stocks, for the graphs in the bar's tooltips.
// UI only (the rules never read it); kept next to the save under its own key, compactly, so a reload keeps the graphs.
import type { Empire } from "../rules/empire.ts";
import { RESOURCES } from "../rules/types.ts";
import type { Resource } from "../rules/types.ts";

export const HISTORY_MONTHS = 24;
export type Sample = { month: number; stock: Record<Resource, number>; orbit: Record<Resource, number>; pops: number; credits: number; charge: number };
/** planet id -> samples, oldest first. */
let hist = new Map<number, Sample[]>();
let key = "";

const pack = (s: Sample) => [s.month, ...RESOURCES.map((k) => Math.round(s.stock[k])), ...RESOURCES.map((k) => Math.round(s.orbit[k])), Math.round(s.pops * 10) / 10, Math.round(s.credits), Math.round(s.charge)];
/** (Rows from before jump fuel have one good less: it is the last.) */
function unpack(a: number[]): Sample {
  const n = (a.length - 4) / 2, rec = (o: number) => Object.fromEntries(RESOURCES.map((k, i) => [k, i < n ? a[o + i] ?? 0 : 0])) as Record<Resource, number>;
  return { month: a[0], stock: rec(1), orbit: rec(1 + n), pops: a[1 + 2 * n] ?? 0, credits: a[2 + 2 * n] ?? 0, charge: a[3 + 2 * n] ?? 0 };
}

/** Load the history saved under `saveKey`-hist (call once, before the first record). */
export function loadHistory(saveKey: string) {
  key = `${saveKey}-hist`;
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, number[][]>;
    hist = new Map(Object.entries(raw).map(([p, rows]) => [Number(p), rows.map(unpack)]));
  } catch { hist = new Map(); }
}

/** Note this month for every colony (once per month; a month earlier than the last sample means a new game). */
export function recordHistory(e: Empire) {
  let changed = false;
  for (const c of e.colonies) {
    if (c.state.phase !== "colony") continue;
    const rows = hist.get(c.planet) ?? [];
    const last = rows[rows.length - 1];
    if (last && last.month === c.state.tick) continue;
    if (last && last.month > c.state.tick) rows.length = 0;
    rows.push({ month: c.state.tick, stock: { ...c.state.stock }, orbit: { ...(c.state.orbitStock ?? c.state.stock) }, pops: c.state.pops ?? 0, credits: e.credits, charge: c.state.charge ?? 0 });
    if (rows.length > HISTORY_MONTHS + 1) rows.splice(0, rows.length - HISTORY_MONTHS - 1);
    hist.set(c.planet, rows);
    changed = true;
  }
  for (const p of [...hist.keys()]) if (!e.colonies.some((c) => c.planet === p)) { hist.delete(p); changed = true; }
  if (changed) { dirty = true; if (performance.now() - written >= WRITE_MS) writeHistory(); }
}
/** The graphs are written now and then (not every month), and when the page is left. */
const WRITE_MS = 5000;
let written = 0, dirty = false;
function writeHistory() {
  written = performance.now(); dirty = false;
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(Object.fromEntries([...hist].map(([p, rows]) => [p, rows.map(pack)])))); } catch { /* storage blocked */ }
}
const flush = () => { if (dirty) writeHistory(); };
if (typeof document !== "undefined") { // (not under node --test)
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}

export const historyOf = (planet: number | null): Sample[] => (planet === null ? [] : hist.get(planet) ?? []);
