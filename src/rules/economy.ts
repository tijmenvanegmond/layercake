// A colony's economy: synergies, yields, staffing, power, launches and food. economy() is memoised per state.
import { AUTO_LIFT, CLIMATE, CITY, DEPOT, HAPPY, JUMP, LANDER, LAUNCH, ORBIT_SYNERGIES, POP, POWER, SKY_LINKS, SYNERGIES, TERRAIN_BONUSES, LEVELS } from "./data.ts";
import { actionName, baseYield, bodyOf, BUILDING_BY_ID, buildingsOn, DISTRICT_BY_ID, FOCUS_BY_ID, hasBuilding, isCliff, isOrbital, matches, ORBITAL_BY_ID, orbitals, techSum, TERRAIN_BY_ID, waitingFor, creditsOf, focusMult, isHub, levelOf } from "./ring.ts";
import { bandAt, climateKey, mirrorsOf, sealName, sealOf, shoresOf, windOf } from "./climate.ts";
import { coreRichness, fadeOf, heatOf, tapFactor } from "./core.ts";
import { intactOf, repairPlan } from "./damage.ts";
import { OUTPUTS, RESOURCES } from "./types.ts";
import type { Block, Climate, Effect, TerrainBonusDef, GameState, Layer, Lift, Mult, Plan, OrbitSynergyDef, Resource, SkyLinkDef, Stock, SynergyDef, Yield } from "./types.ts";

export interface ActiveSynergy { synergy: SynergyDef; a: number; b: number }

/** The synergies firing across the edge between block i and the next one (none over a cliff). */
function seamLinks(blocks: Block[], i: number, techs: readonly string[], out: ActiveSynergy[]) {
  const j = (i + 1) % blocks.length;
  if (isCliff(blocks, i)) return;
  for (const s of SYNERGIES) {
    if (s.tech && !techs.includes(s.tech)) continue;
    const fwd = matches(blocks[i], s.a) && matches(blocks[j], s.b);
    if (fwd) out.push({ synergy: s, a: i, b: j });
    if ((!fwd || s.both) && matches(blocks[j], s.a) && matches(blocks[i], s.b)) out.push({ synergy: s, a: j, b: i });
  }
}
/** Every synergy firing on the ring. Each neighbour pair fires a synergy at most once (both ways round if it says
 *  `both`); cliffs block them, and some need a tech. */
export function activeSynergies(blocks: Block[], techs: readonly string[] = []): ActiveSynergy[] {
  const out: ActiveSynergy[] = [];
  for (let i = 0; i < blocks.length; i++) seamLinks(blocks, i, techs, out);
  return out;
}
/** The synergies block i takes part in (across both its edges). */
export function linksAt(blocks: Block[], i: number, techs: readonly string[] = []): ActiveSynergy[] {
  const out: ActiveSynergy[] = [], n = blocks.length;
  seamLinks(blocks, (i - 1 + n) % n, techs, out);
  if (n > 2) seamLinks(blocks, i, techs, out);
  return out;
}
/** One key per synergy, pair of blocks and direction. */
export const linkKey = (s: ActiveSynergy) => `${s.synergy.id}:${s.a}:${s.b}`;

export interface BlockEconomy {
  /** Final per-tick yield after multipliers, staffing and shortages. */
  yield: Yield;
  /** Human-readable lines explaining where the yield comes from. */
  sources: string[];
  /** 0..1: how much of this block's work actually happens. */
  efficiency: number;
  /** No power: the block does nothing (a city houses half) and draws nothing. */
  dark?: boolean;
}

/** The colony's grid this month (one pool per colony). */
export interface Power {
  /** Power made (generators, orbital solar, the colony's base) and drawn by lit blocks and structures. */
  supply: number;
  load: number;
  /** What everything not switched off would draw if it were all lit (load before shedding). */
  demand: number;
  /** Drawn by this month's launches. */
  launch: number;
  /** Supply - load - launch: positive charges the batteries (then sells), negative drains them. */
  net: number;
  /** Battery charge after this month, and how much the colony can store. */
  charge: number;
  capacity: number;
  /** Credits earned this month from spare power once the batteries are full. */
  sold: number;
  /** Blocks without power this month (switched off by hand, or shed), and orbital slots ([block, layer]). */
  dark: number[];
  orbitDark: [number, Layer][];
  /** Blocks that went dark because power ran short (not switched off). */
  shed: number[];
  flare: boolean;
}

export interface Economy {
  blocks: BlockEconomy[];
  /** [block][layer], same shape as state.orbit (null for an empty slot). */
  orbit: (BlockEconomy | null)[][];
  orbitSynergies: ActiveOrbitSynergy[];
  /** Orbitals right over a district they help or hinder. */
  skyLinks: ActiveSkyLink[];
  /** Surface stock change per month, launches included. */
  net: Record<Resource, number>;
  /** Orbital stock change per month, launches included. */
  orbitNet: Record<Resource, number>;
  orbitShortages: Resource[];
  launch: Launch;
  /** Pops at work (all the colony's pops) and jobs; staffing = min(1, pops / jobs). */
  workersSupply: number;
  workersDemand: number;
  staffing: number;
  /** Room for pops: what blocks that give workers (cities) provide. */
  housing: number;
  pops: number;
  /** Food eaten a month: by pops, by troops, how much of the troops' share the depot (orbit) feeds, and how much of it
   *  they go without (troops eat before pops do). */
  upkeep: { pops: number; troops: number; depot: number; unfed: number };
  /** What the surface uses up a month, per good (blocks and the people eating): sizes a world's export reserve and imports. */
  surfaceUse: Partial<Stock>;
  shortages: Resource[];
  synergies: ActiveSynergy[];
  power: Power;
  /** Credits a month from Market Cities, their neighbours and Crystal Harvesters (lit blocks only); empire.ts adds them to the treasury. */
  credits: number;
  /** Auto repair this month: points mended per block and the minerals it costs (already in net), and what it would
   *  cost with minerals to spare. */
  repair: { points: Record<number, number>; minerals: number; want: number };
}

function addInto(t: Yield, y: Yield | undefined, k = 1) {
  if (!y) return;
  for (const [key, v] of Object.entries(y) as [keyof Yield, number][]) t[key] = (t[key] ?? 0) + v * k;
}
function multInto(t: Mult, m: Mult | undefined) {
  if (!m) return;
  for (const [key, v] of Object.entries(m) as [Resource, number][]) t[key] = (t[key] ?? 0) + v;
}

/** A structure's place: over which block, at which level. */
/** A slot in orbit: the block it is over and its layer (`level`: 0 low, 1 high). */
export interface OrbitPos { block: number; level: number }
export interface ActiveOrbitSynergy { synergy: OrbitSynergyDef; a: OrbitPos; b: OrbitPos }

/** Orbit links: every pair of neighbouring structures in orbit (Tijmen 2026-12-16: "orbits should have adjacencies"):
 *  side by side in the same layer (over blocks i and i + 1), or stacked (low and high over the same block). A pair fires
 *  each way round that matches, so two Solar Arrays side by side both get their share. */
