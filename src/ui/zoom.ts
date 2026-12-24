// Zoom and pan with the mouse wheel, a trackpad pinch, two fingers, or a drag; + and - zoom about the middle.
// Zooming on past a view's limit goes a level: out of a planet to its system, out of a system to the galaxy;
// into a system on the galaxy map, into a world you can open on the system map.
import { sysOf } from "../rules/galaxy.ts";
import { clampPan, MAX_ZOOM, NO_PUSH, push, pushed, wheelFactor, zoomAt } from "./cam.ts";
import type { Push } from "./cam.ts";
import { cams, setCam, settle, stageBox } from "./camera.ts";
import { sfx } from "./fx.ts";
import { systemXY } from "./galaxy.ts";
import { openGate, openPlanet, showSystem } from "./input.ts";
import { closeMenu } from "./menu.ts";
import { render } from "./render.ts";
import { gateOpen, ui } from "./state.ts";
import { planetPos, renderSystem } from "./system.ts";
import { $, galaxySvg, sysSvg } from "./util.ts";

const wrap = $("planet-wrap");
/** The heads-up panels over the map keep their own wheel and clicks. */
const onHud = (e: Event) => !!(e.target as Element).closest?.("#crumbs, #toasts");

let pressure: Push = NO_PUSH;
/** After a level change, a trackpad's coasting wheel events mustn't carry on to the level after: wait for a pause. */
let quietFrom = 0, lastWheel = 0;
const QUIET = 180, QUIET_MAX = 1500;

/** Zoom by factor f about the screen point (cx, cy); past the limit, build up a push and then change level. */
function zoomBy(f: number, cx: number, cy: number) {
  const now = performance.now();
  if (quietFrom) {
    const calm = now - lastWheel > QUIET || now - quietFrom > QUIET_MAX;
    lastWheel = now;
    if (!calm) return;
    quietFrom = 0;
  }
  lastWheel = now;
  settle();
  const v = ui.view, c = cams[v], box = stageBox(), max = MAX_ZOOM[v];
  const atOut = f < 1 && c.z <= 1.0001, atIn = f > 1 && c.z >= max - 0.0001;
  if (atOut || atIn) {
    // going down into a world takes less of a push than climbing out (Tijmen: zooming down to a planet should come sooner)
    pressure = push(pressure, atOut ? -1 : 1, Math.abs(Math.log(f)) * (atIn && v === "system" ? 6 : 2.2), now);
    if (pushed(pressure)) { pressure = NO_PUSH; if (atOut ? levelOut() : levelIn(cx, cy)) { quietFrom = now; render(); } }
    return;
  }
  pressure = NO_PUSH;
  if (ui.menu) { closeMenu(); render(); } // the menu stands where it was opened, which no longer fits
  setCam(clampPan(zoomAt(c, f, cx - box.cx, cy - box.cy, max), box.side));
  if (v === "system") renderSystem(); // bodies keep near their size on screen as the orbits spread (system.ts bodyK)
}

/** Out a level: planet to its system, system to the galaxy. */
function levelOut() {
  closeMenu();
  if (ui.view === "planet" && ui.colony !== null) { showSystem(sysOf(ui.colony)); sfx.click(); return true; }
  if (gateOpen() !== null) { showSystem(ui.at); sfx.click(); return true; }
  if (ui.view === "system") { ui.view = "galaxy"; ui.gsel = ui.at; sfx.click(); return true; }
  return false;
}

/** The view point (1000 units) under a screen point, on a map's SVG. */
function viewPoint(el: SVGSVGElement, cx: number, cy: number): [number, number] | null {
  const m = el.getScreenCTM();
  if (!m) return null;
  const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
  return [p.x, p.y];
}
/** The nearest of `pts` to view point u within reach, or null. */
function nearest(pts: [number, [number, number]][], u: [number, number] | null, reach: number) {
  if (!u) return null;
  let best: number | null = null, bd = reach;
  for (const [k, [x, y]] of pts) { const d = Math.hypot(x - u[0], y - u[1]); if (d < bd) { bd = d; best = k; } }
  return best;
}

