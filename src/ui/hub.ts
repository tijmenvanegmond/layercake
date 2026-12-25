// The middle of a ring habitat with Jump Struts (rules/jump.ts), in pixels: a thin strut from the ground under each one,
// straight in, and once enough of them work, one clean shape turning where they point. Tijmen 2026-12-25: "a ring world
// and you jump-gate struts in inner orbit allowing for ships in the middle to do long jumps", "struts should touch the ring
// below them", "make it simple and sleek", "polygonal shape not a cube". When ships jump the gate folds up and opens again
// ("the gate should fold on a jump"). Pure but for the last function; planet.ts puts it on the page and jumpfx.ts sends the
// ships off from it.

/** Frames of the idle animation: the shape turns until it looks the same again in it. */
export const HUB_FRAMES = 60;
/** One strut: the angle it stands at on screen, and whether it works. */
export interface Arm { a: number; on: boolean }
export type HubLook = "gem" | "crystal" | "portal";
/** What to draw: the struts from the inner orbit (`from` pixels out) to their tips (`to` pixels out), and the shape `core`
 *  pixels from its middle to its corners (0: too few struts, no jump point); frame `f` of the idle turn, `fold` 0 (open)
 *  .. 1 (gone). */
export interface Hub { arms: readonly Arm[]; from: number; to: number; core: number; f: number; fold: number; look: HubLook }

type RGB = [number, number, number];
type V3 = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const [WHITE, EDGE, SHADE, STEEL, OFF, ICE, CYAN, BLUE] = ["#ffffff", "#0c0e18", "#6a7290", "#c4cadc", "#ff4848", "#d8f6ff", "#8ce8ff", "#4a8ad8"].map(rgb);

// ------------------------------------------------------------------ drawing
/** A square picture with 0,0 in its middle. */
class Pic {
  readonly n: number;
  readonly px: Uint8ClampedArray;
  constructor(n: number) { this.n = n; this.px = new Uint8ClampedArray(n * n * 4); }
  dot(i: number, j: number, c: RGB, a = 1) {
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return;
    const o = (j * this.n + i) * 4, was = this.px[o + 3] / 255, sum = a + was * (1 - a);
    for (let k = 0; k < 3; k++) this.px[o + k] = (c[k] * a + this.px[o + k] * was * (1 - a)) / sum;
    this.px[o + 3] = sum * 255;
  }
  /** Every pixel in a box round these points that `at` gives a colour. */
  fill(pts: readonly (readonly number[])[], pad: number, at: (x: number, y: number) => [RGB, number] | null) {
    const h = this.n / 2, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), lo = (v: number[]) => Math.max(0, Math.floor(Math.min(...v) - pad + h)), hi = (v: number[]) => Math.min(this.n - 1, Math.ceil(Math.max(...v) + pad + h));
    for (let j = lo(ys); j <= hi(ys); j++) for (let i = lo(xs); i <= hi(xs); i++) { const p = at(i + 0.5 - h, j + 0.5 - h); if (p) this.dot(i, j, p[0], p[1]); }
  }
  /** A side of something in space, one colour all over. */
  face(at: readonly V3[], c: RGB, a = 1) { this.fill(at, 0, (x, y) => (inside(at, x, y) ? [c, a] : null)); }
  line(a: readonly number[], b: readonly number[], c: RGB, alpha = 1, w = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])))), h = this.n / 2;
    for (let k = 0; k <= n; k++) { const x = Math.floor(lerp(a[0], b[0], k / n) + h), y = Math.floor(lerp(a[1], b[1], k / n) + h); for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) this.dot(x + i, y + j, c, alpha); }
  }
}
function inside(at: readonly V3[], x: number, y: number) {
  let side = 0;
  for (let i = 0; i < at.length; i++) { const a = at[i], b = at[(i + 1) % at.length], k = Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])); if (k && side && k !== side) return false; side ||= k; }
  return side !== 0;
}

// ------------------------------------------------------------------ the shape
/** Turn round the upright axis, then tip its top toward the eye, `k` times as big. */
function eye(yaw: number, k: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), ct = Math.cos(0.42), st = -Math.sin(0.42);
  return ([x, y, z]: V3): V3 => { const X = x * c + z * s, Z = -x * s + z * c; return [X * k, (y * ct - Z * st) * k, (y * st + Z * ct) * k]; };
}
/** The gem: an icosahedron at `p` 0.62, whose twelve corners slide together in pairs as `p` goes to 0, an octahedron
 *  (Fuller's jitterbug: its eight whole faces turn and the rest fold away between them). */
