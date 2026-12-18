// Ships glide on the planet view (Tijmen 2026-12-18 "ships should move through orbits"): a ship drawn somewhere else
// than last time slides there along its orbit (and up or down between orbits) instead of jumping. planet.ts tags each
// ship group with glideAttrs (where it is drawn, as radius and ring angle); after every render glide() finds the ones
// that moved and, for GLIDE_MS, draws them on the way with a transform (a turn round the planet's centre and a step
// in or out), redone every animation frame.
import { CX, CY, xy } from "./util.ts";

const GLIDE_MS = 700;
type Pos = { r: number; a: number };
const last = new Map<string, Pos>();
const moving = new Map<string, { from: Pos; to: Pos; t0: number }>();
let scope: string | null = null, root: Element | null = null, frame = 0;

/** The attributes that let glide() follow a ship group: its key (the same ship from render to render), radius, angle. */
export const glideAttrs = (key: string, r: number, a: number) => `data-g="${key}" data-r="${r.toFixed(1)}" data-a="${a.toFixed(4)}"`;

const turn = (d: number) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
/** Where a key is shown at time t: on its way, or where it was put. */
function shownAt(key: string, t: number): Pos | undefined {
  const m = moving.get(key);
  if (!m) return last.get(key);
  const k = Math.min(1, (t - m.t0) / GLIDE_MS), e = ease(k);
  return { r: m.from.r + (m.to.r - m.from.r) * e, a: m.from.a + turn(m.to.a - m.from.a) * e };
}

/** After the planet view is drawn (`view`: which planet): start a glide for every ship drawn somewhere new. */
export function glide(el: Element, view: string) {
  if (view !== scope) { scope = view; last.clear(); moving.clear(); }
  root = el;
  const t = performance.now(), seen = new Set<string>();
  for (const g of el.querySelectorAll<SVGElement>("[data-g]")) {
    const key = g.dataset.g!, to = { r: Number(g.dataset.r), a: Number(g.dataset.a) };
    seen.add(key);
    const m = moving.get(key);
    if (m && Math.abs(m.to.r - to.r) < 0.5 && Math.abs(turn(m.to.a - to.a)) < 1e-3) continue; // still on its way there
    const now = shownAt(key, t);
    if (now && (Math.abs(now.r - to.r) > 0.5 || Math.abs(turn(now.a - to.a)) > 1e-3)) moving.set(key, { from: now, to, t0: t });
    else moving.delete(key);
    last.set(key, to);
  }
  for (const k of [...last.keys()]) if (!seen.has(k)) { last.delete(k); moving.delete(k); }
  step();
}

function step() {
  cancelAnimationFrame(frame);
  if (!root || !moving.size) return;
  const t = performance.now();
  for (const g of root.querySelectorAll<SVGElement>("[data-g]")) {
    const key = g.dataset.g!, m = moving.get(key);
    if (!m) { g.removeAttribute("transform"); continue; }
    if (t - m.t0 >= GLIDE_MS) { moving.delete(key); g.removeAttribute("transform"); continue; }
    const p = shownAt(key, t)!, to = m.to;
    const [x0, y0] = xy(to.r, to.a), [x1, y1] = xy(p.r, to.a);
    g.setAttribute("transform", `rotate(${((turn(p.a - to.a) * 180) / Math.PI).toFixed(2)} ${CX} ${CY}) translate(${(x1 - x0).toFixed(1)} ${(y1 - y0).toFixed(1)})`);
  }
  if (moving.size) frame = requestAnimationFrame(step);
}