/** In a level, toward what's under the cursor (or nearest it): a system on the galaxy map, a world on the system map. */
function levelIn(cx: number, cy: number) {
  const hit = document.elementFromPoint(cx, cy);
  if (ui.view === "galaxy") {
    const el = hit?.closest("[data-gsys]");
    const s = el ? Number(el.getAttribute("data-gsys"))
      : nearest(ui.empire.galaxy.systems.map((_, k) => [k, systemXY(k)]), viewPoint(galaxySvg, cx, cy), 80);
    if (s === null) return false;
    if (!ui.empire.known.includes(s)) { ui.gsel = s; render(); return false; } // unsurveyed: nothing to open, but show it
    closeMenu(); showSystem(s); sfx.click();
    return true;
  }
  if (ui.view === "system") {
    if (gateOpen() !== null) return false;
    const j = hit?.closest("[data-jump]");
    if (j && openGate(Number(j.getAttribute("data-jump")))) { sfx.click(); return true; }
    const el = hit?.closest("[data-planet]");
    const k = el ? Number(el.getAttribute("data-planet"))
      : nearest(ui.sys.planets.map((p, k) => [k, p.kind === "belt" ? [-1e9, -1e9] : planetPos(k)]), viewPoint(sysSvg, cx, cy), 60);
    if (k === null) return false;
    openPlanet(k); // your colony, or a rival's you can see; anything else is just picked
    if ((ui.view as string) !== "planet") { render(); return false; }
    return true;
  }
  return false;
}

wrap.addEventListener("wheel", (e) => {
  if (onHud(e)) return;
  e.preventDefault();
  // lines (Firefox) to pixels; a trackpad pinch arrives as a wheel with Ctrl held and small steps
  const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * (e.ctrlKey ? 4 : 1);
  zoomBy(wheelFactor(dy), e.clientX, e.clientY);
}, { passive: false });

// ------------------------------------------------------------------ drag to pan, two fingers to pinch
const touches = new Map<number, [number, number]>();
let drag: { x: number; y: number; cam: { x: number; y: number }; moved: boolean } | null = null;
let pinch = 0, swallowClick = false;
const DRAG_PX = 6;

wrap.addEventListener("pointerdown", (e) => {
  if (onHud(e) || (e.button !== 0 && e.button !== 1)) return;
  if (e.button === 1) e.preventDefault(); // no autoscroll
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; return; }
  settle();
  const c = cams[ui.view];
  drag = { x: e.clientX, y: e.clientY, cam: { x: c.x, y: c.y }, moved: false };
});
window.addEventListener("pointermove", (e) => {
  if (!touches.has(e.pointerId)) return;
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (touches.size === 2 && pinch) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d > 0) zoomBy(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = d;
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
  if (!drag.moved) { drag.moved = true; wrap.classList.add("panning"); if (ui.menu) { closeMenu(); render(); } }
  const c = cams[ui.view];
  setCam(clampPan({ z: c.z, x: drag.cam.x + dx, y: drag.cam.y + dy }, stageBox().side));
});
const lift = (e: PointerEvent) => {
  if (!touches.delete(e.pointerId)) return;
  if (touches.size < 2) pinch = 0;
  if (drag?.moved) swallowClick = true;
  if (touches.size === 0) { drag = null; wrap.classList.remove("panning"); }
};
window.addEventListener("pointerup", lift);
window.addEventListener("pointercancel", lift);
// a drag ends in a click on whatever is under it: that click was the end of a pan, not a pick
wrap.addEventListener("click", (e) => { if (swallowClick) { swallowClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
wrap.addEventListener("pointerdown", () => { swallowClick = false; }, true);

// + and - zoom about the middle of the view (and on past the limits, like the wheel)
document.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey || ui.research) return;
  if (e.key !== "+" && e.key !== "=" && e.key !== "-") return;
  const box = stageBox();
  zoomBy(e.key === "-" ? 1 / 1.35 : 1.35, box.cx, box.cy);
});