const gem = (p: number): V3[] => [0, 1, 2].flatMap((k) => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]): V3 => { const v: V3 = [0, 0, 0]; v[(k + 1) % 3] = a * p; v[(k + 2) % 3] = b; return v; }));
const FACETS = (() => {
  const v = gem(0.618), near = (a: number, b: number) => Math.hypot(v[a][0] - v[b][0], v[a][1] - v[b][1], v[a][2] - v[b][2]) < 1.3, out: number[][] = [];
  for (let a = 0; a < 12; a++) for (let b = a + 1; b < 12; b++) for (let c = b + 1; c < 12; c++) if (near(a, b) && near(b, c) && near(a, c)) out.push([a, b, c]);
  return out;
})();
/** The crystal's corners: a point above, a point below, and four round the middle. */
const crystal = (tall: number, wide: number): V3[] => [[0, -1.25 * tall, 0], [0, 1.25 * tall, 0], [wide * 0.9, 0, 0], [0, 0, 0.9], [-wide * 0.9, 0, 0], [0, 0, -0.9]];
const PLANES = [0, 1].flatMap((t) => [[2, 3], [3, 4], [4, 5], [5, 2]].map(([a, b]) => [t, a, b]));
/** Tones from the dark side to the light, few enough to stay flat. */
const TONES = ["#2f5fb8", "#4a8ad8", "#6cb8f0", "#8ce8ff", "#d8f6ff"].map(rgb);
/** The shape, by look. `R`: pixels from its middle to its farthest corners. */
function shape(pic: Pic, R: number, f: number, fold: number, look: HubLook) {
  const turn = f / HUB_FRAMES, shut = ease(fold / 0.75), gone = ease((fold - 0.7) / 0.3), k = R * (1 - gone), w = R > 20 ? 2 : 1;
  if (gone >= 1) return;
  if (look === "portal") {
    // a flat polygon: a bright rim, and an inner one turned against it, tied corner to corner. The inner one twists shut
    // like an iris and the rim follows it in
    const n = 8, a0 = turn * ((2 * Math.PI) / n), at = (r: number, i: number, a: number) => [Math.cos(((i + 0.5) / n) * 2 * Math.PI + a) * r, Math.sin(((i + 0.5) / n) * 2 * Math.PI + a) * r, 0] as V3;
    const rim = k * lerp(1, 0.55, shut), hole = k * lerp(0.62, 0.02, shut), twist = a0 + Math.PI / n + shut * Math.PI * 0.9;
    const o = Array.from({ length: n }, (_, i) => at(rim, i, a0)), q = Array.from({ length: n }, (_, i) => at(hole, i, twist));
    pic.face(o, BLUE, 0.16); if (hole > 1) pic.face(q, CYAN, 0.28);
    for (let i = 0; i < n; i++) pic.line(o[i], q[i], BLUE);
    for (let i = 0; i < n; i++) { pic.line(q[i], q[(i + 1) % n], CYAN); pic.line(o[i], o[(i + 1) % n], ICE, 1, w); }
    return;
  }
  const solid = look === "gem", see = eye(turn * (solid ? 2 : 0.5) * Math.PI + fold * Math.PI * 0.8, solid ? k * 0.85 : k * 0.86);
  const p = (solid ? gem(0.618 * (1 - shut)) : crystal(1 - ease(fold / 0.45), 1 - ease((fold - 0.4) / 0.35))).map(see);
  const sides = (solid ? FACETS : PLANES).map((ix) => {
    const at = ix.map((i) => p[i]), [a, b, c] = at, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], N = Math.hypot(...n) || 1, z = at.reduce((t, q) => t + q[2], 0), out = n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * z < 0 ? -1 : 1;
    const lit = (out * (n[0] * -0.5 + n[1] * -0.7 + n[2] * 0.5)) / N;
    return { at, z, front: out * n[2] > 0, c: TONES[Math.max(0, Math.min(4, Math.floor((lit + 0.75) * 2.9)))] };
  }).sort((a, b) => a.z - b.z);
  for (const s of sides) {
    if (solid && !s.front) continue;
    pic.face(s.at, s.c, solid ? 1 : s.front ? 0.45 : 0.25);
    s.at.forEach((q, i) => pic.line(q, s.at[(i + 1) % 3], solid ? s.c : s.front ? ICE : BLUE, 1, !solid && s.front ? w : 1));
  }
}

