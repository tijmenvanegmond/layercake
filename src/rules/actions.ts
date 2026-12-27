// Actions on a ring: what they cost and take, whether they're allowed (check), ordering them into the build queue, and applying them.
import { BUILD_TIME, BUILDERS, CLIMATE, CITY, DIG, FLIGHT, LANDER, DISTRICTS, LAYERS, TERRAIN_ACTIONS, ORBIT_COST_STEP, TETHER, POP, REFUND, RING, SPRAWL, LEVELS, GROUND } from "./data.ts";
import { bandOf, climateBlocks, depthOf, seaState, shoresOf, windOf } from "./climate.ts";
import { coreLeft, coreMax } from "./core.ts";
import { tooDamaged } from "./damage.ts";
import { altitude, checkFly, fly } from "./flight.ts";
import { economy, LIFTABLE, linkKey, linksAt, onTether, r2, skyLinks } from "./economy.ts";
import type { ActiveSkyLink, ActiveSynergy } from "./economy.ts";
import { freeSlot, SLOTS, actionName, bodyOf, bodyOfClass, BUILDING_BY_ID, buildingsOn, countOrbital, DISTRICT_BY_ID, emptyOrbit, FOCUS_BY_ID, hasBuilding, logged, mateOf, ORBIT_LAYERS, ORBITAL_BY_ID, ruinFind, scanBlocked, scanOf, scanWith, settle, slotsOf, DEPOSIT_BY_ID, hasDeposit, TECH_BY_ID, techBlocked, techMult, techSum, TERRAIN_ACTION_BY_ID, TERRAIN_BY_ID, waitingFor, levelOf, maxLevelOf, isLandingSite, nextLevel, reachOf, fitsDistrict, picksSpec, specialized } from "./ring.ts";
import { RESOURCES } from "./types.ts";
import type { Action, Block, DistrictDef, GameState, OrbitalDef, Order, Output, Resource, Stock } from "./types.ts";

