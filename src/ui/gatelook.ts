// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it, drawn pixel by pixel in the style
// of the ring habitats (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24:
// "special building free ringworld?", "they can go over so from each orbit to the middle orbit"): from any spot on the
// outside orbit over the ring to the middle orbit, and into the wormhole. Everything is in ring units: 1 is the ring's outer
// edge. The system map draws it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** The wormhole in the middle, to pick from (Tijmen 2026-12-24: "maybe a wormhole instead?", and earlier "no swirl"): a
 *  tunnel you look down, a ball that bends the light of another sky, or a funnel in space. */
export type GateHeart = "tunnel" | "lens" | "funnel";
const HEART: GateHeart = "lens";
/** Frames of the idle animation (the wormhole moves, lamps run round the ring). */
export const GATE_FRAMES = 16;
/** The orbit outside the ring where ships line up and the middle one inside it. */
export const OUTSIDE = 1.35, INSIDE = 0.55;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const WHITE = rgb("#ffffff"), OFF = rgb("#2a2a3a");
// the ring habitats' own hull colours (pixel.ts)
const CRUST = rgb("#2a1c28"), DARK = rgb("#4a4e5c"), STEEL2 = rgb("#7c8090"), STEEL = rgb("#b8bcc8"), GREY = rgb("#a8acb8"), SOIL = rgb("#a8784e");
const TUBE = ["#0a1030", "#142458", "#1e4a9a", "#2f86d8", "#6cc8f8", "#c8f0ff"].map(rgb), PINK = rgb("#e07ac8"), CLOUD = ["#1a1238", "#3a1e58", "#7a2e6a", "#c85868", "#f0a070"].map(rgb);
/** Land by segment: its ground, the shade under it, and what stands on it (trees, rocks, foam). */
const LANDS = [["#6aa844", "#4a7a30", "#2a6a38"], ["#3a80c8", "#2a5c98", "#a8d8ff"], ["#6aa844", "#4a7a30", "#3a8a48"], ["#b8a060", "#8e7a48", "#d8c060"], ["#9a90a0", "#6e6678", "#e0e4ec"], ["#5aa858", "#3a7a38", "#246030"]].map((l) => l.map(rgb));
const TAU = 2 * Math.PI;
/** The ring as a bent strip, like a habitat's: segments round it, art pixels per segment, and the height of a row. */
const SEGS = 12, COLS = 16, ROW = 0.02;
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/** One art pixel of a habitat's hull, 6 rows from the outer skin in: plates with seams and rivets, running lights. */
function hull(row: number, x: number, seg: number, frame: number, own: RGB): RGB {
  const edge = x === 0 || x === COLS - 1;
  if (row < 2) return row === 1 && (x === 7 || x === 8) ? ((frame + seg) % 4 < 2 ? own : OFF) : edge ? CRUST : DARK;
  if (edge) return x === 0 ? DARK : STEEL2;
  return row === 4 ? DARK : (x === 2 || x === COLS - 3) && row !== 2 ? GREY : row < 4 ? STEEL2 : STEEL;
}
/** One art pixel of the ring (null: open space): `row` from its outer edge in, `x` along segment `seg`. Bare land on a
 *  habitat's hull: hills, trees and peaks, never a building. */
