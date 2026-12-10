// A simple greedy planner that plays one planet game with the same check/apply as the player.
// Used by rival factions, and by the smoke test that proves fresh planets are playable.
import { DISTRICTS, FREIGHTER, MARKET, POP, TECHS, TERRAIN_ACTIONS } from "./data.ts";
import { apply, check, countOrbital, orbitals, economy, launchCapacity, LIFTABLE, order, setLift, waitingFor } from "./engine.ts";
import type { GameState, Resource, Stock } from "./types.ts";
import { demobilise } from "./ground.ts";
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

/** Military districts a rival lays down for them at most. */
const MILITARY_MAX = 3;
/** Defences and barracks a colony at war (or arming for one) puts up, in this order, one at a time. */
const DEFENCES = ["bunker", "flak_battery", "war_factory", "barracks", "shield_dome", "commando_school"];

/** One month of decisions (no tick): place what the economy lacks, research, and expand when out of room. With
 *  `armed` (at war or arming), it first fortifies: a defence or barracks building on a free slot, one at a time. */
export function aiMonth(s: GameState, armed = false): GameState {
  if (s.phase !== "colony") return aiLand(s);
  // a levy while at war (or arming) drafts more infantry; in peace they go back to work
  if (armed && !s.levy && s.pops !== undefined) s = { ...s, levy: true };
  else if (!armed && s.levy) s = demobilise(s);
  if (armed && !s.queue.some((o) => (o.action.kind === "building" && DEFENCES.includes(o.action.id)) || (o.action.kind === "district" && o.action.id === "military"))) {
    const have = new Set(s.blocks.filter((b) => b.owned && !b.holder).map((b) => b.building));
    const todo = DEFENCES.filter((x) => !have.has(x));
    let placed = false;
    for (const id of todo) {
      const k = s.blocks.findIndex((_, block) => !check(s, { kind: "building", id, block }));
      if (k >= 0) { s = order(s, { kind: "building", id, block: k }); placed = true; break; }
    }
    // defences only go on military districts: lay one down when every one has its building (a few at most)
    const bare = s.blocks.some((b) => b.owned && !b.holder && b.district === "military" && !b.building);
    if (!placed && todo.length && !bare && s.blocks.filter((b) => b.district === "military").length < MILITARY_MAX) {
      const k = s.blocks.findIndex((_, block) => !check(s, { kind: "district", id: "military", block }));
      if (k >= 0) s = order(s, { kind: "district", id: "military", block: k });
    }
  }
  // an orbital cannon over a military district, once it knows how
  if (armed && !countOrbital(s, "cannon") && !s.queue.some((o) => o.action.kind === "orbital" && o.action.id === "cannon")) {
    const k = s.blocks.findIndex((_, block) => !check(s, { kind: "orbital", id: "cannon", block, layer: 0 }));
    if (k >= 0) s = order(s, { kind: "orbital", id: "cannon", block: k, layer: 0 });
  }
  const e = economy(s);
  // housing first (pops grow into it), then food (growth eats it), then what the economy lacks
  // pops eat per head: farm ahead for the pops still to come into free housing, not just for today's
  const hungry = e.net.food < 1 + POP.food * Math.max(0, e.housing - e.pops) || e.shortages.includes("food");
  // power first when the grid is (or is about to be) short: everything else draws on it
  const spare = e.power.supply - e.power.demand;
  const want = hungry ? "farm" : spare < 1 ? "energy" : e.housing - e.workersDemand < 2 ? "city"
    : spare < 2 ? "energy" : e.net.alloys <= 0 && e.net.minerals >= 4 ? "industry" : e.net.minerals < 3 ? "mine" : "industry";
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
  // a full ring with no alloys: rebuild a surplus generator or farm as industry (the one bit of replanning it does)
  if (e.net.alloys <= 0 && !s.blocks.some((b) => b.district === "industry") && s.stock.minerals >= DISTRICTS.find((d) => d.id === "industry")!.cost
    && !s.blocks.some((_, k) => !check(s, { kind: "district", id: "industry", block: k }))) {
    const spare = (d: string) => (d === "energy" ? e.power.supply - e.power.demand >= 6 : d === "farm" ? e.net.food >= 6 : false);
    const k = s.blocks.findIndex((b, k) => b.district && !b.building && spare(b.district) && !s.queue.length
      && !check(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k }));
    if (k >= 0) s = order(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k });
  }
  for (const t of TECHS) if (!check(s, { kind: "research", id: t.id })) s = apply(s, { kind: "research", id: t.id });
  const rich = { ...s, stock: { ...s.stock, minerals: 1e9 } };
  const free = s.blocks.some((_, k) => !check(rich, { kind: "district", id: want, block: k }));
  if (free) return s;
  // out of room: clear a held feature (jungle, swamp, ice, ruins) into land districts can use, one at a time
  if (!s.queue.some((o) => o.action.kind === "terrain")) {
    for (const t of TERRAIN_ACTIONS.filter((x) => x.clear || x.find)) {
      const k = s.blocks.findIndex((_, k) => !check(s, { kind: "terrain", id: t.id, block: k }));
      if (k >= 0) { s = order(s, { kind: "terrain", id: t.id, block: k }); break; }
    }
  }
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

