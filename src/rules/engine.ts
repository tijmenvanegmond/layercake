// Pure game rules. Every function takes a state and returns data or a new state; nothing mutates.
import {
  BASE_YIELD, BODIES, BUILDINGS, CITY, CLIFF, DEPOSITS, DIG, DISTRICTS, LAYERS, ORBIT_COST_STEP, ORBIT_SYNERGIES, ORBITALS, SCAN_RADIUS, SCANS,
  SURVEY_COST, DEEP_COST, BUILD_TIME, DEPOT, LAUNCH, START_ORBIT, EVENTS, EVENTS_EVERY, MAX_BLOCKS, MIN_BLOCKS, PLANET_CLASSES, REFUND, START_STOCK, SYNERGIES, TECHS,
  TERRAIN, TERRAIN_ACTIONS, TERRAIN_BONUSES, AUTO_LIFT, RING, RUIN_FINDS, POP, POWER, SPRAWL, CITY_FOCI, LEVELS, LEVEL_PERKS,
} from "./data.ts";
import { OUTPUTS, RESOURCES } from "./types.ts";
import type { Action, Block, Body, BodyDef, Effect, GameState, Layer, Lift, LogEntry, Match, Mult, Order, OrbitalDef, OrbitSynergyDef, Output, Resource, Stock, SynergyDef, Vision, Yield } from "./types.ts";

const byId = <T extends { id: string }>(xs: T[]) => Object.fromEntries(xs.map((x) => [x.id, x])) as Record<string, T>;
export const TERRAIN_BY_ID = byId(TERRAIN);
export const DISTRICT_BY_ID = byId(DISTRICTS);
export const BUILDING_BY_ID = byId(BUILDINGS);
export const TECH_BY_ID = byId(TECHS);
export const TERRAIN_ACTION_BY_ID = byId(TERRAIN_ACTIONS);
export const CLASS_BY_ID = byId(PLANET_CLASSES);
export const DEPOSIT_BY_ID = byId(DEPOSITS);
export const ORBITAL_BY_ID = byId(ORBITALS);
export const FOCUS_BY_ID = byId(CITY_FOCI);

/** The buildings on a block: its first slot, then the second on an upgraded district. */
export const buildingsOn = (b: Block): string[] => (b.building2 ? (b.building ? [b.building, b.building2] : [b.building2]) : b.building ? [b.building] : []);
export const hasBuilding = (b: Block, id: string) => b.building === id || b.building2 === id;
/** A district's level (1..LEVELS.max, cities 1..CITY.maxLevel; 0 without a district). Hand-built states may leave a non-city district at 0: that is 1. */
export const levelOf = (b: Block) => (b.district ? Math.max(1, b.level) : 0);
/** The most a district can level to. */
export const maxLevelOf = (b: Block) => (b.district === "city" ? CITY.maxLevel : LEVELS.max);
/** True from the level that makes a block a hub (LEVELS.hub, cities LEVELS.cityHub). */
export const isHub = (b: Block) => !!b.district && levelOf(b) >= (b.district === "city" ? LEVELS.cityHub : LEVELS.hub);
/** Building slots on a block's district (1, or 2 from level LEVELS.slot2). */
export const slotsOf = (b: Block) => (b.district ? (levelOf(b) >= LEVELS.slot2 ? 2 : 1) : 0);
/** How many times a city's focus counts (LEVELS.perkFocus at the top level). */
export const focusMult = (b: Block) => (b.district === "city" && levelOf(b) >= LEVELS.perk ? LEVELS.perkFocus : 1);
/** What a district's next level (or level `to`) adds, in words. */
export const levelPerk = (district: string, to: number) => {
  const p = LEVEL_PERKS.find((x) => x.level === to);
  return p ? (district === "city" ? p.city : p.text ?? "") : "";
};
/** What stands on a block (district, buildings, level, focus): copied when a block changes hands or views. */
export const structure = (b: Block) => ({ district: b.district, building: b.building, building2: b.building2 ?? null, focus: b.focus, level: b.level });
/** Ground-war numbers a block's buildings and city focus add up to (fort, shield range, garrison, flak). */
export function defenceOf(b: Block): { fort: number; shield: number; garrison: number; flak: number } {
  const out = { fort: 0, shield: -1, garrison: 0, flak: 0 };
  for (const id of buildingsOn(b)) {
    const bd = BUILDING_BY_ID[id];
    if (!bd) continue;
    out.fort += bd.fort ?? 0; out.garrison += bd.garrison ?? 0; out.flak += bd.flak ?? 0;
    if (bd.shield !== undefined) out.shield = Math.max(out.shield, bd.shield);
  }
  const f = b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus] : undefined, k = focusMult(b);
  if (f) { out.fort += (f.fort ?? 0) * k; out.garrison += (f.garrison ?? 0) * k; out.flak += (f.flak ?? 0) * k; }
  if (isHub(b)) out.fort += LEVELS.hubFort;
  return out;
}

