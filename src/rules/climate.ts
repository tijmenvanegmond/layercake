// Climate (Tijmen 2026-12-17/18: "oceans levels, everything below a certain level gets flooded" and "planet temperature
// based on its solar position + atmosphere"). A world has a temperature, an atmosphere and a sea level (GameState.climate).
// - Blocks lower than the sea level are water. Shallow sea (one level deep) can be reclaimed to dry ground at the waterline.
// - Each height level up is CLIMATE.lapse degrees colder, so a block's band (scorched .. frozen) depends on its height:
//   hot worlds build on the peaks, cold worlds in the lowlands. Scorched ground only takes buried cities and no fields,
//   frozen ground only greenhouses (sealOf): both live on power.
// - At the sea's surface (height 0) the water boils off (salt flats, sea level 0) or freezes into an ice shelf.
// - The air drives the wind (wind turbines) and shifts the temperature.
// Rings, belts and hand-built test states have no climate (undefined) and behave as before. Pure.
import { CLIMATE, STARS, TECHS } from "./data.ts";
import { BUILDING_BY_ID, buildingsOn, CLASS_BY_ID as CLS, DISTRICT_BY_ID, isCliff, levelOf, logged, rng } from "./ring.ts";
import type { Atmo, Band, Block, Climate, GameState, LogEntry, StarSystem, SystemPlanet } from "./types.ts";

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Sunlight at a body: luminosity / orbit squared (1 = a yellow star at 1 AU). */
export const sunAt = (luminosity: number, orbit: number) => Math.round((luminosity / Math.max(0.05, orbit) ** 2) * 1000) / 1000;
/** Fill in each body's sunlight (system generation, and saves from before climate). */
export function withSun(sys: StarSystem): StarSystem {
  const L = STARS.find((s) => s.id === sys.star)?.luminosity ?? 1;
  return { ...sys, planets: sys.planets.map((p: SystemPlanet) => (p.sun !== undefined ? p : { ...p, sun: sunAt(L, p.orbit) })) };
}

/** The air a world of this class rolls (its own stream, so the map's terrain draws stay the same). */
function rollAtmo(seed: number, planetClass: string): Atmo {
  const w = CLIMATE.classAtmo[planetClass];
  if (!w) return "normal";
  const total = Object.values(w).reduce((a, b) => a + (b ?? 0), 0);
  let x = rng((seed ^ 0x5c1a7e) >>> 0)() * total;
  for (const [k, v] of Object.entries(w) as [Atmo, number][]) if ((x -= v) < 0) return k;
  return "normal";
}

/** A world's temperature at height 1 from its sunlight, air and class. */
export function worldTemp(planetClass: string, atmo: Atmo, sun?: number): number {
  const cls = CLS[planetClass];
  const d = sun && sun > 0 ? 1 / Math.sqrt(sun) : CLIMATE.zoneDistance[cls?.zone ?? "temperate"];
  return round1(CLIMATE.base - CLIMATE.perDoubling * Math.log2(d) + CLIMATE.atmo[atmo].temp + (CLIMATE.classShift[planetClass] ?? 0));
}

/** The climate a world of this class starts with, or undefined (rings and belts have none). */
export function climateFor(seed: number, planetClass: string, sun?: number): Climate | undefined {
  const body = CLS[planetClass]?.body;
  if (body === "ring" || body === "belt") return undefined;
  const atmo = rollAtmo(seed, planetClass), temp = worldTemp(planetClass, atmo, sun);
  const c: Climate = { temp, atmo, sea: CLIMATE.classSea[planetClass] ?? 1 };
  return seaState(c) === "steam" ? { ...c, sea: 0 } : c;
}
/** A save from before climate: the same air and warmth, but its sea stays where it was (level 1) and liquid. */
export function keptClimate(seed: number, planetClass: string, sun?: number): Climate | undefined {
  const c = climateFor(seed, planetClass, sun);
  if (!c) return undefined;
  const [lo, hi] = CLIMATE.keepLiquid;
  return { ...c, sea: 1, temp: Math.max(lo, Math.min(hi, c.temp)), atmo: c.atmo === "none" ? "thin" : c.atmo };
}

