// The camera's arithmetic, kept free of the DOM so it can be tested: zoom about a point, keep the view in reach,
// ease between two cameras, and the "push" that carries a zoom past its limit on to the next level.
// A camera is a zoom (1 = the view at rest) and a pan in screen pixels, both about the middle of the stage.

export interface Cam { z: number; x: number; y: number }
export const REST: Cam = { z: 1, x: 0, y: 0 };
export type View = "galaxy" | "system" | "planet";
/** How far each view zooms in. None zooms out past rest: further out is the next level up. */
export const MAX_ZOOM: Record<View, number> = { galaxy: 4, system: 2.2, planet: 4 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Zoom by factor f about the point (ax, ay), in pixels from the stage's middle: that point stays under the cursor. */
export function zoomAt(c: Cam, f: number, ax: number, ay: number, max: number): Cam {
  const z = clamp(c.z * f, 1, max), k = z / c.z;
  return { z, x: ax - k * (ax - c.x), y: ay - k * (ay - c.y) };
}

/** Keep the middle of the view within reach: the further in, the further it may move. `side` is the view's size in pixels. */
export function clampPan(c: Cam, side: number): Cam {
  const lim = side * Math.max(0.15, 0.5 * c.z - 0.3);
  return { z: c.z, x: clamp(c.x, -lim, lim), y: clamp(c.y, -lim, lim) };
}

/** A square-or-less part of a picture `size` pixels wide: its corner, width and height, in those pixels. */
export interface Crop { x: number; y: number; w: number; h: number }
/** The part of the view on screen under camera c, in fractions of the view's square (0..1 across it): `k` is the view's
 *  whole scale (its own times the zoom), `side` its square and `w`, `h` the window it shows through, in screen pixels. */
export function inView(c: Cam, k: number, side: number, w: number, h: number) {
  const at = (px: number) => 0.5 + px / (k * side);
  return { x0: at(-w / 2 - c.x), x1: at(w / 2 - c.x), y0: at(-h / 2 - c.y), y1: at(h / 2 - c.y) };
}
/** Room drawn round the part in view, as a share of it, so a short pan needs no new picture. */
const ROOM = 0.15, GRID = 64;
/** Which part of a picture `size` pixels wide to draw so that `v` is covered. Keeps `old` while it still covers it without
 *  being far too big; the edges sit on a grid of 64 pixels so the canvas isn't resized at every step. */
export function cropTo(v: ReturnType<typeof inView>, size: number, old: Crop | null): Crop {
  const px = (t: number) => clamp(t, 0, 1) * size;
  const [x0, x1, y0, y1] = [px(v.x0), px(v.x1), px(v.y0), px(v.y1)];
  const span = (a: number, b: number): [number, number] => {
    const room = (b - a) * ROOM, lo = Math.max(0, Math.floor((a - room) / GRID) * GRID);
    return [lo, Math.max(1, Math.min(size, Math.ceil((b + room) / GRID) * GRID) - lo)];
  };
  const [x, w] = span(x0, x1), [y, h] = span(y0, y1);
  if (old && old.x <= x0 && old.y <= y0 && old.x + old.w >= x1 && old.y + old.h >= y1 && old.w * old.h <= 1.5 * w * h) return old;
  return { x, y, w, h };
}

/** Partway (t from 0 to 1) from a to b, eased out; zoom moves evenly in log space, so a big zoom doesn't rush its start. */
export function between(a: Cam, b: Cam, t: number): Cam {
  const e = 1 - (1 - clamp(t, 0, 1)) ** 3;
  return { z: a.z * (b.z / a.z) ** e, x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
}

/** Zooming on past a limit builds up a push; once it is full, the view moves on a level. A pause or a turn empties it. */
export interface Push { dir: -1 | 0 | 1; amount: number; at: number }
export const NO_PUSH: Push = { dir: 0, amount: 0, at: 0 };
/** How long (ms) a push holds between wheel steps, and how much makes a level change (one mouse-wheel notch is ~0.4). */
export const PUSH = { hold: 450, full: 1 };
export function push(p: Push, dir: -1 | 1, amount: number, now: number): Push {
  const fresh = p.dir !== dir || now - p.at > PUSH.hold;
  return { dir, amount: (fresh ? 0 : p.amount) + amount, at: now };
}
export const pushed = (p: Push) => p.amount >= PUSH.full;

/** A wheel event's step as a zoom factor: about 1.2 per mouse notch; trackpad pinches (small deltas) zoom smoothly. */
export const wheelFactor = (deltaY: number) => Math.exp(-clamp(deltaY, -120, 120) * 0.0018);
