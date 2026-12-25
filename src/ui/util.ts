// Shared UI helpers: DOM access, number formatting, resource labels and the ring geometry.
import { HAPPY, LAYERS, RING_LAYERS } from "../rules/data.ts";
import type { LogEntry, Output } from "../rules/types.ts";
import { px } from "./icons.ts";
import { warpGeo } from "./warp.ts";

/** Labels for goods and for power (energy is a flow, not a good, but yields and previews still show it). */
export const RES_SHORT: Record<Output, string> = { minerals: "⛏", energy: "⚡", food: "🌾", alloys: "⚙", research: "🔬", fuel: "⛽" };
export const RES_COLOR: Record<Output, string> = { minerals: "#e0b070", energy: "#ffe066", food: "#8fe07a", alloys: "#c0c8e0", research: "#9fc4ff", fuel: "#c78bff" };
export const RES_NAME: Record<Output, string> = { minerals: "Minerals", energy: "Power", food: "Food", alloys: "Alloys", research: "Research", fuel: "Jump fuel" };

/** The entries of `now` that `was` didn't have, by what they say (a month worked out in the worker comes back as new
 *  objects, so the same entry is a different object). */
export function fresh(was: readonly LogEntry[] | undefined, now: readonly LogEntry[] | undefined): LogEntry[] {
  const key = (e: LogEntry) => `${e.tick} ${e.kind} ${e.text}`, left = new Map<string, number>();
  for (const e of was ?? []) left.set(key(e), (left.get(key(e)) ?? 0) + 1);
  return (now ?? []).filter((e) => { const n = left.get(key(e)) ?? 0; if (n) left.set(key(e), n - 1); return !n; });
}

export const $ = (id: string) => document.getElementById(id)!;
export const svg = $("planet") as unknown as SVGSVGElement;
export const sysSvg = $("system") as unknown as SVGSVGElement;
export const galaxySvg = $("galaxy") as unknown as SVGSVGElement;
/** Only touch the DOM when a panel's HTML actually changed (keeps hover states and animations alive). */
export const lastHtml = new Map<string, string>();
/** How long (ms) a focused dropdown or field holds its panel still, counted from when it took the focus or was last used. */
const HOLD_MS = 8000;
let focusedAt = 0;
for (const ev of ["focusin", "input", "keydown", "pointerdown"]) document.addEventListener(ev, () => { focusedAt = performance.now(); }, true);
export function setHtml(id: string, html: string) {
  if (lastHtml.get(id) === html) return;
  const el = $(id), active = document.activeElement;
  if (el.querySelector(".dragging")) return; // a knob is being dragged: redraw once it lets go
  // Someone is picking from a dropdown or typing here: wait, or the control would close and reset every month. Only
  // for a while: a dropdown closed without a pick keeps the focus, and the panel (build progress, stock) froze with it.
  if (active && el.contains(active) && (active.tagName === "SELECT" || active.tagName === "INPUT") && performance.now() - focusedAt < HOLD_MS) return;
  // Keep what was picked in the panel's controls across re-renders.
  const kept = [...el.querySelectorAll<HTMLSelectElement | HTMLInputElement>("select[id], input[id]")].map((c) => [c.id, c.value] as const);
  const open = new Set([...el.querySelectorAll<HTMLDetailsElement>("details[id]")].filter((d) => d.open).map((d) => d.id));
  lastHtml.set(id, html);
  el.innerHTML = px(html);
  for (const [cid, v] of kept) {
    const c = el.querySelector<HTMLSelectElement | HTMLInputElement>(`#${CSS.escape(cid)}`);
    if (c && (c.tagName !== "SELECT" || [...(c as HTMLSelectElement).options].some((o) => o.value === v))) c.value = v;
  }
  for (const id of open) { const d = el.querySelector<HTMLDetailsElement>(`#${CSS.escape(id)}`); if (d) d.open = true; }
}
// After a pick, let go of the dropdown so the panel can update again (setHtml keeps the picked value).
document.addEventListener("change", (ev) => { const t = ev.target as HTMLElement; if (t.tagName === "SELECT") t.blur(); });

export const fmt = (x: number) => (Math.abs(x) >= 100 ? Math.round(x).toString() : (Math.round(x * 10) / 10).toString());
/** A face for a colony's happiness (px() draws it): glad, so-so, or unhappy enough to breed unrest. */
export const moodFace = (h: number) => (h >= HAPPY.glad ? "😊" : h >= HAPPY.unrestBelow ? "😐" : "😠");
export const signed = (x: number) => `<span class="${x > 0 ? "pos" : x < 0 ? "neg" : "zero"}">${x > 0 ? "+" : ""}${fmt(x)}</span>`;

// ------------------------------------------------------------------ geometry
// Block 0 sits on the left. Orbit structures stack outward beyond each block's building band.
export const CX = 500;
export const CY = 500;
export const DEPOSIT_BAND = [150, 186] as const;
export const T0 = 190;
export const T_BASE = 24;
export const T_STEP = 16;
export const D_W = 50;
export const B_W = 46;
export const GAP = 4;
/** How big a ring of n blocks draws, relative to the biggest (32+ blocks fill the view): a 12-block world is 60%,
 *  a 6-block moon 48%. Not ring habitats: ringInv sizes those. */
export const ringZoom = (n: number) => (n < 12 ? 0.6 - 0.02 * (12 - n) : Math.min(1, 0.6 + (0.4 * (n - 12)) / 20));
/** Ring habitats are drawn inside out: radius r goes to inv - r, so the ground is the outer rim and faces in, and
 *  orbit (the hub) is in the middle. Everything radial goes through xy/pt/wedge/rad, so the whole view follows.
 *  inv grows with the segments (Tijmen 2026-12-11: small rings stretched their tiles): a ring of 6 has its rim at 290,
 *  one of 26 or more at 490, so a segment stays about as wide on screen whatever the ring's size. */
