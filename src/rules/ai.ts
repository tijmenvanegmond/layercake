// A simple greedy planner that plays one planet game with the same check/apply as the player.
// Used by rival factions, and by the smoke test that proves fresh planets are playable.
import { CITY_FOCI, DISTRICTS, HAPPY, LEVELS, FREIGHTER, MARKET, POP, TECHS, TERRAIN_ACTIONS } from "./data.ts";
import { apply, check, countOrbital, orbitals, costOf, economy, freeSurface, launchCapacity, levelOf, LIFTABLE, order, preview, setLift, slotsOf } from "./engine.ts";
import type { Economy } from "./engine.ts";
import type { Action, GameState } from "./types.ts";
import { demobilise } from "./ground.ts";
import { happiness } from "./pops.ts";
import { sysOf, travelTime } from "./galaxy.ts";
import { addRoute, checkRoute, hullsAt } from "./logistics.ts";
import type { Route } from "./logistics.ts";
import { hostOf, market, PLAYER, spare, tariff } from "./trade.ts";
import type { Empire } from "./empire.ts";

/** Scan the ring evenly, then land where the first city's border reaches the most land. */
export function aiLand(s: GameState): GameState {
  const n = s.blocks.length;
  // spread the scans round the ring, skipping blocks it can't scan (held by someone's troops on a shared planet)
  for (let k = 0; s.phase === "orbit" && s.scansLeft > 0 && k < 3 * n; k++) {
    const block = (Math.floor((k * n) / 3) + Math.floor(k / 3)) % n;
    if (!check(s, { kind: "scan", block })) s = apply(s, { kind: "scan", block });
  }
  const reach = (k: number) => (check(s, { kind: "land", block: k }) ? -1 : apply(s, { kind: "land", block: k }).blocks.filter((b) => b.owned).length);
  const sites = s.blocks.map((_, k) => reach(k));
  const best = sites.indexOf(Math.max(...sites));
  return best >= 0 && sites[best] >= 0 ? apply(s, { kind: "land", block: best }) : s;
}

/** Military districts a rival lays down for them at most. */
const MILITARY_MAX = 3;
/** Defences and barracks a colony at war (or arming for one) puts up, in this order, one at a time. */
const DEFENCES = ["bunker", "flak_battery", "war_factory", "barracks", "rocket_battery", "shield_dome", "plasma_battery", "commando_school"];

/** One month of decisions (no tick): place what the economy lacks, research, and expand when out of room. With
 *  `armed` (at war or arming), it first fortifies: a defence or barracks building on a free slot, one at a time. */
export function aiMonth(s: GameState, armed = false): GameState {
  if (s.phase !== "colony") return aiLand(s);
  // a levy while at war (or arming) drafts more infantry; in peace, or once it breeds unrest, they go back to work
  const unrest = s.unrest ?? 0;
  if (armed && !s.levy && s.pops !== undefined && unrest < HAPPY.ai.levyOff / 2) s = { ...s, levy: true };
  else if (s.levy && (!armed || (unrest >= HAPPY.ai.levyOff && !s.scars))) s = demobilise(s); // never while fighting at home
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
  // unhappy people: a park on a city with a free slot, one at a time (in peace: defences come first)
  if (!armed && happiness(s).value < HAPPY.ai.unhappy && !s.queue.some((o) => o.action.kind === "building" && o.action.id === "park")) {
    const k = s.blocks.findIndex((_, block) => !check(s, { kind: "building", id: "park", block }));
    if (k >= 0 && freeSurface(s, "minerals") - (costOf(s, { kind: "building", id: "park", block: k }).surface.minerals ?? 0) >= 60) s = order(s, { kind: "building", id: "park", block: k });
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
      && !check(s, { kind: "demolish", block: k }) // not one an enemy's troops hold on a shared planet
      && !check(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k }));
    if (k >= 0) s = order(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k });
  }
  for (const t of TECHS) if (!check(s, { kind: "research", id: t.id })) s = apply(s, { kind: "research", id: t.id });
  s = aiDevelop(s, e, armed);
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
  const city = s.blocks.findIndex((b, k) => b.district === "city" && !check(s, { kind: "upgrade", block: k }));
  return city >= 0 ? order(s, { kind: "upgrade", block: city }) : s;
}

/** Buildings the AI puts on free slots for its economy (defences go up in aiMonth's armed step). */
const ECONOMY_BUILDINGS = ["foundry", "smelter", "refinery", "recycler", "hydroponics", "purifier", "power_plant", "lab", "observatory", "arcology", "park", "vertical_farm", "core_tap"];
/** What a month's change in goods (and spare power, and credits) is worth to a colony with this economy. */
function worth(d: Record<string, number>, e: Economy, credits = 0) {
  const spare = e.power.supply - e.power.demand, hungry = e.net.food < 2;
  return (d.alloys ?? 0) * 2 + (d.research ?? 0) * 1.5 + (d.minerals ?? 0) + (d.food ?? 0) * (hungry ? 2 : 0.7)
    + (d.energy ?? 0) * (spare < 2 ? 1.5 : 0.4) + credits * 0.8;
}
/** Once there is minerals to spare (every 3 months, a short queue): the best economy building on a free slot; with no
 *  free slot, level up a built-up district (toward its second slot); a city of level 3 gets a focus (a Citadel when armed, else
 *  whichever pays most where it stands). */