/** Orbital cost of structure `id` over block i in a layer (rises with the layer; a Spaceport below takes a share off). */
export function orbitalCost(s: GameState, id: string, i: number, layer: number = ORBITAL_BY_ID[id].layers[0]): Partial<Record<Resource, number>> {
  const b = s.blocks[i], disc = b ? Math.max(0, ...buildingsOn(b).map((x) => BUILDING_BY_ID[x].orbitDiscount ?? 0)) : 0;
  const k = (1 + ORBIT_COST_STEP * layer) * (1 - disc) * (id !== "elevator" && onTether(s.orbit, i, layer) ? 1 - TETHER.discount : 1);
  return Object.fromEntries(Object.entries(ORBITAL_BY_ID[id].cost).map(([r, v]) => [r, Math.round(v * k)]));
}
/** Everything paid for a station so far: each level's step over its slot. */
export function orbitalSpent(s: GameState, id: string, block: number, layer: number): Partial<Record<Resource, number>> {
  const out: Partial<Record<Resource, number>> = {};
  for (let d: OrbitalDef | undefined = ORBITAL_BY_ID[id]; d; d = d.from ? ORBITAL_BY_ID[d.from] : undefined)
    for (const [k, v] of Object.entries(orbitalCost(s, d.id, block, layer)) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** How many builders this colony has: orders they work on go up side by side (BUILDERS). */
export function builders(s: GameState): number {
  const cities = s.blocks.filter((b) => b.district === "city" && b.owned && !b.holder && b.level >= BUILDERS.cityLevel).length;
  return BUILDERS.base + Math.min(BUILDERS.fromCities, cities) + techSum(s.techs ?? [], "builders");
}
const short = (o: Order) => !!o.waiting && Object.values(o.waiting).some((v) => (v ?? 0) > 0);
/** A month of building: orders still waiting for goods take what has reached this depot (in queue order, so the top of
 *  the queue is served first); the colony's builders each work one month on the first orders that have all their goods.
 *  A finished order takes effect (or is refunded if it no longer fits). */
export function build(s: GameState): GameState {
  const q = s.queue ?? [];
  if (!q.length) return s;
  let orbitStock = s.orbitStock, free = builders(s);
  const next: Order[] = [], done: Order[] = [];
  for (let o of q) {
    if (short(o)) {
      // goods still on their way: no work on it until all of them are here (this month goes on taking them)
      const filled = fill(orbitStock, o);
      orbitStock = filled.stock;
      next.push(short(filled.order) ? filled.order : { ...filled.order, waiting: undefined });
      continue;
    }
    if (free <= 0) { next.push(o); continue; }
    free--;
    o = { ...o, left: o.left - 1 };
    (o.left > 0 ? next : done).push(o);
  }
  s = { ...s, orbitStock, queue: next };
  // a ring extension moves blocks along, so it lands after whatever else finished this month
  for (const o of [...done.filter((x) => x.action.kind !== "extend"), ...done.filter((x) => x.action.kind === "extend")]) {
    const what = actionName(o.action), why = check(rich(s), o.action);
    s = why ? logged(refund(s, o), { tick: s.tick, at: "block" in o.action && o.action.kind !== "extend" ? { block: o.action.block } : undefined, text: `${what} cancelled (${why}); costs refunded`, kind: "bad" })
      : logged(effect(s, o.action), { tick: s.tick, at: "block" in o.action && o.action.kind !== "extend" ? { block: o.action.block } : undefined, text: `${what} finished${"block" in o.action && o.action.kind !== "extend" ? ` on block ${o.action.block + 1}` : ""}`, kind: "good" });
  }
  return s;
}
const rich = (s: GameState): GameState => {
  const lots = Object.fromEntries(RESOURCES.map((k) => [k, 1e9])) as Stock;
  return { ...s, stock: lots, orbitStock: lots };
};
/** Move what an order is waiting for out of the depot into the order. */
export function fill(depot: Stock, o: Order): { stock: Stock; order: Order } {
  const stock = { ...depot }, waiting = { ...o.waiting }, paid = { ...o.paid.orbit };
  for (const [k, v] of Object.entries(waiting) as [Resource, number][]) {
    const take = Math.min(v, stock[k]);
    if (take <= 0) continue;
    stock[k] = r2(stock[k] - take); waiting[k] = r2(v - take); paid[k] = r2((paid[k] ?? 0) + take);
  }
  return { stock, order: { ...o, waiting, paid: { ...o.paid, orbit: paid } } };
}
export function refund(s: GameState, o: Order): GameState {
  const stock = { ...s.stock }, orbitStock = { ...s.orbitStock };
  for (const [k, v] of Object.entries(o.paid.surface) as [Resource, number][]) stock[k] += v;
  for (const [k, v] of Object.entries(o.paid.orbit) as [Resource, number][]) orbitStock[k] += v;
  return { ...s, stock, orbitStock };
}

/** Research a tech costs with these techs known: each known tech makes the next a little dearer (SPRAWL.tech). */
export const techCost = (techs: string[], id: string) => Math.round((TECH_BY_ID[id]?.cost ?? 0) * (1 + SPRAWL.tech * techs.length));
/** How many of this district or building the colony has (on blocks it holds) or has queued. */
export function owns(s: GameState, kind: "district" | "building", id: string): number {
  const built = s.blocks.reduce((t, b) => t + (!b.owned || b.holder ? 0 : kind === "district" ? +(b.district === id) : +hasBuilding(b, id)), 0);
  return built + (s.queue ?? []).filter((o) => o.action.kind === kind && o.action.id === id).length;
}
/** Sprawl: the price multiplier for one more of something the colony already has `have` of. */
export const sprawl = (have: number, free = SPRAWL.free, step = SPRAWL.step) => 1 + step * Math.max(0, have - free + 1);
/** Orbital structures of this family over the colony, built or queued (upgrades don't add one). */
const ownsOrbital = (s: GameState, kind: string) => countOrbital(s, kind)
  + (s.queue ?? []).filter((o) => o.action.kind === "orbital" && !ORBITAL_BY_ID[o.action.id].from && ORBITAL_BY_ID[o.action.id].kind === kind).length;
const scale = (c: Partial<Stock>, k: number): Partial<Stock> => (k === 1 ? c : Object.fromEntries(Object.entries(c).map(([r, v]) => [r, Math.round(v * k)])));

/** What an action costs, from which stockpile. */
export function costOf(state: GameState, a: Action): { surface: Partial<Stock>; orbit: Partial<Stock> } {
  const surface = (c: Partial<Stock>) => ({ surface: c, orbit: {} });
  switch (a.kind) {
    case "research": return surface({ research: techCost(state.techs, a.id) });
    case "orbital": {
      const o = ORBITAL_BY_ID[a.id], k = o.from ? 1 : sprawl(ownsOrbital(state, o.kind), SPRAWL.orbitalFree, SPRAWL.orbitalStep);
      return { surface: scale({ ...o.groundCost }, k), orbit: scale(orbitalCost(state, a.id, a.block, a.layer), k) };
    }
    case "upgrade": {
      const b = state.blocks[a.block], L = nextLevel(b), d = DISTRICT_BY_ID[b.district ?? ""];
      if (isLandingSite(b)) return surface({ minerals: LANDER.unpackCost });
      const minerals = b.district === "city" ? CITY.upgradeCost[L] ?? 0 : Math.round((d?.cost ?? 0) * (LEVELS.mult[L] ?? 0));
      return surface({ minerals, ...(LEVELS.alloys[L] ? { alloys: LEVELS.alloys[L] } : {}) });
    }
    case "focus": return surface(state.blocks[a.block]?.focus ? { minerals: LEVELS.focusCost } : {});
    case "district": return surface({ minerals: Math.round(DISTRICT_BY_ID[a.id].cost * sprawl(owns(state, "district", a.id))) });
    case "building": return surface({ minerals: Math.round(BUILDING_BY_ID[a.id].cost * sprawl(owns(state, "building", a.id))) });
    case "terrain": return surface({ minerals: TERRAIN_ACTION_BY_ID[a.id].cost });
    case "dig": return surface({ minerals: DIG.cost });
    case "extend": return surface(extendCost(state));
    default: return surface({});
  }
}
/** Months of construction an action takes (0 = instant). */
export function buildTime(state: GameState, a: Action): number {
  switch (a.kind) {
    case "district": return a.id === "city" ? BUILD_TIME.city : BUILD_TIME.district;
    case "building": return BUILD_TIME.building;
    case "terrain": {
      const t = TERRAIN_ACTION_BY_ID[a.id], m = t.months ?? BUILD_TIME.terrain;
      return t.clear ? Math.max(1, Math.ceil(m * techMult(state.techs, "clearMult"))) : m;
    }
    case "dig": return BUILD_TIME.dig;
    case "upgrade": return state.blocks[a.block] && isLandingSite(state.blocks[a.block]) ? LANDER.unpackMonths : BUILD_TIME.upgrade + levelOf(state.blocks[a.block]) + 1;
    case "focus": return BUILD_TIME.focus;
    case "extend": return RING.extend.months;
    case "orbital": return BUILD_TIME.orbital + BUILD_TIME.orbitalPerLevel * a.layer;
    default: return 0;
  }
}
/** When each order in the queue is done, in months, and when a new one would start: the builders take orders in turn
 *  (an order waiting for goods is counted as if they were here). */
export function buildEtas(s: GameState): { done: number[]; next: number } {
  const free = Array<number>(Math.max(1, builders(s))).fill(0), done: number[] = [];
  for (const o of s.queue ?? []) {
    const k = free.indexOf(Math.min(...free));
    free[k] += o.left; done.push(free[k]);
  }
  return { done, next: Math.min(...free) };
}
/** Months until order k in the queue is done. */
export const queueEta = (s: GameState, k: number) => buildEtas(s).done[k] ?? 0;
/** The queued order on this block's ground, or (with a layer) in that orbit slot over it, if any. */
export const queuedOn = (s: GameState, block: number, layer?: number) =>
  (s.queue ?? []).find((o) => "block" in o.action && o.action.kind !== "extend" && o.action.block === block
    && (layer === undefined ? o.action.kind !== "orbital" : o.action.kind === "orbital" && o.action.layer === layer));
/** A grounded structure (the elevator's foot) on this block, built or queued. */
const footOn = (s: GameState, block: number) => {
  const low = s.orbit[block]?.[0];
  if (low && ORBITAL_BY_ID[low].grounded) return ORBITAL_BY_ID[low];
  const q = queuedOn(s, block, 0);
  return q && q.action.kind === "orbital" && ORBITAL_BY_ID[q.action.id].grounded ? ORBITAL_BY_ID[q.action.id] : null;
};

/** Pay for an action and queue it (or do it now, if it takes no time). Throws if `check` says no. */
export function order(state: GameState, a: Action): GameState {
  const why = check(state, a);
  if (why) throw new Error(why);
  const t = buildTime(state, a);
  if (!t) return apply(state, a);
  // orbital goods: take what this depot has now; the rest is waited for (freighters bring it from the system's other depots)
  const c = costOf(state, a), orbitStock = { ...state.orbitStock }, taken: Partial<Stock> = {}, waiting: Partial<Stock> = {};
  for (const [k, v] of Object.entries(c.orbit) as [Resource, number][]) {
    taken[k] = Math.min(v, Math.max(0, orbitStock[k])); orbitStock[k] = r2(orbitStock[k] - taken[k]!);
    if (v - taken[k]! > 0) waiting[k] = r2(v - taken[k]!);
  }
  const stock = { ...state.stock };
  for (const [k, v] of Object.entries(c.surface) as [Resource, number][]) stock[k] -= v;
  const o: Order = { action: a, left: t, total: t, paid: { surface: c.surface, orbit: taken } };
  if (Object.keys(waiting).length) o.waiting = waiting;
  return { ...state, stock, orbitStock, queue: [...(state.queue ?? []), o] };
}
/** Move queued order k one place up (-1) or down (+1): builders take orders from the top. */
export function moveOrder(state: GameState, k: number, d: -1 | 1): GameState {
  const j = k + d, q = [...state.queue];
  if (!q[k] || !q[j]) return state;
  [q[k], q[j]] = [q[j], q[k]];
  return { ...state, queue: q };
}
/** Cancel queued order k: everything paid comes back. */
export function cancelOrder(state: GameState, k: number): GameState {
  const o = state.queue[k];
  if (!o) return state;
  return refund({ ...state, queue: state.queue.filter((_, j) => j !== k) }, o);
}

const queueFull = (s: GameState) => ((s.queue ?? []).length >= BUILD_TIME.queueMax ? `Build queue full (${BUILD_TIME.queueMax})` : null);
/** Under construction, or the queue is full (for actions that take time). */
const busy = (s: GameState, block: number) => (queuedOn(s, block) ? "Under construction" : queueFull(s));
/** "Needs ..." if either stockpile is short of the action's cost. */
/** Surface goods already promised to orbit: what queued builds wait for beyond what the system's depots hold.
 *  Launches bring these up by themselves, so they can't be spent on the surface meanwhile. */
export function promised(s: GameState): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const [k, v] of Object.entries(waitingFor(s)) as [Resource, number][]) {
    const gap = v - (s.orbitStock?.[k] ?? 0) - (s.nearby?.[k] ?? 0);
    if (gap > 0) out[k] = Math.min(gap, s.stock[k]);
  }
  return out;
}
/** Surface goods free to spend or send up. */
export const freeSurface = (s: GameState, k: Resource) => Math.max(0, s.stock[k] - (promised(s)[k] ?? 0));
function afford(s: GameState, a: Action): string | null {
  const c = costOf(s, a);
  for (const [k, v] of Object.entries(c.surface) as [Resource, number][]) if (freeSurface(s, k) < v) return `Needs ${v} ${k}`;
  // orbital goods: the system's depots, plus what launches can bring up from this surface (whatever isn't spent on the surface part)
  for (const [k, v] of Object.entries(c.orbit) as [Resource, number][]) {
    const lift = s.phase === "colony" && LIFTABLE.includes(k) ? Math.max(0, freeSurface(s, k) - (c.surface[k] ?? 0)) : 0;
    if ((s.orbitStock?.[k] ?? 0) + (s.nearby?.[k] ?? 0) + lift < v) return `Needs ${v} ${k} in orbit or on the surface`;
  }
  return null;
}

