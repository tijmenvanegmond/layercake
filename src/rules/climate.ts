// Climate (Tijmen 2026-12-17/18: "oceans levels, everything below a certain level gets flooded" and "planet temperature
// based on its solar position + atmosphere"). A world has a temperature, an atmosphere and a sea level (GameState.climate).
// - Blocks lower than the sea level are water. Shallow sea (one level deep) can be reclaimed to dry ground at the waterline.
// - Each height level up is CLIMATE.lapse degrees colder, so a block's band (scorched .. frozen) depends on its height:
//   hot worlds build on the peaks, cold worlds in the lowlands. Scorched ground takes no cities or fields, frozen no fields.
// - At the sea's surface (height 0) the water boils off (salt flats, sea level 0) or freezes into an ice shelf.
// - The air drives the wind (wind turbines) and shifts the temperature.
// Rings, belts and hand-built test states have no climate (undefined) and behave as before. Pure.
import { CLIMATE, STARS } from "./data.ts";
import { CLASS_BY_ID as CLS, rng } from "./ring.ts";
import type { Atmo, Band, Block, Climate, GameState, StarSystem, SystemPlanet } from "./types.ts";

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
export const tempAt = (c: Climate, height: number) => round1(c.temp - CLIMATE.lapse * (height - 1));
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
  if (id === "city" && CLIMATE.noCity.includes(band)) return `${name} ground (${t}°): too hot for a city. Build higher up`;
  if (id === "farm" && CLIMATE.noFarm.includes(band)) return `${name} ground (${t}°): nothing grows here${band === "frozen" ? ". Build lower down" : ". Build higher up"}`;
  return null;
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
  if (b.terrain === "water") { const d = depthOf(s, b); return `sea, ${d > 1 ? `${d} deep` : "shallow"}`; }
  const h = Math.max(b.height, c.sea);
  return `${CLIMATE.bandName[bandAt(c, h)]} ${Math.round(tempAt(c, h))}°`;
}
