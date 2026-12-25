// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it, drawn pixel by pixel in the style
// of the ring habitats (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24:
// "special building free ringworld?", "they can go over so from each orbit to the middle orbit"): from any spot on the
// outside orbit over the ring to the middle orbit, and into the cube. Everything is in ring units: 1 is the ring's outer
// edge. The system map draws it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** The cube turning in the middle, to pick from (Tijmen 2026-12-25: "what about a rotating cube?"): a dark monolith with
 *  glowing edges, a cube within a cube, or a block of small cubes round a hot core. */
export type GateHeart = "monolith" | "tesseract" | "blocks";
const HEART: GateHeart = "monolith";
/** Frames of the idle animation (the cube makes a quarter turn, which looks like a whole one; lamps run round the ring). */
export const GATE_FRAMES = 16;
/** The orbit outside the ring where ships line up and the middle one inside it. */
export const OUTSIDE = 1.35, INSIDE = 0.55;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const WHITE = rgb("#ffffff"), OFF = rgb("#2a2a3a");
// the ring habitats' own hull colours (pixel.ts)
const CRUST = rgb("#2a1c28"), DARK = rgb("#4a4e5c"), STEEL2 = rgb("#7c8090"), STEEL = rgb("#b8bcc8"), GREY = rgb("#a8acb8"), SOIL = rgb("#a8784e");
const SLATE = ["#141828", "#222a44", "#36426a", "#5468a0"].map(rgb), GLOW = ["#15407a", "#2f86d8", "#6cc8f8", "#d8f6ff"].map(rgb), FIRE = ["#7a2a14", "#d8601c", "#ffae3a", "#fff0a8"].map(rgb);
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
type Vec = [number, number, number];
/** The cube's turn in frame `f`: round its own upright axis, which leans toward you and a little to the side. */
function spin(f: number): (v: Vec) => Vec {
  const t = (f / GATE_FRAMES) * (Math.PI / 2), [ct, st, ca, sa, cb, sb] = [Math.cos(t), Math.sin(t), Math.cos(0.6), -Math.sin(0.6), Math.cos(0.22), Math.sin(0.22)];
  // screen to cube: undo the lean, then the turn
  return ([x, y, z]) => { const x1 = x * cb + y * sb, y1 = y * cb - x * sb, y2 = y1 * ca - z * sa, z2 = y1 * sa + z * ca; return [x1 * ct - z2 * st, y2, x1 * st + z2 * ct]; };
}
interface Hit { t: number; axis: 0 | 1 | 2; sign: number; u: number; v: number }
/** Where the line of sight `o` + t `d` enters a cube `h` to each side round `c`, or null: how far, which face, and where on it. */
function box(o: Vec, d: Vec, h: number, c: Vec = [0, 0, 0]): Hit | null {
  let near = -1e9, far = 1e9, axis: 0 | 1 | 2 = 0;
  for (const k of [0, 1, 2] as const) {
    const a = (c[k] - h - o[k]) / d[k], b = (c[k] + h - o[k]) / d[k];
    if (Math.min(a, b) > near) { near = Math.min(a, b); axis = k; }
    far = Math.min(far, Math.max(a, b));
  }
  if (near > far) return null;
  const at = (k: 0 | 1 | 2) => o[k] + d[k] * near - c[k];
  return { t: near, axis, sign: Math.sign(at(axis)), u: at(axis === 0 ? 2 : 0), v: at(axis === 1 ? 2 : 1) };
}
/** How bright a face is, 0..3: the top brightest, the sides darker as they turn away from the light at the left. */
function light(hit: Hit, turn: (v: Vec) => Vec): number {
  if (hit.axis === 1) return 3;
  const l = turn([-0.75, 0, -0.65]);
  return l[hit.axis] * hit.sign > 0.62 ? 2 : l[hit.axis] * hit.sign > 0.1 ? 1 : 0;
}
type Dot = [RGB, number] | null;
/** The cube's art pixels are finer than the ring's, so its edges stay straight. */
const FINE = 1 / 75;
/** One art pixel of the cube, `f` the frame: `o` and `d` are the line of sight there, in the cube's own frame, in FINE units. */
const HEARTS: Record<GateHeart, (o: Vec, d: Vec, f: number, turn: (v: Vec) => Vec, own: RGB) => Dot> = {
  monolith(o, d, f, turn, own) {
    const h = 20, hit = box(o, d, h), beat = Math.floor(f / 2) % 8;
    if (!hit) return box(o, d, h + 2) ? [GLOW[1], 170] : box(o, d, h + 5) ? [GLOW[1], 80] : box(o, d, h + 9) ? [GLOW[0], 70] : null;
    const a = Math.abs(hit.u), b = Math.abs(hit.v), out = Math.max(a, b), lit = light(hit, turn), c = SLATE[lit];
    if (out > h - 1.8) return [lit > 1 ? GLOW[3] : GLOW[2], 255];
    // a sunken panel with lines of light running out from its heart
    if (out < 5) return [out < 2.6 ? WHITE : own, 255];
    if (out > 11 && out < 12.5) return [Math.min(a, b) < 4 ? c : beat === 5 || beat === 6 ? GLOW[2] : GLOW[1], 255];
    if (Math.min(a, b) < 1 && out > 6.5) return [Math.floor(out / 3) - 1 === beat ? WHITE : GLOW[1], 255];
    return [out > 12.5 ? c : SLATE[Math.max(0, lit - 1)], 255];
  },
  tesseract(o, d, f, turn) {
    const h = 21, k = 9 + Math.sin((f / GATE_FRAMES) * TAU) * 0.8, outer = box(o, d, h), core = box(o, d, k);
    // how near the line of sight passes to the edge from `a` to `b`
    const wire = (a: Vec, b: Vec) => {
      const e: Vec = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w: Vec = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], dot = (p: Vec, q: Vec) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      const ee = dot(e, e), ed = dot(e, d), s = Math.max(0, Math.min(1, (dot(w, e) - dot(w, d) * ed) / (ee - ed * ed))), q: Vec = [w[0] - e[0] * s, w[1] - e[1] * s, w[2] - e[2] * s], z = dot(q, d);
      return { d: Math.sqrt(Math.max(0, dot(q, q) - z * z)), z: -z };
    };
    let edge: { z: number; strut: boolean } | null = null;
    if (outer || box(o, d, h + 1.2)) for (let i = 0; i < 8; i++) {
      const at = (n: number, r: number): Vec => [n & 1 ? r : -r, n & 2 ? r : -r, n & 4 ? r : -r];
      const lines: [number, boolean][] = [1, 2, 4].filter((q) => !(i & q)).map((q) => [i | q, false]);
      for (const [j, strut] of [...lines, [i, true] as [number, boolean]]) {
        const near = strut ? wire(at(i, h), at(i, k)) : wire(at(i, h), at(j, h));
        if (near.d < (strut ? 0.6 : 1.15) && (!edge || near.z < edge.z)) edge = { z: near.z, strut };
      }
    }
    if (edge && (!core || edge.z < core.t)) return [edge.strut ? GLOW[1] : edge.z < 200 ? GLOW[3] : GLOW[1], 255];
    if (core) { const lit = light(core, turn), out = Math.max(Math.abs(core.u), Math.abs(core.v)); return [out > k - 1.5 ? WHITE : FIRE[Math.min(3, lit + 1)], 255]; }
    const halo = box(o, d, k + 2) ? 150 : box(o, d, k + 5) ? 80 : 0;
    return halo ? [FIRE[1], halo] : outer ? [GLOW[outer.axis === 1 ? 1 : 0], outer.axis === 1 ? 85 : 70] : null;
  },
  blocks(o, d, f, turn, own) {
    // 27 small cubes that drift apart and close again; the heat inside shows in the gaps
    const gap = 13.4 + 1.4 * Math.sin((f / GATE_FRAMES) * TAU), r = 5.4;
    if (!box(o, d, gap + r + 6)) return null;
    let hit: Hit | null = null, mid = false;
    for (let i = 0; i < 27; i++) {
      const c: Vec = [((i % 3) - 1) * gap, ((Math.floor(i / 3) % 3) - 1) * gap, (Math.floor(i / 9) - 1) * gap], h = box(o, d, r, c);
      if (h && (!hit || h.t < hit.t)) { hit = h; mid = [0, 1, 2].filter((k) => c[k] !== 0).length === 1; }
    }
    if (!hit) return box(o, d, gap + r * 0.4) ? [FIRE[box(o, d, gap * 0.75) ? 3 : 2], 255] : box(o, d, gap + r) ? [FIRE[1], 200] : [FIRE[1], box(o, d, gap + r + 3) ? 80 : 40];
    const out = Math.max(Math.abs(hit.u), Math.abs(hit.v)), lit = light(hit, turn);
    if (mid && out < 2.6) return [own, 255];
    return [[CRUST, DARK, STEEL2, STEEL][Math.max(0, lit - (out > r - 1.2 ? 1 : 0))], 255];
  },
};
const turns = Array.from({ length: GATE_FRAMES }, (_, f) => { const turn = spin(f); return { turn, d: turn([0, 0, 1]) }; });
/** The cube at a point (x, y) in ring units. */
function cube(heart: GateHeart, x: number, y: number, frame: number, own: RGB): Dot {
  if (Math.hypot(x, y) > 0.6) return null;
  const { turn, d } = turns[frame % GATE_FRAMES];
  return HEARTS[heart](turn([Math.floor(x / FINE) + 0.5, Math.floor(y / FINE) + 0.5, -200]), d, frame, turn, own);
}
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, heart: GateHeart): [RGB, number] | null {
  const r = Math.hypot(x, y), a = Math.atan2(y, x);
  if (kind === "exit") {
    // four buoys round a smaller, fainter cube
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, lamp = Math.abs(r - 0.45), size = Math.max(0.06, px);
    if (lamp < size && side < size) return [lamp < 0.03 ? own : STEEL, 255];
    const c = cube(heart, x / 0.6, y / 0.6, frame, own);
    return c && [c[0], c[1] * 0.7];
  }
  const turn = (((a + Math.PI) / TAU) * SEGS + SEGS) % SEGS, seg = Math.floor(turn), done = built >= 1 || seg < Math.floor(built * SEGS);
  const c = r <= 1 ? ring(Math.floor((1 - r) / ROW), Math.floor((turn - seg) * COLS), seg, frame, own) : null;
  // the segments still to come are only girders
  if (!done) return r <= 1 && r > 0.84 && (r > 0.985 || r < 0.855 || (Math.floor((turn - seg) * COLS) + Math.floor((1 - r) / ROW)) % 8 === 0) ? [DARK, 200] : null;
  if (c) return [c, 255];
  if (built < 1) return null;
  return cube(heart, x, y, frame, own);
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