/** Degrees on a block this high. */
export const tempAt = (c: Climate, height: number) => round1(c.temp + (c.warm ?? 0) - CLIMATE.lapse * (height - 1));
/** The band at this height (mild where there is no climate). */
export function bandAt(c: Climate | undefined, height: number): Band {
  if (!c) return "mild";
  const t = tempAt(c, height);
  return CLIMATE.bands.find((b) => t >= b.min)!.id;
}
export const bandOf = (s: GameState, b: Block) => bandAt(s.climate, Math.max(b.height, s.climate?.sea ?? 0));
/** What the sea is at its surface: boiled off, liquid, or ice. */
export function seaState(c: Climate): "steam" | "sea" | "ice" {
  const t = tempAt(c, 0);
  if (t >= CLIMATE.boil) return "steam";
  return t < CLIMATE.freeze || c.atmo === "none" ? "ice" : "sea";
}
/** How much a wind building makes here (1 = breathable air). */
export const windOf = (c: Climate | undefined) => (c ? CLIMATE.atmo[c.atmo].wind : 1);
/** How deep under the sea this block lies (0: dry). */
export const depthOf = (s: GameState, b: Block) => (s.climate ? Math.max(0, s.climate.sea - b.height) : b.terrain === "water" ? 1 : 0);

/** Lay a new world's sea over its ground: low ground floods (or freezes into a shelf), and on a world too hot for seas
 *  the old sea beds dry into salt flats. Keeps one landing site above the sea. */
export function laySea(blocks: Block[], c: Climate | undefined, pick: () => number): Block[] {
  if (!c) return blocks;
  const state = seaState(c);
  const out = blocks.map((b): Block => {
    const wet = b.terrain === "water" || b.height < c.sea;
    if (!wet) return b;
    if (state === "steam" || c.sea <= 0) return b.terrain === "water" ? { ...b, terrain: "salt_flat" } : b;
    const under = b.terrain === "water" ? b.under : b.terrain;
    const top = state === "ice" ? "shelf" : "water";
    return under ? { ...b, terrain: top, under } : { ...b, terrain: top };
  });
  // somewhere to land and grow: if fewer than CLIMATE.island blocks of open dry ground stand above the sea, an island of
  // that many rises somewhere (a world of nothing but sea or peaks would be no start)
  const dry = (b: Block) => (b.terrain === "plains" || b.terrain === "fertile") && b.height >= c.sea;
  const k = Math.min(CLIMATE.island, out.length);
  if (out.filter(dry).length < k) {
    const at = Math.floor(pick() * out.length);
    for (let j = 0; j < k; j++) {
      const i = (at + j) % out.length, { under: _u, ...b } = out[i];
      out[i] = { ...b, terrain: j === 1 ? "fertile" : "plains", height: Math.min(3, Math.max(1, c.sea)), deposit: "none" };
    }
  }
  return out;
}

/** Why the climate keeps district `id` off block b, or null. */
export function climateBlocks(s: GameState, b: Block, id: string): string | null {
  if (!s.climate) return null;
  const band = bandOf(s, b), t = Math.round(tempAt(s.climate, Math.max(b.height, s.climate.sea)));
  const name = CLIMATE.bandName[band];
  const needs = (tech: string) => (s.techs.includes(tech) ? null : `Needs ${TECHS.find((x) => x.id === tech)!.name}`);
  if (id === "city" && CLIMATE.noCity.includes(band)) { const n = needs(CLIMATE.seal.tech.city); return n && `${n}: ${name.toLowerCase()} ground (${t}°)`; }
  if (id === "farm" && band === "scorched") return `${name} ground (${t}°): nothing grows here. Build higher up`;
  if (id === "farm" && CLIMATE.noFarm.includes(band)) { const n = needs(CLIMATE.seal.tech.farm); return n && `${n}: ${name.toLowerCase()} ground (${t}°)`; }
  return null;
}

/** A district shut in against its ground: a buried city or a greenhouse, whether it is kept cool or warm, the power that
 *  takes (0 when a neighbour warms it), and which neighbour does. */
export interface Seal { kind: "buried" | "glass"; against: "heat" | "cold"; power: number; warm: boolean }
/** How block i's district is sealed against the climate, or null if it stands in the open (a ship's hull is sealed already).
 *  It follows the ground: a world that warms takes the frost off a greenhouse, or drives a city underground. */