export function orbitSynergies(orbit: (string | null)[][]): ActiveOrbitSynergy[] {
  const out: ActiveOrbitSynergy[] = [], n = orbit.length;
  const id = (p: OrbitPos) => orbit[p.block]?.[p.level] ?? null;
  // a chain link (OrbitSynergyDef.chain) needs side a to be a cargo hub: a depot next to an elevator, or next to another
  // hub (Tijmen 2026-12-16), so a line of depots carries the chain on to forges and yards
  const hubs = cargoHubs(orbit), fed = (p: OrbitPos, chain?: boolean) => !chain || hubs.has(`${p.block}-${p.level}`);
  for (const [p, q] of orbitPairs(n)) {
    if (!id(p) || !id(q)) continue;
    for (const s of ORBIT_SYNERGIES) {
      if (isOrbital(id(p), s.a) && isOrbital(id(q), s.b) && fed(p, s.chain)) out.push({ synergy: s, a: p, b: q });
      if (isOrbital(id(q), s.a) && isOrbital(id(p), s.b) && fed(q, s.chain)) out.push({ synergy: s, a: q, b: p });
    }
  }
  return out;
}
/** Cargo hubs: depots next to a Space Elevator, and depots next to a hub, as "block-level" keys. */
export function cargoHubs(orbit: (string | null)[][]): Set<string> {
  const n = orbit.length, out = new Set<string>(), id = (p: OrbitPos) => orbit[p.block]?.[p.level] ?? null;
  const todo: OrbitPos[] = [];
  orbit.forEach((stack, block) => stack.forEach((x, level) => {
    const p = { block, level };
    if (isOrbital(x, "depot") && orbitNeighbours(n, p).some((q) => isOrbital(id(q), "elevator"))) { out.add(`${block}-${level}`); todo.push(p); }
  }));
  for (let p = todo.pop(); p; p = todo.pop()) for (const q of orbitNeighbours(n, p))
    if (isOrbital(id(q), "depot") && !out.has(`${q.block}-${q.level}`)) { out.add(`${q.block}-${q.level}`); todo.push(q); }
  return out;
}
/** The three slots next to p: either side in its layer, and the one above or below it. */
export const orbitNeighbours = (n: number, p: OrbitPos): OrbitPos[] =>
  [{ block: (p.block + n - 1) % n, level: p.level }, { block: (p.block + 1) % n, level: p.level }, { block: p.block, level: 1 - p.level }];
/** Every pair of neighbouring orbit slots once: along each layer (wrapping round), then low under high. */
export function orbitPairs(n: number): [OrbitPos, OrbitPos][] {
  const out: [OrbitPos, OrbitPos][] = [];
  for (let level = 0; level < 2; level++) for (let block = 0; block < n; block++) out.push([{ block, level }, { block: (block + 1) % n, level }]);
  for (let block = 0; block < n; block++) out.push([{ block, level: 0 }, { block, level: 1 }]);
  return out;
}
export interface ActiveSkyLink { link: SkyLinkDef; block: number; level: number }
/** Sky links: each orbital right over a block whose district it affects (SKY_LINKS). */
export function skyLinks(blocks: Block[], orbit: (string | null)[][]): ActiveSkyLink[] {
  const out: ActiveSkyLink[] = [];
  orbit.forEach((stack, block) => stack.forEach((id, level) => {
    const d = blocks[block]?.district;
    if (id && d) for (const link of SKY_LINKS) if (link.district === d && isOrbital(id, link.orbital) && link.layers.includes(level)) out.push({ link, block, level });
  }));
  return out;
}
/** Is slot (block, layer) at the end of a Space Elevator: beside one in low orbit, or right above one? (TETHER) */
export function onTether(orbit: (string | null)[][], block: number, layer: number): boolean {
  const n = orbit.length, el = (i: number) => isOrbital(orbit[(i + n) % n]?.[0], "elevator");
  return layer === 0 ? el(block - 1) || el(block + 1) : layer === 1 && el(block);
}
export const orbitLinkKey = (s: ActiveOrbitSynergy) => `${s.synergy.id}:${s.a.block}-${s.a.level}:${s.b.block}-${s.b.level}`;
/** The orbit links an orbital in slot (block, level) would make and break, anywhere it reaches (a chain link can be
 *  two slots away), so the whole orbit is compared. */
export function orbitLinkChange(orbit: (string | null)[][], block: number, level: number, id: string | null): { made: ActiveOrbitSynergy[]; lost: ActiveOrbitSynergy[] } {
  const was = orbitSynergies(orbit), now = orbitSynergies(orbit.map((o, k) => (k === block ? o.map((x, l) => (l === level ? id : x)) : o)));
  const wk = new Set(was.map(orbitLinkKey)), nk = new Set(now.map(orbitLinkKey));
  return { made: now.filter((s) => !wk.has(orbitLinkKey(s))), lost: was.filter((s) => !nk.has(orbitLinkKey(s))) };
}
/** Index of each orbit structure in the flat list rawYields returns after the blocks. */
function orbitIndex(orbit: (string | null)[][]): (p: OrbitPos) => number {
  const start: number[] = [];
  let k = orbit.length;
  for (const o of orbit) { start.push(k); k += o.length; }
  return (p) => start[p.block] + p.level;
}

/** Raw yield of each block (district + building + terrain bonus + synergies), then each orbit slot
 *  (end 0 levels, then end 1 levels), before staffing and shortages. */
