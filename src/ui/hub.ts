// The middle of a ring habitat with Jump Struts (rules/jump.ts), in pixels: an arm from every strut in the inner orbit
// reaching in, and once enough of them work, a tesseract turning where they point (Tijmen 2026-12-25: "a ring world and
// you jump-gate struts in inner orbit allowing for ships in the middle to do long jumps"). When ships jump the whole gate
// folds up and opens again ("the gate should fold on a jump"). Pure but for the last function; planet.ts puts it on the
// page and jumpfx.ts sends the ships off from it.

/** Frames of the idle animation: the tesseract makes a quarter turn in it, after which it looks the same again. */
export const HUB_FRAMES = 48;
/** One strut's arm: the angle it stands at on screen, and whether it works. */
export interface Arm { a: number; on: boolean }
export type HubLook = "cross" | "cube" | "plates";
/** What to draw: the arms' feet `from` pixels out and their tips `to` pixels out, and the tesseract `core` pixels from its
 *  middle to its corners (0: too few struts, no jump point); frame `f` of the idle turn, `fold` 0 (open) .. 1 (gone). */
export interface Hub { arms: readonly Arm[]; from: number; to: number; core: number; f: number; fold: number; look: HubLook }

type RGB = [number, number, number];
type V3 = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const [WHITE, EDGE, DARK, MID, STEEL, LIGHT, OFF, GOLD, HOT, CYAN, BLUE, DEEP] =
  ["#ffffff", "#12141f", "#2e3246", "#5a6078", "#9298ac", "#d8dce6", "#ff4848", "#ffc85a", "#fff0b0", "#8ce8ff", "#4a78d8", "#1c2450"].map(rgb);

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
  /** A bar from p to q, half as wide as `half(u)`, u pixels along: `at(u, v)` colours it, v -1..1 across (-1 the lit side). */
  bar(p: readonly number[], q: readonly number[], half: (u: number) => number, at: (u: number, v: number, L: number) => RGB | null, outline = true) {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, dx = (q[0] - p[0]) / L, dy = (q[1] - p[1]) / L, flip = -dy * -0.5 + dx * -0.85 > 0 ? -1 : 1;
    this.fill([p, q], half(0) + half(L) + 2, (x, y) => {
      const u = (x - p[0]) * dx + (y - p[1]) * dy, v = (-(x - p[0]) * dy + (y - p[1]) * dx) * flip, w = half(Math.max(0, Math.min(L, u)));
      if (u < -0.5 || u > L + 0.5 || Math.abs(v) > w + (outline ? 1 : 0)) return null;
      if (Math.abs(v) > w) return [EDGE, 1];
      const c = at(u, v / w, L);
      return c && [c, 1];
    });
  }
  disc(p: readonly number[], r: number, c: RGB, inner: RGB) {
    this.fill([p], r + 1, (x, y) => { const d = Math.hypot(x - p[0], y - p[1]); return d > r + 0.6 ? null : d > r - 0.5 ? [EDGE, 1] : [d < r * 0.45 ? inner : c, 1]; });
  }
  line(a: readonly number[], b: readonly number[], c: RGB, alpha = 1, w = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])))), h = this.n / 2;
    for (let k = 0; k <= n; k++) { const x = Math.floor(lerp(a[0], b[0], k / n) + h), y = Math.floor(lerp(a[1], b[1], k / n) + h); for (let i = 0; i < w; i++) for (let j = 0; j < w; j++) this.dot(x + i, y + j, c, alpha); }
  }
}