export function sealOf(blocks: Block[], i: number, c: Climate | undefined): Seal | null {
  const b = blocks[i];
  if (!c || !b || b.lander || b.drowned || (b.district !== "city" && b.district !== "farm")) return null;
  const band = bandAt(c, Math.max(b.height, c.sea));
  if (b.district === "city" ? !CLIMATE.noCity.includes(band) : !CLIMATE.noFarm.includes(band) && b.terrain !== "shelf") return null;
  const against = band === "scorched" ? "heat" : "cold", n = blocks.length, { power, perLevel, warmBy, warmGround } = CLIMATE.seal;
  const near = [isCliff(blocks, (i + n - 1) % n) ? null : blocks[(i + n - 1) % n], isCliff(blocks, i) ? null : blocks[(i + 1) % n]];
  const warm = against === "cold" && near.some((x) => !!x && ((!x.holder && !x.drowned && warmBy.includes(x.district ?? "")) || warmGround.includes(x.terrain)));
  return { kind: b.district === "city" ? "buried" : "glass", against, power: warm ? 0 : power + perLevel * (levelOf(b) - 1), warm };
}
/** What a sealed district is called, or "". */
export const sealName = (x: Seal | null) => (!x ? "" : x.kind === "buried" ? "Buried City" : "Greenhouses");
/** A sealed district's terms in a line: what keeping it alive takes, and what a blackout does. */
export function sealLine(x: Seal): string {
  if (x.warm) return "Warmed by the block next door: no power for heating";
  return `${x.power} power for ${x.against === "heat" ? "cooling" : "heating (none beside a generator, industry, vent or volcano)"}. Without power it takes damage${x.kind === "buried" ? ". Bombs do half" : ""}`;
}
/** Bare scorched blocks of yours beside block i, for its Sun Mirrors (0..2). */
export function mirrorsOf(blocks: Block[], i: number, c: Climate | undefined): number {
  const n = blocks.length;
  return [(i + n - 1) % n, (i + 1) % n].filter((k) => { const b = blocks[k]; return b.owned && !b.holder && !b.district && bandAt(c, Math.max(b.height, c?.sea ?? 0)) === "scorched"; }).length;
}

/** Land on each side of block i (0..2): shores for a Tidal Generator. */
export function shoresOf(blocks: Block[], i: number): number {
  const n = blocks.length, wet = (b: Block | undefined) => !b || b.terrain === "water";
  return Number(!wet(blocks[(i + n - 1) % n])) + Number(!wet(blocks[(i + 1) % n]));
}

/** The climate at a glance, for chips and tooltips. */
export function climateLine(c: Climate): string {
  const sea = seaState(c);
  return `${Math.round(c.temp)}° · ${CLIMATE.atmo[c.atmo].name.toLowerCase()} · ${sea === "steam" ? "seas boiled off" : sea === "ice" ? `frozen sea, level ${c.sea}` : `sea level ${c.sea}`}`;
}

/** A newcomer's view of a world others already live on: their climate and their ground (sea, reclaimed land, digs),
 *  so every view of one world agrees, even with colonies from before climate (saves v30 and older). */
export function sameWorld(fresh: GameState, other: GameState): GameState {
  if (other.blocks.length !== fresh.blocks.length) return fresh;
  const { climate: _c, ...rest } = fresh;
  const blocks = fresh.blocks.map((b, i) => {
    const o = other.blocks[i], { under: _u, ...bare } = b;
    return { ...bare, terrain: o.terrain, height: o.height, deposit: o.deposit, ...(o.under ? { under: o.under } : {}) };
  });
  return { ...rest, blocks, ...(other.climate ? { climate: other.climate } : {}) };
}

/** A block's climate in a few words ("Mild 18°", "sea, 2 deep", "ice shelf"), or "" where there is no climate. */
export function blockClimate(s: GameState, b: Block): string {
  const c = s.climate;
  if (!c) return "";
  if (b.terrain === "water") { const d = depthOf(s, b); return `${b.drowned ? "drowned · " : ""}sea, ${d > 1 ? `${d} deep` : "shallow"}`; }
  const h = Math.max(b.height, c.sea);
  return `${CLIMATE.bandName[bandAt(c, h)]} ${Math.round(tempAt(c, h))}°`;
}

// ------------------------------------------------------------------ warming (Tijmen 2026-12-18 "go ahead")
// Industry, Power Plants and lit Core Taps warm the whole world: every faction on a shared world adds to one warming
// (syncRing sums them) and every faction lives with the sea it brings. A warming world melts its ice shelf, raises a
// liquid sea a level past each CLIMATE.rise, and boils its seas off past CLIMATE.boil; it cools back slowly when the
// load stops. A district the water reaches drowns (does nothing) unless it can float there; Reclaim, or a falling sea,
// brings it back damaged.

