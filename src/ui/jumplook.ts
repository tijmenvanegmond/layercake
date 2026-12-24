// How a jump is drawn, in pixels on the effects overlay (fx.ts): a flash of its own colour where a ship goes out or comes in.
// Which ships jump, and where, is jumpfx.ts.
import { el, fxLayer, reduced } from "./fx.ts";
import { spriteUrl } from "./sprites.ts";

type Pt = [number, number];
/** One jump to draw: where, which way the ships go (radians), how big (1: a frigate), in or out. */
export interface JumpShow { at: Pt; dir: number; size: number; color: string; art?: string[]; out: boolean; delay?: number }

const PIX = 4;
/** A square pixel on the overlay that plays `frames` and goes. */
function square(x: number, y: number, s: number, fill: string, frames: Keyframe[], duration: number, delay: number, easing = "ease-out") {
  const layer = fxLayer();
  if (!layer) return;
  const c = el("rect", { x: x - s / 2, y: y - s / 2, width: s, height: s, fill, class: "fx-px" });
  layer.appendChild(c);
  c.animate(frames, { duration, delay, easing, fill: "both" }).onfinish = () => c.remove();
}
/** The ship itself, shrunk or grown on the spot. */
function ghost(j: JumpShow, frames: [scale: number, opacity: number, offset?: number][], duration: number, delay: number) {
  const layer = fxLayer();
  if (!layer || !j.art) return;
  const s = 1.6 + 0.4 * j.size, w = j.art[0].length * s, h = j.art.length * s, deg = (j.dir * 180) / Math.PI;
  const g = el("g", { transform: `translate(${j.at[0]} ${j.at[1]}) rotate(${deg.toFixed(1)})` });
  const im = el("image", { href: spriteUrl(j.art, j.color), x: -w / 2, y: -h / 2, width: w, height: h, class: "px-ship", preserveAspectRatio: "none" });
  g.appendChild(im); layer.appendChild(g);
  im.animate(frames.map(([scale, opacity, offset]) => ({ transform: `scale(${scale})`, opacity, ...(offset === undefined ? {} : { offset }) })),
    { duration, delay, easing: "ease-in", fill: "both" }).onfinish = () => g.remove();
}
const spin = (k: number, n: number) => (k / n) * Math.PI * 2;
/** A white core that flares and dies. */
function core(j: JumpShow, r: number, delay: number, tint = "#ffffff") {
  for (const [s, c, d] of [[r * 2, tint, 0], [r * 1.1, "#ffffff", 40]] as const)
    square(j.at[0], j.at[1], s, c, [{ transform: "scale(.1)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: 0.25 }, { transform: "scale(.05)", opacity: 0 }], 420, delay + d);
}
/** Violet, as the fuel is. */
const FUEL = "#c78bff";

/** Everything near is sucked in, then a flash and a square shockwave (Tijmen's pick of three, 2026-12-24). */
function shockwave(j: JumpShow, delay: number) {
  const n = Math.round(14 + 6 * j.size), r = 46 * j.size;
  if (j.out) for (let k = 0; k < n; k++) {
    const a = spin(k * 5, n) + k, d = r * (0.6 + ((k * 37) % 10) / 20);
    square(j.at[0], j.at[1], PIX * (k % 3 ? 1 : 1.6), k % 2 ? FUEL : j.color, [{ transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "translate(0,0)", opacity: 1 }], 380, delay + (k % 5) * 20, "ease-in");
  }
  const boom = delay + (j.out ? 420 : 0);
  ghost(j, j.out ? [[1, 1], [1, 1, 0.7], [0, 1]] : [[0, 0], [1.5, 1, 0.4], [1, 1]], 460, boom - (j.out ? 420 : 0));
  core(j, 17 * j.size, boom, FUEL);
  for (const [ring, c] of [[1, "#ffffff"], [0.7, FUEL], [0.45, j.color]] as const) for (let k = 0; k < 24; k++) {
    const a = spin(k, 24), m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.6, d = (r * ring) / m;
    square(j.at[0], j.at[1], PIX * (1 + 0.4 * j.size), c, [{ transform: "translate(0,0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px)`, opacity: 0 }], 620, boom + 40);
  }
}
/** Draw a jump on the overlay. */
export function playJump(j: JumpShow) {
  if (reduced) core(j, 10 * j.size, j.delay ?? 0, FUEL); else shockwave(j, j.delay ?? 0);
}