// ------------------------------------------------------------------ solids
/** A flat side of something in space: its corners, its colour, its rim, how solid it is. */
interface Side { at: V3[]; c: RGB; a: number; rim: RGB; w: number; glow?: RGB }
/** The sides of a box between two corners, faces in the order x-, x+, y-, y+, z-, z+. */
const BOX = [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]];
/** Turn round the upright axis, then tip toward the eye. */
function eye(yaw: number, tip: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw), k = Math.cos(tip), t = Math.sin(tip);
  return ([x, y, z]: V3): V3 => { const X = x * c + z * s, Z = -x * s + z * c; return [X, y * k - Z * t, y * t + Z * k]; };
}
/** Paint sides from far to near, shaded by the way they face. */
function paint(pic: Pic, sides: Side[]) {
  const deep = sides.map((s) => ({ s, z: s.at.reduce((t, p) => t + p[2], 0) / s.at.length })).sort((a, b) => a.z - b.z);
  for (const { s } of deep) {
    if (s.at.length < 3) { pic.line(s.at[0], s.at[1], s.rim, s.a, s.w); continue; }
    const [a, b, c] = s.at, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0], N = Math.hypot(nx, ny, nz) || 1, f = nz < 0 ? -1 : 1;
    const lit = (f * (nx * -0.45 + ny * -0.8 + nz * 0.4)) / N, col = lit > 0.55 ? mix(s.c, WHITE, 0.28) : lit > 0.1 ? s.c : mix(s.c, EDGE, 0.42);
    const mx = s.at.reduce((t, p) => t + p[0], 0) / s.at.length, my = s.at.reduce((t, p) => t + p[1], 0) / s.at.length;
    pic.fill(s.at, 0, (x, y) => {
      if (!inside(s.at, x, y)) return null;
      // a pane set in its frame: glowing toward the middle, if it glows
      if (s.glow && inside(s.at, mx + (x - mx) * 1.7, my + (y - my) * 1.7)) return [s.glow, Math.min(1, s.a + 0.25)];
      return [col, s.a];
    });
    s.at.forEach((p, i) => pic.line(p, s.at[(i + 1) % s.at.length], s.rim, Math.min(1, s.a + 0.35), s.w));
  }
}
function inside(at: readonly V3[], x: number, y: number) {
  let side = 0;
  for (let i = 0; i < at.length; i++) { const a = at[i], b = at[(i + 1) % at.length], k = Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])); if (k && side && k !== side) return false; side ||= k; }
  return side !== 0;
}

/** The eight cubes a tesseract is made of, each as eight corners: laid out in our space as a cross at `turn` 0, folded up
 *  through the fourth dimension into a cube in a cube at a quarter turn, and folded flat onto the middle one at a half. */
function cells(turn: number): V3[][] {
  const c = Math.cos(turn), s = Math.sin(turn), c2 = Math.cos(2 * turn), s2 = Math.sin(2 * turn);
  const see = (x: number, y: number, z: number, w: number): V3 => { const k = 2.4 / (2.4 + w); return [x * k, y * k, z * k]; };
  // t: how far along the way out from the middle cube's side
  const out = (t: number) => (t <= 2 ? [1 + t * c, t * s] : [1 + 2 * c + (t - 2) * c2, 2 * s + (t - 2) * s2]);
  const cube = (f: (x: number, y: number, z: number) => V3) => Array.from({ length: 8 }, (_, i) => f(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));
  const arm = (axis: number, sign: number, far = 0) => cube((x, y, z) => {
    const p = [x, y, z], [d, w] = out(p[axis] + 1 + far);
    p[axis] = d * sign;
    return see(p[0], p[1], p[2], w);
  });
  return [cube((x, y, z) => see(x, y, z, 0)), arm(0, 1), arm(0, -1), arm(1, -1), arm(1, 1), arm(2, 1), arm(2, -1), arm(1, 1, 2)];
}