export function rawYields(blocks: Block[], orbit: (string | null)[][] = [], techs: string[] = [], syn = activeSynergies(blocks, techs), heat = 1, rich = 1, climate?: Climate): { add: Yield; mult: Mult; sources: string[] }[] {
  const wind = windOf(climate);
  const out = [...blocks, ...orbit.flat()].map(() => ({ add: {} as Yield, mult: {} as Mult, sources: [] as string[] }));
  const apply = (i: number, e: Effect | undefined, why: string) => {
    if (!e) return;
    addInto(out[i].add, e.add); multInto(out[i].mult, e.mult); out[i].sources.push(why);
  };
  blocks.forEach((b, i) => {
    const band = bandAt(climate, Math.max(b.height, climate?.sea ?? 0)), seal = sealOf(blocks, i, climate);
    // a held feature left standing (jungle, ruins) gives its "keep" yield
    if (!b.district && b.owned) for (const k of TERRAIN_BY_ID[b.terrain].keep ?? []) if (!k.tech || techs.includes(k.tech)) apply(i, k.effect, k.desc);
    if (!b.district) return;
    const d = DISTRICT_BY_ID[b.district], L = levelOf(b);
    // a city's level adds CITY.perLevel below; other districts scale their own yield (jobs and upkeep too)
    if (b.district === "city" || L <= 1) apply(i, { add: d.yield }, `${d.name} district`);
    else apply(i, { add: scaleYield(d.yield, LEVELS.output[L]) }, `${d.name} district L${L}`);
    for (const id of buildingsOn(b)) {
      const bd = BUILDING_BY_ID[id], k = bd.core ? tapFactor(heat, techs, rich) : 1;
      // a Core Tap goes with the core (core.ts): more from a hot, rich one, less as it cools, nothing from a dead one
      if (k !== 1) apply(i, { add: scaleYield(bd.effect.add ?? {}, k) }, `${bd.name} at ${Math.round(k * 100)}%: the core is ${heat <= 0 ? "cold" : heat < fadeOf(techs) ? "cooling" : "hot"}`);
      else if (bd.wind && wind !== 1) apply(i, { add: scaleYield(bd.effect.add ?? {}, wind) }, `${bd.name} ×${wind}: ${climate ? CLIMATE.atmo[climate.atmo].name.toLowerCase() : ""}`);
      // made for one band: half as good once its ground has left it (a warming world)
      else if (bd.band && bd.band !== band) apply(i, { add: scaleYield(bd.effect.add ?? {}, CLIMATE.offBand) }, `${bd.name} at half: the ground is no longer ${bd.band}`);
      else apply(i, bd.effect, `${bd.name}: ${bd.desc}`);
      if (bd.mirrors) { const m = mirrorsOf(blocks, i, climate); if (m) apply(i, { add: { energy: CLIMATE.mirror * m } }, `Mirrors over ${m} bare block${m > 1 ? "s" : ""}: +${CLIMATE.mirror * m} power`); }
      // the tide works on a shore (climate.ts)
      if (bd.tidal) { const sh = shoresOf(blocks, i); if (sh) apply(i, { add: { energy: 2 * sh } }, `Tide on ${sh} shore${sh > 1 ? "s" : ""}: +${2 * sh} power`); }
    }
    if (b.district === "city" && b.focus && FOCUS_BY_ID[b.focus]) {
      const f = FOCUS_BY_ID[b.focus], k = focusMult(b);
      apply(i, k === 1 ? f.effect : { add: scaleYield(f.effect.add ?? {}, k), mult: f.effect.mult }, `${f.name}${k > 1 ? ` ×${k}` : ""}: ${f.desc}`);
    }
    if (b.lander && b.district === "city") apply(i, LANDER.effect, LANDER.desc);
    if (b.district === "city" && b.level > 1) {
      const per = CITY.perLevel as Yield, add: Yield = {};
      for (const [k, v] of Object.entries(per) as [keyof Yield, number][]) add[k] = v * (b.level - 1);
      apply(i, { add }, `City level ${b.level}`);
      if (b.level >= CITY.schoolLevel) apply(i, { add: { research: CITY.school } }, `School: +${CITY.school} research`);
    }
    for (const tb of TERRAIN_BONUSES) {
      if (tb.tech && !techs.includes(tb.tech)) continue;
      if (tb.district !== b.district || (tb.terrain && tb.terrain !== b.terrain) || (tb.deposit && tb.deposit !== b.deposit)
        || (tb.building && !hasBuilding(b, tb.building))) continue;
      if (seal?.kind === "glass" && tb.minHeight !== undefined && tb.effect.mult?.food) continue; // under glass the thin air up high does no harm
      const e = tb.building && BUILDING_BY_ID[tb.building]?.wind && wind !== 1 ? { add: scaleYield(tb.effect.add ?? {}, wind) } : tb.effect;
      for (let k = 0, levels = bonusLevels(tb, b.height); k < levels; k++) apply(i, e, tb.desc);
    }
    // a generator on scorched ground runs on the heat (climate.ts)
    if (b.district === "energy" && band === "scorched") apply(i, { add: { energy: CLIMATE.thermal } }, `Scorched ground: +${CLIMATE.thermal} power from the heat`);
    // a sealed district lives on power (climate.ts)
    if (seal?.power) apply(i, { add: { energy: -seal.power } }, `${sealName(seal)}: ${seal.power} power for ${seal.against === "heat" ? "cooling" : "heating"}`);
  });
  // a hub (isHub) takes more from the synergies that land on it (gains only)
  const hub = (k: number, e: Effect | undefined) => (e && k < blocks.length && isHub(blocks[k]) ? boosted(e, 1 + LEVELS.hubBoost) : e);
  for (const s of syn) {
    apply(s.a, hub(s.a, s.synergy.onA), `${s.synergy.name}: ${s.synergy.desc}`);
    apply(s.b, hub(s.b, s.synergy.onB), `${s.synergy.name}: ${s.synergy.desc}`);
  }
  const at = orbitIndex(orbit);
  orbit.forEach((stack, block) => stack.forEach((id, level) => {
    if (!id) return;
    const o = ORBITAL_BY_ID[id];
    apply(at({ block, level }), o.effect, `${o.name}: ${o.desc}`);
    if (o.anchor && blocks[block].district) apply(block, o.anchor, `${o.name} overhead: ${o.desc}`);
  }));
  for (const s of skyLinks(blocks, orbit)) apply(s.block, s.link.onBlock, `${s.link.name}: ${s.link.desc}`);
  for (const s of orbitSynergies(orbit)) {
    apply(at(s.a), s.synergy.onA, `${s.synergy.name}: ${s.synergy.desc}`);
    apply(at(s.b), s.synergy.onB, `${s.synergy.name}: ${s.synergy.desc}`);
  }
  return out;
}

/** How many times a terrain bonus counts at this height (0 below its minHeight; once per level from there if perLevel). */
const bonusLevels = (tb: TerrainBonusDef, height: number) => (tb.minHeight === undefined ? 1 : height < tb.minHeight ? 0 : tb.perLevel ? height - tb.minHeight + 1 : 1);
/** What a building's height bonuses add on this block as it stands (a Wind Turbine's wind, an Observatory's thin air).
 *  Null if its yield doesn't depend on height. */
export function heightBonus(b: Block, building: string, techs: readonly string[], climate?: Climate): Yield | null {
  const bonuses = TERRAIN_BONUSES.filter((tb) => tb.building === building && tb.district === b.district && tb.minHeight !== undefined && (!tb.tech || techs.includes(tb.tech)));
  if (!bonuses.length) return null;
  const add: Yield = {};
  const w = BUILDING_BY_ID[building]?.wind ? windOf(climate) : 1;
  for (const tb of bonuses) for (const [k, v] of Object.entries(tb.effect.add ?? {}) as [keyof Yield, number][]) add[k] = (add[k] ?? 0) + v * w * bonusLevels(tb, b.height);
  return add;
}

/** Every number of a yield times k. */
function scaleYield(y: Yield, k: number): Yield {
  const out: Yield = {};
  for (const [r, v] of Object.entries(y) as [keyof Yield, number][]) out[r] = Math.round(v * k * 100) / 100;
  return out;
}
/** An effect's gains times k (positive adds and multipliers; costs stay as they are). */
function boosted(e: Effect, k: number): Effect {
  const add: Yield = {}, mult: Mult = {};
  for (const [r, v] of Object.entries(e.add ?? {}) as [keyof Yield, number][]) add[r] = v > 0 ? Math.round(v * k * 100) / 100 : v;
  for (const [r, v] of Object.entries(e.mult ?? {}) as [keyof Mult, number][]) mult[r] = v > 0 ? Math.round(v * k * 100) / 100 : v;
  return { add, mult };
}

