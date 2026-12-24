// The jump gate as a thing you can see: a ring habitat with nothing built on it, drawn pixel by pixel (pure: pixels in,
// no DOM but the last function), and the way ships take through it (Tijmen 2026-12-24: "special building free ringworld?
// Were ships must travel trough it, from out side orbit to inside, to the other gateway point"). Everything is in ring
// units: 1 is the ring's outer edge, and the opening faces the star, so ships come straight out to it. The system map draws
// it small, the gate's own view (gates.ts) big.

/** What stands at a jump point: a ring, a ring being built (`built` of it done), or only the small exit a gate at the far
 *  end opens here. */
export type GateKind = "ring" | "exit";
export type GateLook = "habitat" | "crown" | "twin";
export const GATE_LOOK: GateLook = "habitat";
/** Frames of the idle animation (the light in the middle turns, lamps run round the ring). */
export const GATE_FRAMES = 8;
/** The orbit outside the ring where ships line up, the one inside it, and the light in the middle they leave through. */
export const OUTSIDE = 1.35, INSIDE = 0.55, CORE = 0.3;

type RGB = [number, number, number];
const rgb = (hex: string): RGB => { const n = parseInt(hex.slice(1, 7), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mul = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const HULL = ["#20263f", "#3a4268", "#5a6494", "#8c98c8", "#d4dcf4"].map(rgb);
const FUEL = rgb("#c78bff"), DEEP = rgb("#3b1f6e"), WHITE = rgb("#ffffff");
const TAU = 2 * Math.PI, OPEN = 0.17;
/** An angle folded to -PI..PI. */
const fold = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One point of the ring's metal: its colour (null: open space). `r` from the middle, `t` the angle from the opening. */
function metal(look: GateLook, r: number, t: number, frame: number, color: RGB, px: number): RGB | null {
  const off = Math.abs(t), turn = (t + Math.PI) / TAU;
  if (look === "crown") { // eight teeth pointing in, held apart by a thread of light
    if (r > 1 || r < 0.6) return null;
    const k = Math.floor(turn * 8), mid = Math.abs(turn * 8 - k - 0.5) / 8 * TAU, half = 0.06 + ((r - 0.6) / 0.4) ** 1.4 * 0.25;
    if (mid < half) return r > 1 - px * 1.2 ? HULL[4] : r < 0.6 + px * 2 ? (k % 4 === frame % 4 ? WHITE : FUEL) : mid < px / r ? color : mid > half - px * 1.2 ? HULL[1] : HULL[r > 0.86 ? 3 : 2];
    return off > OPEN && Math.abs(r - 0.9) < px * 0.6 ? mul(FUEL, 0.8) : null;
  }
  const plates = 24, k = Math.floor(turn * plates), seam = Math.abs(turn * plates - Math.round(turn * plates)) / plates * TAU * r < px * 0.5;
  if (off < OPEN) return null;
  const jamb = off < OPEN + 0.075;
  if (look === "twin") { // two thin rings on struts, lamps running against each other
    if (r > 1 || r < 0.72) return null;
    if (jamb) return r > 0.97 || r < 0.75 ? WHITE : color;
    if (r > 0.92) return k % 6 === frame % 6 && !seam ? color : r > 1 - px * 1.2 ? HULL[4] : seam ? HULL[1] : HULL[2];
    if (r < 0.79) return (plates - k) % 6 === frame % 6 && !seam ? FUEL : r < 0.72 + px ? HULL[4] : HULL[2];
    return k % 2 === 0 && seam ? HULL[3] : null;
  }
  // a ring habitat with bare plates: rim outside, a lit stripe in its builder's colour, the glow of the core on the inside
  if (r > 1 || r < 0.76) return null;
  if (jamb) return r > 0.97 || r < 0.79 ? WHITE : color;
  if (r > 1 - px * 1.2) return HULL[4];
  if (r > 0.95) return HULL[seam ? 1 : 3];
  if (r < 0.76 + px * 1.2) return FUEL;
  if (Math.abs(r - 0.87) < Math.max(px * 0.6, 0.012)) return k % 4 === frame % 4 ? WHITE : color;
  return seam ? HULL[0] : HULL[(k + (r > 0.87 ? 1 : 0)) % 2 ? 2 : 1];
}
/** The light in the middle: a slow violet whirl. */
function core(x: number, y: number, r: number, size: number, frame: number): RGB | null {
  if (r > size) return null;
  const v = Math.sin(3 * Math.atan2(y, x) + (r / size) * 6 - (frame / GATE_FRAMES) * TAU) + (0.5 - r / size) * 0.9;
  return v > 1.05 ? WHITE : v > 0.35 ? FUEL : v > -0.4 ? mul(FUEL, 0.6) : DEEP;
}

/** A gate's pixels: n×n RGBA, the ring's outer edge `R` pixels from the middle, the way out of the system at `angle`. */
export function gatePixels(n: number, R: number, angle: number, color: string, frame: number, kind: GateKind = "ring", built = 1, look: GateLook = GATE_LOOK): Uint8ClampedArray {
  const out = new Uint8ClampedArray(n * n * 4), own = rgb(color), px = 1 / R, open = angle + Math.PI;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 - n / 2) / R, y = (j + 0.5 - n / 2) / R, r = Math.hypot(x, y), t = fold(Math.atan2(y, x) - open);
    let c: RGB | null, a = 255;
    if (kind === "exit") {
      // four buoys round a fainter light
      const q = fold(4 * (t - Math.PI / 4)) / 4;
      c = Math.abs(r - 0.45) < Math.max(0.06, px) && Math.abs(q) * r < Math.max(0.06, px * 0.9) ? (Math.abs(r - 0.45) < 0.03 ? own : HULL[3]) : core(x, y, r, CORE * 0.75, frame);
      if (r < CORE) a = 170;
    } else {
      c = metal(look, r, t, frame, own, px);
      if (c) c = mul(c, 0.82 + 0.18 * Math.cos(t)); // lit from the star
      if (built < 1) {
        // it closes from the opening round both ways; what is still to come is a dotted outline
        if (c && Math.abs(t) > OPEN + built * (Math.PI - OPEN)) { c = (i + j) % 3 === 0 ? HULL[2] : null; a = 120; }
      } else c ??= core(x, y, r, CORE, frame);
    }
    if (!c) continue;
    const o = (j * n + i) * 4;
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = a;
  }
  return out;
}