// ------------------------------------------------------------------ the struts
/** A stretch of a strut, from `r0` to `r1` pixels out: a thin plain needle, lit on one side, slimmer toward the middle. */
function needle(pic: Pic, a: number, r0: number, r1: number, from: number) {
  const c = Math.cos(a), s = Math.sin(a), flip = -s * -0.5 + c * -0.85 > 0 ? -1 : 1;
  pic.fill([[c * r0, s * r0], [c * r1, s * r1]], 4, (x, y) => {
    const d = x * c + y * s, v = (y * c - x * s) * flip, half = 0.7 + (0.7 * d) / from;
    if (d < r0 || d > r1 || Math.abs(v) > half + 0.9) return null;
    return [Math.abs(v) > half ? EDGE : v < half * 0.2 ? STEEL : SHADE, 1];
  });
}
/** The struts' lower ends, from the inner orbit (`from`) down to a small foot on the ground (`ground` pixels out). They never move. */
export function legPixels(n: number, arms: readonly Arm[], from: number, ground: number): Uint8ClampedArray {
  const pic = new Pic(n);
  for (const { a } of arms) {
    needle(pic, a, from, ground, from);
    const c = Math.cos(a), s = Math.sin(a);
    pic.fill([[c * ground, s * ground]], 6, (x, y) => { const d = ground - (x * c + y * s), v = Math.abs(y * c - x * s); return d < -0.5 || d > 2.6 || v > 5.4 - d ? null : [d > 1.6 ? STEEL : SHADE, 1]; });
  }
  return pic.px;
}

/** The whole gate's pixels, n×n RGBA round the middle: folding, the struts draw back to the orbit. */
export function hubPixels(n: number, h: Hub): Uint8ClampedArray {
  const pic = new Pic(n), tip = lerp(h.to, h.from - 3, ease(h.fold / 0.8));
  for (const { a, on } of h.arms) {
    needle(pic, a, tip, h.from + 1, h.from);
    const c = Math.cos(a) * tip, s = Math.sin(a) * tip, lamp = !on ? OFF : h.core ? WHITE : CYAN;
    pic.fill([[c, s]], 2, (x, y) => (Math.hypot(x - c, y - s) < 1.7 ? [lamp, 1] : null));
  }
  if (h.core) {
    shape(pic, h.core, h.f, h.fold, h.look);
    // the point it folds into: a spark that flares and dies
    const s = 1 - Math.abs(h.fold - 0.95) / 0.1, r = h.core * 0.8 * s;
    if (s > 0) pic.fill([[0, 0]], r, (x, y) => { const a = Math.abs(x), b = Math.abs(y); return a * b < r * 0.2 && a + b < r ? [a + b < r * 0.5 ? WHITE : CYAN, 1] : null; });
  }
  return pic.px;
}

// ------------------------------------------------------------------ time
/** How long a jump takes the gate: folding up, a moment shut, and opening again (ms). */
export const FOLD = { shut: 620, hold: 260, open: 900 };
/** When, after it starts to fold, the ships in it go. */
export const FOLD_AT = FOLD.shut - 300;
/** How far folded the gate is `t` ms after it began (0: open, or done). */
export function foldAt(t: number): number {
  if (t <= 0 || t >= FOLD.shut + FOLD.hold + FOLD.open) return 0;
  if (t < FOLD.shut) return (t / FOLD.shut) ** 1.4;
  return t < FOLD.shut + FOLD.hold ? 1 : 1 - (t - FOLD.shut - FOLD.hold) / FOLD.open;
}

const urls = new Map<string, string>();
/** The gate as an image, drawn once per look, frame and step of its fold. */
export function hubUrl(n: number, h: Hub): string {
  const g = { ...h, fold: Math.round(h.fold * 30) / 30 };
  return picUrl(JSON.stringify([n, g]), n, () => hubPixels(n, g));
}
/** The struts' lower ends as an image. */
export const legUrl = (n: number, arms: readonly Arm[], from: number, ground: number) => picUrl(JSON.stringify([n, arms, from, ground]), n, () => legPixels(n, arms, from, ground));
function picUrl(key: string, n: number, pixels: () => Uint8ClampedArray): string {
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pixels()), n, n), 0, 0);
  if (urls.size > 200) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