function finish(raw: ReturnType<typeof rawYields>, eff: (i: number, y: Yield) => number): Yield[] {
  return raw.map((r, i) => {
    const y: Yield = { ...r.add };
    for (const k of OUTPUTS) {
      const v = y[k];
      if (v !== undefined && v > 0 && r.mult[k]) y[k] = v * Math.max(0, 1 + r.mult[k]!);
    }
    const e = eff(i, y);
    if (e < 1) for (const k of OUTPUTS) if (y[k] !== undefined) y[k] = y[k]! * e;
    return y;
  });
}

export const r2 = (x: number) => Math.round(x * 100) / 100;

/** Goods that can be launched (research is data: it is always on the surface). */
export const LIFTABLE: Resource[] = RESOURCES.filter((k) => k !== "research");
/** Goods that share a depot's room (jump fuel has a tank of its own, JUMP.tank). */
export const DEPOT_GOODS: Resource[] = LIFTABLE.filter((k) => k !== "fuel");
/** The goods a colony's panels show: jump fuel only once it knows how to make it, or has some. */
export const shownGoods = (s: GameState): Resource[] => LIFTABLE.filter((k) => k !== "fuel" || s.techs.includes(JUMP.tech) || s.stock.fuel + s.orbitStock.fuel > 0);
export const zero = () => Object.fromEntries(RESOURCES.map((k) => [k, 0])) as Record<Resource, number>;

/** Launch capacity per month (units up, units down). Capacity comes in tiers, cheapest first: elevators, spaceports,
 *  shuttles; `energyPerUnit` is the power the first unit up draws, and `tiers` lists [units, power each].
 *  Dark spaceports and elevators (no power) lift nothing. */
export function launchCapacity(s: GameState, power?: Pick<Power, "dark" | "orbitDark">) {
  const dark = new Set(power?.dark ?? []), darkUp = new Set((power?.orbitDark ?? []).filter(([, l]) => l === 0).map(([b]) => b));
  const ports = s.blocks.filter((b, i) => hasBuilding(b, "spaceport") && !b.holder && !dark.has(i)).length;
  const elevators = s.orbit.reduce((t, o, i) => t + (o[0] && !darkUp.has(i) ? ORBITAL_BY_ID[o[0]]?.lift ?? 0 : 0), 0);
  const body = bodyOf(s), k = body.liftPower; // low gravity (or a ringworld's spin) makes every launch cheaper
  const m = 1 + techSum(s.techs, "launchMult");
  const tiers: [number, number][] = [[LAUNCH.elevator * elevators * m, LAUNCH.elevatorEnergy * k], [LAUNCH.spaceport * ports * m, LAUNCH.spaceportEnergy * k], [Math.round((LAUNCH.base + body.liftUp + techSum(s.techs, "launchUp")) * m), LAUNCH.upEnergy * k]];
  const live = tiers.filter(([u]) => u > 0);
  const up = live.reduce((t, [u]) => t + u, 0);
  return { up, down: up * LAUNCH.downMult, energyPerUnit: live[0][1], tiers: live, ports, elevators };
}
/** Power to lift `amt` more units when `used` units already went up this month. */
export function liftEnergy(tiers: [number, number][], used: number, amt: number): number {
  let e = 0, at = 0;
  for (const [u, per] of tiers) {
    const lo = Math.max(used, at), hi = Math.min(used + amt, at + u);
    if (hi > lo) e += (hi - lo) * per;
    at += u;
  }
  return e;
}
/** A blockade this deep stops launches (and raids the depot): an enemy fleet in low orbit. */
export const launchesBlocked = (s: GameState) => !!s.blockaded && (s.siege ?? 0) === 0;
/** A blockade this deep stops the shipyards: an enemy fleet in low orbit. */
export const yardsBlocked = (s: GameState) => !!s.blockaded && (s.siege ?? 0) === 0;
export interface Launch {
  capUp: number; capDown: number; usedUp: number; usedDown: number; energyPerUnit: number;
  /** Units actually moved per order this month (same order as state.lifts); positive = up. */
  moved: number[];
  energy: number;
  /** Goods sent down by themselves this month to keep the depot within capacity or make room for launches up. */
  cleared: Partial<Stock>;
  /** Goods lifted by themselves this month, and why (a build, "ships, upkeep and routes", or feeding the depot share). */
  auto: { resource: Resource; amount: number; why: string }[];
  /** What orbit still waits for after this month's launches: short of launch capacity, or not on the surface either. */
  short: { capacity: Partial<Stock>; surface: Partial<Stock> };
  /** Drained goods brought down from the depot this month. */
  imported: Partial<Stock>;
  /** Goods orbit asked for this month (builds, ships, the depot share, launch orders) that didn't all go up,
   *  with what stopped them (the first ask that fell short) and how many stayed down. */
  held: Partial<Record<Resource, { why: Held; left: number }>>;
}
/** Why a launch up fell short: what to fix to get it moving. */
export type Held = "blockade" | "capacity" | "power" | "depot full" | "surface empty" | "surface keeps";

// ------------------------------------------------------------------ depot shares: feed or drain
/** A good's share of this depot, in percent. */
export const shareOf = (s: GameState, k: Resource) => s.shares?.[k] ?? DEPOT.shares[k] ?? 0;
/** What a colony's depot holds of a good when full: its share of the capacity (fuel: the tank). */
export const depotTarget = (s: GameState, k: Resource) => k === "fuel" ? JUMP.tank : Math.floor((depotCapacity(s) * shareOf(s, k)) / 100);
/** Whether the planet feeds a good's depot share from its surface or drains it to the surface. */
export const planOf = (s: GameState, k: Resource): Plan => s.plan?.[k] ?? (s.beachhead && k === "food" ? "drain" : "feed"); // a foothold grows nothing: food only comes down
/** Surface stock a feeding planet keeps for itself (it lifts the rest). */
export const feedReserve = (use: Partial<Stock>, k: Resource) => k === "fuel" ? 0 : Math.max(AUTO_LIFT.keepSurface, Math.ceil(AUTO_LIFT.feedMonths * (use[k] ?? 0)));
/** Surface stock a draining planet keeps topped up from its depot. */
export const drainLevel = (use: Partial<Stock>, k: Resource) => Math.max(AUTO_LIFT.drainMin, Math.ceil(AUTO_LIFT.drainMonths * (use[k] ?? 0)));
/** What a draining depot asks the system for: its share, and whatever its surface is short of on top. */
export function drainAsk(s: GameState): Partial<Stock> {
  const out: Partial<Stock> = {};
  if (s.phase !== "colony" || !(s.plan || s.beachhead)) return out;
  const use = economy(s).surfaceUse;
  // (a foothold that nobody gave a plan asks for no share: its troops' rations are a need of their own, logistics.ts)
  for (const k of LIFTABLE) if (planOf(s, k) === "drain") { const n = (s.plan?.[k] ? depotTarget(s, k) : 0) + Math.max(0, Math.ceil(drainLevel(use, k) - s.stock[k])); if (n >= 1) out[k] = n; }
  return out;
}
/** Set whether the planet feeds or drains a good's depot share. */
export function setPlan(s: GameState, k: Resource, p: Plan): GameState {
  if (!LIFTABLE.includes(k)) throw new Error(`${k} can't be launched`);
  const plan = { ...s.plan };
  if (p === "feed" && !s.beachhead) delete plan[k]; else plan[k] = p;
  return { ...s, plan };
}
/** Set every good's share of the depot at once (percent, in DEPOT.shareStep steps, together at most 100). */
export function setShares(s: GameState, shares: Partial<Record<Resource, number>>): GameState {
  const out = Object.fromEntries(DEPOT_GOODS.map((k) => [k, Math.max(0, Math.round((shares[k] ?? shareOf(s, k)) / DEPOT.shareStep) * DEPOT.shareStep)]));
  if (Object.values(out).reduce((t, v) => t + v, 0) > 100) throw new Error("The shares add up to more than 100%");
  return { ...s, shares: out };
}
/** Set a good's share of the depot (percent, in DEPOT.shareStep steps); the shares together stay at most 100. */
export function setShare(s: GameState, k: Resource, pct: number): GameState {
  if (!DEPOT_GOODS.includes(k)) throw new Error(`${k} has no share of the depot`);
  const others = DEPOT_GOODS.reduce((t, x) => t + (x === k ? 0 : shareOf(s, x)), 0);
  const v = Math.max(0, Math.min(100 - others, Math.round(pct / DEPOT.shareStep) * DEPOT.shareStep));
  return { ...s, shares: { ...Object.fromEntries(DEPOT_GOODS.map((x) => [x, shareOf(s, x)])), [k]: v } };
}