export function aiDevelop(s: GameState, e: Economy = economy(s), armed = false): GameState {
  if (s.tick % 3 !== 0 || s.queue.length >= 2) return s;
  const own = (k: number) => s.blocks[k].owned && !s.blocks[k].holder;
  // a focus first: it is cheap and the upgrade is wasted without one
  const city = s.blocks.findIndex((b, k) => own(k) && b.district === "city" && slotsOf(b) > 1 && !b.focus);
  if (city >= 0) {
    const score = (id: string) => {
      const a = { kind: "focus" as const, id, block: city };
      if (check(s, a)) return -Infinity;
      if (id === "citadel") return armed ? Infinity : -1;
      const d = preview(s, a)!, glad = happiness(apply(s, a)).target - happiness(s).target;
      return worth(d, e, economy(apply(s, a)).credits - e.credits) + (happiness(s).value < HAPPY.ai.unhappy ? glad : 0);
    };
    const best = CITY_FOCI.map((f) => f.id).sort((x, y) => score(y) - score(x))[0];
    if (score(best) > -Infinity) return order(s, { kind: "focus", id: best, block: city });
  }
  // only what leaves a little over (districts come first: aiMonth saves up for what it wants)
  const spare = (a: Action) => freeSurface(s, "minerals") - (costOf(s, a).surface.minerals ?? 0) >= 60;
  let pick: { id: string; block: number; v: number } | null = null;
  for (const id of ECONOMY_BUILDINGS) {
    const block = s.blocks.findIndex((_, k) => own(k) && !check(s, { kind: "building", id, block: k }));
    if (block < 0 || !spare({ kind: "building", id, block })) continue;
    const v = worth(preview(s, { kind: "building", id, block })!, e);
    if (v > 0.5 && (!pick || v > pick.v)) pick = { id, block, v };
  }
  if (pick) return order(s, { kind: "building", id: pick.id, block: pick.block });
  // no slot worth filling: level up a district that already has its building (industry first; cities grow in aiGrow)
  const rank = (d: string | null) => ["industry", "mine", "farm", "energy"].indexOf(d ?? "");
  const up = s.blocks.map((b, k) => k).filter((k) => own(k) && s.blocks[k].building && rank(s.blocks[k].district) >= 0 && !check(s, { kind: "upgrade", block: k }))
    .sort((x, y) => rank(s.blocks[x].district) - rank(s.blocks[y].district) || levelOf(s.blocks[x]) - levelOf(s.blocks[y]));
  // ...and only where the level pays: more output, or a second slot that would hold something worth having
  const worthIt = (k: number) => {
    const a = { kind: "upgrade" as const, block: k };
    if (levelOf(s.blocks[k]) + 1 !== LEVELS.slot2) return worth(preview(s, a)!, e) > 0.5;
    const t = apply({ ...s, stock: { ...s.stock, minerals: 1e6, alloys: 1e6 } }, a);
    return ECONOMY_BUILDINGS.some((id) => !check(t, { kind: "building", id, block: k }) && worth(preview(t, { kind: "building", id, block: k })!, e) > 0.5);
  };
  const k = up.slice(0, 4).find(worthIt);
  return k !== undefined && spare({ kind: "upgrade", block: k }) ? order(s, { kind: "upgrade", block: k }) : s;
}

/** No shipyard yet (built or queued): order one in low orbit (else high) over the first block that takes it. Goods missing in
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
  // low orbit first (cheaper, and out of the line of fire), else high
  const slot = ([0, 1] as const).flatMap((layer) => s.blocks.map((_, block) => ({ block, layer })))
    .find((x) => !check(lots, { kind: "orbital", id: "shipyard", ...x }));
  if (!slot) return s;
  // order it with what is in orbit now; the rest is waited for (launches lift it by themselves)
  const a = { kind: "orbital", id: "shipyard", ...slot } as const;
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
        const enough = side === "sell" ? spare(c.state, k, true) >= FREIGHTER.hold : spare(hc.state, k, h.id !== PLAYER) >= FREIGHTER.hold && !h.embargo.includes(k);
        if (!enough) continue;
        const score = gain({ ...r, id: -1, priority: 0 }) / (1 + travelTime(x.galaxy, c.planet, hc.planet) / 24);
        if (score > (best?.score ?? 0) && gain({ ...r, id: -1, priority: 0 }) >= MARKET.aiMargin && !checkRoute(x, r)) best = { r, score };
      }
    }
  }
  return best ? addRoute(x, best.r) : x;
}
