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