function ring(row: number, x: number, seg: number, frame: number, own: RGB): RGB | null {
  if (row < 6) return hull(row, x, seg, frame, own);
  const [top, under, tall] = LANDS[seg % LANDS.length], sea = seg % LANDS.length === 1, rock = seg % LANDS.length === 4, half = (seg * COLS + x) >> 1;
  if (row === 6) return SOIL;
  if (row < 9) return row === 7 ? under : sea && (x + frame) % 8 < 2 ? tall : top;
  const h = sea ? 0 : rock ? Math.max(0, 5 - Math.abs(x - 5) * 0.9, 4 - Math.abs(x - 11)) : hash(half) < 0.45 ? 1 + Math.floor(hash(half + 40) * 3) : 0;
  return row - 9 < h ? (rock ? (row - 9 > h - 2 ? tall : top) : tall) : null;
}
type Dot = [RGB, number] | null;
const solid = (c: RGB): Dot => [c, 255];
const mod = (v: number, n: number) => ((v % n) + n) % n;
/** The sky on the other side: banded clouds and stars, 64 rows round (so it can drift in a loop). */
function farSky(u: number, v: number): RGB {
  const w = (mod(u, 64) / 64) * TAU, c = Math.sin(w + v * 0.09) + 0.6 * Math.sin(2 * w - v * 0.16 + 1) + 0.35 * Math.sin(5 * w + v * 0.3);
  if (Math.hypot(mod(u, 64) - 40, v + 5) < 6) return mod(u, 64) - 40 + v + 5 < 1 ? TUBE[4] : TUBE[2];
  return hash(Math.floor(mod(u, 64)) * 17 + Math.floor(v) * 131) < 0.045 ? WHITE : CLOUD[Math.max(0, Math.min(4, Math.floor(c * 1.5 + 1.6)))];
}
/** The funnel's height on screen `r` rows out, seen from a little above: flat at its mouth, steep at its throat. */
const sink = (r: number) => 27 * (1 - (r - 3) / 22) ** 2.4;
/** One art pixel of the wormhole; x, y in rows from the centre (whole and a half), `f` the frame. */
const HEARTS: Record<GateHeart, (x: number, y: number, f: number) => Dot> = {
  tunnel(x, y, f) {
    // rings one inside the other, each a little off to the side, so the tube bends away into the distance
    const inside = (z: number) => Math.hypot(x - 8 * z * z, y + 6 * z * z) - (24 * (1 - z) + 2.5 * z);
    if (inside(0) > 0) return null;
    let z = 0;
    while (z < 1 && inside(z + 0.02) <= 0) z += 0.02;
    if (z >= 0.96) return solid(WHITE);
    if (inside(0) > -1.3) return solid(TUBE[5]);
    if (z > 0.86) return solid(TUBE[z > 0.92 ? 5 : 3]);
    const a = Math.atan2(y + 6 * z * z, x - 8 * z * z), deep = -Math.log(1.06 - z), move = (f / GATE_FRAMES) * 2, wall = Math.floor((a / TAU + 0.5) * 48);
    // light rushes in along the walls, between ribs that get darker the deeper they are
    if (hash(wall + 9) < 0.22 && mod(deep * 2 - move + hash(wall) * 2, 2) < 0.8) return solid(hash(wall + 30) < 0.3 ? PINK : TUBE[z > 0.6 ? 4 : 5]);
    const at = deep * 4 - move, dark = Math.floor(z * 3.2), lit = Math.cos(a - 0.9) > 0.1 ? 1 : 0;
    return solid(mod(at, 1) < 0.22 ? TUBE[Math.max(1, 4 - dark)] : TUBE[Math.max(0, 2 + lit - dark)]);
  },
  lens(x, y, f) {
    const r = Math.hypot(x, y), k = r / 20, a = Math.atan2(y, x);
    if (k < 1) {
      if (k > 0.95) return solid(WHITE);
      if (k > 0.9) return solid(TUBE[4]);
      // straight through in the middle, squeezed more and more toward the edge
      const far = (Math.tan(k * 1.32) / 1.32) * 15, lit = farSky(Math.cos(a) * far + (f / GATE_FRAMES) * 64, Math.sin(a) * far);
      return solid(k < 0.78 ? lit : (lit.map((v, i) => v * 0.6 + TUBE[2][i] * 0.4) as RGB));
    }
    // starlight from behind, bent into arcs round it
    const band = Math.floor((r - 20) / 1.5), arc = Math.floor((a / TAU + 0.5) * 26 + band * 0.4);
    return r < 21.5 ? [TUBE[3], 150] : r < 28 && band % 2 === 0 && hash(arc * 3 + band * 71) < 0.3 ? [(f + arc) % 8 < 6 ? TUBE[5] : TUBE[3], 230 - band * 30] : null;
  },
  funnel(x, y, f) {
    // from the mouth down: the first ring this pixel is still outside of below is the wall seen here
    const Y = y + 7;
    let hit: { r: number; a: number; near: boolean } | null = null;
    for (let r = 25; r > 3; r -= 0.25) {
      const v = (Y - sink(r)) / 0.42, d = Math.hypot(x, v);
      if (Math.abs(d - r) < 0.6 + sink(r) * 0.05 && Math.abs(x) <= r) { const near = v > 0; if (!hit || (hit.near && !near)) hit = { r, a: Math.atan2(v, x), near }; if (!near) break; }
    }
    const throat = Math.hypot(x / 3.4, (Y - 26) / 1.8), halo = Math.hypot(x, (Y - 27) * 1.3);
    if (throat < 1) return solid(WHITE);
    if (!hit) return halo < 5 ? solid(TUBE[5]) : halo < 7.5 ? [TUBE[4], 170] : halo < 10 ? [TUBE[3], 90] : null;
    const depth = 1 - (hit.r - 3) / 22, ring = mod(Math.log(hit.r) * 5 + (f / GATE_FRAMES) * 2, 1) < 0.24, line = Math.abs(mod((hit.a / TAU) * 18, 1) - 0.5) > 0.5 - Math.min(0.2, 0.55 / hit.r * 1.5);
    if (hit.r > 24) return solid(TUBE[5]);
    const k = Math.floor(1 + depth * 3.4);
    return solid(ring || line ? TUBE[Math.min(5, k + (ring ? 2 : 1))] : TUBE[Math.max(0, k - (hit.near ? 1 : 0))]);
  },
};
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, heart: GateHeart): [RGB, number] | null {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  if (kind === "exit") {
    // four buoys round a smaller, fainter wormhole
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, lamp = Math.abs(r - 0.45), size = Math.max(0.06, px);
    if (lamp < size && side < size) return [lamp < 0.03 ? own : STEEL, 255];
    const c = HEARTS[heart](Math.floor(x / 0.6 / ROW) + 0.5, Math.floor(y / 0.6 / ROW) + 0.5, frame);
    return c && [c[0], c[1] * 0.7];
  }
  const turn = (((a + Math.PI) / TAU) * SEGS + SEGS) % SEGS, seg = Math.floor(turn), done = built >= 1 || seg < Math.floor(built * SEGS);
  const c = r <= 1 ? ring(Math.floor((1 - r) / ROW), Math.floor((turn - seg) * COLS), seg, frame, own) : null;
  // the segments still to come are only girders
  if (!done) return r <= 1 && r > 0.84 && (r > 0.985 || r < 0.855 || (Math.floor((turn - seg) * COLS) + Math.floor((1 - r) / ROW)) % 8 === 0) ? [DARK, 200] : null;
  if (c) return [c, 255];
  if (built < 1) return null;
  return HEARTS[heart](Math.floor(x / ROW) + 0.5, Math.floor(y / ROW) + 0.5, frame);
}

