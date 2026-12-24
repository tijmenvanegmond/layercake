// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it, drawn pixel by pixel in the style
// of the ring habitats (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24:
// "special building free ringworld?", "they can go over so from each orbit to the middle orbit"): from any spot on the
// outside orbit over the ring to the middle orbit, into the accelerator ("I imagine there is an accelerator in the middle")
// and shot out of it toward the next system. Everything is in ring units: 1 is the ring's outer
// edge. The system map draws it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** The accelerator in the middle, to pick from: a coil gun on struts, a row of loose hoops, or a loop with a way out. */
export type GateHeart = "gun" | "hoops" | "loop";
const HEART: GateHeart = "gun";
/** Frames of the idle animation (the accelerator charges, lamps run round the ring). */
export const GATE_FRAMES = 8;
/** The orbit outside the ring where ships line up and the middle one inside it. */
export const OUTSIDE = 1.35, INSIDE = 0.55;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const WHITE = rgb("#ffffff"), OFF = rgb("#2a2a3a");
// the ring habitats' own hull colours (pixel.ts)
const CRUST = rgb("#2a1c28"), DARK = rgb("#4a4e5c"), STEEL2 = rgb("#7c8090"), STEEL = rgb("#b8bcc8"), GREY = rgb("#a8acb8"), SOIL = rgb("#a8784e");
const BLACK = rgb("#0a0c16"), DEEP = rgb("#16305c"), BLUE = rgb("#2f8ae0"), HOT = rgb("#8ad8ff");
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
/** One art pixel of the accelerator, in rows from the centre (whole and a half): `x` along the shot, toward the next system,
 *  `y` across it. The charge runs along it with the frames `f`. */
const HEARTS: Record<GateHeart, (x: number, y: number, f: number, own: RGB) => RGB | null> = {
  gun(x, y, f, own) {
    const b = Math.abs(y), lit = y < 0;
    if (b > 8 && b < 39 && Math.abs(Math.abs(x) - 9) < 1) return DARK; // the struts to the ring
    if (x < -20 && x > -27) return b < 2 ? BLACK : b < 9 ? (x < -26 || b > 8 ? DARK : x > -22 ? own : lit ? STEEL : STEEL2) : null; // where ships go in
    if (x > 19 && x < 27) return b > 3 && b < 9 - (x - 19) * 0.4 ? (x > 25 ? ((f % 8) === 7 ? WHITE : HOT) : b > 7 - (x - 19) * 0.4 ? DARK : lit ? STEEL : STEEL2) : b < 2 && f % 8 === 7 ? BLUE : null; // the prongs at the end
    if (x < -20 || x > 20) return null;
    const k = Math.floor((x + 20) / 5), u = (x + 20) % 5, on = k === f % 8, was = k === (f + 7) % 8; // eight coils, charged in turn
    if (b < 2) return on ? HOT : was ? BLUE : BLACK;
    if (u > 1 && u < 4) return b > 8 ? null : b > 7 ? DARK : b > 5 ? (on ? WHITE : was ? HOT : BLUE) : lit ? STEEL : STEEL2;
    return b < 4 ? (b < 3 ? STEEL2 : DARK) : null;
  },
  hoops(x, y, f, own) {
    // five hoops seen nearly from the side, wider toward the end
    for (let k = 0; k < 5; k++) {
      const X = x + 22 - k * 11, h = 7 + k * 1.6, w = 2.6 + k * 0.3, r = Math.hypot(X / w, y / h), on = f % 8 === k + 1, was = f % 8 === k + 2;
      if (Math.abs(y) > h - 2 && Math.abs(y) < h + 2 && Math.abs(X) < 2) return Math.abs(y) > h + 1 ? DARK : Math.abs(X) < 1 ? own : y < 0 ? STEEL : STEEL2; // a motor top and bottom
      if (r < 1 && r > 1 - 1.5 / w) return on ? WHITE : was ? HOT : X < 0 ? STEEL2 : STEEL;
      if (r <= 1 - 1.5 / w && Math.abs(X) < 1.5) return on ? HOT : was ? BLUE : DEEP;
    }
    return Math.abs(y) < 1 && Math.abs(x) < 26 && (Math.floor(x + 64) - f) % 4 === 0 ? BLUE : null;
  },
  loop(x, y, f, own) {
    const r = Math.floor(Math.hypot(x, y)) + 0.5, d = Math.abs(r - 15), step = Math.floor((Math.atan2(y, x) / TAU) * 80 + 100) % 80; // 80 art pixels round
    const beat = (v: number) => { const b = ((v % 8) + 8) % 8; return b < 2 ? WHITE : b < 4 ? HOT : BLUE; };
    // the way out: a straight from the top of the loop
    const X = Math.floor(x) + 0.5, off = Math.abs(Math.floor(y + 15) + 0.5);
    if (X > 0 && X < 28 && off < 4 && (r > 17 || off < 2)) return off < 2 ? beat(X / 2 - f) : X > 26 ? HOT : off < 3 ? (y < -15 ? STEEL : STEEL2) : DARK;
    // magnets on the loop, every other one in the owner's colour
    const m = step % 8, own2 = (step >> 3) % 2 === 0;
    if (m < 4 && d < 5.5) return d > 4.5 ? DARK : d > 2.5 ? (m === 0 || m === 3 ? STEEL2 : own2 ? own : BLUE) : d > 1 ? STEEL : beat(step - f);
    return d < 1 ? beat(step - f) : d < 2.5 ? STEEL2 : d < 3.5 ? DARK : null;
  },
};
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, heart: GateHeart, angle: number): [RGB, number] | null {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  if (kind === "exit") {
    // no accelerator, only four buoys where ships come out
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, off = Math.abs(r - 0.5), size = Math.max(0.07, px);
    return off < size && side < size ? [off < size / 2 ? (frame % 4 < 2 ? own : OFF) : STEEL, 255] : null;
  }
  const turn = (((a + Math.PI) / TAU) * SEGS + SEGS) % SEGS, seg = Math.floor(turn), done = built >= 1 || seg < Math.floor(built * SEGS);
  const c = r <= 1 ? ring(Math.floor((1 - r) / ROW), Math.floor((turn - seg) * COLS), seg, frame, own) : null;
  // the segments still to come are only girders
  if (!done) return r <= 1 && r > 0.84 && (r > 0.985 || r < 0.855 || (Math.floor((turn - seg) * COLS) + Math.floor((1 - r) / ROW)) % 8 === 0) ? [DARK, 200] : null;
  if (c) return [c, 255];
  if (built < 1) return null;
  const cos = Math.cos(angle), sin = Math.sin(angle), cell = (v: number) => (heart === "loop" ? v / ROW : Math.floor(v / ROW) + 0.5);
  const m = HEARTS[heart](cell(x * cos + y * sin), cell(y * cos - x * sin), frame, own);
  return m && [m, 255];
}