/** Two more segments for a ring habitat: dearer each time it has grown. */
export function extendCost(s: GameState): Partial<Stock> {
  const k = 1 + RING.extend.grow * Math.max(0, (s.blocks.length - bodyOf(s).size.min) / 2);
  return { minerals: Math.round(RING.extend.minerals * k), alloys: Math.round(RING.extend.alloys * k) };
}
/** Why district `d` can't go on block `b` because of the ground itself (terrain, features, research), cost aside. */
function groundFor(state: GameState, b: Block, d: DistrictDef): string | null {
  if (d.tech && !state.techs.includes(d.tech)) return `Needs ${TECH_BY_ID[d.tech].name}`;
  const t = TERRAIN_BY_ID[b.terrain];
  if (t.blocker && !(t.buildTech && state.techs.includes(t.buildTech))) return t.blocker;
  const onDeposit = d.anyDeposit && b.deposit !== "none" && b.vision >= 2;
  if (!d.terrain.includes(b.terrain) && !onDeposit) return `Can't build ${d.name} on ${t.name}${d.anyDeposit ? " without a deposit" : ""}`;
  if (t.needsTech && !state.techs.includes(t.needsTech)) return `Needs ${TECH_BY_ID[t.needsTech].name}`;
  const special = d.terrainTech?.[b.terrain];
  if (special && !onDeposit && !state.techs.includes(special)) return `Needs ${TECH_BY_ID[special].name}`;
  return climateBlocks(state, b, d.id);
}
/** What the ground of block i takes (Tijmen 2026-12-12: make buildable ground clear): the districts that can go on it
 *  whatever they cost, or in a line why none can and what would open it up. Only scanned, empty land you hold with no
 *  order on it; anything else is null (not a site). */
