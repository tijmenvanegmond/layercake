// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it, drawn pixel by pixel in the style
// of the ring habitats (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24:
// "special building free ringworld?", "they can go over so from each orbit to the middle orbit"): from any spot on the
// outside orbit over the ring to the middle orbit, and into the core. Everything is in ring units: 1 is the ring's outer
// edge. The system map draws it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** The core in the middle, to pick from (Tijmen 2026-12-24: "just a fancy glowy thing in the middle, maintained with
 *  machinery"): plasma between four arms, a small sun in turning hoops, or a green heart kept going by six pistons. */
export type GateHeart = "plasma" | "sun" | "pistons";
const HEART: GateHeart = "plasma";
/** Frames of the idle animation (the core and its machinery move, lamps run round the ring). */
export const GATE_FRAMES = 16;
/** The orbit outside the ring where ships line up and the middle one inside it. */
export const OUTSIDE = 1.35, INSIDE = 0.55;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const WHITE = rgb("#ffffff"), OFF = rgb("#2a2a3a");
// the ring habitats' own hull colours (pixel.ts)
const CRUST = rgb("#2a1c28"), DARK = rgb("#4a4e5c"), STEEL2 = rgb("#7c8090"), STEEL = rgb("#b8bcc8"), GREY = rgb("#a8acb8"), SOIL = rgb("#a8784e");
const BLACK = rgb("#1a1c28"), BLUE = ["#123a8a", "#2468d8", "#4aa8ff", "#a8e4ff"].map(rgb), GOLD = ["#8a3414", "#e0701c", "#ffb03a", "#ffe690"].map(rgb), GREEN = ["#0c5a4a", "#18a078", "#48e0a0", "#c0ffdc"].map(rgb);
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
const tri = (v: number) => Math.abs((((v % 1) + 1) % 1) * 2 - 1);
/** The glow itself, `size` rows across the half: a white heart, a seething skin with flares, and a halo that fades in steps. */
function glow(x: number, y: number, f: number, hue: RGB[], size: number): Dot {
  const t = (f / GATE_FRAMES) * TAU, r = Math.hypot(x, y), a = Math.atan2(y, x);
  const skin = size + Math.sin(a * 5 + t) * 0.7 + Math.sin(a * 3 - 2 * t) * 0.4, k = r / skin;
  if (k < 0.45) return solid(WHITE);
  if (k < 1) { const v = k + 0.13 * Math.sin(a * 4 + r * 0.9 - t) + 0.1 * Math.sin(a * 7 - r + 2 * t); return solid(v < 0.62 ? WHITE : v < 0.82 ? hue[3] : v < 1 ? hue[2] : hue[1]); }
  const beat = 1 + 0.06 * Math.sin(t), h = (r - skin) / (size * 1.5 * beat);
  return h < 1 ? [h < 0.25 ? hue[2] : hue[1], [165, 110, 70, 38][Math.floor(h * 4)]] : null;
}
/** Lightning from a machine at `p0` in to the glow at `p1`: `p` along the arm, `q` across it. */
const spark = (p: number, q: number, p1: number, p0: number, f: number, n: number) => p > p1 && p < p0 && Math.abs(q - (hash(Math.floor(p / 2) + (f >> 1) * 13 + n * 7) - 0.5) * 6) < 1 && (f + n * 5) % 8 < 5;
/** The nearest of `n` arms, as a place on it: `p` along it from the centre, `q` across it, and which. */
function arm(x: number, y: number, n: number): [number, number, number] {
  const k = Math.round((Math.atan2(y, x) / TAU) * n), a = (k / n) * TAU, cell = (v: number) => Math.floor(v + 1e-6) + 0.5;
  return [cell(x * Math.cos(a) + y * Math.sin(a)), cell(y * Math.cos(a) - x * Math.sin(a)), (k + n) % n];
}
/** Plate shading: lit from the top left whichever way an arm points. */
const plate = (x: number, y: number, q: number) => (q === 0.5 || q === -0.5 ? STEEL : x + y < 0 ? STEEL : STEEL2);
/** One art pixel of the core and what keeps it up; x, y in rows from the centre (whole and a half), `f` the frame. */
const HEARTS: Record<GateHeart, (x: number, y: number, f: number, own: RGB) => Dot> = {
  plasma(x, y, f, own) {
    const [p, q, n] = arm(x, y, 4), b = Math.abs(q), r = Math.hypot(x, y), side = plate(x, y, q);
    // a foot on the ring, a girder with a cable of light in it, and a claw round the core
    if (p > 34 && p < 40) return b < 8 - (p < 36 ? 2 : 0) ? solid(b > 5 || p < 35 ? DARK : b < 1 ? own : side) : null;
    if (p > 25 && p <= 34) return b < 1 ? solid((p + f) % 4 < 2 ? BLUE[3] : BLUE[1]) : b < 3 ? solid((Math.floor(p) + Math.floor(b)) % 4 < 1 ? STEEL2 : BLACK) : b < 4 ? solid(side) : b < 5 ? solid(DARK) : null;
    if (p > 18 && p <= 25 && b < 7) return solid(b > 6 || p > 24 ? DARK : b > 4 ? (Math.floor(p) % 2 ? own : STEEL2) : b < 2 ? (p < 20 ? WHITE : BLUE[2]) : side);
    if (p > 12 && p <= 18 && b > 3 + (p - 12) * 0.25 && b < 6 + (p - 12) * 0.2) return solid(p < 14 ? (f % 4 < 2 ? WHITE : BLUE[3]) : b > 5 + (p - 12) * 0.2 ? DARK : side);
    if (spark(p, q, 8, 19, f, n)) return solid(p > 13 ? BLUE[3] : WHITE);
    // the collar that ties the claws together
    if (Math.abs(r - 22) < 2) return solid(Math.abs(r - 22) > 1 ? DARK : (Math.floor(Math.atan2(y, x) * 11 + 40) + (f >> 1)) % 6 === 0 ? BLUE[3] : x + y < 0 ? STEEL : STEEL2);
    return glow(x, y, f, BLUE, 9.5);
  },
  sun(x, y, f, own) {
    const [p, q] = arm(x, y, 4), b = Math.abs(q), r = Math.hypot(x, y), t = (f / GATE_FRAMES) * Math.PI;
    if (p > 24 && b < 5) {
      if (p > 36) return p < 40 ? solid(b > 4 ? DARK : plate(x, y, q)) : null;
      if (b < 3) return solid(b > 2 ? DARK : b < 1 && Math.floor(p) % 4 === 0 ? own : plate(x, y, q));
    }
    if (r > 20 && r < 25) {
      // the bearing the hoops turn in, a motor at each arm
      if (b < 5 && p > 19) return solid(b > 4 || r > 24 ? DARK : b < 2 ? own : plate(x, y, q));
      return solid(r < 21 || r > 24 ? DARK : (Math.floor(Math.atan2(y, x) * 14 + 60)) % 4 === 0 ? BLACK : x + y < 0 ? STEEL : STEEL2);
    }
    // two hoops turning, their near half in front of the sun
    for (const [phase, up, size] of [[t, true, 18], [t + Math.PI / 2, false, 15]] as const) {
      const w = Math.cos(phase) * size, [u, v] = up ? [x, y] : [y, x], z = Math.sqrt(Math.max(0, size * size - v * v)) / size, at = z * w;
      const near = u * w * Math.sin(phase) > 0, d = Math.min(Math.abs(u - at), Math.abs(u + at));
      if (Math.abs(v) < size && d < (Math.abs(w) < 3 ? 1.6 : 1.3) && (near || r > 9)) return solid(near ? (Math.abs(v) < 2 ? own : STEEL) : DARK);
      if (Math.abs(Math.abs(v) - size) < 1.5 && Math.abs(u) < 2) return solid(GREY);
    }
    return glow(x, y, f, GOLD, 9.5);
  },
  pistons(x, y, f, own) {
    const [p, q, n] = arm(x, y, 6), b = Math.abs(q), side = plate(x, y, q), push = tri(f / GATE_FRAMES + (n % 2) / 2) * 5;
    // a cylinder on the ring, its rod going in and out, and a dish that feeds the heart
    if (p > 28 && p < 40) return b < 5 ? solid(b > 4 || p < 29 ? DARK : p > 37 ? STEEL2 : p > 32 && p < 35 ? own : b < 1 && p < 32 ? GREEN[2] : side) : p > 36 && b < 7 ? solid(DARK) : null;
    const head = 15 + push;
    if (p > head + 3 && p <= 28 && b < 2) return solid(b < 1 ? GREY : STEEL2);
    if (p > head && p <= head + 3 && b < 5 - (p - head > 2 ? 2 : 0)) return solid(p - head <= 1 ? (b < 3 ? WHITE : GREEN[3]) : b > 3 ? DARK : side);
    if (push < 3 && b < 1.2 && p > 9 && p < head) return solid(b < 1 ? GREEN[3] : GREEN[2]);
    return glow(x, y, f, GREEN, 10.5);
  },
};
const HUES: Record<GateHeart, RGB[]> = { plasma: BLUE, sun: GOLD, pistons: GREEN };
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, heart: GateHeart): [RGB, number] | null {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  if (kind === "exit") {
    // four buoys round a smaller, fainter glow
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, lamp = Math.abs(r - 0.45), size = Math.max(0.06, px);
    if (lamp < size && side < size) return [lamp < 0.03 ? own : STEEL, 255];
    const c = glow(Math.floor(x / ROW) + 0.5, Math.floor(y / ROW) + 0.5, frame, HUES[heart], 6);
    return c && [c[0], c[1] * 0.75];
  }
  const turn = (((a + Math.PI) / TAU) * SEGS + SEGS) % SEGS, seg = Math.floor(turn), done = built >= 1 || seg < Math.floor(built * SEGS);
  const c = r <= 1 ? ring(Math.floor((1 - r) / ROW), Math.floor((turn - seg) * COLS), seg, frame, own) : null;
  // the segments still to come are only girders
  if (!done) return r <= 1 && r > 0.84 && (r > 0.985 || r < 0.855 || (Math.floor((turn - seg) * COLS) + Math.floor((1 - r) / ROW)) % 8 === 0) ? [DARK, 200] : null;
  if (c) return [c, 255];
  if (built < 1) return null;
  return HEARTS[heart](Math.floor(x / ROW) + 0.5, Math.floor(y / ROW) + 0.5, frame, own);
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
