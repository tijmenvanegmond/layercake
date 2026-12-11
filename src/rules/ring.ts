// Lookups and small helpers for a ring: blocks, bodies, orbit slots, neighbours, research sums, borders and the seeded rng.
import { BASE_YIELD, BODIES, BUILDINGS, CITY, CITY_FOCI, CLIFF, DEEP_COST, DEPOSITS, DISTRICTS, MAX_BLOCKS, MIN_BLOCKS, ORBITALS, PLANET_CLASSES, RUIN_FINDS, TECHS, TERRAIN, TERRAIN_ACTIONS, LEVELS, LEVEL_PERKS } from "./data.ts";
import type { Action, Block, Body, BodyDef, GameState, Layer, LogEntry, Match, OrbitalDef, Output, Resource, Stock, Vision } from "./types.ts";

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
/** Orbit layers, low to high. */
export const ORBIT_LAYERS: readonly Layer[] = [0, 1];
/** An empty orbit over one block: a slot in each layer. */
export const emptyOrbit = (): (string | null)[] => [null, null];
/** Every built structure with where it is. */
export const orbitals = (orbit: (string | null)[][]) =>
  orbit.flatMap((o, block) => o.flatMap((id, layer) => (id ? [{ id, block, layer: layer as Layer }] : [])));
/** Built stations of this kind (or exact id), any level. */
export const countOrbital = (s: GameState, id: string) => orbitals(s.orbit).filter((o) => o.id === id || ORBITAL_BY_ID[o.id]?.kind === id).length;
/** A station's kind matches (by family or exact level id). */
export const isOrbital = (id: string | null | undefined, kind: string) => !!id && (id === kind || ORBITAL_BY_ID[id]?.kind === kind);
/** The upgrade over this station, if any. */
export const upgradeOf = (id: string) => ORBITALS.find((o) => o.from === id);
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

const LOG_CAP = 30;
export function logged(s: GameState, ...entries: LogEntry[]): GameState {
  return { ...s, log: [...(s.log ?? []), ...entries].slice(-LOG_CAP) };
}

/** Raise vision of block i to at least v. Mutates the given (already copied) blocks. */
export function see(blocks: Block[], i: number, v: Vision) { if (blocks[i].vision < v) blocks[i].vision = v; }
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
export const touchesOwned = (s: GameState, i: number) => neighbours(s.blocks.length, i).some((j) => s.blocks[j].owned);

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
/** True if blocks i and i+1 are separated by a cliff (too big a height difference). */
export const isCliff = (blocks: Block[], i: number) => Math.abs(blocks[i].height - blocks[(i + 1) % blocks.length].height) >= CLIFF;

/** Orbital goods every queued order still waits for (what freighters should bring here). */
export function waitingFor(s: GameState): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const o of s.queue ?? []) for (const [k, v] of Object.entries(o.waiting ?? {}) as [Resource, number][]) if (v > 0) out[k] = (out[k] ?? 0) + v;
  return out;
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