export function siteOf(state: GameState, i: number): { open: string[]; why: string } | null {
  const b = state.blocks[i];
  if (state.phase !== "colony" || !b || !b.owned || b.holder || b.district || b.vision < 1 || queuedOn(state, i)) return null;
  const open = DISTRICTS.filter((d) => !(d.id === "mine" && bodyOf(state).noMining) && !groundFor(state, b, d)).map((d) => d.id);
  if (open.length) return { open, why: "" };
  const t = TERRAIN_BY_ID[b.terrain], know = (id?: string) => !id || state.techs.includes(id);
  const ways = TERRAIN_ACTIONS.filter((x) => x.from === b.terrain).map((x) => `${x.name.toLowerCase()}${know(x.tech) ? "" : ` (${TECH_BY_ID[x.tech!].name})`}`);
  for (const tech of [t.buildTech, t.needsTech, ...DISTRICTS.map((d) => d.terrainTech?.[b.terrain])]) if (tech && !know(tech)) ways.push(`research ${TECH_BY_ID[tech].name}`);
  return { open, why: ways.length ? `${t.name}: ${ways.join(" or ")} first` : `Nothing goes on ${t.name.toLowerCase()}` };
}
/** Why the colony ship can't land on block i (wherever it is now), or null. */
function landBlocked(state: GameState, i: number): string | null {
  const b = state.blocks[i];
  if (!b) return "No such block";
  if (b.holder) return "Held by enemy troops";
  if (b.vision < 1) return "Scan this area first";
  if (b.terrain === "water") return "Can't land on water";
  if (TERRAIN_BY_ID[b.terrain].blocker) return `Can't land on ${TERRAIN_BY_ID[b.terrain].name.toLowerCase()}`;
  return null;
}
/** Why an action can't be done right now, or null if it can. */
export function check(state: GameState, a: Action): string | null {
  const body = bodyOf(state);
  if (a.kind === "extend") {
    if (bodyOfClass(state.planetClass) !== "ring") return "Only ring habitats can be extended";
    if (state.phase !== "colony") return "Land first";
    if (state.blocks.length + 2 > body.size.max) return `Already the biggest ring (${body.size.max} segments)`;
    if ((state.queue ?? []).some((o) => o.action.kind === "extend")) return "Already extending";
    if (!state.blocks[a.block]) return "No such block";
    return queueFull(state) ?? afford(state, a);
  }
  if (body.noMining && (a.kind === "dig" || (a.kind === "district" && a.id === "mine"))) return "Made ground: nothing to mine or dig";
  if (a.kind === "research") {
    return techBlocked(state.techs, a.id) ?? afford(state, a);
  }
  if (a.kind === "altitude") return state.phase === "orbit" && state.ship ? (state.ship.descent !== undefined ? "Coming down to land" : state.ship.low === a.low ? "Already there" : null) : "No colony ship in orbit";
  if (a.kind === "fly") return checkFly(state, a.block, a.land) ?? (a.land ? landBlocked(state, a.block) : null);
  if (a.kind === "orbital" || a.kind === "deorbit") {
    if (state.phase !== "colony") return "Land first";
    const n = state.blocks.length, b = state.blocks[a.block];
    if (!b || !ORBIT_LAYERS.includes(a.layer)) return "No such slot";
    const name = LAYERS[a.layer].name;
    if (queuedOn(state, a.block, a.layer)) return "Already building in this slot";
    if (a.kind === "deorbit") return state.orbit[a.block][a.layer] ? null : "Nothing there to scrap";
    const o = ORBITAL_BY_ID[a.id];
    if (!o) return "Unknown structure";
    if (o.retired) return o.scanner ? "Survey drones are built in the Yard now" : "No longer built";
    if (o.tech && !state.techs.includes(o.tech)) return `Needs ${TECH_BY_ID[o.tech].name}`;
    if (!o.layers.includes(a.layer)) return `${o.name} goes in ${o.layers.map((l) => LAYERS[l].name.toLowerCase()).join(" or ")}`;
    // a survey drone goes up over any block (it never takes a slot)
    if (o.oneShot) return queueFull(state) ?? afford(state, a);
    const mate = state.blocks[mateOf(n, a.block)];
    // over your own block, or over the block opposite yours when nobody holds it
    if (!b.owned && (b.holder || !mate.owned)) return b.holder ? "Another faction holds the block below" : `Hold this block or block ${mateOf(n, a.block) + 1} opposite it`;
    if (o.onDistrict && (!b.owned || b.holder || b.district !== o.onDistrict)) return `${o.name} stands over a ${DISTRICT_BY_ID[o.onDistrict].name.toLowerCase()} district you hold`;
    if (bodyOf(state).hull && o.grounded) return "No elevators on a ring: launches are free";
    if (!o.layers.includes(a.layer)) return `${o.name} goes in ${o.layers.map((l) => LAYERS[l].name.toLowerCase()).join(" or ")}`;
    const here = state.orbit[a.block][a.layer];
    if (o.from) {
      if (here !== o.from) return `Upgrades a built ${ORBITAL_BY_ID[o.from].name}`;
    } else if (here) return `${name} over this block is taken`;
    if (o.grounded && !o.from) {
      if (!b.owned) return `${o.name} stands on the block below: hold it`;
      if (b.building) return `${o.name} needs the building slot below free`;
      if (queuedOn(state, a.block)) return "Under construction below";
    }
    return queueFull(state) ?? afford(state, a);
  }
  const b = state.blocks[a.block];
  if (!b) return "No such block";
  if (b.holder) return "Held by enemy troops";
  if (b.drowned && (a.kind === "building" || a.kind === "upgrade" || a.kind === "focus")) return "Drowned under the sea: reclaim it first";
  if (state.phase === "orbit") {
    if (a.kind === "scan") return (state.ship?.battery ?? 0) >= FLIGHT.satellite ? scanBlocked(state, scanOf(state, a)!) : `A survey satellite takes ${FLIGHT.satellite} battery`;
    if (a.kind === "land") return landBlocked(state, a.block) ?? (state.ship && state.ship.at !== a.block ? "Fly the colony ship over this block first" : null);
    return "Land the colony ship first";
  }
  if (a.kind === "scan" || a.kind === "land") return "Already landed";
  if (a.kind === "upgrade") {
    if (!b.district || !b.owned || b.holder) return "Needs a district you hold";
    const L = nextLevel(b);
    if (L > maxLevelOf(b)) return b.district === "city" ? "Already the biggest city" : "Already the top level";
    if (b.district === "city" && L >= LEVELS.techLevel && !state.techs.includes(LEVELS.tech)) return `Needs ${TECH_BY_ID[LEVELS.tech].name}`;
    if (a.focus ? !FOCUS_BY_ID[a.focus] || !picksSpec(b) : picksSpec(b)) return a.focus ? "No specialization to pick here" : `Level ${LEVELS.focus} is a choice: pick a specialization`;
    const pops = LEVELS.pops[L] ?? 0;
    if (b.district !== "city" && pops && economy(state).pops < pops) return `Needs ${pops} pops in the colony`;
    return busy(state, a.block) ?? tooDamaged(b) ?? afford(state, a);
  }
  if (a.kind === "focus") {
    if (!FOCUS_BY_ID[a.id]) return "Unknown specialization";
    if (b.district !== "city" || !b.owned) return "Only cities specialize";
    if (levelOf(b) < LEVELS.focus) return `Grow the city to level ${LEVELS.focus} first`;
    if (b.focus === a.id) return "Already its specialization";
    return busy(state, a.block) ?? tooDamaged(b) ?? afford(state, a);
  }
  const under = busy(state, a.block);
  if (under) return under;  // outposts: a new city may go on any scanned land beyond your borders (your cities scan past them); everything else needs held land
  const outpost = a.kind === "district" && a.id === "city" && b.vision >= 1;
  if (!b.owned && !outpost) return b.vision >= 1 ? "Outside your borders: only a new city can go here" : "Outside your borders and unscanned: a city or satellite scanning here shows it";
  switch (a.kind) {
    case "district": {
      const d = DISTRICT_BY_ID[a.id];
      if (!d) return "Unknown district";
      if (b.district) return "Block already has a district";
      return groundFor(state, b, d) ?? tooDamaged(b) ?? afford(state, a);
    }
    case "building": {
      const bd = BUILDING_BY_ID[a.id];
      if (!bd) return "Unknown building";
      if (!b.district) return "Build a district first";
      if (!fitsDistrict(bd, b)) return `${bd.name} needs ${bd.districts.map((d) => DISTRICT_BY_ID[d].name).join(" or ")}`;
      { const foot = footOn(state, a.block), n = slotsOf(b);
        if (freeSlot(b, !!foot) < 0) {
          if (foot && n < 2) return `The ${foot.name}'s foot takes this building slot`;
          if (levelOf(b) < maxLevelOf(b) && slotsOf({ ...b, level: maxLevelOf(b) }) > n) return `All ${n} building slot${n > 1 ? "s are" : " is"} taken (upgrade the district for more)`;
          return n > 1 ? `All ${n} building slots are taken` : "Block already has a building";
        } }
      if (hasBuilding(b, a.id)) return `Already has a ${bd.name}`;
      if (bd.tech && !state.techs.includes(bd.tech)) return `Needs ${TECH_BY_ID[bd.tech].name}`;
      if (bd.spec && !specialized(state, bd.spec)) return `Needs a ${FOCUS_BY_ID[bd.spec].name}`;
      if (bd.terrain && !bd.terrain.includes(b.terrain) && !(bd.anyTerrainTech && state.techs.includes(bd.anyTerrainTech)))
        return `${bd.name} only goes on ${bd.terrain.map((t) => TERRAIN_BY_ID[t].name.toLowerCase()).join(" or ")}${bd.anyTerrainTech ? ` (${TECH_BY_ID[bd.anyTerrainTech].name}: anywhere)` : ""}`;
      if (bd.band && bandOf(state, b) !== bd.band) return `${bd.name} only goes on ${bd.band} ground`;
      if (bd.deposit && !hasDeposit(bd, b)) return b.vision >= 2 ? `${bd.name} needs ${DEPOSIT_BY_ID[bd.deposit].name.toLowerCase()} underneath` : "Deep scan this block first";
      if (bd.wind && windOf(state.climate) <= 0) return "No air here: nothing to turn a turbine";
      if (bd.tidal && !shoresOf(state.blocks, a.block)) return `${bd.name} needs a shore beside it`;
      if (bd.core && !coreMax(state)) return "No molten core here to tap";
      if (bd.core && coreLeft(state) <= 0) return "The core is cold: nothing left to tap";
      return tooDamaged(b) ?? afford(state, a);
    }
    case "terrain": {
      const t = TERRAIN_ACTION_BY_ID[a.id];
      if (!t) return "Unknown action";
      if (b.terrain !== t.from) return `Only on ${TERRAIN_BY_ID[t.from].name}`;
      if (b.district && !(a.id === "reclaim" && b.drowned)) return "Clear the block first";
      if (t.tech && !state.techs.includes(t.tech)) return `Needs ${TECH_BY_ID[t.tech].name}`;
      if (a.id === "reclaim" && depthOf(state, b) > 1) return `Too deep to reclaim (${depthOf(state, b)} levels): only shallow sea, one level under`;
      return afford(state, a);
    }
    case "demolish": {
      if (!b.district) return "Nothing to demolish";
      const over = !buildingsOn(b).length && state.orbit[a.block]?.find((id) => id && ORBITAL_BY_ID[id].onDistrict);
      return over ? `Scrap the ${ORBITAL_BY_ID[over].name} above first` : null;
    }
    case "dig":
      if (b.height <= 0) return "Already at sea level";
      if (b.district) return "Clear the block first";
      if (TERRAIN_BY_ID[b.terrain].blocker) return `Can't dig into ${TERRAIN_BY_ID[b.terrain].name.toLowerCase()}`;
      if (b.height >= DIG.highTech.height && !state.techs.includes(DIG.highTech.tech)) return `Needs ${TECH_BY_ID[DIG.highTech.tech].name}`;
      return afford(state, a);
  }
}

