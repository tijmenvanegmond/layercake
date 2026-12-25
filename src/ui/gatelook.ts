// The jump gate as a thing you can see: a closed ringworld with nobody's buildings on it round a turning tesseract, drawn
// pixel by pixel (pure: pixels in, no DOM but the last function), and the way ships take into it (Tijmen 2026-12-24/25:
// "special building free ringworld?", "maybe a tesseract. Also the ring should be a ringworld", "orbits should be
// normal ring orbits, the ships jump from inner orbit to other inner orbit"): from any spot on the outer orbit over the ring
// to the inner one, and from there to the inner orbit of the ring at the far end. Everything is in ring units: 1 is the ring's outer edge. The system map draws it small, the gate's own view
// (gates.ts) big. The ring itself is a ring habitat's own art, bent round here from the flat strip that pixel.ts draws.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
/** Frames of the idle animation: the tesseract makes a quarter turn in it, after which it looks the same again. */
export const GATE_FRAMES = 32;
/** The outer and the inner orbit, where a ring habitat of this many segments has them (util.ts RING_OUTER, RING_INNER). */
export const OUTSIDE = 1.18, INSIDE = 0.6;
/** A ring habitat's flat strip: RGBA, `w` wide (the whole way round, `segs` segments) and `h` high with the sky at the top;
 *  `skin` is the row, counted from below, of the hull's outer skin. */
export interface Strip { data: Uint8ClampedArray; w: number; h: number; segs: number; skin: number }

type RGB = [number, number, number];
type Dot = [RGB, number] | null;
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE = rgb("#ffffff"), DARK = rgb("#4a4e5c"), STEEL = rgb("#b8bcc8");
/** The tesseract's colours from its inside out: what is far in the fourth dimension is small and hot, what is near big and cold. */
const HEAT = ["#fff0a8", "#ffae3a", "#e0607a", "#6a78e8", "#6cc8f8", "#d8f6ff"].map(rgb);
const TAU = 2 * Math.PI;
/** The height of a strip's row in ring units, as in a habitat's own view. */
export const ROW = 1 / 88;
const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

// ------------------------------------------------------------------ the tesseract
interface Corner { x: number; y: number; z: number; w: number }
interface Shape { edges: [Corner, Corner, number][]; faces: { at: Corner[]; w: number }[]; corners: Corner[] }
/** The tesseract in frame `f`, seen in ring units: turned a quarter through the fourth dimension (its inner cube comes out
 *  through its outer one) and a quarter in our own three, then drawn smaller the farther off it is in the fourth. */
function tesseract(f: number): Shape {
  const t = (f / GATE_FRAMES) * (Math.PI / 2), c = Math.cos(t), s = Math.sin(t), [cl, sl, cr, sr] = [Math.cos(0.55), Math.sin(0.55), Math.cos(0.3), Math.sin(0.3)];
  const corners = Array.from({ length: 16 }, (_, i): Corner => {
    const [x, y, z, w] = [1, 2, 4, 8].map((b) => (i & b ? 1 : -1)), X = x * c - z * s, Z = x * s + z * c, Y = y * c - w * s, W = y * s + w * c;
    const y1 = Y * cl - Z * sl, z1 = Y * sl + Z * cl, k = 0.48 / (2.9 - W);
    return { x: (X * cr - y1 * sr) * k, y: (X * sr + y1 * cr) * k, z: z1 * k, w: W };
  });
  const edges: Shape["edges"] = [], faces: Shape["faces"] = [];
  for (let i = 0; i < 16; i++) for (const a of [1, 2, 4, 8]) {
    if (i & a) continue;
    edges.push([corners[i], corners[i | a], (corners[i].z + corners[i | a].z) / 2]);
    for (const b of [1, 2, 4, 8]) if (b > a && !(i & b)) { const at = [i, i | a, i | a | b, i | b].map((k) => corners[k]); faces.push({ at, w: at.reduce((n, q) => n + q.w, 0) / 4 }); }
  }
  return { edges: edges.sort((p, q) => q[2] - p[2]), faces: faces.sort((p, q) => q.w - p.w), corners };
}
const shapes: Shape[] = [];
/** A colour for a place in the fourth dimension (-1.4 .. 1.4), in steps. */
const heat = (w: number) => HEAT[Math.max(0, Math.min(5, Math.floor(((w + 1.45) / 2.9) * 6)))];
const inFace = (at: Corner[], x: number, y: number) => {
  let side = 0;
  for (let i = 0; i < 4; i++) { const a = at[i], b = at[(i + 1) % 4], k = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)); if (k && side && k !== side) return false; side ||= k; }
  return true;
};
/** The tesseract at (x, y); `line` is half an edge's width. */
function core(x: number, y: number, frame: number, line: number): Dot {
  const r = Math.hypot(x, y);
  if (r > 0.52) return null;
  const shape = (shapes[frame] ??= tesseract(frame));
  if (shape.corners.some((q) => Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) < line * 1.6)) return [WHITE, 255];
  let edge: Dot = null;
  for (const [a, b] of shape.edges) {
    const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
    if (Math.hypot(a.x + dx * k - x, a.y + dy * k - y) < line) edge = [heat(a.w + (b.w - a.w) * k), 255]; // sorted: the nearest is last
  }
  if (edge) return edge;
  // see-through sides, thicker toward the hot middle, and the glow of it all
  let c: RGB = HEAT[1], a = r < 0.09 ? 0.6 : r < 0.15 ? 0.35 : r < 0.22 ? 0.16 : r < 0.3 ? 0.07 : 0;
  for (const face of shape.faces) if (inFace(face.at, x, y)) { const k = face.w < -0.5 ? 0.3 : face.w < 0.3 ? 0.13 : 0.07; c = mix(c, heat(face.w), k / (a + k)); a += k * (1 - a); }
  return a > 0 ? [c, a * 255] : null;
}