/**
 * The planet's economy this tick.
 * Surface blocks (and the colony's base yield) feed the surface stock; orbital structures feed the orbital stock.
 * Staffing: blocks with jobs (negative workers) run at supply/demand when there are too few workers (shared by both).
 * Shortage: when a stockpile would go below zero, everything in that pool that consumes the resource runs at half.
 * Launch orders then move goods between the pools, within capacity and what is there.
 */
// States are never changed in place (every rule returns a new one), so a state's economy can be kept with it.
// The month's rules ask for the same colony's economy many times (markets, depots, power sales, the AI): this made it
// the bulk of a late game's tick. Nothing may change a state or an Economy in place after this.
const economyMemo = new WeakMap<GameState, Economy>();
export function economy(state: GameState): Economy {
  let eco = economyMemo.get(state);
  if (!eco) { eco = economyOf(state); economyMemo.set(state, eco); }
  return eco;
}
/** Hand a state the economy already worked out for an equal copy of it (the month's worker sends them along). */
export function primeEconomy(state: GameState, eco: Economy) {
  if (!economyMemo.has(state)) economyMemo.set(state, eco);
}
/** The ring's synergies and raw yields: they only follow the blocks, orbit, techs and core, while the rest of a state
 *  changes every month and copies of it (depot views, stock) come and go. Kept per blocks array so those copies don't
 *  work the ring out again (that was most of a late month's economies). */