/** Planet sizes are even so the orbit lane's two ends both sit over a block. Moons, belts and ringworlds have their own bounds. */
export const evenSize = (size: number, min = MIN_BLOCKS, max = MAX_BLOCKS) => {
  let n = Math.max(min, Math.min(max, Math.round(size)));
  if (n % 2) n = n + 1 <= max ? n + 1 : n - 1;
  return n;
};
/** What kind of body a planet class is: a planet, a moon, an asteroid belt or a ringworld. */
export const bodyOfClass = (planetClass: string): Body => PLANET_CLASSES.find((c) => c.id === planetClass)?.body ?? "planet";
export const bodyOf = (s: Pick<GameState, "planetClass">): BodyDef => BODIES[bodyOfClass(s.planetClass)];
/** Can this orbital go in this layer here? (A ring habitat takes no elevators: its spin launches for free.) */
export const fitsLayer = (s: Pick<GameState, "planetClass">, o: OrbitalDef, layer: number) => o.layers.includes(layer as Layer) && !(bodyOf(s).hull && o.grounded);
/** The colony's own small yield (more on a ringworld, lit from the hub). */
export function baseYield(s: Pick<GameState, "planetClass">): Partial<Record<Output, number>> {
  const out: Partial<Record<Output, number>> = { ...BASE_YIELD };
  for (const [k, v] of Object.entries(bodyOf(s).base ?? {}) as [Output, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** The block opposite i: it shares i's orbit lane. */
export const mateOf = (n: number, i: number) => (i + n / 2) % n;
/** Lane number of block i (0 .. n/2 - 1). */
export const laneOf = (n: number, i: number) => i % (n / 2);
/** Orbit layers, low to high. */
export const ORBIT_LAYERS: readonly Layer[] = [0, 1];
/** An empty orbit over one block: a slot in each layer. */
export const emptyOrbit = (): (string | null)[] => [null, null];
/** Orbital cost of structure `id` over block i in a layer (rises with the layer; a Spaceport below takes a share off). */
export function orbitalCost(s: GameState, id: string, i: number, layer: number = ORBITAL_BY_ID[id].layers[0]): Partial<Record<Resource, number>> {
  const b = s.blocks[i], disc = b ? Math.max(0, ...buildingsOn(b).map((x) => BUILDING_BY_ID[x].orbitDiscount ?? 0)) : 0;
  const k = (1 + ORBIT_COST_STEP * layer) * (1 - disc);
  return Object.fromEntries(Object.entries(ORBITAL_BY_ID[id].cost).map(([r, v]) => [r, Math.round(v * k)]));
}
/** Every built structure with where it is. */
export const orbitals = (orbit: (string | null)[][]) =>
  orbit.flatMap((o, block) => o.flatMap((id, layer) => (id ? [{ id, block, layer: layer as Layer }] : [])));
/** Built stations of this kind (or exact id), any level. */
export const countOrbital = (s: GameState, id: string) => orbitals(s.orbit).filter((o) => o.id === id || ORBITAL_BY_ID[o.id]?.kind === id).length;
/** A station's kind matches (by family or exact level id). */
export const isOrbital = (id: string | null | undefined, kind: string) => !!id && (id === kind || ORBITAL_BY_ID[id]?.kind === kind);
/** The upgrade over this station, if any. */
export const upgradeOf = (id: string) => ORBITALS.find((o) => o.from === id);
/** Everything paid for a station so far: each level's step over its slot. */
export function orbitalSpent(s: GameState, id: string, block: number, layer: number): Partial<Record<Resource, number>> {
  const out: Partial<Record<Resource, number>> = {};
  for (let d: OrbitalDef | undefined = ORBITAL_BY_ID[id]; d; d = d.from ? ORBITAL_BY_ID[d.from] : undefined)
    for (const [k, v] of Object.entries(orbitalCost(s, d.id, block, layer)) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** Old saves stacked orbitals with no cap: fit each stack into the two layers, each structure in its first free
 *  allowed layer (its home layer first), else any free allowed slot over this block. What doesn't fit is returned. */
export function layerStacks(old: string[][]): { orbit: (string | null)[][]; dropped: string[] } {
  const dropped: string[] = [];
  const orbit = old.map((stack) => {
    const o = emptyOrbit();
    // the most constrained first (an elevator only fits low)
    for (const id of [...stack].sort((a, b) => (ORBITAL_BY_ID[a]?.layers.length ?? 3) - (ORBITAL_BY_ID[b]?.layers.length ?? 3))) {
      const def = ORBITAL_BY_ID[id];
      const at = def ? def.layers.find((l) => !o[l]) : undefined;
      if (at === undefined) dropped.push(id); else o[at] = id;
    }
    return o;
  });
  return { orbit, dropped };
}
/** Steps between two blocks around the ring. */
export const ringDist = (n: number, a: number, b: number) => { const d = Math.abs(a - b) % n; return Math.min(d, n - d); };

/** Small deterministic PRNG (mulberry32), so a seed always gives the same planet. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickWeighted(weights: Record<string, number>, r: number): string {
  const entries = Object.entries(weights);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = r * total;
  for (const [k, w] of entries) if ((x -= w) < 0) return k;
  return entries[entries.length - 1][0];
}

/** A fresh planet, still unseen: the colony ship is in orbit. Terrain is seeded by class but hidden by fog. */
export function newGame(seed: number, size: number, planetClass: string): GameState {
  const cls = CLASS_BY_ID[planetClass];
  if (!cls) throw new Error(`unknown planet class ${planetClass}`);
  const body = BODIES[cls.body ?? "planet"];
  const n = cls.body ? evenSize(size, body.size.min, body.size.max) : evenSize(size);
  const r = rng(seed);
  const blocks: Block[] = Array.from({ length: n }, () => {
    const t = TERRAIN_BY_ID[pickWeighted(cls.weights, r())];
    const height = body.flat ? (r(), 1) : t.heights[Math.floor(r() * t.heights.length)]; // (the draw keeps the seed's stream the same)
    let deposit = "none", x = r();
    for (const [k, p] of Object.entries(t.deposits)) if ((x -= p) < 0) { deposit = k; break; }
    if (body.noMining) deposit = "none"; // made ground: nothing underneath
    return { terrain: t.id, height, deposit, district: null, building: null, level: 0, border: 0, growth: 0, owned: false, vision: 0 as Vision };
  });
  // every planet gets at least one decent landing site
  if (!blocks.some((b) => b.terrain === "plains" || b.terrain === "fertile")) Object.assign(blocks[Math.floor(r() * n)], { terrain: "plains", height: 1 });
  const orbit = blocks.map(emptyOrbit);
  return { seed, planetClass, phase: "orbit", scansLeft: SCANS, blocks, orbit, stock: { ...START_STOCK },
    orbitStock: { ...START_ORBIT }, lifts: [], queue: [], techs: [], tick: 0, pops: 0,
    log: [], nextEvent: EVENTS_EVERY.max };
}

const LOG_CAP = 30;
function logged(s: GameState, ...entries: LogEntry[]): GameState {
  return { ...s, log: [...(s.log ?? []), ...entries].slice(-LOG_CAP) };
}

/** Raise vision of block i to at least v. Mutates the given (already copied) blocks. */
function see(blocks: Block[], i: number, v: Vision) { if (blocks[i].vision < v) blocks[i].vision = v; }
/** Energy for a deep survey (halved by Deep Core Sensors). */
export const deepCost = (s: GameState) => Math.ceil(DEEP_COST * techMult(s.techs, "deepCostMult"));

// ------------------------------------------------------------------ research
/** Sum of an additive tech modifier over the techs known. */
export const techSum = (techs: string[], k: "depotMult" | "launchUp" | "colonyShipMonths" | "tenders" | "warshipMonths" | "troopUnits") =>
  techs.reduce((t, id) => t + (TECH_BY_ID[id]?.mods?.[k] ?? 0), 0);
/** Product of a multiplying tech modifier over the techs known (1 when none). */
export const techMult = (techs: string[], k: "deepCostMult" | "surveyCostMult" | "clearMult") =>
  techs.reduce((t, id) => t * (TECH_BY_ID[id]?.mods?.[k] ?? 1), 1);
/** Requirements of a tech not known yet. */
export const missingFor = (techs: string[], id: string) => (TECH_BY_ID[id]?.requires ?? []).filter((r) => !techs.includes(r));
/** Why a tech can't be researched with these techs known (ignoring cost), or null. */
export function techBlocked(techs: string[], id: string): string | null {
  const t = TECH_BY_ID[id];
  if (!t) return "Unknown tech";
  if (techs.includes(id)) return "Already researched";
  if (t.soon) return `Comes with ${t.soon}`;
  const miss = missingFor(techs, id);
  return miss.length ? `Needs ${miss.map((r) => TECH_BY_ID[r].name).join(" and ")} first` : null;
}
const touchesOwned = (s: GameState, i: number) => neighbours(s.blocks.length, i).some((j) => s.blocks[j].owned);

/** Blocks each city reaches: spreads level + baseReach steps both ways round the ring; a step across a cliff costs
 *  CITY.cliffSteps, and reach stops at a block nobody has scanned yet. */
export const reachOf = (b: Block) => (b.district === "city" ? b.level + CITY.baseReach : 0);
/** Months until a city's border grows its next step. */
export const growthNeeded = (b: Block) => CITY.growMonths * Math.max(1, b.border);
/** Blocks each city holds: its border spreads up to min(border, reach) steps; `full` ignores border (where it's growing to). */
export function territory(blocks: Block[], full = false): boolean[] {
  const n = blocks.length, held = blocks.map(() => false);
  blocks.forEach((b, c) => {
    if (b.district !== "city" || b.holder) return; // a city an enemy holds doesn't project your border
    held[c] = true;
    for (const dir of [1, -1]) {
      let budget = full ? reachOf(b) : Math.min(b.border, reachOf(b)), i = c;
      for (let k = 0; k < n; k++) {
        const j = (i + dir + n) % n;
        if (blocks[j].vision < 1 || blocks[j].holder) break;
        const cost = isCliff(blocks, dir > 0 ? i : j) ? CITY.cliffSteps : 1
        if (cost > budget) break;
        budget -= cost; held[j] = true; i = j;
      }
    }
  });
  return held;
}

/** Recompute ownership (city reach, plus any block with a district). Held blocks count as fully scanned. */
export function settle(s: GameState): GameState {
  const reach = territory(s.blocks);
  const blocks = s.blocks.map((b, i) => ({ ...b, owned: !b.holder && (reach[i] || b.district !== null || !!b.taken) }));
  const n = blocks.length;
  blocks.forEach((b, i) => { if (b.owned) see(blocks, i, 2); });
  return { ...s, blocks };
}
export function goalReached(s: GameState): boolean {
  const n = s.blocks.length;
  return s.blocks.every((b) => b.owned) && s.orbit.slice(0, n / 2).every((o, i) => [...o, ...s.orbit[mateOf(n, i)]].some(Boolean));
}

export const neighbours = (n: number, i: number): [number, number] => [(i - 1 + n) % n, (i + 1) % n];

export function matches(b: Block, m: Match): boolean {
  return (m.terrain === undefined || b.terrain === m.terrain)
    && (m.deposit === undefined || b.deposit === m.deposit)
    && (m.district === undefined || b.district === m.district)
    && (m.building === undefined || hasBuilding(b, m.building))
    && (m.focus === undefined || (b.district === "city" && b.focus === m.focus));
}

/** What excavating the ruins on block i would turn up (fixed by the planet's seed, so a deep survey can show it). */
export function ruinFind(seed: number, i: number) {
  const r = rng((seed * 131 + i * 7919 + 17) >>> 0);
  r();
  const id = pickWeighted(Object.fromEntries(RUIN_FINDS.map((f) => [f.id, f.weight])), r());
  return RUIN_FINDS.find((f) => f.id === id)!;
}
export interface ActiveSynergy { synergy: SynergyDef; a: number; b: number }

/** True if blocks i and i+1 are separated by a cliff (too big a height difference). */
export const isCliff = (blocks: Block[], i: number) => Math.abs(blocks[i].height - blocks[(i + 1) % blocks.length].height) >= CLIFF;

/** Every synergy firing on the ring. Each neighbour pair fires a synergy at most once; cliffs block them. */
export function activeSynergies(blocks: Block[]): ActiveSynergy[] {
  const out: ActiveSynergy[] = [];
  const n = blocks.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (isCliff(blocks, i)) continue;
    for (const s of SYNERGIES) {
      if (matches(blocks[i], s.a) && matches(blocks[j], s.b)) out.push({ synergy: s, a: i, b: j });
      else if (matches(blocks[j], s.a) && matches(blocks[i], s.b)) out.push({ synergy: s, a: j, b: i });
    }
  }
  return out;
}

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
  /** Food eaten a month by the pops and by the garrison (already in net.food). */
  upkeep: { pops: number; troops: number };
  shortages: Resource[];
  synergies: ActiveSynergy[];
  power: Power;
  /** Credits a month from Market Cities and their neighbours (lit blocks only); empire.ts adds them to the treasury. */
  credits: number;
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

/** Orbit synergies: every pair of structures in the same lane (over a block or over its opposite). */
export function orbitSynergies(orbit: (string | null)[][]): ActiveOrbitSynergy[] {
  const out: ActiveOrbitSynergy[] = [];
  const n = orbit.length;
  for (let lane = 0; lane < n / 2; lane++) {
    const all: OrbitPos[] = [lane, mateOf(n, lane)].flatMap((block) => orbit[block].flatMap((id, level) => (id ? [{ block, level }] : [])));
    const id = (p: OrbitPos) => orbit[p.block][p.level];
    for (const a of all) for (const b of all) {
      if (a === b) continue;
      for (const s of ORBIT_SYNERGIES) if (isOrbital(id(a), s.a) && isOrbital(id(b), s.b)) out.push({ synergy: s, a, b });
    }
  }
  return out;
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
export function rawYields(blocks: Block[], orbit: (string | null)[][] = [], syn = activeSynergies(blocks), techs: string[] = []): { add: Yield; mult: Mult; sources: string[] }[] {
  const n = blocks.length;
  const out = [...blocks, ...orbit.flat()].map(() => ({ add: {} as Yield, mult: {} as Mult, sources: [] as string[] }));
  const apply = (i: number, e: Effect | undefined, why: string) => {
    if (!e) return;
    addInto(out[i].add, e.add); multInto(out[i].mult, e.mult); out[i].sources.push(why);
  };
  blocks.forEach((b, i) => {
    // a held feature left standing (jungle, ruins) gives its "keep" yield
    if (!b.district && b.owned) for (const k of TERRAIN_BY_ID[b.terrain].keep ?? []) if (!k.tech || techs.includes(k.tech)) apply(i, k.effect, k.desc);
    if (!b.district) return;
    const d = DISTRICT_BY_ID[b.district], L = levelOf(b);
    // a city's level adds CITY.perLevel below; other districts scale their own yield (jobs and upkeep too)
    if (b.district === "city" || L <= 1) apply(i, { add: d.yield }, `${d.name} district`);
    else apply(i, { add: scaleYield(d.yield, LEVELS.output[L]) }, `${d.name} district L${L}`);
    for (const id of buildingsOn(b)) { const bd = BUILDING_BY_ID[id]; apply(i, bd.effect, `${bd.name}: ${bd.desc}`); }
    if (b.district === "city" && b.focus && FOCUS_BY_ID[b.focus]) {
      const f = FOCUS_BY_ID[b.focus], k = focusMult(b);
      apply(i, k === 1 ? f.effect : { add: scaleYield(f.effect.add ?? {}, k), mult: f.effect.mult }, `${f.name}${k > 1 ? ` ×${k}` : ""}: ${f.desc}`);
    }
    if (b.district === "city" && b.level > 1) {
      const per = CITY.perLevel as Yield, add: Yield = {};
      for (const [k, v] of Object.entries(per) as [keyof Yield, number][]) add[k] = v * (b.level - 1);
      apply(i, { add }, `City level ${b.level}`);
    }
    for (const tb of TERRAIN_BONUSES) {
      if (tb.tech && !techs.includes(tb.tech)) continue;
      if (tb.district !== b.district || (tb.terrain && tb.terrain !== b.terrain) || (tb.deposit && tb.deposit !== b.deposit)
        || (tb.building && !hasBuilding(b, tb.building))) continue;
      const levels = tb.minHeight === undefined ? 1 : b.height < tb.minHeight ? 0 : tb.perLevel ? b.height - tb.minHeight + 1 : 1;
      for (let k = 0; k < levels; k++) apply(i, tb.effect, tb.desc);
    }
  });
  // a hub (isHub) takes more from the synergies that land on it (gains only)
  const hub = (k: number, e: Effect | undefined) => (e && k < n && isHub(blocks[k]) ? boosted(e, 1 + LEVELS.hubBoost) : e);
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
  for (const s of orbitSynergies(orbit)) {
    apply(at(s.a), s.synergy.onA, `${s.synergy.name}: ${s.synergy.desc}`);
    apply(at(s.b), s.synergy.onB, `${s.synergy.name}: ${s.synergy.desc}`);
  }
  return out;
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

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Goods that can be launched (research is data: it is always on the surface). */
export const LIFTABLE: Resource[] = RESOURCES.filter((k) => k !== "research");
const zero = () => Object.fromEntries(RESOURCES.map((k) => [k, 0])) as Record<Resource, number>;

/** Launch capacity per month (units up, units down). Capacity comes in tiers, cheapest first: elevators, spaceports,
 *  shuttles; `energyPerUnit` is the power the first unit up draws, and `tiers` lists [units, power each].
 *  Dark spaceports and elevators (no power) lift nothing. */
export function launchCapacity(s: GameState, power?: Pick<Power, "dark" | "orbitDark">) {
  const dark = new Set(power?.dark ?? []), darkUp = new Set((power?.orbitDark ?? []).filter(([, l]) => l === 0).map(([b]) => b));
  const ports = s.blocks.filter((b, i) => hasBuilding(b, "spaceport") && !b.holder && !dark.has(i)).length;
  const elevators = s.orbit.reduce((t, o, i) => t + (o[0] && !darkUp.has(i) ? ORBITAL_BY_ID[o[0]]?.lift ?? 0 : 0), 0);
  const body = bodyOf(s), k = body.liftPower; // low gravity (or a ringworld's spin) makes every launch cheaper
  const tiers: [number, number][] = [[LAUNCH.elevator * elevators, LAUNCH.elevatorEnergy * k], [LAUNCH.spaceport * ports, LAUNCH.spaceportEnergy * k], [LAUNCH.base + body.liftUp + techSum(s.techs, "launchUp"), LAUNCH.upEnergy * k]];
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
  /** Goods lifted by themselves this month, and why (a build, "ships, upkeep and routes", or the depot buffer). */
  auto: { resource: Resource; amount: number; why: string }[];
  /** What orbit still waits for after this month's launches: short of launch capacity, or not on the surface either. */
  short: { capacity: Partial<Stock>; surface: Partial<Stock> };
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
function economyOf(state: GameState): Economy {
  // blocks enemy troops hold produce nothing for you (and their cities house none of your workers)
  const mine = state.blocks.some((b) => b.holder) ? state.blocks.map((b) => (b.holder ? { ...b, district: null, building: null, building2: null, focus: undefined } : b)) : state.blocks;
  const syn = activeSynergies(mine);
  const raw = rawYields(mine, state.orbit, syn, state.techs);
  const n = state.blocks.length;
  const orbitStock = state.orbitStock ?? zero();
  /** Housing (positive workers) and jobs; a dark block offers no jobs and houses half. */
  const people = (dark: Set<number>) => {
    let housing = 0, demand = 0;
    raw.forEach((r, i) => {
      const w = r.add.workers ?? 0;
      if (w > 0) housing += dark.has(i) ? Math.floor(w / 2) : w;
      else if (!dark.has(i)) demand -= w;
    });
    const pops = state.pops ?? housing;
    return { housing, demand, pops, staffing: demand > 0 ? Math.min(1, pops / demand) : 1 };
  };
  const staffedBy = (staffing: number) => (i: number) => ((raw[i].add.workers ?? 0) < 0 ? staffing : 1);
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
  const shed: number[] = [];
  let powerWanted = 0;
  {
    const first = people(dark);
    const ys0 = lit(finish(raw, staffedBy(first.staffing)), dark);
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
  const { housing, demand, pops, staffing } = people(dark);
  const supply = pops;
  const upkeep = foodUpkeep(state, pops);
  const staffed = staffedBy(staffing);

  /** Sum yields into [surface, orbit]; research made in orbit is beamed down. */
  const split = (ys: Yield[]) => {
    const surf = zero(), orb = zero();
    ys.forEach((y, i) => { for (const k of RESOURCES) (i < n || k === "research" ? surf : orb)[k] += y[k] ?? 0; });
    for (const k of RESOURCES) surf[k] += own[k] ?? 0;
    surf.food -= upkeep.pops + upkeep.troops; // people eat: pops per head, soldiers as the pops they were drafted from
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
  let gridSupply = base, gridLoad = 0;
  for (const y of ys) { const e = y.energy ?? 0; if (e > 0) gridSupply += e; else gridLoad -= e; }
  const orbitDark: [number, Layer][] = [];
  { const at = orbitIndex(state.orbit); state.orbit.forEach((stack, block) => stack.forEach((id, level) => { if (id && dark.has(at({ block, level }))) orbitDark.push([block, level as Layer]); })); }
  const darkBlocks = [...dark].filter((i) => i < n).sort((x, y) => x - y);

  // launches: work on running totals so an order can't move goods that aren't there
  const cap = launchCapacity(state, { dark: darkBlocks, orbitDark });
  // launches run on spare power, and may dip into the batteries only down to half (the rest is kept for shortfalls)
  const powerLeft = () => Math.max(0, gridSupply - gridLoad + Math.max(0, charge - capacity / 2) - launch.energy);
  const launch: Launch = { capUp: cap.up, capDown: cap.down, usedUp: 0, usedDown: 0, energyPerUnit: cap.energyPerUnit, moved: [], energy: 0, cleared: {}, auto: [], short: { capacity: {}, surface: {} } };
  const sur = Object.fromEntries(RESOURCES.map((k) => [k, state.stock[k] + net[k]])) as Record<Resource, number>;
  const orb = Object.fromEntries(RESOURCES.map((k) => [k, orbitStock[k] + orbitNet[k]])) as Record<Resource, number>;
  const lifts = state.phase === "colony" && !launchesBlocked(state) ? state.lifts ?? [] : []; // a low-orbit blockade stops every launch
  const room = depotCapacity(state);
  const used = () => LIFTABLE.reduce((t, r) => t + Math.max(0, orb[r]), 0);
  const wants: Partial<Stock> = { ...waitingFor(state) }; // orders placed since the empire last set state.wants count too
  for (const [k, v] of Object.entries(state.wants ?? {}) as [Resource, number][]) wants[k] = Math.max(v, wants[k] ?? 0);
  const liftedUp = new Set(lifts.filter((l) => l.up && l.amount > 0).map((l) => l.resource));
  /** Keep the depot from jamming: send down up to n units of goods nobody waits for, the most plentiful first.
   *  Goods with a launch order up are only cleared when `any` (the depot is over capacity). Down launches are free. */
  const clear = (n: number, any: boolean) => {
    while (n >= 1 && cap.down - launch.usedDown >= 1) {
      const spare = (k: Resource) => (any || !liftedUp.has(k) ? Math.floor(orb[k] - Math.max(wants[k] ?? 0, AUTO_LIFT.buffer[k] ?? 0)) : 0);
      const k = [...LIFTABLE].sort((a, b) => spare(b) - spare(a))[0];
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
    if (blocked) return 0;
    const fare = (x: number) => liftEnergy(cap.tiers, launch.usedUp, x);
    const can = () => {
      let x = Math.floor(Math.min(n, cap.up - launch.usedUp, sur[k] - keep));
      while (x > 0 && fare(x) > powerLeft() + 1e-9) x--;
      return Math.max(0, x);
    };
    // room: send down goods nobody waits for; what orbit waits for may also push out goods only a manual order brought up
    if (makeRoom !== "none" && can() >= 1 && room - used() < can()) {
      clear(Math.ceil(can() - (room - used())), false);
      if (makeRoom === "any" && room - used() < can()) clear(Math.ceil(can() - (room - used())), true);
    }
    const amt = Math.max(0, Math.floor(Math.min(can(), room - used())));
    const e = liftEnergy(cap.tiers, launch.usedUp, amt);
    sur[k] -= amt; orb[k] += amt;
    launch.usedUp += amt; launch.energy += e;
    return amt;
  };
  // 1. automatic launches: what orbit waits for, the oldest build first, then ships, upkeep and routes
  const demands: { k: Resource; n: number; why: string }[] = [];
  for (const o of state.queue ?? []) for (const [k, v] of Object.entries(o.waiting ?? {}) as [Resource, number][]) if (v > 0) demands.push({ k, n: v, why: actionName(o.action) });
  const queued = waitingFor(state);
  for (const k of LIFTABLE) { const more = (state.wants?.[k] ?? 0) - (queued[k] ?? 0); if (more >= 1) demands.push({ k, n: more, why: "ships, upkeep and routes" }); }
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
  // 3. spare capacity tops up a small buffer, so a new build doesn't always wait a month (never makes room for it)
  for (const [k, b] of Object.entries(AUTO_LIFT.buffer) as [Resource, number][]) {
    if (orb[k] >= b) continue;
    note(k, up(k, Math.ceil(b - orb[k]), AUTO_LIFT.keepSurface, "none"), "depot buffer");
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
    net, orbitNet, orbitShortages, launch, workersSupply: r2(supply), workersDemand: demand, staffing, housing, pops, upkeep, shortages, synergies: syn, power,
    credits: landed ? focusCredits(mine, syn, new Set(darkBlocks)) : 0,
  };
}

/** Credits a month from Market Cities (CityFocusDef.credits) and the synergies that pay credits, on lit blocks. */
function focusCredits(blocks: Block[], syn: ActiveSynergy[], dark: Set<number>): number {
  let c = 0;
  blocks.forEach((b, i) => { if (b.district === "city" && b.focus && !dark.has(i)) c += (FOCUS_BY_ID[b.focus]?.credits ?? 0) * focusMult(b); });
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

/** Advance one tick: add the net yields to both stockpiles (never below zero), then build and grow. */
export function tick(state: GameState): GameState {
  if (state.phase !== "colony") return state; // nothing happens until the ship lands
  const eco = economy(state), { net, orbitNet } = eco;
  const stock = { ...state.stock }, orbitStock = { ...(state.orbitStock ?? zero()) };
  for (const k of RESOURCES) { stock[k] = Math.max(0, r2(stock[k] + net[k])); orbitStock[k] = Math.max(0, r2(orbitStock[k] + orbitNet[k])); }
  const log: LogEntry[] = [];
  const t = state.tick + 1;
  // pops grow (eating food from the store), starve, or drift away when there is no room
  let pops = state.pops;
  if (pops !== undefined) {
    const g = popGrowth(state, eco);
    stock.food = Math.max(0, r2(stock.food - g.food));
    pops = r2(Math.max(0, pops + g.change));
    if (Math.floor(pops) > Math.floor(state.pops!)) log.push({ tick: t, text: `Your colony grew to ${Math.floor(pops)} pops`, kind: "good" });
    else if (Math.floor(pops) < Math.floor(state.pops!) && g.why !== "levy") log.push({ tick: t, text: `Pops: ${g.why} (${Math.floor(pops)} left)`, kind: "bad" });
  }
  // a starving garrison goes home to work the fields: without this, soldiers kept eating a colony with no one left to farm
  let units = state.units;
  if (pops !== undefined && eco.shortages.includes("food") && (units ?? 0) > 0) {
    const home = r2(Math.min(units!, Math.max(POP.desertMin, units! * POP.desert)));
    units = r2(units! - home);
    pops = r2(pops + home * POP.infantry);
    if (Math.floor(units) < Math.floor(state.units!)) log.push({ tick: t, text: `Hungry soldiers went home to farm (${Math.round(home * 10) / 10} infantry)`, kind: "bad" });
  }
  // borders grow outward month by month, up to each city's reach
  let changed = false;
  let blocks = state.blocks.map((b, i) => {
    if (b.district !== "city" || b.border >= reachOf(b)) return b;
    const g = { ...b, growth: b.growth + 1 };
    if (g.growth >= growthNeeded(b)) {
      g.border += 1; g.growth = 0; changed = true;
      log.push({ tick: t, text: `The city on block ${i + 1} grew its border to ${g.border}`, kind: "info" });
    }
    return g;
  });
  // the grid: batteries keep what this month left over; a flare wears off
  let charge = eco.power.charge, flare = Math.max(0, (state.flare ?? 0) - 1);
  let nextEvent = state.nextEvent ?? EVENTS_EVERY.max;
  if (t >= nextEvent) {
    const r = rng(state.seed * 7919 + t);
    const id = pickWeighted(Object.fromEntries(EVENTS.map((x) => [x.id, x.weight])), r());
    const e = EVENTS.find((x) => x.id === id)!;
    nextEvent = t + EVENTS_EVERY.min + Math.floor(r() * (EVENTS_EVERY.max - EVENTS_EVERY.min + 1));
    if (e.stock) for (const [k, v] of Object.entries(e.stock) as [Resource, number][]) stock[k] = Math.max(0, stock[k] + v);
    if (e.flare) { flare = e.flare; charge = 0; }
    if (e.special) {
      const pool = blocks.map((b, i) => i).filter((i) => blocks[i].owned
        && (e.special === "new_deposit" ? blocks[i].deposit === "none" : !blocks[i].district && blocks[i].height < 3));
      if (pool.length) {
        const i = pool[Math.floor(r() * pool.length)];
        blocks = blocks.map((b, k) => (k !== i ? b : e.special === "new_deposit" ? { ...b, deposit: "minerals" } : { ...b, height: b.height + 1 }));
        log.push({ tick: t, text: `${e.text} (block ${i + 1})`, kind: e.good ? "good" : "bad" });
        changed = true;
      }
    } else log.push({ tick: t, text: e.text, kind: e.good ? "good" : "bad" });
  }
  // one line when the lights go out and one when they come back, not every month
  const browned = eco.power.shed.length > 0;
  if (browned && !state.browned) log.push({ tick: t, text: "Power short: blocks went dark", kind: "bad" });
  if (!browned && state.browned) log.push({ tick: t, text: "Power restored", kind: "good" });
  let next = logged({ ...state, blocks, stock, orbitStock, tick: t, nextEvent, charge, flare: flare || undefined, browned: browned || undefined, ...(pops !== undefined ? { pops } : {}), ...(units !== state.units ? { units } : {}) }, ...log);
  if (changed) next = settle(next);
  return build(next);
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

/** The builder works one month on the first order; a finished order takes effect (or is refunded if it no longer fits). */
function build(s: GameState): GameState {
  const q = s.queue ?? [];
  if (!q.length) return s;
  // goods still on their way: take what has arrived at this depot; no work until all of it is here
  if (q[0].waiting && Object.values(q[0].waiting).some((v) => (v ?? 0) > 0)) {
    const filled = fill(s.orbitStock, q[0]);
    s = { ...s, orbitStock: filled.stock, queue: [filled.order, ...q.slice(1)] };
    if (Object.values(filled.order.waiting ?? {}).some((v) => (v ?? 0) > 0)) return s;
    return { ...s, queue: [{ ...filled.order, waiting: undefined }, ...q.slice(1)] };
  }
  const head = { ...q[0], left: q[0].left - 1 };
  if (head.left > 0) return { ...s, queue: [head, ...q.slice(1)] };
  const rest = { ...s, queue: q.slice(1) };
  const what = actionName(head.action);
  const why = check(rich(rest), head.action);
  if (why) return logged(refund(rest, head), { tick: s.tick, text: `${what} cancelled (${why}); costs refunded`, kind: "bad" });
  return logged(effect(rest, head.action), { tick: s.tick, text: `${what} finished${"block" in head.action ? ` on block ${head.action.block + 1}` : ""}`, kind: "good" });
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
/** Orbital goods every queued order still waits for (what freighters should bring here). */
export function waitingFor(s: GameState): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const o of s.queue ?? []) for (const [k, v] of Object.entries(o.waiting ?? {}) as [Resource, number][]) if (v > 0) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** The orbit here is a depot: how many units it holds at most (all goods together). */
export function depotCapacity(s: GameState) {
  return Math.round((DEPOT.base + orbitals(s.orbit).reduce((t, o) => t + (ORBITAL_BY_ID[o.id]?.storage ?? 0), 0)) * (1 + techSum(s.techs, "depotMult")));
}
export const depotUsed = (s: GameState) => LIFTABLE.reduce((t, k) => t + Math.max(0, s.orbitStock[k]), 0);

export function refund(s: GameState, o: Order): GameState {
  const stock = { ...s.stock }, orbitStock = { ...s.orbitStock };
  for (const [k, v] of Object.entries(o.paid.surface) as [Resource, number][]) stock[k] += v;
  for (const [k, v] of Object.entries(o.paid.orbit) as [Resource, number][]) orbitStock[k] += v;
  return { ...s, stock, orbitStock };
}

/** A short name for an action, for logs and menus. */
export function actionName(a: Action): string {
  switch (a.kind) {
    case "district": return `${DISTRICT_BY_ID[a.id].name} district`;
    case "building": return BUILDING_BY_ID[a.id].name;
    case "terrain": return TERRAIN_ACTION_BY_ID[a.id].name;
    case "orbital": return ORBITAL_BY_ID[a.id].name;
    case "deorbit": return "Scrap";
    case "research": return TECH_BY_ID[a.id].name;
    case "upgrade": return "Level up";
    case "focus": return FOCUS_BY_ID[a.id].name;
    case "dig": return "Dig";
    case "demolish": return "Demolish";
    case "scan": return "Scan";
    case "land": return "Landing";
    case "survey": return "Ground scan";
    case "deep": return "Deep survey";
    case "extend": return "Ring extension";
  }
}

/** Research a tech costs with these techs known: each known tech makes the next a little dearer (SPRAWL.tech). */
export const techCost = (techs: string[], id: string) => Math.round((TECH_BY_ID[id]?.cost ?? 0) * (1 + SPRAWL.tech * techs.length));
/** How many of this district or building the colony has (on blocks it holds) or has queued. */
export function owns(s: GameState, kind: "district" | "building", id: string): number {
  const built = s.blocks.reduce((t, b) => t + (!b.owned || b.holder ? 0 : kind === "district" ? +(b.district === id) : +(b.building === id) + +(b.building2 === id)), 0);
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
      const b = state.blocks[a.block], L = levelOf(b) + 1, d = DISTRICT_BY_ID[b.district ?? ""];
      const minerals = b.district === "city" ? CITY.upgradeCost[L] ?? 0 : Math.round((d?.cost ?? 0) * (LEVELS.mult[L] ?? 0));
      return surface({ minerals, ...(LEVELS.alloys[L] ? { alloys: LEVELS.alloys[L] } : {}) });
    }
    case "focus": return surface({ minerals: LEVELS.focusCost });
    case "survey": return surface({ minerals: SURVEY_COST });
    case "deep": return surface({ minerals: deepCost(state) });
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
    case "upgrade": return BUILD_TIME.upgrade + levelOf(state.blocks[a.block]) + 1;
    case "focus": return BUILD_TIME.focus;
    case "extend": return RING.extend.months;
    case "orbital": return BUILD_TIME.orbital + BUILD_TIME.orbitalPerLevel * a.layer;
    default: return 0;
  }
}
/** Months until order k in the queue is done (the builder does them in order). */
export const queueEta = (s: GameState, k: number) => (s.queue ?? []).slice(0, k + 1).reduce((t, o) => t + o.left, 0);
/** The queued order on this block's ground, or (with a layer) in that orbit slot over it, if any. */
export const queuedOn = (s: GameState, block: number, layer?: number) =>
  (s.queue ?? []).find((o) => "block" in o.action && o.action.block === block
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
/** Why an action can't be done right now, or null if it can. */
export function check(state: GameState, a: Action): string | null {
  const body = bodyOf(state);
  if (a.kind === "extend") {
    if (bodyOfClass(state.planetClass) !== "ring") return "Only ring habitats can be extended";
    if (state.phase !== "colony") return "Land first";
    if (state.blocks.length + 2 > body.size.max) return `Already the biggest ring (${body.size.max} segments)`;
    if ((state.queue ?? []).some((o) => o.action.kind === "extend")) return "Already extending";
    return queueFull(state) ?? afford(state, a);
  }
  if (body.noMining && (a.kind === "dig" || a.kind === "deep" || (a.kind === "district" && a.id === "mine"))) return "Made ground: nothing to mine or dig";
  if (a.kind === "research") {
    return techBlocked(state.techs, a.id) ?? afford(state, a);
  }
  if (a.kind === "orbital" || a.kind === "deorbit") {
    if (state.phase !== "colony") return "Land first";
    const n = state.blocks.length, b = state.blocks[a.block];
    if (!b || !ORBIT_LAYERS.includes(a.layer)) return "No such slot";
    const name = LAYERS[a.layer].name;
    if (queuedOn(state, a.block, a.layer)) return "Already building in this slot";
    if (a.kind === "deorbit") return state.orbit[a.block][a.layer] ? null : "Nothing there to scrap";
    const o = ORBITAL_BY_ID[a.id];
    if (!o) return "Unknown structure";
    if (o.tech && !state.techs.includes(o.tech)) return `Needs ${TECH_BY_ID[o.tech].name}`;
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
  if (state.phase === "orbit") {
    if (a.kind === "scan") return state.scansLeft > 0 ? null : "No scans left: pick a landing site";
    if (a.kind === "land") {
      if (b.vision < 1) return "Scan this area first";
      if (b.terrain === "water") return "Can't land on water";
      if (TERRAIN_BY_ID[b.terrain].blocker) return `Can't land on ${TERRAIN_BY_ID[b.terrain].name.toLowerCase()}`;
      return null;
    }
    return "Land the colony ship first";
  }
  if (a.kind === "scan" || a.kind === "land") return "Already landed";
  if (a.kind === "upgrade") {
    if (!b.district || !b.owned || b.holder) return "Needs a district you hold";
    const L = levelOf(b) + 1;
    if (L > maxLevelOf(b)) return b.district === "city" ? "Already the biggest city" : "Already the top level";
    if (b.district === "city" && L >= LEVELS.techLevel && !state.techs.includes(LEVELS.tech)) return `Needs ${TECH_BY_ID[LEVELS.tech].name}`;
    const pops = LEVELS.pops[L] ?? 0;
    if (b.district !== "city" && pops && economy(state).pops < pops) return `Needs ${pops} pops in the colony`;
    return busy(state, a.block) ?? afford(state, a);
  }
  if (a.kind === "focus") {
    if (!FOCUS_BY_ID[a.id]) return "Unknown focus";
    if (b.district !== "city" || !b.owned) return "Only cities take a focus";
    if (levelOf(b) < LEVELS.slot2) return `Grow the city to level ${LEVELS.slot2} first`;
    if (b.focus === a.id) return "Already its focus";
    return busy(state, a.block) ?? afford(state, a);
  }
  if (a.kind === "survey") {
    if (b.vision >= 1) return "Already scanned";
    if (!touchesOwned(state, a.block)) return "Only next to blocks you hold";
    return afford(state, a);
  }
  if (a.kind === "deep") {
    if (b.vision < 1) return "Surface-scan it first";
    if (b.vision >= 2) return "Already surveyed";
    return afford(state, a);
  }
  const under = busy(state, a.block);
  if (under) return under;  // outposts: a new city may go on any scanned land beyond your borders; everything else needs held land
  const outpost = a.kind === "district" && a.id === "city" && b.vision >= 1;
  if (!b.owned && !outpost) return b.vision >= 1 ? "Outside your borders: only a new city can go here" : "Outside your borders: scan it first";
  switch (a.kind) {
    case "district": {
      const d = DISTRICT_BY_ID[a.id];
      if (!d) return "Unknown district";
      if (b.district) return "Block already has a district";
      if (d.tech && !state.techs.includes(d.tech)) return `Needs ${TECH_BY_ID[d.tech].name}`;
      { const blocker = TERRAIN_BY_ID[b.terrain].blocker; if (blocker) return blocker; }
      const onDeposit = d.anyDeposit && b.deposit !== "none" && b.vision >= 2;
      if (!d.terrain.includes(b.terrain) && !onDeposit) return `Can't build ${d.name} on ${TERRAIN_BY_ID[b.terrain].name}${d.anyDeposit ? " without a deposit" : ""}`;
      const need = TERRAIN_BY_ID[b.terrain].needsTech;
      if (need && !state.techs.includes(need)) return `Needs ${TECH_BY_ID[need].name}`;
      return afford(state, a);
    }
    case "building": {
      const bd = BUILDING_BY_ID[a.id];
      if (!bd) return "Unknown building";
      if (!b.district) return "Build a district first";
      if (!bd.districts.includes(b.district)) return `${bd.name} needs ${bd.districts.map((d) => DISTRICT_BY_ID[d].name).join(" or ")}`;
      { const foot = footOn(state, a.block), first = !b.building && !foot, second = slotsOf(b) > 1 && !b.building2;
        if (!first && !second) return foot && slotsOf(b) < 2 ? `The ${foot.name}'s foot takes this building slot` : slotsOf(b) < 2 ? `Block already has a building (level ${LEVELS.slot2} opens a second slot)` : "Both building slots are taken"; }
      if (hasBuilding(b, a.id)) return `Already has a ${bd.name}`;
      if (bd.tech && !state.techs.includes(bd.tech)) return `Needs ${TECH_BY_ID[bd.tech].name}`;
      return afford(state, a);
    }
    case "terrain": {
      const t = TERRAIN_ACTION_BY_ID[a.id];
      if (!t) return "Unknown action";
      if (b.terrain !== t.from) return `Only on ${TERRAIN_BY_ID[t.from].name}`;
      if (b.district) return "Clear the block first";
      if (t.tech && !state.techs.includes(t.tech)) return `Needs ${TECH_BY_ID[t.tech].name}`;
      return afford(state, a);
    }
    case "demolish": {
      if (!b.district) return "Nothing to demolish";
      const over = !b.building && !b.building2 && state.orbit[a.block]?.find((id) => id && ORBITAL_BY_ID[id].onDistrict);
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
function effect(state: GameState, a: Action): GameState {
  const stock = { ...state.stock };
  if (a.kind === "research") {
    return logged({ ...state, stock, techs: [...state.techs, a.id] }, { tick: state.tick, text: `Researched ${TECH_BY_ID[a.id].name}`, kind: "good" });
  }
  if (a.kind === "orbital") {
    const o = ORBITAL_BY_ID[a.id];
    const orbit = state.orbit.map((e) => [...e]);
    if (!o.oneShot) orbit[a.block][a.layer] = a.id;
    const blocks = state.blocks.map((b) => ({ ...b }));
    const n = blocks.length;
    if (o.surveyRadius) blocks.forEach((_, i) => { if (ringDist(n, i, a.block) <= o.surveyRadius! + a.layer) see(blocks, i, 2); });
    return { ...state, stock, orbit, blocks };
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
  if (a.kind === "extend") return extendRing({ ...state, stock });
  const blocks = state.blocks.map((b) => ({ ...b }));
  const b = blocks[a.block];
  const n = blocks.length;
  switch (a.kind) {
    case "scan":
      for (let k = -SCAN_RADIUS; k <= SCAN_RADIUS; k++) see(blocks, (a.block + k + n) % n, 1);
      return { ...state, blocks, scansLeft: state.scansLeft - 1 };
    case "land":
      b.district = "city"; b.level = 1; b.border = CITY.startBorder; b.growth = 0;
      return logged(settle({ ...state, blocks, phase: "colony", pops: Math.max(state.pops ?? 0, POP.landing) }), { tick: state.tick, text: `The colony ship touched down on block ${a.block + 1}`, kind: "good" });
    case "upgrade":
      b.level = levelOf(b) + 1;
      if (b.level === LEVELS.slot2) b.building2 ??= null;
      break;
    case "survey":
      see(blocks, a.block, 1);
      break;
    case "deep":
      see(blocks, a.block, 2);
      break;
    case "district":
      b.district = a.id; b.level = 1; b.border = a.id === "city" ? CITY.startBorder : 0; b.growth = 0;
      delete b.building2; delete b.focus;
      break;
    case "building":
      if (!b.building && !footOn(state, a.block)) b.building = a.id; else b.building2 = a.id;
      break;
    case "focus": b.focus = a.id; break;
    case "terrain": {
      const t = TERRAIN_ACTION_BY_ID[a.id];
      b.terrain = t.to; stock.minerals += t.minerals;
      for (const [k, v] of Object.entries(t.gain ?? {}) as [Resource, number][]) stock[k] += v;
      if (t.height !== undefined) b.height = t.height;
      if (t.deposit) b.deposit = t.deposit;
      if (t.find) {
        const f = ruinFind(state.seed, a.block);
        for (const [k, v] of Object.entries(f.gain) as [Resource, number][]) stock[k] += v;
        return logged(settle({ ...state, blocks, stock }), { tick: state.tick, text: `Excavation on block ${a.block + 1} found ${f.text}`, kind: "good" });
      }
      break;
    }
    case "dig": {
      stock.minerals += DIG.minerals;
      const pay = DIG.payout[b.deposit];
      if (pay) for (const k of RESOURCES) stock[k] += pay[k] ?? 0;
      b.height -= 1; b.deposit = "none";
      if (b.terrain === "mountain" || b.terrain === "ore") b.terrain = "plains";
      break;
    }
    case "demolish":
      // the second building goes first, then the first, then the district (and its upgrade and focus with it)
      if (!b.building && !b.building2) state = { ...state, off: (state.off ?? []).filter((k) => k !== a.block) }; // a new district starts switched on
      if (b.building2) { stock.minerals += Math.floor(BUILDING_BY_ID[b.building2].cost * REFUND); b.building2 = null; }
      else if (b.building) { stock.minerals += Math.floor(BUILDING_BY_ID[b.building].cost * REFUND); b.building = null; }
      else {
        stock.minerals += Math.floor(DISTRICT_BY_ID[b.district!].cost * REFUND); b.district = null; b.level = 0; b.border = 0; b.growth = 0;
        delete b.building2; delete b.focus;
      }
      break;
  }
  return settle({ ...state, blocks, stock });
}

/** A ring habitat grows by two new segments (bare plains), one inserted at n/2 and one at the end: block i < n/2 keeps
 *  its index, the rest move up one, so every block keeps its lane partner and the two new ones share a lane. Whatever
 *  points at blocks (orders, switched-off blocks, orbit damage) moves with them. */
export function extendRing(s: GameState): GameState {
  const n = s.blocks.length, half = n / 2;
  const at = (i: number) => (i >= half ? i + 1 : i);
  const fresh = (): Block => ({ terrain: "plains", height: 1, deposit: "none", district: null, building: null, level: 0, border: 0, growth: 0, owned: false, vision: 2 });
  const blocks = [...s.blocks.slice(0, half), fresh(), ...s.blocks.slice(half), fresh()];
  const orbit = [...s.orbit.slice(0, half), emptyOrbit(), ...s.orbit.slice(half), emptyOrbit()];
  const queue = (s.queue ?? []).map((o) => ("block" in o.action ? { ...o, action: { ...o.action, block: at(o.action.block) } as Action } : o));
  const orbitDamage = Object.fromEntries(Object.entries(s.orbitDamage ?? {}).map(([k, v]) => { const [b, l] = k.split("-").map(Number); return [`${at(b)}-${l}`, v]; }));
  return logged(settle({ ...s, blocks, orbit, queue, orbitDamage, off: (s.off ?? []).map(at) }), { tick: s.tick, text: `The ring grew two segments: ${n + 2} now`, kind: "good" });
}

/** Net change per tick if `a` were applied now (for hover previews): goods, and `energy` = the change in spare power
 *  (supply - load). Null if not allowed. */
export function preview(state: GameState, a: Action): Record<Output, number> | null {
  if (check(state, a)) return null;
  const was = economy(state), now = economy(apply(state, a));
  const out = Object.fromEntries(RESOURCES.map((k) => [k, r2(now.net[k] - was.net[k])])) as Record<Output, number>;
  out.energy = r2(now.power.supply - now.power.demand - (was.power.supply - was.power.demand));
  return out;
}