// ------------------------------------------------------------------ the gate
/** One point of a gate: its colour and how solid it is, or null for open space. */
function point(x: number, y: number, px: number, own: RGB, frame: number, kind: GateKind, built: number, land: Strip): Dot {
  const r = Math.hypot(x, y), a = Math.atan2(y, x), line = Math.max(0.0095, px * 0.35), cell = (v: number) => (Math.floor(v / ROW) + 0.5) * ROW;
  if (kind === "exit") {
    // four buoys round a smaller, fainter tesseract
    const side = Math.abs(((a / TAU) * 4 + 4.5) % 1 - 0.5) * (TAU / 4) * r, lamp = Math.abs(r - 0.45), size = Math.max(0.06, px);
    if (lamp < size && side < size) return [lamp < 0.03 ? own : STEEL, 255];
    const c = core(cell(x) / 0.65, cell(y) / 0.65, frame, line / 0.65);
    return c && [c[0], c[1] * 0.75];
  }
  const turn = (a / TAU + 0.5) % 1, col = Math.floor(turn * land.w), row = Math.floor((1 - r) / ROW);
  if (r <= 1 && Math.floor(turn * land.segs) < Math.floor(built * land.segs)) {
    const up = land.skin + row, o = ((land.h - 1 - up) * land.w + col) * 4;
    // the running lights on the hull are in the owner's colour
    if (up < land.h && land.data[o + 3]) return [row === 1 && land.data[o] > 200 ? own : [land.data[o], land.data[o + 1], land.data[o + 2]], 255];
  }
  if (built >= 1) return core(cell(x), cell(y), frame, line);
  // the segments still to come are only girders
  return row >= 0 && row < 12 && Math.floor(turn * land.segs) >= Math.floor(built * land.segs) && (row === 0 || row === 11 || (col + row) % 12 === 0) ? [DARK, 200] : null;
}

/** A gate's pixels: n×n RGBA, the ring's outer edge `R` pixels from the middle. Small ones mix the art pixels they cover. */
export function gatePixels(n: number, R: number, color: string, frame: number, land: Strip, kind: GateKind = "ring", built = 1): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4), own = rgb(color), px = 1 / R, fine = R < 1 / ROW ? 4 : 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const sum = [0, 0, 0, 0];
    for (let k = 0; k < fine * fine; k++) {
      const p = point((i + ((k % fine) + 0.5) / fine - n / 2) / R, (j + (Math.floor(k / fine) + 0.5) / fine - n / 2) / R, px, own, frame, kind, built, land);
      if (p) { for (let q = 0; q < 3; q++) sum[q] += p[0][q] * p[1]; sum[3] += p[1]; }
    }
    if (sum[3] < fine * fine * 12) continue;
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
 *  `angle`. In: from `spot` on the outer orbit over the ring to the inner orbit, and faster and faster along that until it
 *  jumps; out: it arrives on the inner orbit of the far ring and goes the same way back. */
export function through(angle: number, way: "in" | "out", f: number, spot: number): [number, number] {
  const u = way === "in" ? f : 1 - f;
  return at(angle, OUTSIDE + (INSIDE - OUTSIDE) * smooth(u / 0.45), spot + (spot < 0 ? -1.9 : 1.9) * Math.max(0, (u - 0.25) / 0.75) ** 1.6);
}
/** The way a ship faces as it jumps ("in") or arrives ("out"): along the inner orbit. */
export function heading(angle: number, way: "in" | "out", spot: number): number {
  const [a, b] = (way === "in" ? [0.98, 1] : [0, 0.02]).map((f) => through(angle, way, f, spot));
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}
/** The last stretch to a gate as its own view shows it, `f` 0..1: in from the star's side, then along the outer orbit to
 *  `spot` ("in"), or the same way back ("out", f runs from the spot out). */
export function outside(angle: number, way: "in" | "out", f: number, spot: number): [number, number] {
  const u = way === "in" ? f : 1 - f;
  return at(angle, OUTSIDE + 0.9 * (1 - smooth(u / 0.5)), spot * smooth((u - 0.2) / 0.8));
}

const urls = new Map<string, string>();
/** A gate as an image, remembered; `land` draws the ring's strip when it is needed. */
export function gateUrl(n: number, R: number, color: string, frame: number, land: (frame: number) => Strip, kind: GateKind = "ring", built = 1): string {
  const key = [n, R, color, frame, kind, built.toFixed(2)].join();
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(gatePixels(n, R, color, frame, land(frame), kind, built)), n, n), 0, 0);
  if (urls.size > 600) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