type Layout = { orbit: GameState["orbit"]; techs: GameState["techs"]; climate: string; heat: number; rich: number; mine: Block[]; syn: ActiveSynergy[]; raw: ReturnType<typeof rawYields> };
const layoutMemo = new WeakMap<Block[], Layout>();
function layoutOf(state: GameState): Layout {
  const heat = heatOf(state), rich = coreRichness(state), had = layoutMemo.get(state.blocks);
  if (had && had.orbit === state.orbit && had.techs === state.techs && had.climate === climateKey(state.climate) && had.heat === heat && had.rich === rich) return had;
  // blocks enemy troops hold produce nothing for you (and their cities house none of your workers); nor does a district
  // under a risen sea (climate.ts), and it links with nothing
  const mine = state.blocks.some((b) => b.holder || b.drowned) ? state.blocks.map((b) => (b.holder || b.drowned ? { ...b, district: null, building: null, building2: null, building3: null, focus: undefined } : b)) : state.blocks;
  const syn = activeSynergies(mine, state.techs);
  const out = { orbit: state.orbit, techs: state.techs, climate: climateKey(state.climate), heat, rich, mine, syn, raw: rawYields(mine, state.orbit, state.techs, syn, heat, rich, state.climate) };
  layoutMemo.set(state.blocks, out);
  return out;
}
/** The synergies firing on a colony's ring (what economy(s).synergies says, without working out the rest). */
export const synergiesOf = (state: GameState): ActiveSynergy[] => layoutOf(state).syn;
function economyOf(state: GameState): Economy {
  const { mine, syn, raw } = layoutOf(state);
  const n = state.blocks.length;
  const orbitStock = state.orbitStock ?? zero();
  const farm = raw.map((r, i) => i < n && (r.add.food ?? 0) > 0 && (r.add.workers ?? 0) < 0);
  /** Housing (positive workers) and jobs; a dark block offers no jobs and houses half. */
  const people = (dark: Set<number>) => {
    let housing = 0, demand = 0, food = 0;
    raw.forEach((r, i) => {
      const w = r.add.workers ?? 0;
      if (w > 0) housing += dark.has(i) ? Math.floor(w / 2) : w;
      else if (!dark.has(i)) { demand -= w; if (farm[i]) food -= w; }
    });
    const pops = state.pops ?? housing;
    // food jobs are filled first (Tijmen 2026-12-18: a colony short of people, like a conquered one, still feeds itself)
    const fed = food > 0 ? Math.min(1, pops / food) : 1, rest = demand - food;
    return { housing, demand, pops, staffing: demand > 0 ? Math.min(1, pops / demand) : 1,
      farms: fed, others: rest > 0 ? Math.min(1, Math.max(0, pops - food) / rest) : 1 };
  };
  // unrest (pops.ts) slows every job but the farms
  const calm = 1 - HAPPY.slow * Math.min(1, Math.max(0, state.unrest ?? 0));
  // a damaged block works that much less (damage.ts); its housing stands
  const intact = mine.map(intactOf);
  const staffedBy = (p: { farms: number; others: number }) => (i: number) => ((raw[i].add.workers ?? 0) < 0 ? (farm[i] ? p.farms : p.others * calm) : 1) * (i < n ? intact[i] : 1);
  // the grid: a solar flare halves generators; a dark block's yield is gone but for half its housing
  const flare = (state.flare ?? 0) > 0;
  const lit = (ys: Yield[], dark: Set<number>) => ys.map((y, i) => {
    if (dark.has(i)) { const w = raw[i].add.workers ?? 0; return w > 0 ? { workers: Math.floor(w / 2) } : {}; }
    return flare && (y.energy ?? 0) > 0 ? { ...y, energy: y.energy! * POWER.flare } : y;
  });
  const capacity = batteryCapacity(state);
  const charge = Math.min(capacity, Math.max(0, state.charge ?? capacity));
  const own = baseYield(state);
  const base = (own.energy ?? 0) * (flare ? POWER.flare : 1);
  const dark = new Set<number>();
  for (const i of state.off ?? []) if (i >= 0 && i < n) dark.add(i);
  // orbitals an enemy's zone of control occupies (zones.ts) are switched off
  if (state.occupied?.length) { const at = orbitIndex(state.orbit); for (const k of state.occupied) { const [block, level] = k.split("-").map(Number); if (state.orbit[block]?.[level]) dark.add(at({ block, level })); } }
  const shed: number[] = [];
  let powerWanted = 0;
  {
    const first = people(dark);
    const ys0 = lit(finish(raw, staffedBy(first)), dark);
    let supply = base, load = 0;
    for (const y of ys0) { const e = y.energy ?? 0; if (e > 0) supply += e; else load -= e; }
    powerWanted = load;
    if (load > supply + charge + 1e-9) {
      // shed the lowest priority first (orbit, industry, mines ... cities last), the biggest draw first among equals
      const at = orbitIndex(state.orbit);
      const rank = new Map<number, number>();
      state.orbit.forEach((stack, block) => stack.forEach((id, level) => { if (id) rank.set(at({ block, level }), POWER.shed.orbit); }));
      const draw = (i: number) => -(ys0[i].energy ?? 0);
      const order = ys0.map((_, i) => i).filter((i) => draw(i) > 0)
        .sort((x, y) => (rank.get(x) ?? POWER.shed[mine[x]?.district ?? ""] ?? 0) - (rank.get(y) ?? POWER.shed[mine[y]?.district ?? ""] ?? 0) || draw(y) - draw(x) || x - y);
      for (const i of order) { if (load <= supply + charge + 1e-9) break; shed.push(i); load -= draw(i); }
      // then switch back on whatever still fits, cities and farms first
      for (const i of [...shed].reverse()) if (load + draw(i) <= supply + charge + 1e-9) { load += draw(i); shed.splice(shed.indexOf(i), 1); }
      for (const i of shed) dark.add(i);
    }
  }
  const crew = people(dark), { housing, demand, pops, staffing } = crew;
  const supply = pops;
  // (an enemy holding low orbit cuts the troops off from the depot: they live on what is on the ground)
  const upkeep = foodUpkeep(state, pops), rations = launchesBlocked(state) ? 0 : Math.min(Math.max(0, orbitStock.food), upkeep.troops);
  const staffed = staffedBy(crew);

  /** Sum yields into [surface, orbit]; research made in orbit is beamed down. */
  const split = (ys: Yield[]) => {
    const surf = zero(), orb = zero();
    ys.forEach((y, i) => { for (const k of RESOURCES) (i < n || k === "research" ? surf : orb)[k] += y[k] ?? 0; });
    for (const k of RESOURCES) surf[k] += own[k] ?? 0;
    // people eat: pops per head, soldiers as the pops they were drafted from. Soldiers eat from the depot first
    // (Tijmen 2026-12-18 "if armies use food, we've got logistics going": freighters supply a front through its orbit)
    surf.food -= upkeep.pops + upkeep.troops - rations;
    orb.food -= rations;
    return [surf, orb];
  };
  const [s1, o1] = split(lit(finish(raw, staffed), dark));
  const shortages = RESOURCES.filter((k) => state.stock[k] + s1[k] < 0);
  const orbitShortages = RESOURCES.filter((k) => orbitStock[k] + o1[k] < 0);
  const effs: number[] = [];
  const ys = lit(finish(raw, (i, y) => {
    const short = i < n ? shortages : orbitShortages;
    return (effs[i] = dark.has(i) ? 0 : staffed(i) * (short.some((k) => (y[k] ?? 0) < 0) ? 0.5 : 1));
  }), dark);
  const [net, orbitNet] = split(ys);
  const unfed = Math.max(0, r2(Math.min(upkeep.troops - rations, -(state.stock.food + net.food + upkeep.pops))));
  // auto repair spends what minerals the month leaves (damage.ts); the tick mends what it paid for
  const repair = repairPlan(state, state.stock.minerals + net.minerals);
  net.minerals -= repair.minerals;
  let gridSupply = base, gridLoad = 0;
  for (const y of ys) { const e = y.energy ?? 0; if (e > 0) gridSupply += e; else gridLoad -= e; }
  const orbitDark: [number, Layer][] = [];
  { const at = orbitIndex(state.orbit); state.orbit.forEach((stack, block) => stack.forEach((id, level) => { if (id && dark.has(at({ block, level }))) orbitDark.push([block, level as Layer]); })); }
  const darkBlocks = [...dark].filter((i) => i < n).sort((x, y) => x - y);

  // what the surface uses up a month: every block's draw, and the food people eat
  const surfaceUse: Partial<Stock> = {};
  for (let i = 0; i < n; i++) for (const k of LIFTABLE) { const v = ys[i][k] ?? 0; if (v < 0) surfaceUse[k] = r2((surfaceUse[k] ?? 0) - v); }
  if (upkeep.pops + upkeep.troops - rations > 0) surfaceUse.food = r2((surfaceUse.food ?? 0) + upkeep.pops + upkeep.troops - rations);

  // launches: work on running totals so an order can't move goods that aren't there
  const cap = launchCapacity(state, { dark: darkBlocks, orbitDark });
  // launches run on spare power, and may dip into the batteries only down to half (the rest is kept for shortfalls)
  const powerLeft = () => Math.max(0, gridSupply - gridLoad + Math.max(0, charge - capacity / 2) - launch.energy);
  const launch: Launch = { capUp: cap.up, capDown: cap.down, usedUp: 0, usedDown: 0, energyPerUnit: cap.energyPerUnit, moved: [], energy: 0, cleared: {}, auto: [], short: { capacity: {}, surface: {} }, imported: {}, held: {} };
  const sur = Object.fromEntries(RESOURCES.map((k) => [k, state.stock[k] + net[k]])) as Record<Resource, number>;
  const orb = Object.fromEntries(RESOURCES.map((k) => [k, orbitStock[k] + orbitNet[k]])) as Record<Resource, number>;
  const lifts = state.phase === "colony" && !launchesBlocked(state) ? state.lifts ?? [] : []; // a low-orbit blockade stops every launch
  const room = depotCapacity(state);
  const used = () => DEPOT_GOODS.reduce((t, r) => t + Math.max(0, orb[r]), 0);
  const wants: Partial<Stock> = { ...waitingFor(state) }; // orders placed since the empire last set state.wants count too
  for (const [k, v] of Object.entries(state.wants ?? {}) as [Resource, number][]) wants[k] = Math.max(v, wants[k] ?? 0);
  // what stays in orbit: needs and (a fed good) the depot share; a drained good's share is there to go down
  const feeds = (k: Resource) => state.phase !== "colony" || planOf(state, k) !== "drain";
  const keepUp = (k: Resource) => Math.max(wants[k] ?? 0, feeds(k) ? depotTarget(state, k) : 0);
  // goods with a launch order up only go down to make room when the depot is over capacity
  const liftedUp = new Set(lifts.filter((l) => l.up && l.amount > 0).map((l) => l.resource));
  /** Keep the depot from jamming: send down up to n units of goods nobody waits for, the most plentiful first.
   *  Goods with a launch order up are only cleared when `any` (the depot is over capacity). Down launches are free.
   *  `keep`: what stays up of each good. */
  const clear = (n: number, any: boolean, keep = keepUp) => {
    while (n >= 1 && cap.down - launch.usedDown >= 1) {
      const spare = (k: Resource) => (any || !liftedUp.has(k) ? Math.floor(orb[k] - keep(k)) : 0);
      const k = [...DEPOT_GOODS].sort((a, b) => spare(b) - spare(a))[0];
      const amt = Math.min(n, spare(k), Math.floor(cap.down - launch.usedDown));
      if (amt < 1) return;
      orb[k] -= amt; sur[k] += amt; launch.usedDown += amt; n -= amt;
      launch.cleared[k] = (launch.cleared[k] ?? 0) + amt;
    }
  };
  if (state.phase === "colony" && !launchesBlocked(state)) { clear(used() - room, false); clear(used() - room, true); }
  const blocked = state.phase !== "colony" || launchesBlocked(state);
  /** Lift up to n of k if capacity, surface stock (above `keep`), power and depot room allow; returns what went up. */
  const up = (k: Resource, n: number, keep = 0, makeRoom: "any" | "free" | "none" = "free") => {
    if (blocked) { if (n >= 1 && launchesBlocked(state) && !launch.held[k] && (k !== "fuel" || sur[k] >= 1)) launch.held[k] = { why: "blockade", left: n }; return 0; }
    const fare = (x: number) => liftEnergy(cap.tiers, launch.usedUp, x);
    const can = () => {
      let x = Math.floor(Math.min(n, cap.up - launch.usedUp, sur[k] - keep));
      while (x > 0 && fare(x) > powerLeft() + 1e-9) x--;
      return Math.max(0, x);
    };
    // room: send down goods nobody waits for; what orbit waits for may also push out goods only a manual order brought up
    const roomFor = () => (k === "fuel" ? JUMP.tank - orb.fuel : room - used());
    if (k !== "fuel" && makeRoom !== "none" && can() >= 1 && room - used() < can()) {
      clear(Math.ceil(can() - (room - used())), false);
      if (makeRoom === "any" && room - used() < can()) clear(Math.ceil(can() - (room - used())), true);
    }
    const amt = Math.max(0, Math.floor(Math.min(can(), roomFor())));
    const e = liftEnergy(cap.tiers, launch.usedUp, amt);
    sur[k] -= amt; orb[k] += amt;
    launch.usedUp += amt; launch.energy += e;
    // (a fuel tank that isn't full only waits for fuel to be made: nothing holds it back)
    if (amt < n && !launch.held[k] && (k !== "fuel" || sur[k] >= 1)) launch.held[k] = { why: heldBy(k, keep), left: n - amt };
    return amt;
  };
  /** What stops one more unit of k going up now. */
  const heldBy = (k: Resource, keep: number): Held => {
    if (cap.up - launch.usedUp < 1) return "capacity";
    if (sur[k] - keep < 1) return sur[k] < 1 ? "surface empty" : "surface keeps";
    if (liftEnergy(cap.tiers, launch.usedUp, 1) > powerLeft() + 1e-9) return "power";
    return "depot full";
  };
  // 1. automatic launches: what orbit waits for, the oldest build first, then ships, upkeep and routes
  const demands: { k: Resource; n: number; why: string }[] = [];
  for (const o of state.queue ?? []) for (const [k, v] of Object.entries(o.waiting ?? {}) as [Resource, number][]) if (v > 0) demands.push({ k, n: v, why: actionName(o.action) });
  const queued = waitingFor(state);
  // (a fed share is in wants too; launches feed it in step 3)
  for (const k of LIFTABLE) { const more = (state.wants?.[k] ?? 0) - (queued[k] ?? 0) - (feeds(k) ? depotTarget(state, k) : 0); if (more >= 1) demands.push({ k, n: more, why: "ships, upkeep and routes" }); }
  const covered = Object.fromEntries(RESOURCES.map((k) => [k, orb[k] + (state.nearby?.[k] ?? 0)])) as Record<Resource, number>;
  const asked = Object.fromEntries(RESOURCES.map((k) => [k, 0])) as Record<Resource, number>;
  const note = (k: Resource, amount: number, why: string) => { if (amount >= 1) launch.auto.push({ resource: k, amount, why }); };
  for (const d of demands) {
    asked[d.k] += d.n;
    const gap = Math.ceil(asked[d.k] - covered[d.k]);
    if (gap < 1) continue;
    const got = up(d.k, gap, 0, "any");
    covered[d.k] += got; note(d.k, got, d.why);
  }
  for (const k of LIFTABLE) {
    const left = Math.floor(asked[k] - covered[k]);
    if (left < 1) continue;
    if (Math.floor(sur[k]) >= 1) launch.short.capacity[k] = left; else launch.short.surface[k] = left;
  }
  // drains: bring down what the surface is short of, from what the depot holds beyond orbit's own needs
  if (!blocked) for (const k of LIFTABLE) {
    if (feeds(k)) continue;
    const amt = Math.floor(Math.min(drainLevel(surfaceUse, k) - sur[k], orb[k] - keepUp(k), cap.down - launch.usedDown));
    if (amt < 1) continue;
    orb[k] -= amt; sur[k] += amt; launch.usedDown += amt; launch.imported[k] = amt;
  }
  // 2. manual launch orders (overrides), goods that builds wait for first
  const short = (k: Resource) => (wants[k] ?? 0) > orb[k];
  const seq = lifts.map((_, i) => i).sort((a, b) => Number(short(lifts[b].resource)) - Number(short(lifts[a].resource)));
  launch.moved = lifts.map(() => 0);
  for (const i of seq) {
    const l = lifts[i], k = l.resource;
    let amt = 0;
    if (l.up) {
      amt = up(k, l.amount);
    } else {
      amt = Math.max(0, Math.floor(Math.min(l.amount, cap.down - launch.usedDown, orb[k])));
      orb[k] -= amt; sur[k] += amt; launch.usedDown += amt;
    }
    launch.moved[i] = l.up ? amt : -amt;
  }
  // 3. spare capacity feeds each fed good's depot share from what the surface can spare; a drained good never goes up.
  //    In a full depot, goods beyond their own share go down to make room (Tijmen's save, 2026-12-24: 5,000 alloys over
  //    their share kept 900,000 food on the ground, two months from a starving army)
  const shareKept = (k: Resource) => Math.max(keepUp(k), depotTarget(state, k));
  for (const k of LIFTABLE) {
    const b = depotTarget(state, k);
    if (!feeds(k) || orb[k] >= b) continue;
    const n = Math.ceil(b - orb[k]), keep = feedReserve(surfaceUse, k);
    if (!blocked && k !== "fuel") clear(Math.floor(Math.min(n, cap.up - launch.usedUp, sur[k] - keep)) - Math.floor(room - used()), false, shareKept);
    note(k, up(k, n, keep, "none"), "feeds the depot");
  }
  for (const k of RESOURCES) {
    net[k] = r2(sur[k] - state.stock[k]);
    orbitNet[k] = r2(orb[k] - orbitStock[k]);
  }
  launch.energy = r2(launch.energy);
  const flow = gridSupply - gridLoad - launch.energy;
  const landed = state.phase === "colony";
  const power: Power = {
    supply: r2(gridSupply), load: r2(gridLoad), demand: r2(Math.max(powerWanted, gridLoad)), launch: launch.energy, net: r2(flow),
    charge: landed ? r2(Math.min(capacity, Math.max(0, charge + flow))) : charge, capacity,
    sold: landed ? r2(Math.max(0, charge + flow - capacity) * POWER.creditsPerSpare) : 0,
    dark: darkBlocks, orbitDark, shed: shed.filter((i) => i < n).sort((x, y) => x - y), flare,
  };
  const all = ys.map((y, i) => ({ yield: y, sources: raw[i].sources, efficiency: effs[i] ?? 1, ...(dark.has(i) ? { dark: true } : {}) }));
  const at = orbitIndex(state.orbit);
  return {
    blocks: all.slice(0, n),
    orbit: state.orbit.map((stack, block) => stack.map((id, level) => (id ? all[at({ block, level })] : null))),
    orbitSynergies: orbitSynergies(state.orbit),
    skyLinks: skyLinks(mine, state.orbit),
    net, orbitNet, orbitShortages, launch, workersSupply: r2(supply), workersDemand: demand, staffing, housing, pops, upkeep: { ...upkeep, depot: r2(rations), unfed }, surfaceUse, shortages, synergies: syn, power,
    credits: landed ? blockCredits(mine, syn, new Set(darkBlocks)) : 0,
    repair,
  };
}

