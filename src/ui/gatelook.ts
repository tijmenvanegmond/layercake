// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it, drawn pixel by pixel in the style
// of the ring habitats (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24:
// "special building free ringworld?", "they can go over so from each orbit to the middle orbit"): from any spot on the
// outside orbit over the ring to the middle orbit, and into the light. Everything is in ring units: 1 is the ring's outer
// edge. The system map draws it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** The looks to pick from: a ringworld with bare land, a machine ring round a stream of jump fuel, a slim ring of solar wings. */
export type GateLook = "land" | "coil" | "solar";
const LOOK: GateLook = "land";
/** Frames of the idle animation (the light in the middle turns, lamps run round the ring). */
export const GATE_FRAMES = 8;
/** The orbit outside the ring where ships line up, the middle one inside it, and the light they leave through. */
export const OUTSIDE = 1.35, INSIDE = 0.55, CORE = 0.28;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const FUEL = rgb("#c78bff"), DEEP = rgb("#3b1f6e"), WHITE = rgb("#ffffff"), OFF = rgb("#2a2a3a");
// the ring habitats' own hull colours (pixel.ts)
const CRUST = rgb("#2a1c28"), DARK = rgb("#4a4e5c"), STEEL2 = rgb("#7c8090"), STEEL = rgb("#b8bcc8"), GREY = rgb("#a8acb8"), SOIL = rgb("#a8784e"), CELL = rgb("#4a78e0"), CELL2 = rgb("#2a4890");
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
/** One art pixel of the ring (null: open space): `row` from its outer edge in, `x` along segment `seg`. */
const RINGS: Record<GateLook, (row: number, x: number, seg: number, frame: number, own: RGB) => RGB | null> = {
  land(row, x, seg, frame, own) {
    if (row < 6) return hull(row, x, seg, frame, own);
    const [top, under, tall] = LANDS[seg % LANDS.length], sea = seg % LANDS.length === 1, at = seg * COLS + x;
    if (row === 6) return SOIL;
    if (row < 9) return row === 7 ? under : sea && (x + frame) % 8 < 2 ? tall : top;
    // hills, trees and peaks, never a building
    const rock = seg % LANDS.length === 4, h = sea ? 0 : rock ? Math.max(0, 5 - Math.abs(x - 5) * 0.9, 4 - Math.abs(x - 11)) : hash(at >> 1) < 0.45 ? 1 + Math.floor(hash((at >> 1) + 40) * 3) : 0;
    return row - 9 < h ? (rock ? (row - 9 > h - 2 ? tall : top) : tall) : null;
  },
  coil(row, x, seg, frame, own) {
    if (row < 6) return hull(row, x, seg, frame, own);
    if (row < 9) { const v = (seg * COLS + x - frame * 2 + 400) % 16; return row !== 7 ? (v < 6 ? FUEL : mul(FUEL, 0.6)) : v < 4 ? WHITE : FUEL; }
    if (row < 11) return x === 0 || x === COLS - 1 ? CRUST : row === 9 ? DARK : STEEL2;
    // an emitter on every segment, pointing at the light
    const d = Math.abs(x - 7.5);
    return d < 4 - (row - 11) * 0.9 ? (row > 13 ? ((frame + seg) % 4 === 0 ? WHITE : FUEL) : d < 1 ? own : row === 11 ? STEEL2 : STEEL) : null;
  },
  solar(row, x, seg, frame, own) {
    if (row < 6) return x < 2 || x > 13 ? null : x === 7 || x === 8 ? STEEL2 : row === 0 || row === 5 ? DARK : x % 3 === 1 ? CELL2 : CELL;
    if (row < 7) return x === 7 || x === 8 ? STEEL : null;
    if (row < 11) return row === 7 ? DARK : row === 10 ? STEEL : x % 4 === 1 || x % 4 === 2 ? (hash(seg * COLS + (x >> 2) + (frame >> 2) * 7) < 0.75 ? own : OFF) : STEEL2;
    return row === 11 ? DARK : null;
  },
};
/** The spokes and the frame round the light. */
const SPOKES: Record<GateLook, number> = { land: 6, coil: 0, solar: 4 };
function frameOf(look: GateLook, r: number, a: number, px: number): RGB | null {
  if (r > CORE && r < CORE + 0.05) return r < CORE + 0.02 ? DARK : STEEL2;
  const n = SPOKES[look], turn = n ? (((a / TAU) * n) % 1 + 1) % 1 : 0.5, off = (Math.min(turn, 1 - turn) / Math.max(1, n)) * TAU * r;
  return n && r > CORE && r < 0.85 && off < Math.max(0.011, px * 0.5) ? DARK : null;
}
/** The light in the middle: a slow violet whirl. */
function core(x: number, y: number, size: number, frame: number): RGB | null {
  const q = (v: number) => (Math.floor(v / ROW) + 0.5) * ROW, r = Math.hypot(q(x), q(y));
  if (Math.hypot(x, y) > size) return null;
  const v = Math.sin(3 * Math.atan2(q(y), q(x)) + (r / size) * 6 - (frame / GATE_FRAMES) * TAU) + (0.5 - r / size) * 0.9;
  return v > 1.05 ? WHITE : v > 0.35 ? FUEL : v > -0.4 ? mul(FUEL, 0.6) : DEEP;
}
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, look: GateLook): [RGB, number] | null {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  if (kind === "exit") {
    // four buoys round a fainter light
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, lamp = Math.abs(r - 0.45), size = Math.max(0.06, px);
    if (lamp < size && side < size) return [lamp < 0.03 ? own : STEEL, 255];
    const c = core(x, y, CORE * 0.75, frame);
    return c && [c, 170];
  }
  const turn = (((a + Math.PI) / TAU) * SEGS + SEGS) % SEGS, seg = Math.floor(turn), done = built >= 1 || seg < Math.floor(built * SEGS);
  const c = r <= 1 ? RINGS[look](Math.floor((1 - r) / ROW), Math.floor((turn - seg) * COLS), seg, frame, own) : null;
  // the segments still to come are only girders
  if (!done) return r <= 1 && r > 0.84 && (r > 0.985 || r < 0.855 || (Math.floor((turn - seg) * COLS) + Math.floor((1 - r) / ROW)) % 8 === 0) ? [DARK, 200] : null;
  if (c) return [c, 255];
  if (built < 1) return null;
  const m = frameOf(look, r, a, px) ?? core(x, y, CORE, frame);
  return m && [m, 255];
}

/** A gate's pixels: n×n RGBA, the ring's outer edge `R` pixels from the middle. Small ones mix the art pixels they cover. */
export function gatePixels(n: number, R: number, color: string, frame: number, kind: GateKind = "ring", built = 1, look: GateLook = LOOK): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4), own = rgb(color), px = 1 / R, fine = R < 1 / ROW ? 4 : 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < fine * fine; k++) {
      const p = point((i + ((k % fine) + 0.5) / fine - n / 2) / R, (j + (Math.floor(k / fine) + 0.5) / fine - n / 2) / R, px, own, frame, kind, built, look);
      if (p) { for (let q = 0; q < 3; q++) sum[q] += p[0][q] * p[1]; sum[3] += p[1]; }
    }
    if (sum[3] < fine * fine * 60) continue;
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
