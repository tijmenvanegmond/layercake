// A simple greedy planner that plays one planet game with the same check/apply as the player.
// Used by rival factions, and by the smoke test that proves fresh planets are playable.
import { DISTRICTS, TECHS } from "./data.ts";
import { apply, check, economy, launchCapacity, LIFTABLE, order, setLift } from "./engine.ts";
import type { GameState, Resource, Stock } from "./types.ts";

/** Scan the ring evenly, then land where the first city's border reaches the most land. */
export function aiLand(s: GameState): GameState {
  const n = s.blocks.length;
  for (let k = 0; s.phase === "orbit" && s.scansLeft > 0; k++) s = apply(s, { kind: "scan", block: Math.floor((k * n) / 3) % n });
  const reach = (k: number) => (check(s, { kind: "land", block: k }) ? -1 : apply(s, { kind: "land", block: k }).blocks.filter((b) => b.owned).length);
  const sites = s.blocks.map((_, k) => reach(k));
  const best = sites.indexOf(Math.max(...sites));
  return best >= 0 && sites[best] >= 0 ? apply(s, { kind: "land", block: best }) : s;
}

/** One month of decisions (no tick): place what the economy lacks, research, and expand when out of room. */
export function aiMonth(s: GameState): GameState {
  if (s.phase !== "colony") return aiLand(s);
  const e = economy(s);
  const want = e.workersSupply - e.workersDemand < 2 ? "city" : e.net.food < 1 ? "farm"
    : e.net.energy < 2 ? "energy" : e.net.alloys <= 0 && e.net.minerals >= 4 ? "industry" : e.net.minerals < 3 ? "mine" : "industry";
  for (const id of [want, "farm", "energy", "mine", "industry"]) {
    const i = s.blocks.findIndex((_, k) => !check(s, { kind: "district", id, block: k }));
    if (i >= 0) { s = order(s, { kind: "district", id, block: i }); break; }
    if (DISTRICTS.find((d) => d.id === id)!.cost > s.stock.minerals) break; // save up for what we want
  }
  // no ground for mines: deep-survey held land for deposits (mines work any block with one)
  if (want === "mine" && !s.blocks.some((_, k) => !check({ ...s, stock: { ...s.stock, minerals: 1e9 } }, { kind: "district", id: "mine", block: k }))) {
    const k = s.blocks.findIndex((b, k) => b.owned && !b.district && !check(s, { kind: "deep", block: k }));
    if (k >= 0) s = apply(s, { kind: "deep", block: k });
  }
  for (const t of TECHS) if (!check(s, { kind: "research", id: t.id })) s = apply(s, { kind: "research", id: t.id });
  const rich = { ...s, stock: { ...s.stock, minerals: 1e9 } };
  const free = s.blocks.some((_, k) => !check(rich, { kind: "district", id: want, block: k }));
  if (free) return s;
  // out of room for what we want: scan past the border (new cities need scanned land), found a city there, else grow one
  const edge = s.blocks.findIndex((_, k) => !check(s, { kind: "survey", block: k }));
  if (edge >= 0) s = apply(s, { kind: "survey", block: edge });
  const owned = s.blocks.filter((b) => b.owned).length;
  const gains = s.blocks.map((_, k) => (check(s, { kind: "district", id: "city", block: k }) ? 0
    : apply(s, { kind: "district", id: "city", block: k }).blocks.filter((b) => b.owned).length - owned));
  const best = Math.max(...gains);
  if (best > 0) return order(s, { kind: "district", id: "city", block: gains.indexOf(best) });
  const city = s.blocks.findIndex((_, k) => !check(s, { kind: "upgrade", block: k }));
  return city >= 0 ? order(s, { kind: "upgrade", block: city }) : s;
}

/** Standing launch orders that fill orbit up to `want` (and stop once it is there). */
export function aiLift(s: GameState, want: Partial<Stock>): GameState {
  if (s.phase !== "colony") return s;
  const cap = launchCapacity(s).up;
  for (const k of LIFTABLE) {
    const gap = Math.max(0, Math.ceil((want[k] ?? 0) - s.orbitStock[k]));
    s = setLift(s, { resource: k as Resource, amount: Math.min(gap, cap), up: true });
  }
  return s;
}