/** Credits a month from Market Cities and buildings (creditsOf), and the synergies that pay credits, on lit blocks. */
function blockCredits(blocks: Block[], syn: ActiveSynergy[], dark: Set<number>): number {
  let c = 0;
  blocks.forEach((b, i) => { if (!dark.has(i)) c += creditsOf(b) * intactOf(b); });
  for (const s of syn) if (s.synergy.credits && !dark.has(s.a)) c += s.synergy.credits;
  return r2(c);
}

/** Power the colony can store: the landing craft's cells plus every Battery Bank you hold. */
export function batteryCapacity(s: GameState): number {
  return POWER.baseBattery + s.blocks.reduce((t, b) => t + (b.holder ? 0 : buildingsOn(b).reduce((u, x) => u + (BUILDING_BY_ID[x].battery ?? 0), 0)), 0);
}

/** Switch a block off by hand (it draws no power and does nothing, housing halved) or back on. */
export function checkPower(s: GameState, block: number): string | null {
  const b = s.blocks[block];
  if (!b || s.phase !== "colony") return "Land first";
  if (!b.owned || b.holder || !b.district) return "Nothing of yours to switch here";
  return null;
}
export function setPower(s: GameState, block: number, on: boolean): GameState {
  const why = checkPower(s, block);
  if (why && !on) throw new Error(why);
  const rest = (s.off ?? []).filter((i) => i !== block);
  return { ...s, off: on ? rest : [...rest, block].sort((a, b) => a - b) };
}