/** The tesseract itself, by look. `R`: pixels from its middle to its farthest corners. */
function core(pic: Pic, R: number, f: number, fold: number, look: HubLook) {
  const idle = (f / HUB_FRAMES) * (Math.PI / 2), shut = ease(fold / 0.7), gone = ease((fold - 0.7) / 0.3), size = 1 - gone, yaw = 0.42 + idle + fold * fold * Math.PI;
  const beat = 0.5 + 0.5 * Math.cos(4 * idle * 2);
  if (size <= 0.02) return;
  if (look === "plates") {
    // six armoured plates held off a hot little cube: they slam shut over it, and it goes
    const turn = eye(yaw, 0.5), off = lerp(0.3 + 0.07 * beat, 0, shut), k = R * 0.56 * lerp(1, 0.8, shut) * size, sides: Side[] = [];
    const box = (lo: V3, hi: V3, c: (face: number) => Omit<Side, "at">) => {
      const p = Array.from({ length: 8 }, (_, i): V3 => { const q = turn([i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]); return [q[0] * k, q[1] * k, q[2] * k]; });
      BOX.forEach((ix, face) => { const at = ix.map((i) => p[i]), a = at[0], b = at[1], d = at[2]; if ((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) > 0) sides.push({ at, ...c(face) }); });
    };
    box([-0.6, -0.6, -0.6], [0.6, 0.6, 0.6], () => ({ c: GOLD, a: 1, rim: HOT, w: 1, glow: HOT }));
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const lo: V3 = [-0.9, -0.9, -0.9], hi: V3 = [0.9, 0.9, 0.9], a = 0.72 + off, b = 1 + off;
      lo[axis] = sign > 0 ? a : -b; hi[axis] = sign > 0 ? b : -a;
      const outer = axis * 2 + (sign > 0 ? 1 : 0);
      box(lo, hi, (face) => (face === outer ? { c: MID, a: 1, rim: LIGHT, w: 1, glow: mix(BLUE, CYAN, 0.25 + 0.75 * Math.max(shut, beat * 0.6)) } : { c: DARK, a: 1, rim: EDGE, w: 1 }));
    }
    paint(pic, sides);
    return;
  }
  const cross = look === "cross", all = cells(cross ? shut * (Math.PI / 2) : Math.PI / 2), eyes = eye(yaw, cross ? 0.42 : 0.5);
  const k = R * size * (cross ? lerp(0.235, 0.6, shut) : 0.6), up = cross ? lerp(-1, 0, shut) : 0;
  // (the cube in a cube only draws the middle cell, which is the outer cube, the far one inside it, and the bars between:
  // it folds by the outer one closing over the inner)
  const small = Math.abs(all[7][0][0]), close = (cell: V3[], ci: number) => (cross ? cell : cell.map((q): V3 => { const t = ci === 7 ? lerp(1, 0.9, shut) : lerp(1, small, shut); return [q[0] * t, q[1] * t, q[2] * t]; }));
  const sides = all.flatMap((cell, ci) => {
    const p = close(cell, ci).map((q): V3 => { const e = eyes([q[0], q[1] + up, q[2]]); return [e[0] * k, e[1] * k, e[2] * k]; });
    const inner = ci === 7, hub = ci === 0;
    if (cross) return BOX.map((ix): Side => ({ at: ix.map((i) => p[i]), c: hub || inner ? mix(GOLD, OFF, 0.25) : mix(BLUE, DEEP, 0.35), a: lerp(0.94, inner ? 0.9 : 0.2, shut), rim: hub || inner ? HOT : CYAN, w: 1, glow: hub || inner ? HOT : mix(DEEP, CYAN, 0.18 + 0.3 * beat) }));
    if (inner) return BOX.map((ix): Side => ({ at: ix.map((i) => p[i]), c: mix(GOLD, OFF, 0.2), a: 0.95, rim: HOT, w: R > 26 ? 2 : 1, glow: HOT }));
    return hub ? BOX.map((ix): Side => ({ at: ix.map((i) => p[i]), c: BLUE, a: 0.2, rim: LIGHT, w: R > 26 ? 2 : 1 })) : [];
  });
  if (!cross) {
    const at = (cell: V3[], ci: number) => close(cell, ci).map((q): V3 => { const e = eyes(q); return [e[0] * k, e[1] * k, e[2] * k]; }), a = at(all[0], 0), b = at(all[7], 7);
    // the far cube's corners come round upside down through the fold: tie each to the nearest
    for (const p of a) sides.push({ at: [p, b.reduce((m, x) => (Math.hypot(x[0] - p[0], x[1] - p[1], x[2] - p[2]) < Math.hypot(m[0] - p[0], m[1] - p[1], m[2] - p[2]) ? x : m))], c: CYAN, a: 0.7, rim: CYAN, w: 1 });
  }
  paint(pic, sides);
}

