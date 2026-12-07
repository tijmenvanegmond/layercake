// A simple greedy planner that plays one planet game with the same check/apply as the player.
// Used by rival factions, and by the smoke test that proves fresh planets are playable.
import { DISTRICTS, FREIGHTER, MARKET, TECHS } from "./data.ts";
import { apply, check, economy, launchCapacity, LIFTABLE, order, setLift } from "./engine.ts";
import type { GameState, Resource, Stock } from "./types.ts";
import { sysOf, travelTime } from "./galaxy.ts";
import { addRoute, checkRoute, hullsAt } from "./logistics.ts";
import type { Route } from "./logistics.ts";
import { hostOf, market, PLAYER, spare, tariff } from "./trade.ts";
import type { Empire } from "./empire.ts";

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
    : e.net.energy < 2 ? "energy" : e.net.alloys <= 0 && e.net.minerals >= 2 ? "industry" : e.net.minerals < 3 ? "mine" : "industry";
  for (const id of [want, "farm", "energy", "mine", "industry"]) {
    const i = s.blocks.findIndex((_, k) => !check(s, { kind: "district", id, block: k }));
    if (i >= 0) { s = order(s, { kind: "district", id, block: i }); break; }
    if (DISTRICTS.find((d) => d.id === id)!.cost > s.stock.minerals) break; // save up for what we want
  }
  for (const t of TECHS) if (!check(s, { kind: "research", id: t.id })) s = apply(s, { kind: "research", id: t.id });
  const rich = { ...s, stock: { ...s.stock, minerals: 1e9 } };
  const free = s.blocks.some((_, k) => !check(rich, { kind: "district", id: want, block: k }));
  if (free) return s;
  // out of room for what we want: found a city on the border, else grow one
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

// ------------------------------------------------------------------ trade
/** Lift what piles up on the surface into orbit, where freighters can sell it; stop once the pile is gone.
 *  Uses only launch capacity that other orders leave free. */
export function aiExport(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  let free = launchCapacity(s).up - (s.lifts ?? []).filter((l) => l.up).reduce((t, l) => t + l.amount, 0);
  for (const k of [...LIFTABLE].sort((a, b) => s.stock[b] - s.stock[a])) {
    const cur = (s.lifts ?? []).find((l) => l.up && l.resource === k)?.amount ?? 0;
    if (cur === 0 && free >= 1 && s.stock[k] >= MARKET.aiExport) {
      const n = Math.min(free, 10);
      s = setLift(s, { resource: k, amount: n, up: true }); free -= n;
    } else if (cur > 0 && s.stock[k] < MARKET.aiExport / 2) s = setLift(s, { resource: k, amount: 0, up: true });
  }
  return s;
}

/** An AI faction's look at its trade routes: drop the ones that no longer pay, open the most profitable new one.
 *  Sells what it has spare where it fetches more than at home; buys what it lacks where it costs less than at home. */
export function aiTrade(x: Empire): Empire {
  const own = market(x.colonies, true);
  const gain = (r: Route) => {
    const h = hostOf(x, r.to);
    if (!h || !h.pact) return 0;
    const p = market(h.colonies, h.id !== PLAYER)[r.resource].price, t = tariff(h.relation), home = own[r.resource].price;
    return r.trade!.side === "sell" ? (p * (1 - t)) / home : home / (p * (1 + t));
  };
  let routes = x.routes.filter((r) => !r.trade || gain(r) >= 1);
  x = { ...x, routes };
  if (routes.filter((r) => r.trade).length >= MARKET.aiRoutes) return x;
  const homes = x.colonies.filter((c) => c.state.phase === "colony" && hullsAt(x, c.planet).length);
  let best: { r: Omit<Route, "id" | "priority">; score: number } | null = null;
  for (const h of x.rivals) {
    if (!h.pact || !h.met) continue;
    for (const hc of h.colonies) {
      if (hc.state.phase !== "colony" || !x.known.includes(sysOf(hc.planet))) continue;
      // it buys from your depots, but never sells into them unasked (that would spend your credits)
      for (const c of homes) for (const k of LIFTABLE) for (const side of (h.id === PLAYER ? ["buy"] : ["sell", "buy"]) as ("sell" | "buy")[]) {
        const r = { from: c.planet, to: hc.planet, resource: k, rule: { kind: "fixed" as const, amount: FREIGHTER.hold }, trade: { side } };
        const enough = side === "sell" ? spare(c.state, k, true) >= FREIGHTER.hold : spare(hc.state, k, h.id !== PLAYER) >= FREIGHTER.hold && !(h.embargo ?? []).includes(k);
        if (!enough) continue;
        const score = gain({ ...r, id: -1, priority: 0 }) / (1 + travelTime(x.galaxy, c.planet, hc.planet) / 24);
        if (score > (best?.score ?? 0) && gain({ ...r, id: -1, priority: 0 }) >= MARKET.aiMargin && !checkRoute(x, r)) best = { r, score };
      }
    }
  }
  return best ? addRoute(x, best.r) : x;
}