/** Set (or with amount 0, cancel) the standing launch order for one resource and direction. */
export function setLift(state: GameState, l: Lift): GameState {
  if (!LIFTABLE.includes(l.resource)) throw new Error(`${l.resource} can't be launched`);
  const rest = (state.lifts ?? []).filter((x) => !(x.resource === l.resource && x.up === l.up));
  return { ...state, lifts: l.amount > 0 ? [...rest, l] : rest };
}

/** Food a colony's people eat a month: POP.food per pop, and per soldier as many pops as drafting them took. */
export function foodUpkeep(s: GameState, pops = s.pops ?? 0): { pops: number; troops: number } {
  if (s.phase !== "colony") return { pops: 0, troops: 0 };
  // the garrison and every stack on the ring eat alike
  const all = [s, ...(s.stacks ?? [])];
  const units = all.reduce((t, x) => t + (x.units ?? 0), 0);
  const specialists = all.reduce((t, x) => t + Object.values(x.troops ?? {}).reduce((u: number, v) => u + (v ?? 0), 0), 0);
  return { pops: r2(pops * POP.food), troops: r2((units * POP.infantry + specialists * POP.specialist) * POP.food) };
}
/** Food a colony's troops (garrison and stacks) eat a month: what logistics keeps its depot stocked for (logistics.ts). */
export const armyFood = (s: GameState) => foodUpkeep(s).troops;

/** This month's change in pops and the food it eats: growth with room and food, starvation, or overcrowding. */
export function popGrowth(state: GameState, eco: Economy = economy(state)): { change: number; food: number; why: string } {
  const pops = eco.pops, housing = eco.housing;
  if (state.pops === undefined || state.phase !== "colony") return { change: 0, food: 0, why: "" };
  if (eco.shortages.includes("food")) return { change: -r2(Math.min(pops, Math.max(0.1, pops * POP.starve))), food: 0, why: "starving" };
  if (pops > housing + 1e-9) return { change: -r2(Math.max(Math.min(0.1, pops - housing), (pops - housing) * POP.overcrowd)), food: 0, why: "not enough housing" };
  const room = housing - pops;
  if (room <= 0) return { change: 0, food: 0, why: "housing full" };
  let g = POP.base + POP.rate * pops * (room / housing);
  const why: string[] = [];
  if (pops - eco.workersDemand > POP.idle) { g *= POP.jobless; why.push("jobless"); }
  if (eco.net.food <= 0) { g *= POP.noSurplus; why.push("no food surplus"); }
  if (state.blockaded) { g *= POP.blockade; why.push("blockade"); }
  const food = state.stock.food + eco.net.food;
  g = Math.max(0, Math.min(g, room, food / POP.foodPerPop));
  if (g <= 0) return { change: 0, food: 0, why: "no food in store" };
  return { change: r2(g), food: r2(g * POP.foodPerPop), why: why.join(", ") || "growing" };
}

/** The orbit here is a depot: how many units it holds at most (all goods together, fuel aside). */
const capacityMemo = new WeakMap<GameState, number>(); // asked for over and over while launches are worked out
export function depotCapacity(s: GameState) {
  let c = capacityMemo.get(s);
  if (c === undefined) { c = depotCapacityOf(s); capacityMemo.set(s, c); }
  return c;
}
function depotCapacityOf(s: GameState) {
  return Math.round((DEPOT.base + orbitals(s.orbit).reduce((t, o) => t + (ORBITAL_BY_ID[o.id]?.storage ?? 0), 0)) * (1 + techSum(s.techs, "depotMult")));
}
export const depotUsed = (s: GameState) => DEPOT_GOODS.reduce((t, k) => t + Math.max(0, s.orbitStock[k]), 0);