/** A gate's pixels: n×n RGBA, the ring's outer edge `R` pixels from the middle. Small ones mix the art pixels they cover. */
export function gatePixels(n: number, R: number, color: string, frame: number, kind: GateKind = "ring", built = 1, heart: GateHeart = HEART): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4), own = rgb(color), px = 1 / R, fine = R < 1 / ROW ? 4 : 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < fine * fine; k++) {
      const p = point((i + ((k % fine) + 0.5) / fine - n / 2) / R, (j + (Math.floor(k / fine) + 0.5) / fine - n / 2) / R, px, own, frame, kind, built, heart);
      if (p) { for (let q = 0; q < 3; q++) sum[q] += p[0][q] * p[1]; sum[3] += p[1]; }
    }
    if (sum[3] < fine * fine * 30) continue;
    const o = (j * n + i) * 4;
    for (let q = 0; q < 3; q++) out[o + q] = sum[q] / sum[3];
    out[o + 3] = fine === 1 ? sum[3] : Math.min(255, (sum[3] / (fine * fine)) * 1.6);
  }
  return out;
}

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const at = (angle: number, r: number, t: number): [number, number] => [Math.cos(angle + Math.PI + t) * r, Math.sin(angle + Math.PI + t) * r];
/** Where on the ring a trip crosses: an angle from the star's side, its own for every trip, so ships come over all round. */
export const spotOf = (depart: number, arrive: number, total: number) => (hash(depart * 3.7 + arrive * 1.3 + total) - 0.5) * 5;
/** Where a ship is on its way through (ring units from the middle), `f` 0..1, on a gate whose way out of the system is at
 *  `angle`. In: from `spot` on the outside orbit over the ring to the middle orbit, along it, and into the light; out: back. */
export function through(angle: number, way: "in" | "out", f: number, spot: number): [number, number] {
  const u = way === "in" ? f : 1 - f, r = u < 0.5 ? OUTSIDE + (INSIDE - OUTSIDE) * smooth(u / 0.5) : INSIDE * (1 - smooth((u - 0.7) / 0.3));
  return at(angle, r, spot + (spot < 0 ? -1.7 : 1.7) * smooth((u - 0.3) / 0.6));
}
/** The last stretch to a gate as its own view shows it, `f` 0..1: in from the star's side, then along the outside orbit to
 *  `spot` ("in"), or the same way back ("out", f runs from the spot out). */
export function outside(angle: number, way: "in" | "out", f: number, spot: number): [number, number] {
  const u = way === "in" ? f : 1 - f;
  return at(angle, OUTSIDE + 0.9 * (1 - smooth(u / 0.5)), spot * smooth((u - 0.2) / 0.8));
}

const urls = new Map<string, string>();
/** A gate as an image, remembered. */
export function gateUrl(n: number, R: number, color: string, frame: number, kind: GateKind = "ring", built = 1): string {
  const key = [n, R, color, frame, kind, built.toFixed(2)].join();
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(gatePixels(n, R, color, frame, kind, built)), n, n), 0, 0);
  if (urls.size > 300) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