// ------------------------------------------------------------------ the arms
/** One arm, by look: it folds back toward its foot as `fold` goes to 1. */
function arm(pic: Pic, h: Hub, x: Arm) {
  const c = Math.cos(x.a), s = Math.sin(x.a), at = (d: number, side = 0) => [c * d - s * side, s * d + c * side], L = h.from - h.to, open = h.core > 0;
  const pull = ease(h.fold / 0.8), lamp = !x.on ? OFF : open ? HOT : CYAN, wide = Math.min(1, L / 34), step = Math.floor((h.f / HUB_FRAMES) * 24) % 6;
  if (open && x.on && h.fold < 0.55) { // its beam, running in
    const a = at(h.to - 2), b = at(h.core * 0.5), n = Math.hypot(a[0] - b[0], a[1] - b[1]), half = n / 2;
    pic.bar(a, b, () => 1.4, (u) => ((Math.floor(u) - step + 60) % 6 < 3 ? CYAN : BLUE), false);
    pic.bar(a, b, () => 0.5, (u) => (u < half || (Math.floor(u) - step + 60) % 6 < 4 ? WHITE : CYAN), false);
  }
  const plate = (u: number, v: number): RGB => (v < -0.45 ? LIGHT : v > 0.45 ? MID : Math.floor(u) % 9 === 0 ? DARK : STEEL);
  if (h.look === "cross") {
    // a jointed arm: two links and a pincer, its elbow out to one side
    const reach = lerp(L * 0.97, L * 0.42, pull), link = L * 0.55, bend = Math.sqrt(Math.max(0, link * link - (reach / 2) ** 2));
    const foot = at(h.from), elbow = at(h.from - reach / 2, bend), wrist = at(h.from - reach), w = 4.2 * wide + 0.8;
    const dx = wrist[0] - elbow[0], dy = wrist[1] - elbow[1], n = Math.hypot(dx, dy) || 1, ex = [-c, -s];
    for (const k of [-1, 1]) { // the pincer, closing as the arm folds
      const o = lerp(3.4, 1.4, pull) * wide * k, p = [wrist[0] + ex[0] * 3 - s * o * 1.2, wrist[1] + ex[1] * 3 + c * o * 1.2], q = [wrist[0] + ex[0] * 7 * wide - s * o * 0.5, wrist[1] + ex[1] * 7 * wide + c * o * 0.5];
      pic.bar(wrist, p, () => 1.1, () => STEEL); pic.bar(p, q, () => 0.9, () => LIGHT);
    }
    pic.bar(foot, elbow, (u) => w - u * 0.05, plate);
    pic.bar(elbow, wrist, (u) => w * 0.78 * (1 - (0.35 * u) / n), plate);
    pic.disc(elbow, w * 0.95 + 0.6, MID, GOLD);
    pic.disc(wrist, 2.4 * wide + 0.6, STEEL, lamp);
  } else if (h.look === "cube") {
    // a scissor lattice: long and slim when it reaches in, short and broad when it folds
    const reach = lerp(L * 0.94, L * 0.38, pull), m = Math.max(2, Math.round(L / 17)), cellL = L / m, half = Math.sqrt(Math.max(4, (cellL * 1.12) ** 2 - (reach / m) ** 2)) / 2, step1 = reach / m;
    for (const k of [1, -1]) for (let i = 0; i < m; i++) pic.bar(at(h.from - i * step1, half * k), at(h.from - (i + 1) * step1, -half * k), () => 1.5 * wide + 0.3, () => (k > 0 ? LIGHT : STEEL));
    for (let i = 0; i <= m; i++) { for (const k of [1, -1]) pic.disc(at(h.from - i * step1, half * k), 2 * wide + 0.3, STEEL, GOLD); if (i < m) pic.disc(at(h.from - (i + 0.5) * step1), 2 * wide + 0.3, MID, i === step % m && x.on ? HOT : DARK); }
    // the emitter: a dish across the end
    const tip = h.from - reach, bow = half * 0.9 + 1.5;
    for (const k of [1, -1]) pic.bar(at(tip, 0), at(tip - 2.5, bow * k), () => 1.3, () => LIGHT);
    pic.disc(at(tip - 2), 2.2 * wide + 0.6, STEEL, lamp);
  } else {
    // a telescope: three sleeves that slide into the first
    const w = 5.4 * wide + 1, out = [0.4, 0.34, 0.26].map((k, i) => L * (i ? k * (1 - 0.86 * pull) : k));
    let d = h.from - out[0] - out[1] - out[2];
    pic.bar(at(d + 1), at(d - 4 * wide), (u) => 1.2 + u * 0.55, () => lamp);
    for (const i of [2, 1, 0]) {
      const half = w * [1, 0.72, 0.48][i], d1 = d + out[i];
      pic.bar(at(d1), at(d), () => half, (u, v, len) => (u > len - 2.2 ? LIGHT : i === 0 && u < 4 && Math.floor(u + (v + 1) * 3) % 4 < 2 ? GOLD : i === 0 && Math.abs(v) < 0.22 && Math.floor(u) % 5 < 2 && x.on ? (Math.floor(u / 5) % 3 === step % 3 ? HOT : CYAN) : v < -0.4 ? LIGHT : v > 0.4 ? MID : STEEL));
      d = d1;
    }
    const e = Math.min(9, 4 + L * 0.12) * wide + 1; // the foot's braces
    for (const k of [1, -1]) pic.bar(at(h.from, e * k), at(h.from - out[0] * 0.55, w * 0.7 * k), () => 1.1, () => STEEL);
  }
}