/** No shipyard yet (built or queued): order one in mid orbit over the first block that takes it. Goods missing in
 *  orbit are waited for, so this also tells the lifts what to bring up. */
export function aiShipyard(s: GameState): GameState {
  if (s.phase === "colony" && s.queue.length === 0 && s.orbitStock.alloys >= 250) {
    // well stocked: make the shipyard a Drydock (cruisers)
    const at = orbitals(s.orbit).find((o) => o.id === "shipyard");
    const up = at && { kind: "orbital", id: "shipyard2", block: at.block, layer: at.layer } as const;
    if (up && !check(s, up)) return order(s, up);
  }
  if (s.phase !== "colony" || countOrbital(s, "shipyard") || s.queue.some((o) => o.action.kind === "orbital" && o.action.id === "shipyard")) return s;
  const lots = { ...s, orbitStock: { minerals: 1e9, energy: 1e9, food: 1e9, alloys: 1e9, research: 0 } };
  const k = s.blocks.findIndex((_, block) => !check(lots, { kind: "orbital", id: "shipyard", block, layer: 1 }));
  if (k < 0) return s;
  // order it with what is in orbit now; the rest is waited for (launches lift it by themselves)
  const a = { kind: "orbital", id: "shipyard", block: k, layer: 1 } as const;
  if (check(s, a) && !/^Needs /.test(check(s, a)!)) return s;
  return { ...order({ ...s, nearby: lots.orbitStock }, a), nearby: s.nearby };
}

// ------------------------------------------------------------------ trade
/** Lift what piles up on the surface into orbit, where freighters can sell it; stop once the pile is gone.
 *  Uses only launch capacity that other orders leave free. */
export function aiExport(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  let free = launchCapacity(s).up - (s.lifts ?? []).filter((l) => l.up).reduce((t, l) => t + l.amount, 0);
  for (const k of [...LIFTABLE].sort((a, b) => s.stock[b] - s.stock[a])) {
    const cur = (s.lifts ?? []).find((l) => l.up && l.resource === k)?.amount ?? 0;
    const stocked = s.orbitStock[k] >= 8 * FREIGHTER.hold; // enough up there to sell for a while: let another pile have the launches
    if (cur === 0 && free >= 1 && s.stock[k] >= MARKET.aiExport && !stocked) {
      const n = Math.min(free, 10);
      s = setLift(s, { resource: k, amount: n, up: true }); free -= n;
    } else if (cur > 0 && (s.stock[k] < MARKET.aiExport / 2 || stocked)) { s = setLift(s, { resource: k, amount: 0, up: true }); free += cur; }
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