/** A gate's pixels: n×n RGBA, the ring's outer edge `R` pixels from the middle, the next system at `angle`. Small ones mix the art pixels they cover. */
export function gatePixels(n: number, R: number, angle: number, color: string, frame: number, kind: GateKind = "ring", built = 1, heart: GateHeart = HEART): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4), own = rgb(color), px = 1 / R, fine = R < 1 / ROW ? 4 : 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < fine * fine; k++) {
      const p = point((i + ((k % fine) + 0.5) / fine - n / 2) / R, (j + (Math.floor(k / fine) + 0.5) / fine - n / 2) / R, px, own, frame, kind, built, heart, angle);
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
 *  `angle`. In: from `spot` on the outside orbit over the ring to the middle orbit, along it to the accelerator, and faster
 *  and faster through that toward the next system; out: the same way back, slowing down. */
export function through(angle: number, way: "in" | "out", f: number, spot: number, heart: GateHeart = HEART): [number, number] {
  const u = way === "in" ? f : 1 - f, r = OUTSIDE + (INSIDE - OUTSIDE) * smooth(u / 0.35), v = Math.max(0, (u - 0.65) / 0.35);
  if (heart === "loop") {
    // the loop is 0.3 out; it lets go where its straight begins, then along that
    const w = Math.min(1, Math.max(0, (u - 0.3) / 0.6)), t = spot + (2.5 * Math.PI - spot) * w ** 1.6;
    if (w < 1) return at(angle, r + (0.3 - INSIDE) * smooth(w * 2), t);
    const [x, y] = at(angle, 0.3, t), d = ((u - 0.9) / 0.1) * 0.58;
    return [x + Math.cos(angle) * d, y + Math.sin(angle) * d];
  }
  return at(angle, r - 1.1 * v * v, spot * (1 - smooth((u - 0.28) / 0.4)));
}
/** The last stretch to a gate as its own view shows it, `f` 0..1: in from the star's side, then along the outside orbit to
 *  `spot` ("in"), or the same way back ("out", f runs from the spot out). */
export function outside(angle: number, way: "in" | "out", f: number, spot: number): [number, number] {
  const u = way === "in" ? f : 1 - f;
  return at(angle, OUTSIDE + 0.9 * (1 - smooth(u / 0.5)), spot * smooth((u - 0.2) / 0.8));
}

const urls = new Map<string, string>();
/** A gate as an image, remembered. */
export function gateUrl(n: number, R: number, angle: number, color: string, frame: number, kind: GateKind = "ring", built = 1): string {
  const deg = Math.round((angle * 180) / Math.PI), key = [n, R, deg, color, frame, kind, built.toFixed(2)].join();
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(gatePixels(n, R, (deg * Math.PI) / 180, color, frame, kind, built)), n, n), 0, 0);
  if (urls.size > 400) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
