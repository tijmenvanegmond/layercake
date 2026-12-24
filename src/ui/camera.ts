// The camera over the stage: zoom and pan per view, and the zoom-in / zoom-out between galaxy, system and planet.
// It moves the whole stage (maps, pixel ring, effects, shows) with the CSS `scale` and `translate` properties, so
// everything inside keeps its own 1000-unit view and hit testing still works; screen shake uses `transform`, apart.
import { planetOf, sysOf, idxOf } from "../rules/galaxy.ts";
import { bodyOfClass } from "../rules/engine.ts";
import { between, clampPan, MAX_ZOOM, REST } from "./cam.ts";
import type { Cam, View } from "./cam.ts";
import { systemXY } from "./galaxy.ts";
import { jumpXY, MAP_R, VIEW_R } from "./gates.ts";
import { gateOpen, ui } from "./state.ts";
import { planetPos, drawnR } from "./system.ts";
import { $, ringZoom } from "./util.ts";

export const cams: Record<View, Cam> = { galaxy: { ...REST }, system: { ...REST }, planet: { ...REST } };
let anim: { from: Cam; to: Cam; t0: number; ms: number; fade: boolean } | null = null;
/** Where the next render's camera should end up: centred on point u of a view (its 1000 units), zoomed to z. */
let focus: { view: View; u: [number, number]; z: number } | null = null;
/** Zoom to: on the next render, the camera glides to centre point u of view v (the view itself is set by the caller). */
export function focusOn(v: View, u: [number, number], z: number) { focus = { view: v, u, z: Math.min(MAX_ZOOM[v], Math.max(1, z)) }; }
function focusCam(f: NonNullable<typeof focus>, side: number): Cam {
  const k = baseOf(f.view) * f.z * side / 1000;
  return clampPan({ z: f.z, x: -(f.u[0] - 500) * k, y: -(f.u[1] - 500) * k }, side);
}
const MS = 420;

/** The stage's middle on screen and its view square's side, in CSS pixels (untransformed: from the wrap around it). */
export function stageBox() {
  const r = $("planet-wrap").getBoundingClientRect(), w = r.width - 8, h = r.height - 8;
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, side: Math.max(1, Math.min(w, h)) };
}
/** The view's own scale before the camera: bigger planets draw as bigger rings (a ring habitat sizes itself: util ringInv). */
export const baseOf = (v: View) => (v === "planet" && bodyOfClass(ui.state.planetClass) !== "ring" ? ringZoom(ui.state.blocks.length) : 1);
/** Where view point u (in the view's 1000 units) is on screen, from the stage's middle, under camera c. */
function onScreen(v: View, u: [number, number], c: Cam, side: number): [number, number] {
  const k = baseOf(v) * c.z * side / 1000;
  return [c.x + (u[0] - 500) * k, c.y + (u[1] - 500) * k];
}

export const moving = () => anim !== null;
/** The planet camera's zoom once it has settled (the pixel ring draws sharper when zoomed in). */
export const ringDetail = () => (anim || ui.view !== "planet" ? 1 : Math.min(2.5, Math.round(cams.planet.z * 2) / 2));

/** Set the camera in view and show it (stops any zoom between levels). */
export function setCam(c: Cam) {
  if (anim) anim = null;
  cams[ui.view] = c;
  apply();
}
/** Jump to the end of a zoom between levels (a wheel or drag takes over from there). */
export function settle() { if (anim) { cams[ui.view] = anim.to; anim = null; apply(); } }

function apply() {
  const stage = $("stage"), c = cams[ui.view], s = baseOf(ui.view) * c.z;
  const sc = Math.abs(s - 1) < 1e-4 ? "" : s.toFixed(4), tr = c.x || c.y ? `${c.x.toFixed(1)}px ${c.y.toFixed(1)}px` : "";
  if (stage.style.scale !== sc) stage.style.scale = sc;
  if (stage.style.translate !== tr) stage.style.translate = tr;
  // the stars behind drift a little with the pan
  const bg = c.x || c.y ? `calc(50% + ${(c.x * 0.06).toFixed(1)}px) calc(50% + ${(c.y * 0.06).toFixed(1)}px)` : "";
  const wrap = $("planet-wrap");
  if (wrap.style.backgroundPosition !== bg) wrap.style.backgroundPosition = bg;
}

function step(now: number) {
  if (!anim) return;
  const t = (now - anim.t0) / anim.ms;
  cams[ui.view] = t >= 1 ? anim.to : between(anim.from, anim.to, t);
  if (anim.fade) $("stage").style.opacity = t >= 1 ? "" : String(Math.min(1, 0.15 + t * 1.6));
  if (t >= 1) anim = null;
  apply();
  if (anim) requestAnimationFrame(step);
}