/** Apply an action at once (pay and take effect, no build time). Throws if `check` says no. Tests and previews use this; play uses `order`. */
export function apply(state: GameState, a: Action): GameState {
  const why = check(state, a);
  if (why) throw new Error(why);
  return effect(pay(state, a), a);
}
function pay(state: GameState, a: Action): GameState {
  const c = costOf(state, a), stock = { ...state.stock }, orbitStock = { ...state.orbitStock };
  for (const [k, v] of Object.entries(c.surface) as [Resource, number][]) stock[k] -= v;
  // instant: what this depot lacks comes straight up from the surface (order() waits for launches instead)
  for (const [k, v] of Object.entries(c.orbit) as [Resource, number][]) {
    const lift = Math.min(Math.max(0, v - Math.max(0, orbitStock[k])), Math.max(0, stock[k]));
    stock[k] -= lift; orbitStock[k] -= v - lift;
  }
  return { ...state, stock, orbitStock };
}
/** What an action does, costs already paid. */
export function effect(state: GameState, a: Action): GameState {
  const stock = { ...state.stock };
  if (a.kind === "fly") return fly(state, a.block, a.land);
  if (a.kind === "altitude") return altitude(state, a.low);
  if (a.kind === "research") {
    return logged({ ...state, stock, techs: [...state.techs, a.id] }, { tick: state.tick, at: { research: true }, text: `Researched ${TECH_BY_ID[a.id].name}`, kind: "good" });
  }
  if (a.kind === "orbital") {
    const o = ORBITAL_BY_ID[a.id];
    const orbit = state.orbit.map((e) => [...e]);
    if (!o.oneShot) orbit[a.block][a.layer] = a.id;
    // a Survey Drone goes up over its block and joins your drones (probes.ts) next month
    if (o.scanner) return { ...state, stock, orbit, drones: [...(state.drones ?? []), { block: a.block, low: a.layer === 0 }] };
    return { ...state, stock, orbit };
  }
  if (a.kind === "deorbit") {
    // scrapped: half its orbital cost comes back to the depot
    const id = state.orbit[a.block][a.layer]!;
    const orbit = state.orbit.map((e) => [...e]);
    orbit[a.block][a.layer] = null;
    const orbitStock = { ...state.orbitStock };
    for (const [k, v] of Object.entries(orbitalSpent(state, id, a.block, a.layer)) as [Resource, number][]) orbitStock[k] += Math.floor(v * REFUND);
    const { [`${a.block}-${a.layer}`]: _gone, ...orbitDamage } = state.orbitDamage ?? {};
    return { ...state, stock, orbit, orbitStock, orbitDamage };
  }
  if (a.kind === "extend") return extendRing({ ...state, stock }, a.block);
  const blocks = state.blocks.map((b) => ({ ...b }));
  const b = blocks[a.block];
  switch (a.kind) {
    case "scan":
      scanWith(blocks, scanOf(state, a)!);
      return { ...state, blocks, ship: { ...state.ship!, battery: state.ship!.battery - FLIGHT.satellite } };
    case "land": {
      // the ship itself stays standing on the block: a Landing Site (LANDER)
      b.district = "city"; b.level = 1; b.border = CITY.startBorder; b.growth = 0; b.lander = true;
      const { ship: _landed, ...down } = state;
      return logged(settle({ ...down, blocks, phase: "colony", pops: Math.max(state.pops ?? 0, POP.landing) }), { tick: state.tick, at: { block: a.block }, text: `The colony ship touched down on block ${a.block + 1}: a Landing Site`, kind: "good" });
    }
    case "upgrade": {
      const unpack = isLandingSite(b);
      b.level = nextLevel(b);
      if (a.focus) b.focus = a.focus;
      SLOTS.forEach((k, i) => { if (i && i < slotsOf(b)) b[k] ??= null; });
      // a city's new reach is claimed at once (Tijmen 2026-12-11): only a newly founded city grows out month by month
      // and its bigger base garrison is drafted at once (Tijmen 2026-12-18: cities have base garrisons)
      if (b.district === "city") { b.border = reachOf(b); b.growth = 0; state = muster(state, GROUND.cap); }
      if (unpack) return logged(settle({ ...state, stock, blocks }), { tick: state.tick, at: { block: a.block }, text: `The Landing Site on block ${a.block + 1} was unpacked into a city of level ${b.level}`, kind: "good" });
      break;
    }
    case "district":
      b.district = a.id; b.level = 1; b.border = a.id === "city" ? CITY.startBorder : 0; b.growth = 0;
      delete b.building2; delete b.building3; delete b.focus; delete b.lander;
      // a military district comes with its base garrison, drafted from the pops above the reserve
      if (a.id === "military") state = muster(state, DISTRICT_BY_ID.military.garrison ?? 0);
      // so does a city (Tijmen 2026-12-18: cities have base garrisons with flak cannons)
      if (a.id === "city" && state.phase === "colony") state = muster(state, GROUND.cap);
      break;
    case "building":
      b[SLOTS[Math.max(0, freeSlot(b, !!footOn(state, a.block)))]] = a.id;
      break;
    case "focus": b.focus = a.id; break;
    case "terrain": {
      const t = TERRAIN_ACTION_BY_ID[a.id];
      b.terrain = t.to; stock.minerals += t.minerals;
      for (const [k, v] of Object.entries(t.gain ?? {}) as [Resource, number][]) stock[k] += v;
      if (t.height !== undefined) b.height = t.height;
      // reclaimed sea comes up to the waterline, as the ground it covered (climate.ts)
      if (a.id === "reclaim" && state.climate) { b.height = Math.max(b.height, state.climate.sea); if (b.under && b.under !== "water") b.terrain = b.under; delete b.under; }
      // a drowned district comes back up with it, battered (damage.ts mends it)
      if (a.id === "reclaim" && b.drowned) { delete b.drowned; b.damage = Math.max(b.damage ?? 0, CLIMATE.drownDamage); b.hitAt = state.tick; }
      if (t.deposit) b.deposit = t.deposit;
      if (t.find) {
        const f = ruinFind(state.seed, a.block);
        for (const [k, v] of Object.entries(f.gain) as [Resource, number][]) stock[k] += v;
        return logged(settle({ ...state, blocks, stock }), { tick: state.tick, at: { block: a.block }, text: `Excavation on block ${a.block + 1} found ${f.text}`, kind: "good" });
      }
      break;
    }
    case "dig": {
      stock.minerals += DIG.minerals;
      const pay = DIG.payout[b.deposit];
      if (pay) for (const k of RESOURCES) stock[k] += pay[k] ?? 0;
      b.height -= 1; b.deposit = "none";
      if (b.terrain === "mountain" || b.terrain === "ore") b.terrain = "plains";
      // dug below the sea, it floods (or freezes over)
      if (state.climate && b.height < state.climate.sea && seaState(state.climate) !== "steam") { b.under = b.terrain; b.terrain = seaState(state.climate) === "ice" ? "shelf" : "water"; }
      break;
    }
    case "demolish":
      // the last building goes first, then the one before, then the district (and its upgrade and focus with it)
      { const last = [...SLOTS].reverse().find((k) => b[k]);
        if (!last) state = { ...state, off: (state.off ?? []).filter((k) => k !== a.block) }; // a new district starts switched on
        if (last) { stock.minerals += Math.floor(BUILDING_BY_ID[b[last]!].cost * REFUND); b[last] = null; }
        else {
          stock.minerals += Math.floor(DISTRICT_BY_ID[b.district!].cost * REFUND); b.district = null; b.level = 0; b.border = 0; b.growth = 0;
          delete b.building2; delete b.building3; delete b.focus; delete b.lander;
        }
      }
      break;
  }
  return settle({ ...state, blocks, stock });
}

