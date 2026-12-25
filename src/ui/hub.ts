// The middle of a ring habitat with Jump Struts (rules/jump.ts), in pixels: an arm from every strut in the inner orbit
// reaching in, and once enough of them work, a tesseract turning where they point (Tijmen 2026-12-25: "maybe a tesseract",
// then "a ring world and you jump-gate struts in inner orbit allowing for ships in the middle to do long jumps"). Pure
// but for the last function; planet.ts puts it on the page and jumpfx.ts sends the ships off from it.

/** Frames of the idle animation: the tesseract makes a quarter turn in it, after which it looks the same again. */
export const HUB_FRAMES = 32;
/** One strut's arm: the angle it stands at on screen, and whether it works. */
export interface Arm { a: number; on: boolean }

type RGB = [number, number, number];
type Dot = [RGB, number] | null;
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE = rgb("#ffffff"), EDGE = rgb("#161826"), DARK = rgb("#3a3e52"), STEEL = rgb("#8a90a4"), LIGHT = rgb("#d4d8e2"), OFF = rgb("#ff4848");
/** The tesseract's colours from its inside out: what is far in the fourth dimension is small and hot, what is near big and cold. */
const HEAT = ["#fff0a8", "#ffae3a", "#e0607a", "#6a78e8", "#6cc8f8", "#d8f6ff"].map(rgb);

// ------------------------------------------------------------------ the tesseract
interface Corner { x: number; y: number; z: number; w: number }
interface Shape { edges: [Corner, Corner, number][]; faces: { at: Corner[]; w: number }[]; corners: Corner[] }
/** The tesseract in frame `f`, about 1 from its middle to its corners: turned a quarter through the fourth dimension (its
 *  inner cube comes out through its outer one) and a quarter in our own three, drawn smaller the farther off it is. */
function tesseract(f: number): Shape {
  const t = (f / HUB_FRAMES) * (Math.PI / 2), c = Math.cos(t), s = Math.sin(t), [cl, sl, cr, sr] = [Math.cos(0.55), Math.sin(0.55), Math.cos(0.3), Math.sin(0.3)];
  const corners = Array.from({ length: 16 }, (_, i): Corner => {
    const [x, y, z, w] = [1, 2, 4, 8].map((b) => (i & b ? 1 : -1)), X = x * c - z * s, Z = x * s + z * c, Y = y * c - w * s, W = y * s + w * c;
    const y1 = Y * cl - Z * sl, z1 = Y * sl + Z * cl, k = 0.92 / (2.9 - W);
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
/** A colour for a place in the fourth dimension (-1.4 .. 1.4), in steps. */
const heat = (w: number) => HEAT[Math.max(0, Math.min(5, Math.floor(((w + 1.45) / 2.9) * 6)))];
const inFace = (at: Corner[], x: number, y: number) => {
  let side = 0;
  for (let i = 0; i < 4; i++) { const a = at[i], b = at[(i + 1) % 4], k = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)); if (k && side && k !== side) return false; side ||= k; }
  return true;
};
/** One point of it; `line` is half an edge's width. */
function core(shape: Shape, x: number, y: number, line: number): Dot {
  const r = Math.hypot(x, y);
  if (shape.corners.some((q) => Math.max(Math.abs(q.x - x), Math.abs(q.y - y)) < line * 1.6)) return [WHITE, 255];
  let edge: Dot = null;
  for (const [a, b] of shape.edges) {
    const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
    if (Math.hypot(a.x + dx * k - x, a.y + dy * k - y) < line) edge = [heat(a.w + (b.w - a.w) * k), 255]; // sorted: the nearest is last
  }
  if (edge) return edge;
  // see-through sides, thicker toward the hot middle, and the glow of it all
  let c: RGB = HEAT[1], a = r < 0.17 ? 0.6 : r < 0.29 ? 0.35 : r < 0.42 ? 0.16 : r < 0.58 ? 0.07 : 0;
  for (const face of shape.faces) if (inFace(face.at, x, y)) { const k = face.w < -0.5 ? 0.3 : face.w < 0.3 ? 0.13 : 0.07; c = mix(c, heat(face.w), k / (a + k)); a += k * (1 - a); }
  return a > 0 ? [c, a * 255] : null;
}
/** The tesseract's pixels in a frame: n×n RGBA, filling it. */
export function corePixels(n: number, frame: number): Uint8ClampedArray {
  const shape = tesseract(frame), line = Math.max(0.018, 1.2 / n);
  return draw(n, (x, y) => core(shape, x / (n / 2), y / (n / 2), line));
}

// ------------------------------------------------------------------ the arms
/** The arms' pixels: n×n RGBA round the middle. Each runs from `from` pixels out in to `to`: a lattice mast on a broad foot
 *  that ends in a lamp, red while the strut doesn't work. With the way `open` its beam goes on into the middle. */
export function armPixels(n: number, arms: readonly Arm[], from: number, to: number, open: boolean): Uint8ClampedArray {
  return draw(n, (x, y) => {
    for (const { a, on } of arms) {
      const d = x * Math.cos(a) + y * Math.sin(a), side = Math.abs(y * Math.cos(a) - x * Math.sin(a)), up = from - d; // along it, beside it, up from its foot
      if (d < 0 || up < 0) continue;
      if (d < to) { if (open && on && side < 0.8 && d > to * 0.5) return [HEAT[Math.floor(d / 2) % 2 ? 4 : 5], 170]; continue; }
      if (d < to + 4) { if (side < 2.6) return side < 1.4 ? [on ? (open ? WHITE : HEAT[4]) : OFF, 255] : [EDGE, 255]; continue; }
      const half = up < 4 ? 6 - up * 0.5 : 3.4;
      if (side > half + 1) continue;
      if (side > half) return [EDGE, 255];
      // two rails with cross braces between them
      if (side > half - 1.2) return [up < 4 ? STEEL : LIGHT, 255];
      const step = Math.floor(up) % 6;
      return [step < 1 || up < 3 ? STEEL : DARK, step < 1 || up < 3 ? 255 : 210];
    }
    return null;
  });
}

function draw(n: number, at: (x: number, y: number) => Dot): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const p = at(i + 0.5 - n / 2, j + 0.5 - n / 2);
    if (p) out.set([...p[0], p[1]], (j * n + i) * 4);
  }
  return out;
}

const urls = new Map<string, string>();
/** An n×n picture as an image, drawn once per key. */
export function hubUrl(key: string, n: number, pixels: () => Uint8ClampedArray): string {
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(pixels()), n, n), 0, 0);
  if (urls.size > 300) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
/** The tesseract n pixels wide as it looks now. */
export const coreUrl = (n: number, now: number) => { const f = Math.floor(now / 120) % HUB_FRAMES; return hubUrl(`core${n},${f}`, n, () => corePixels(n, f)); };
