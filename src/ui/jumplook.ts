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
/** The ship itself, stretched and squeezed along its course. */
function ghost(j: JumpShow, frames: [scale: string, shift: number, opacity: number, offset?: number][], duration: number, delay: number) {
  const layer = fxLayer();
  if (!layer || !j.art) return;
  const s = 1.6 + 0.4 * j.size, w = j.art[0].length * s, h = j.art.length * s, deg = (j.dir * 180) / Math.PI;
  const g = el("g", { transform: `translate(${j.at[0]} ${j.at[1]}) rotate(${deg.toFixed(1)})` });
  const im = el("image", { href: spriteUrl(j.art, j.color), x: -w / 2, y: -h / 2, width: w, height: h, class: "px-ship", preserveAspectRatio: "none" });
  g.appendChild(im); layer.appendChild(g);
  im.animate(frames.map(([scale, shift, opacity, offset]) => ({ transform: `translateX(${shift}px) scale(${scale})`, opacity, ...(offset === undefined ? {} : { offset }) })),
    { duration, delay, easing: "ease-in", fill: "both" }).onfinish = () => g.remove();
}
/** A white core that flares and dies. */
function core(j: JumpShow, r: number, delay: number, tint = "#ffffff") {
  for (const [s, c, d] of [[r * 2, tint, 0], [r * 1.1, "#ffffff", 40]] as const)
    square(j.at[0], j.at[1], s, c, [{ transform: "scale(.1)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: 0.25 }, { transform: "scale(.05)", opacity: 0 }], 420, delay + d);
}
/** Violet, as the fuel is. */
const FUEL = "#c78bff";

/** Drawn out into a line of light, gone with a flash; it comes in as the same line, snapping back into a ship
 *  (Tijmen's pick of three, 2026-12-24). */
function streak(j: JumpShow, delay: number) {
  const cx = Math.cos(j.dir), cy = Math.sin(j.dir), len = 110 * j.size, n = Math.round(24 * j.size), side = j.out ? 1 : -1;
  ghost(j, j.out ? [["1 1", 0, 1], ["1.3 .9", 4, 1, 0.35], ["7 .12", len * 0.6, 0]] : [["7 .12", -len * 0.6, 0], ["1.3 .9", -4, 1, 0.75], ["1 1", 0, 0]], 520, delay);
  for (let k = 0; k < n; k++) {
    const d = side * (k / n) * len, wob = k % 3 ? 0 : k % 2 ? 1.4 : -1.4, t = j.out ? k : n - k;
    square(j.at[0] + cx * d - cy * wob * PIX * j.size, j.at[1] + cy * d + cx * wob * PIX * j.size, PIX * (k % 3 ? 1.5 : 0.8) * Math.sqrt(j.size) * (1.25 - k / n), k % 3 === 0 ? j.color : k % 3 === 1 ? "#ffffff" : FUEL,
      [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: 0.2 }, { transform: "scale(.2)", opacity: 0 }], 520, delay + (j.out ? 170 : 0) + t * (170 / n));
  }
  core(j, 13 * j.size, delay + (j.out ? 190 : 300), FUEL);
}
/** Draw a jump on the overlay. */
export function playJump(j: JumpShow) {
  if (reduced) core(j, 10 * j.size, j.delay ?? 0, FUEL); else streak(j, j.delay ?? 0);
}