/** Up to `units` infantry join the garrison at once, drafted from the pops (never below the reserve). */
function muster(s: GameState, units: number): GameState {
  const n = s.pops === undefined ? units : Math.max(0, Math.min(units, Math.floor((s.pops - POP.reserve) / POP.infantry)));
  if (n <= 0) return s;
  return { ...s, units: r2((s.units ?? 0) + n), ...(s.pops !== undefined ? { pops: r2(s.pops - n * POP.infantry) } : {}) };
}

/** Where an extension after `block` puts its two new segments (their indices once in): one right after the block, one
 *  right after its lane partner, half the ring away. */
export function extendSlots(n: number, block: number): [number, number] {
  const k = (((block % (n / 2)) + n / 2) % (n / 2)) + 1;
  return [k, k + n / 2 + 1];
}
/** A ring habitat grows by two new segments (bare plains, flat like the rest), one right after `block` and one right
 *  after its lane partner. Blocks before the first gap keep their index, those between the gaps move up one, the rest
 *  two, so every block keeps its lane partner and the two new ones share a lane. Whatever points at blocks (orders,
 *  switched-off blocks, orbit damage) moves with them. */
export function extendRing(s: GameState, block: number): GameState {
  const n = s.blocks.length, k = extendSlots(n, block)[0], j = k + n / 2; // gaps before old blocks k and j
  const at = (i: number) => i + (i >= k ? 1 : 0) + (i >= j ? 1 : 0);
  const fresh = (): Block => ({ terrain: "plains", height: 1, deposit: "none", district: null, building: null, level: 0, border: 0, growth: 0, owned: false, vision: 2 });
  const blocks = [...s.blocks.slice(0, k), fresh(), ...s.blocks.slice(k, j), fresh(), ...s.blocks.slice(j)];
  const orbit = [...s.orbit.slice(0, k), emptyOrbit(), ...s.orbit.slice(k, j), emptyOrbit(), ...s.orbit.slice(j)];
  const queue = (s.queue ?? []).map((o) => ("block" in o.action ? { ...o, action: { ...o.action, block: at(o.action.block) } as Action } : o));
  const orbitDamage = Object.fromEntries(Object.entries(s.orbitDamage ?? {}).map(([k, v]) => { const [b, l] = k.split("-").map(Number); return [`${at(b)}-${l}`, v]; }));
  return logged(settle({ ...s, blocks, orbit, queue, orbitDamage, off: (s.off ?? []).map(at) }), { tick: s.tick, text: `The ring grew two segments: ${n + 2} now`, kind: "good" });
}

