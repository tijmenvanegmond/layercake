// Pixel-art bodies for the system map: planets, moons, gas giants, ring habitats and the star, drawn once into small
// canvases (cached as data URLs) and scaled up crisp. Each body is lit from the star: the light comes in one of LIGHTS
// directions, so the map swaps a body's picture as it goes round rather than turning it (turned pixels go blurry).
import { CLASS_BY_ID, TERRAIN_BY_ID } from "../rules/engine.ts";
import type { SystemPlanet } from "../rules/types.ts";

/** How many light directions a body is drawn for. */
export const LIGHTS = 16;
/** Map units per art pixel (at the map's resting zoom). */
export const ORB_PX = 2.4;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
/** A pseudo-random 0..1 per (seed, x, y): the same every time. */
function hash(seed: number, x: number, y: number) {
  let h = (seed * 374761393 + x * 668265263 + y * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth value noise, 0..1. */
function noise(seed: number, x: number, y: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const s = (t: number) => t * t * (3 - 2 * t), a = s(fx), b = s(fy);
  const top = hash(seed, x0, y0) * (1 - a) + hash(seed, x0 + 1, y0) * a, bot = hash(seed, x0, y0 + 1) * (1 - a) + hash(seed, x0 + 1, y0 + 1) * a;
  return top * (1 - b) + bot * b;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16 - 0.5);
const dither = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];

/** The body's picture size in art pixels (across). */
export const orbSize = (r: number) => Math.max(5, Math.round((r * 2) / ORB_PX));

/** The ground colours of a rocky body: its terrain mix, as thresholds on a 0..1 noise value. */
function groundOf(p: SystemPlanet): { at: number; color: RGB }[] {
  const cls = CLASS_BY_ID[p.planetClass], base = rgb(cls.color);
  const ws = Object.entries(cls.weights).filter(([t]) => TERRAIN_BY_ID[t]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = ws.reduce((t, [, v]) => t + v, 0);
  let acc = 0;
  return ws.map(([t, v]) => { acc += v / total; return { at: acc, color: mixc(rgb(TERRAIN_BY_ID[t].color), base, 0.45) }; });
}
const GAS_BANDS: RGB[] = ["#e8c08a", "#b77a45", "#d9a066", "#f0d4a8", "#a86a3c"].map(rgb);

/** One body's pixels: d×d RGBA, lit from angle `light` (radians, toward the star), with city lights on its night
 *  side when someone lives there. */
export function orbPixels(p: SystemPlanet, d: number, light: number, lived: boolean): Uint8ClampedArray {
  const out = new Uint8ClampedArray(d * d * 4), R = d / 2, lx = Math.cos(light), ly = Math.sin(light);
  const ground = p.kind === "gas" || p.kind === "ring" ? [] : groundOf(p);
  const ringIn = R * 0.6, tint = rgb(CLASS_BY_ID[p.planetClass]?.color ?? "#9fe0c8");
  const sc = 3.2 / Math.max(6, d);
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    const nx = (x + 0.5 - R) / R, ny = (y + 0.5 - R) / R, rr = nx * nx + ny * ny;
    if (rr > 1) continue;
    if (p.kind === "ring" && Math.sqrt(rr) * R < ringIn) continue;
    let c: RGB;
    if (p.kind === "gas") {
      const wob = (noise(p.seed, x * 0.35, y * 0.9) - 0.5) * 2.2;
      const band = Math.floor(((y + wob) / d) * 9 + (p.seed % 3));
      c = GAS_BANDS[((band % GAS_BANDS.length) + GAS_BANDS.length) % GAS_BANDS.length];
      if (hash(p.seed, x, y) < 0.06) c = mixc(c, [255, 240, 220], 0.25);
    } else if (p.kind === "ring") {
      // panels round the hull: a lit window every few, the rest plating
      const a = Math.atan2(ny, nx), seg = Math.floor(((a + Math.PI) / (2 * Math.PI)) * 12);
      c = mixc(tint, [200, 210, 220], 0.35);
      if (seg % 2) c = mul(c, 0.82);
      if (Math.abs(Math.sqrt(rr) * R - (ringIn + R) / 2) < 0.6 && hash(p.seed, x, y) < 0.35) c = [255, 230, 150];
    } else {
      const n = noise(p.seed, x * sc * 2, y * sc * 2) * 0.65 + noise(p.seed + 7, x * sc * 5, y * sc * 5) * 0.35;
      c = (ground.find((g) => n <= g.at) ?? ground[ground.length - 1]).color;
      if (p.kind === "moon" && hash(p.seed + 3, x, y) < 0.07) c = mul(c, 0.7); // pocked
    }
    // light: mostly side-on (the map is seen from above), a little from the front so the middle stays lit
    const nz = Math.sqrt(Math.max(0, 1 - rr)), lit = (nx * lx + ny * ly) * 0.85 + nz * 0.25 + dither(x, y) * 0.2;
    let k = lit > 0.55 ? 1.12 : lit > 0.1 ? 1 : lit > -0.15 ? 0.74 : lit > -0.4 ? 0.5 : 0.32;
    if (p.kind === "ring") k = Math.max(k, 0.5);
    let col = mul(c, k);
    if (rr > 0.72 && lit > 0.35) col = mixc(col, [255, 255, 255], 0.18); // a bright limb toward the star
    if (lived && lit < -0.2 && hash(p.seed + 11, x, y) < 0.16) col = [255, 211, 107]; // city lights on the night side
    const i = (y * d + x) * 4;
    out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = 255;
  }
  return out;
}

/** The star: a disc going pale toward its middle, ringed by a dithered corona. */
export function starPixels(color: string, d: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(d * d * 4), R = d / 2, c = rgb(color), core = R * 0.62;
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    const r = Math.hypot(x + 0.5 - R, y + 0.5 - R), i = (y * d + x) * 4;
    if (r > R) continue;
    let col: RGB, a = 255;
    if (r < core) col = mixc([255, 255, 255], c, Math.min(1, (r / core) ** 2 + dither(x, y) * 0.4));
    else { // corona: thinning out, dithered
      const t = (r - core) / (R - core);
      if (t + dither(x, y) * 0.9 > 0.75) continue;
      col = mixc(c, [255, 255, 255], 0.1); a = Math.round(255 * (1 - t * 0.55));
    }
    out[i] = col[0]; out[i + 1] = col[1]; out[i + 2] = col[2]; out[i + 3] = a;
  }
  return out;
}

const cache = new Map<string, string>();
function toUrl(px: Uint8ClampedArray, d: number) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = d;
  const img = new ImageData(d, d);
  img.data.set(px);
  cv.getContext("2d")!.putImageData(img, 0, 0);
  return cv.toDataURL();
}
/** Which of the LIGHTS directions is nearest to `light`. */
export const lightStep = (light: number) => ((Math.round((light / (2 * Math.PI)) * LIGHTS) % LIGHTS) + LIGHTS) % LIGHTS;
/** A body's picture as a data URL, lit from direction step `step` (lightStep). */
export function orbUrl(p: SystemPlanet, r: number, step: number, lived: boolean): string {
  const d = orbSize(r), key = `${p.seed}:${p.kind}:${p.planetClass}:${d}:${step}:${lived ? 1 : 0}`;
  let url = cache.get(key);
  if (!url) { url = toUrl(orbPixels(p, d, (step / LIGHTS) * 2 * Math.PI, lived), d); cache.set(key, url); }
  return url;
}
export function starUrl(color: string, r: number): string {
  const d = orbSize(r), key = `star:${color}:${d}`;
  let url = cache.get(key);
  if (!url) { url = toUrl(starPixels(color, d), d); cache.set(key, url); }
  return url;
}