export const ringInv = (n: number) => Math.max(440, Math.min(640, 440 + (n - 6) * 10));
/** Screen radius of a ring habitat's inner face (the tops of its buildings) and of its hub. */
export const ringFace = () => warpGeo.inv - 334;
export const hubR = () => Math.min(72, ringFace() * 0.55);
export { warpGeo as geo } from "./warp.ts";
export const rad = (r: number) => (warpGeo.inv ? warpGeo.inv - r : r);
/** Degrees to turn a sprite at ring angle `a` so its top faces away from the ground. */
export const upright = (a: number) => ((a * 180) / Math.PI + (warpGeo.inv ? -90 : 90)).toFixed(1);
export const ORBIT_R0 = 402;
/** A ring habitat's two orbits (Tijmen 2026-12-16, readying rings for stellar constructs): low orbit is the INNER
 *  orbit, in the hollow over the ground that faces in (before rad(), r 356: 22 inside the tops of its buildings), and
 *  high orbit the OUTER one, past the rim (r 100: 50 past the hull). Troop ships wait further out still (layer 2). */
export const RING_INNER = 356, RING_OUTER = 100, RING_STEP = 50;
/** An orbit layer's radius before rad(): round a planet, or for a ring habitat in its hollow (0) or past its rim (1+). */
export const orbitRadius = (layer: number) => (warpGeo.inv ? (layer === 0 ? RING_INNER : RING_OUTER - (layer - 1) * RING_STEP) : ORBIT_R0 + layer * ORBIT_STEP);
/** The orbit layer at this distance from the centre on screen (inside the low orbit: high, where fleets park by
 *  default). On a ring habitat: anywhere in the hollow is the inner orbit, anywhere else the outer. */
export function layerAt(r: number): 0 | 1 {
  if (warpGeo.inv) return r <= ringFace() ? 0 : 1;
  return r >= ORBIT_R0 - ORBIT_STEP / 2 ? (Math.max(0, Math.min(1, Math.round((r - ORBIT_R0) / ORBIT_STEP))) as 0 | 1) : 1;
}
/** The orbit (and the block it is over) at a point of a planet view, or null off the orbits (on the ground, or far
 *  out): where right-clicking flies a colony ship or a survey drone (Tijmen 2026-12-19: "right click them from 1 to the
 *  other"). Planets only: ring habitats have no flying ships. */
export function orbitUnder(x: number, y: number, n: number): { layer: 0 | 1; block: number } | null {
  const r = Math.hypot(x - CX, y - CY);
  if (warpGeo.inv || r < ORBIT_R0 - ORBIT_STEP / 2 || r > ORBIT_R0 + ORBIT_STEP * 1.5) return null;
  const block = (((Math.round(((Math.atan2(y - CY, x - CX) - Math.PI) * n) / (2 * Math.PI)) % n) + n) % n);
  return { layer: layerAt(r), block };
}
/** An orbit layer's name where you are: a ring habitat's are inner and outer, a planet's low and high. */
export const layerName = (layer: number, short = false) =>
  warpGeo.inv ? (short ? RING_LAYERS[layer].short : RING_LAYERS[layer].name) : short ? LAYERS[layer].short : LAYERS[layer].name;
export const layerDesc = (layer: number) => (warpGeo.inv ? RING_LAYERS[layer].desc : LAYERS[layer].desc);
export const ORBIT_STEP = 60;
export type Layer = "terrain" | "district" | "building";
export function bands(height: number): Record<Layer, [number, number]> {
  const t1 = T0 + T_BASE + height * T_STEP, d1 = t1 + GAP + D_W;
  return { terrain: [T0, t1], district: [t1 + GAP, d1], building: [d1 + GAP, d1 + GAP + B_W] };
}
export const ang = (n: number, i: number) => Math.PI + (2 * Math.PI * i) / n;
export const xy = (r: number, a: number): [number, number] => [CX + rad(r) * Math.cos(a), CY + rad(r) * Math.sin(a)];
export const pt = (r: number, a: number) => xy(r, a).map((v) => v.toFixed(1)).join(",");

export function wedge(n: number, i: number, [r0, r1]: readonly [number, number]): string {
  const half = Math.PI / n, a = ang(n, i);
  const g0 = 2 / r0, g1 = 2 / r1; // ~2px gap between wedges at either edge
  return `M${pt(r1, a - half + g1)} A${rad(r1)},${rad(r1)} 0 0 1 ${pt(r1, a + half - g1)} `
    + `L${pt(r0, a + half - g0)} A${rad(r0)},${rad(r0)} 0 0 0 ${pt(r0, a - half + g0)} Z`;
}

export function labelClass(hex: string) {
  const v = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255);
  return lum < 120 ? "lbl light" : "lbl";
}
/** The side panel's tab strip, the same in every view: [id, label, hotkey], with a badge each ("!" warns). */
export function tabStrip<T extends string>(tabs: [T, string, string][], on: T, attr: string, badge: Partial<Record<T, string>>) {
  return tabs.map(([id, label, key]) => `<button ${attr}="${id}" class="${on === id ? "on" : ""}" title="${key}">${label.replace(/^(\S+) (.+)$/, `$1<span class="tl"> $2</span>`)}${badge[id] ? `<span class="badge ${badge[id] === "!" ? "warn" : ""}">${badge[id]}</span>` : ""}</button>`).join("");
}