/** Net change per tick if `a` were applied now (for hover previews): goods, and `energy` = the change in spare power
 *  (supply - load). Null if not allowed. */
/** The neighbour links an action makes and breaks (for the build menu and the ghost on the ring). */
export function linkChange(state: GameState, a: Action): { made: ActiveSynergy[]; lost: ActiveSynergy[] } {
  if (check(state, a) || !("block" in a) || a.kind === "orbital" || a.kind === "deorbit") return { made: [], lost: [] };
  const after = apply(state, a), was = linksAt(state.blocks, a.block, state.techs), now = linksAt(after.blocks, a.block, after.techs);
  const wk = new Set(was.map(linkKey)), nk = new Set(now.map(linkKey));
  return { made: now.filter((s) => !wk.has(linkKey(s))), lost: was.filter((s) => !nk.has(linkKey(s))) };
}
/** The sky links (an orbital over a district) an order makes and breaks, over the block it touches. */
export function skyLinkChange(state: GameState, a: Action): { made: ActiveSkyLink[]; lost: ActiveSkyLink[] } {
  if (check(state, a) || !("block" in a)) return { made: [], lost: [] };
  const after = apply(state, a), at = (s: GameState) => skyLinks(s.blocks, s.orbit).filter((x) => x.block === a.block);
  const key = (x: ActiveSkyLink) => `${x.link.id}:${x.block}-${x.level}`, was = at(state), now = at(after);
  const wk = new Set(was.map(key)), nk = new Set(now.map(key));
  return { made: now.filter((x) => !wk.has(key(x))), lost: was.filter((x) => !nk.has(key(x))) };
}
export function preview(state: GameState, a: Action): Record<Output, number> | null {
  if (check(state, a)) return null;
  const was = economy(state), now = economy(apply(state, a));
  const out = Object.fromEntries(RESOURCES.map((k) => [k, r2(now.net[k] - was.net[k])])) as Record<Output, number>;
  out.energy = r2(now.power.supply - now.power.demand - (was.power.supply - was.power.demand));
  return out;
}