const keyOf = () => (ui.view === "planet" ? `planet:${ui.colony}` : ui.view === "system" ? `system:${ui.at}${gateOpen() === null ? "" : `:${gateOpen()}`}` : "galaxy");
let shown = "";
const LEVEL: Record<View, number> = { galaxy: 0, system: 1, planet: 2 };
/** How big the inner view's subject is in its own units: a ring's outer orbit, a system's outer edge. */
const SUBJECT: Record<View, number> = { galaxy: 500, system: 480, planet: 470 };

/** Called on every render: when the view changed, the new one zooms in from (or out to) where it sits in the old. */
export function syncCamera() {
  const key = keyOf();
  const f = focus && focus.view === ui.view ? focus : null;
  focus = null;
  if (key === shown) {
    // zoom to something in the view already shown: glide there
    if (f) { anim = { from: cams[ui.view], to: focusCam(f, stageBox().side), t0: performance.now(), ms: MS, fade: !!anim?.fade }; requestAnimationFrame(step); }
    else if (!anim) apply();
    return;
  }
  const prev = shown;
  shown = key;
  if (!prev) { apply(); return; }
  const [pv, pidS] = prev.split(":") as [View, string?];
  const nv = ui.view, side = stageBox().side, old = cams[pv];
  const prevId = pidS === undefined || pidS === "null" ? null : Number(pidS);
  // the views left behind start from rest next time (the galaxy keeps its place: it's always the same map)
  const to: Cam = f ? focusCam(f, side) : nv === "galaxy" ? cams.galaxy : { ...REST };
  let from: Cam = { z: 0.94, x: 0, y: 0 };
  if (LEVEL[nv] > LEVEL[pv]) {
    // in: start as small as the thing was in the old view, where it was on screen
    const at = anchorIn(pv, nv, prevId);
    if (at) {
      const [x, y] = onScreen(pv, at.u, old, side), r = at.r * baseOf(pv) * old.z;
      from = { z: Math.max(0.03, Math.min(0.9, r / (SUBJECT[nv] * baseOf(nv)))), x, y };
    }
  } else if (nv === "system" && pv === "system" && prevId === ui.at) {
    // to a gate from the map of its system (the ring grows from where it stands), or back
    const n = gateOpen(), g = prev.split(":")[2], at = jumpXY(ui.at, n ?? Number(g)), k = MAP_R / VIEW_R;
    if (n !== null && g === undefined) { const [x, y] = onScreen(pv, at, old, side); from = { z: k * old.z, x, y }; }
    else if (n === null) { const z = Math.min(8, 1 / k), [x, y] = onScreen(nv, at, { z, x: 0, y: 0 }, side); from = { z, x: -x, y: -y }; }
  } else if (LEVEL[nv] < LEVEL[pv] && prevId !== null) {
    // out: start zoomed in on where the old view sits in the new one, as big as it was
    const at = anchorOut(pv, nv, prevId);
    if (at) {
      const z = to.z * Math.max(1.5, Math.min(8, (SUBJECT[pv] * baseOf(pv) * old.z) / (at.r * baseOf(nv) * to.z)));
      const [ux, uy] = onScreen(nv, at.u, { z, x: 0, y: 0 }, side);
      from = { z, x: old.x - ux, y: old.y - uy };
    }
  }
  if (pv !== "galaxy") cams[pv] = { ...REST };
  cams[nv] = from;
  anim = { from, to, t0: performance.now(), ms: MS, fade: true };
  $("stage").style.opacity = "0.15";
  apply();
  requestAnimationFrame(step);
}

/** Going in: where the new view's subject is drawn in the old view (point and radius, in the old view's units). */
function anchorIn(pv: View, nv: View, prevId: number | null): { u: [number, number]; r: number } | null {
  if (pv === "galaxy") return { u: systemXY(nv === "system" ? ui.at : sysOf(ui.colony ?? 0)), r: 11 };
  if (pv === "system" && ui.colony !== null && sysOf(ui.colony) === ui.at && prevId === ui.at) {
    const k = idxOf(ui.colony), p = planetOf(ui.empire.galaxy, ui.colony);
    return p ? { u: planetPos(k), r: drawnR(p) } : null;
  }
  return null;
}
/** Going out: where the old view's subject (system s, or the planet with id `id`) is drawn in the new view. */
function anchorOut(pv: View, nv: View, id: number): { u: [number, number]; r: number } | null {
  const s = pv === "planet" ? sysOf(id) : id;
  if (nv === "galaxy") return { u: systemXY(s), r: 11 };
  const p = planetOf(ui.empire.galaxy, id);
  return pv === "planet" && s === ui.at && p ? { u: planetPos(idxOf(id)), r: drawnR(p) } : null;
}