const smooth = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };
const at = (angle: number, r: number, t: number): [number, number] => [Math.cos(angle + Math.PI + t) * r, Math.sin(angle + Math.PI + t) * r];
/** Where a ship is on its way through (ring units from the middle), `f` 0..1. In: from the outside orbit through the opening,
 *  round the inside and into the light; out: the same the other way, on the other side of the opening. */
export function through(angle: number, way: "in" | "out", f: number): [number, number] {
  const u = way === "in" ? f : 1 - f, side = way === "in" ? 1 : -1;
  const r = u < 0.45 ? OUTSIDE + (INSIDE - OUTSIDE) * (u / 0.45) : INSIDE * (1 - smooth((u - 0.7) / 0.3));
  return at(angle, r, side * (0.06 + 2 * smooth((u - 0.4) / 0.5)));
}
/** The last stretch to a gate as its own view shows it, `f` 0..1: in from the star's side, then along the outside orbit to
 *  the opening ("in"), or the same way back ("out", f runs from the opening out). */
export function outside(angle: number, way: "in" | "out", f: number): [number, number] {
  const u = way === "in" ? f : 1 - f, side = way === "in" ? 1 : -1;
  return at(angle, OUTSIDE + 0.9 * (1 - smooth(u / 0.55)), side * (0.06 + 1.3 * (1 - smooth(u))));
}

const urls = new Map<string, string>();
/** A gate as an image, remembered. */
export function gateUrl(n: number, R: number, angle: number, color: string, frame: number, kind: GateKind = "ring", built = 1, look: GateLook = GATE_LOOK): string {
  const deg = Math.round((angle * 180) / Math.PI), key = [n, R, deg, color, frame, kind, built.toFixed(2), look].join();
  let url = urls.get(key);
  if (url) return url;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(gatePixels(n, R, (deg * Math.PI) / 180, color, frame, kind, built, look)), n, n), 0, 0);
  if (urls.size > 600) urls.clear();
  urls.set(key, (url = c.toDataURL()));
  return url;
}