/** Degrees a month this colony's own lit industry, plants and taps add to its world's warming. */
export function warmLoad(s: GameState, dark: ReadonlySet<number> = new Set()): number {
  const c = s.climate;
  if (!c) return 0;
  let load = 0;
  s.blocks.forEach((b, i) => {
    if (b.holder || b.drowned || dark.has(i) || !b.district) return;
    if (b.district === "industry") load += (CLIMATE.load.industry ?? 0) * levelOf(b);
    for (const id of buildingsOn(b)) load += BUILDING_BY_ID[id]?.core ? CLIMATE.load.core_tap ?? 0 : CLIMATE.load[id] ?? 0;
  });
  return Math.round(load * CLIMATE.hold[c.atmo] * 10000) / 10000;
}
/** The sea levels a world this warm has risen by (only a liquid sea rises; it falls back `fall` degrees under a mark). */
function risenFor(c: Climate): number {
  const w = c.warm ?? 0, was = c.risen ?? 0;
  return CLIMATE.rise.filter((t, k) => w >= t || (k < was && w >= t - CLIMATE.fall)).length;
}
/** Can this block's district stay working with water over it (a district that goes on water, with Ocean Platforms)? */
const floats = (s: GameState, b: Block) => !!b.district && DISTRICT_BY_ID[b.district].terrain.includes("water") && s.techs.includes("ocean_platforms");

/** Lay the sea as the climate stands now over a lived-on world: land under it floods (or freezes over), a sea that has
 *  fallen or boiled off gives its ground back. Blocks other factions hold are left to them (syncRing copies theirs). */
export function relay(s: GameState): GameState {
  const c = s.climate;
  if (!c) return s;
  const state = seaState(c), sea = state === "steam" ? 0 : c.sea;
  let flooded = 0, drowned = 0, back = 0;
  const blocks = s.blocks.map((b): Block => {
    if (b.holder) return b;
    const wet = b.terrain === "water" || b.terrain === "shelf";
    if (wet && (state === "steam" || b.height >= sea)) { // the water is gone from here
      if (state !== "steam" && !b.under) return b; // the old sea bed of a sea that never rose stays sea
      const { under, drowned: was, ...rest } = b;
      back++;
      const land: Block = { ...rest, terrain: under && under !== "water" ? under : state === "steam" ? "salt_flat" : "plains" };
      return was ? { ...land, damage: Math.max(land.damage ?? 0, CLIMATE.drownDamage), hitAt: s.tick } : land;
    }
    if (state === "steam") return b;
    const top = state === "ice" ? "shelf" : "water";
    if (!wet && b.height < sea) { // the sea came up over this land
      flooded++;
      const sink = !!b.district && !floats(s, b);
      if (sink) drowned++;
      return { ...b, terrain: top, under: b.terrain, ...(sink ? { drowned: true } : {}) };
    }
    if (wet && b.terrain !== top) { // a shelf melts or a sea freezes over
      if (top === "water" && b.district && !b.drowned && !floats(s, b)) { drowned++; return { ...b, terrain: top, drowned: true }; }
      return { ...b, terrain: top };
    }
    return b;
  });
  if (!flooded && !back && blocks.every((b, i) => b === s.blocks[i])) return s;
  const log: LogEntry[] = [];
  if (flooded) log.push({ tick: s.tick, text: `The sea rose to level ${sea}: ${flooded} block${flooded > 1 ? "s" : ""} flooded${drowned ? `, ${drowned} district${drowned > 1 ? "s" : ""} drowned (reclaim them)` : ""}`, kind: "bad" });
  else if (drowned) log.push({ tick: s.tick, text: `The ice shelf melted: ${drowned} district${drowned > 1 ? "s" : ""} on it went under`, kind: "bad" });
  if (back) log.push({ tick: s.tick, text: state === "steam" ? `The seas boiled off: ${back} block${back > 1 ? "s" : ""} of old sea bed lie dry` : `The sea fell back: ${back} block${back > 1 ? "s" : ""} dry again`, kind: "info" });
  return logged({ ...s, blocks }, ...log);
}