/** What the struts stand on: a pair of legs from each one's shoulder on the orbit (`from`) down to the ground (`ground`
 *  pixels out), where they land `spread` radians to either side: on the seams of the segment below, clear of what is built
 *  there (Tijmen 2026-12-25: "struts should touch the ring below them"). They never move. */
export function legPixels(n: number, arms: readonly Arm[], from: number, ground: number, spread: number): Uint8ClampedArray {
  const pic = new Pic(n);
  for (const { a, on } of arms) {
    const at = (r: number, side: number) => [Math.cos(a + side) * r, Math.sin(a + side) * r], top = at(from, 0), H = ground - from, w = Math.min(1, H / 40);
    const steel = (u: number, v: number): RGB => (v < -0.3 ? LIGHT : v > 0.4 ? MID : Math.floor(u) % 8 === 0 ? DARK : STEEL);
    const knee = (k: number) => at(from + H * 0.42, spread * 0.8 * k), foot = (k: number) => at(ground, spread * k);
    pic.bar(knee(-1), knee(1), () => 1, () => MID);
    for (const k of [-1, 1]) {
      pic.bar(top, knee(k), () => 2.6 * w + 0.4, steel);
      pic.bar(knee(k), foot(k), (u) => 2.2 * w + 0.4 + u * 0.03, steel);
      pic.disc(knee(k), 2.6 * w + 0.6, MID, GOLD);
      // the foot: a plate bolted flat on the ground
      const c = Math.cos(a + spread * k), s = Math.sin(a + spread * k), f = foot(k), b = 5.5 * w + 1;
      pic.bar([f[0] - s * b, f[1] + c * b], [f[0] + s * b, f[1] - c * b], () => 1.8, (u) => (Math.floor(u / 2) % 2 ? GOLD : DARK));
    }
    // the shoulder, astride the orbit
    pic.disc(top, 5 * w + 1, STEEL, on ? CYAN : OFF);
  }
  return pic.px;
}

/** The whole gate's pixels, n×n RGBA round the middle. */
export function hubPixels(n: number, h: Hub): Uint8ClampedArray {
  const pic = new Pic(n);
  for (const x of h.arms) arm(pic, h, x);
  if (h.core) {
    core(pic, h.core, h.f, h.fold, h.look);
    // the point it folds into: a spark that flares and dies
    const s = 1 - Math.abs(h.fold - 0.92) / 0.14;
    if (s > 0) {
      const r = h.core * 0.75 * s;
      pic.fill([[0, 0]], r, (x, y) => { const a = Math.abs(x), b = Math.abs(y), d = a * b < r * 0.35 && a + b < r; return d ? [a + b < r * 0.45 ? WHITE : CYAN, 1] : null; });
    }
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
/** The struts' legs as an image. */
export const legUrl = (n: number, arms: readonly Arm[], from: number, ground: number, spread: number) => picUrl(JSON.stringify([n, arms, from, ground, spread]), n, () => legPixels(n, arms, from, ground, spread));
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