/** One month of a world's climate for a colony: its own load warms the world, the world sheds some warming, the sea
 *  rises or falls with it, and the water is laid again. Unchanged when nothing moved. */
export function climateMonth(s: GameState, dark: ReadonlySet<number> = new Set()): GameState {
  const c = s.climate;
  if (!c || s.phase !== "colony") return s;
  const add = warmLoad(s, dark);
  const warm = Math.max(0, Math.round(((c.warm ?? 0) * (1 - CLIMATE.cool) + add) * 10000) / 10000);
  if (!add && !c.warm && !s.warmAdd) return s;
  const next: Climate = { ...c, warm };
  const risen = seaState(next) === "sea" ? risenFor(next) : c.risen ?? 0;
  let climate: Climate = { ...next, sea: Math.min(3, c.sea + risen - (c.risen ?? 0)), risen };
  // a year or two's warning, once for each shift on its way
  const shift = nextShift(climate), months = shift && monthsTo(climate, worldLoad(s), shift.at);
  const warn = shift && months !== null && months <= CLIMATE.warnMonths && climate.warned !== shift.what;
  if (warn) climate = { ...climate, warned: shift.what };
  const out = relay({ ...s, climate, warmAdd: add || undefined });
  return warn ? logged(out, { tick: s.tick, text: `The world is warming: ${shift.what} in about ${months} months`, kind: "bad" }) : out;
}

/** One warming across every view of a shared world: where it was at the start of the month, cooled, plus what every
 *  view added (each view only counted its own). Undefined when no view has a climate. */
export function sharedWarm(states: GameState[]): number | undefined {
  const cs = states.map((s) => s.climate).filter((c): c is Climate => !!c);
  if (!cs.length) return undefined;
  const start = Math.min(...states.map((s) => (s.climate?.warm ?? 0) - (s.warmAdd ?? 0)));
  return Math.max(0, Math.round((start + states.reduce((t, s) => t + (s.warmAdd ?? 0), 0)) * 10000) / 10000);
}

/** The next thing warming does to this world and the degrees of warming it takes: a shelf melting, the sea rising, the
 *  seas boiling off. Null when nothing more can happen. */
export function nextShift(c: Climate): { what: string; at: number } | null {
  const w = c.warm ?? 0, h0 = tempAt(c, 0), state = seaState(c);
  const out: { what: string; at: number }[] = [];
  if (state === "ice") out.push({ what: "the ice shelf melts", at: w + (CLIMATE.freeze - h0) });
  if (state === "sea") {
    const next = CLIMATE.rise.find((t) => t > w);
    if (next !== undefined && c.sea < 3) out.push({ what: `the sea rises to level ${c.sea + 1}`, at: next });
    out.push({ what: "the seas boil off", at: w + (CLIMATE.boil - h0) });
  }
  out.sort((a, b) => a.at - b.at);
  return out[0] ?? null;
}
/** Months until the warming reaches `at` degrees with this monthly load (it settles at load / cool), or null if never. */
export function monthsTo(c: Climate, load: number, at: number): number | null {
  const w = c.warm ?? 0, eq = load / CLIMATE.cool;
  if (w >= at) return 0;
  if (eq <= at) return null;
  return Math.ceil(Math.log((eq - at) / (eq - w)) / Math.log(1 - CLIMATE.cool));
}
/** Everyone's load on this world this month: this view's own plus what the other factions' blocks on it put out. */
export function worldLoad(s: GameState): number {
  const c = s.climate;
  if (!c) return 0;
  const theirs = warmLoad({ ...s, blocks: s.blocks.map((b) => (b.holder ? { ...b, holder: undefined } : { ...b, district: null })) });
  return Math.round((warmLoad(s) + theirs) * 10000) / 10000;
}
/** The next shift warming brings this world and the months until it at everyone's load now (null: not coming). */
export function shiftSoon(s: GameState): { what: string; months: number } | null {
  const c = s.climate, shift = c && nextShift(c);
  if (!c || !shift) return null;
  const months = monthsTo(c, worldLoad(s), shift.at);
  return months === null ? null : { what: shift.what, months };
}
/** What of a climate the yields depend on (the air, the sea level, each height's band), so the economy's layout memo
 *  holds while a world only warms a little. */
export const climateKey = (c: Climate | undefined) => (c ? `${c.atmo}|${c.sea}|${[0, 1, 2, 3].map((h) => bandAt(c, h)).join(",")}` : "");
