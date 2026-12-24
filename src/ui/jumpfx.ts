// What a jump looks like: when ships jump on fuel (jump.ts) they vanish from their orbit and burst out over the far world
// at once, wherever either end is in view; ships that go through a jump gate flash there on the maps. Pixels, on the
// effects overlay (fx.ts). Reads two empires, never rules.
import type { Empire } from "../rules/empire.ts";
import { gated, idxOf, sysOf } from "../rules/galaxy.ts";
import { hullDef } from "../rules/logistics.ts";
import { jumpAngle, navSegs } from "../rules/nav.ts";
import { classOf, layerOf, tripOf } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { el, fxLayer, reduced, sfx } from "./fx.ts";
import { systemXY } from "./galaxy.ts";
import { galaxySpot, jumpXY, systemSpot } from "./movers.ts";
import { layerR } from "./planet.ts";
import { freighterRows, SHIP_ART, spriteUrl } from "./sprites.ts";
import { ui } from "./state.ts";
import { planetPos } from "./system.ts";
import { ang, xy } from "./util.ts";
import { holderColor } from "./war.ts";

type Pt = [number, number];
/** One jump to draw: where, which way the ships go (radians), how big (1: a frigate), in or out. */
export interface JumpShow { at: Pt; dir: number; size: number; color: string; art?: string[]; out: boolean; delay?: number }
export type JumpLook = "streak" | "rift" | "burst";
/** The look in use; Tijmen picks (2026-12-24), then the others go. */
export const LOOK: JumpLook = "streak";

const PIX = 4;
/** A square pixel on the overlay that plays `frames` and goes. */
function square(x: number, y: number, s: number, fill: string, frames: Keyframe[], duration: number, delay: number, easing = "ease-out") {
  const layer = fxLayer();
  if (!layer) return;
  const c = el("rect", { x: x - s / 2, y: y - s / 2, width: s, height: s, fill, class: "fx-px" });
  layer.appendChild(c);
  c.animate(frames, { duration, delay, easing, fill: "both" }).onfinish = () => c.remove();
}
/** The ship itself, stretched, shrunk or grown along its course. */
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
const spin = (k: number, n: number) => (k / n) * Math.PI * 2;
/** A white core that flares and dies. */
function core(j: JumpShow, r: number, delay: number, tint = "#ffffff") {
  for (const [s, c, d] of [[r * 2, tint, 0], [r * 1.1, "#ffffff", 40]] as const)
    square(j.at[0], j.at[1], s, c, [{ transform: "scale(.1)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: 0.25 }, { transform: "scale(.05)", opacity: 0 }], 420, delay + d);
}
/** Violet, as the fuel is. */
const FUEL = "#c78bff", DEEP = "#6a3ab8";

const LOOKS: Record<JumpLook, (j: JumpShow, delay: number) => void> = {
  // drawn out into a line of light, gone with a flash; it comes in as the same line, snapping back into a ship
  streak(j, delay) {
    const cx = Math.cos(j.dir), cy = Math.sin(j.dir), len = 110 * j.size, n = Math.round(16 * j.size), side = j.out ? 1 : -1;
    ghost(j, j.out ? [["1 1", 0, 1], ["1.3 .9", 4, 1, 0.35], ["7 .12", len * 0.6, 0]] : [["7 .12", -len * 0.6, 0], ["1.3 .9", -4, 1, 0.75], ["1 1", 0, 0]], 520, delay);
    for (let k = 0; k < n; k++) {
      const d = side * (k / n) * len, wob = ((k * 7) % 3) - 1, t = j.out ? k : n - k;
      square(j.at[0] + cx * d - cy * wob * PIX * j.size, j.at[1] + cy * d + cx * wob * PIX * j.size, PIX * (k % 4 === 0 ? 1.8 : 1.1) * Math.sqrt(j.size), k % 3 === 0 ? "#ffffff" : k % 3 === 1 ? j.color : FUEL,
        [{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1, offset: 0.2 }, { transform: "scale(.2)", opacity: 0 }], 520, delay + (j.out ? 170 : 0) + t * (170 / n));
    }
    core(j, 13 * j.size, delay + (j.out ? 190 : 300), FUEL);
  },
  // a hole opens, the ship slips in (or out), and it snaps shut
  rift(j, delay) {
    const n = 20, rx = 9 * j.size, ry = 24 * j.size, c = Math.cos(j.dir), s = Math.sin(j.dir), off = (j.out ? 16 : -16) * j.size;
    const mid: Pt = [j.at[0] + c * off, j.at[1] + s * off];
    for (let row = -2; row <= 2; row++) { // the dark inside, in steps
      const q = 2 * rx * Math.sqrt(1 - (row / 3) ** 2);
      square(mid[0] - s * row * ry * 0.33, mid[1] + c * row * ry * 0.33, q, "#120a24", [{ transform: "scale(0)", opacity: 1 }, { transform: "scale(1)", opacity: 1, offset: 0.3 }, { transform: "scale(1)", opacity: 1, offset: 0.7 }, { transform: "scale(0)", opacity: 1 }], 900, delay);
    }
    ghost(j, j.out ? [["1 1", 0, 1], ["1 1", 0, 1, 0.35], ["0 .5", off, 1]] : [["0 .5", off, 0], ["0 .5", off, 1, 0.35], ["1 1", 0, 1]], 760, delay);
    for (let k = 0; k < n; k++) {
      const a = spin(k, n), ex = Math.cos(a) * rx * 1.15, ey = Math.sin(a) * ry, x = c * ex - s * ey, y = s * ex + c * ey;
      square(mid[0] + x, mid[1] + y, PIX * (k % 5 ? 1.2 : 1.8), k % 3 ? FUEL : "#ffffff", [{ transform: `translate(${-x}px,${-y}px)`, opacity: 0 }, { transform: "translate(0,0)", opacity: 1, offset: 0.3 },
        { transform: "translate(0,0)", opacity: 1, offset: 0.7 }, { transform: `translate(${-x}px,${-y}px)`, opacity: 0 }], 900, delay + (k % 4) * 25);
    }
    core({ ...j, at: mid }, 7 * j.size, delay + 720, DEEP);
  },
  // everything near is sucked in, then a flash and a square shockwave
  burst(j, delay) {
    const n = Math.round(14 + 6 * j.size), r = 46 * j.size;
    if (j.out) for (let k = 0; k < n; k++) {
      const a = spin(k * 5, n) + k, d = r * (0.6 + ((k * 37) % 10) / 20);
      square(j.at[0], j.at[1], PIX * (k % 3 ? 1 : 1.6), k % 2 ? FUEL : j.color, [{ transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px)`, opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "translate(0,0)", opacity: 1 }], 380, delay + (k % 5) * 20, "ease-in");
    }
    const boom = delay + (j.out ? 420 : 0);
    ghost(j, j.out ? [["1 1", 0, 1], ["1 1", 0, 1, 0.7], ["0 0", 0, 1]] : [["0 0", 0, 0], ["1.5 1.5", 0, 1, 0.4], ["1 1", 0, 1]], 460, boom - (j.out ? 420 : 0));
    core(j, 17 * j.size, boom, FUEL);
    for (const [ring, c] of [[1, "#ffffff"], [0.7, FUEL], [0.45, j.color]] as const) for (let k = 0; k < 24; k++) {
      const a = spin(k, 24), m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.6, d = (r * ring) / m;
      square(j.at[0], j.at[1], PIX * (1 + 0.4 * j.size), c, [{ transform: "translate(0,0)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px)`, opacity: 0 }], 620, boom + 40);
    }
  },
};
/** Draw a jump on the overlay. */
export function playJump(j: JumpShow, look: JumpLook = LOOK) {
  if (reduced) core(j, 10 * j.size, j.delay ?? 0, FUEL); else LOOKS[look](j, j.delay ?? 0);
}

// ------------------------------------------------------------------ what jumped this month
const SIZE: Record<string, number> = { frigate: 1, transport: 1, colony: 1.2, cruiser: 1.35, battleship: 1.9 };
const compass = (e: Empire, from: number, to: number) => jumpAngle(e.galaxy, from, to);
/** Where a ship of the k-th side over `planet` is drawn in the view that is open (null: not in it), and the way it points. */
function spot(e: Empire, k: number, planet: number, w: Warship | null, away: number, back: boolean): { at: Pt; dir: number } | null {
  const s = sysOf(planet), dir = back ? compass(e, s, away) + Math.PI : compass(e, s, away);
  if (ui.view === "galaxy") return { at: w ? galaxySpot(s, k) : systemXY(s), dir };
  if (ui.view === "system") return s === ui.at ? { at: w ? systemSpot(planet, k) : planetPos(idxOf(planet)), dir } : null;
  if (ui.colony !== planet) return null;
  const a = ang(ui.state.blocks.length, w?.slot ?? 0);
  return { at: xy(layerR(w ? layerOf(w) : 1), a), dir: a + (k ? Math.PI : 0) }; // along its orbit
}
const MAX_SHOWS = 12;
/** Everything that jumped between two months, drawn on the view that is open. */
export function jumpFeedback(was: Empire, now: Empire) {
  const shows: JumpShow[] = [], month = 1000 / Math.max(1, ui.speed);
  const sides = [{ id: "player", was, now }, ...now.rivals.map((r) => ({ id: r.id, was: was.rivals.find((x) => x.id === r.id), now: r }))];
  let jumped = false;
  sides.forEach((sd, k) => {
    if (!sd.was) return;
    const color = holderColor(sd.id), after = new Map(sd.now.warships.map((w) => [w.id, w])), seen = (s: number) => !k || now.known.includes(s), done = new Set<string>();
    const show = (key: string, p: { at: Pt; dir: number } | null, size: number, art: string[] | undefined, out: boolean, delay = 0) => {
      if (!p || done.has(key) || shows.length >= MAX_SHOWS) return;
      done.add(key); shows.push({ ...p, size: ui.view === "galaxy" ? size * 0.5 : size, color, art, out, delay });
    };
    for (const w of [...sd.was.warships].sort((a, b) => classOf(b).hp - classOf(a).hp)) {
      const x = after.get(w.id), cls = classOf(w).id, art = SHIP_ART[cls];
      if (!x || w.to === undefined) continue;
      if (w.jump && x.to === undefined) {
        // up to three ships of a stack, one after the other, the biggest first
        const n = [...done].filter((d) => d.startsWith(`${w.fleet}:out`)).length;
        if (n > 2) continue;
        if (seen(w.at)) show(`${w.fleet}:out${w.id}`, spot(was, k, w.planet ?? w.at * 100, w, x.at, false), SIZE[cls] ?? 1, art, true, n * 130);
        if (seen(x.at)) show(`${w.fleet}:in${w.id}`, spot(now, k, x.planet ?? x.at * 100, x, w.at, true), SIZE[cls] ?? 1, art, false, 250 + n * 130);
        jumped ||= !!shows.length;
      } else if (w.flying && !w.jump) gates(was, now, tripOf(w), [w], undefined, `${w.fleet ?? w.id}`, color, seen, show, month);
    }
    for (const h of sd.now.hulls) {
      const t = h.trip;
      if (!t) continue;
      const art = freighterRows(hullDef(h).id, "food", Infinity);
      if (t.jump && was.month < t.arrive && now.month >= t.arrive) {
        if (seen(sysOf(t.from))) show(`h${h.id}out`, spot(was, k, t.from, null, sysOf(t.to), false), 1.2, art, true);
        if (seen(sysOf(t.to))) show(`h${h.id}in`, spot(now, k, t.to, null, sysOf(t.from), true), 1.2, art, false, 250);
        jumped ||= !!shows.length;
      }
    }
    for (const f of sd.now.fleet) if (!f.jump && (f.path?.length ?? 0) > 1 && f.depart <= was.month) {
      const h = sd.now.hulls.find((x) => x.id === f.hull);
      gates(was, now, { path: f.path!, from: f.from, dest: f.kind === "survey" ? undefined : f.to, depart: f.depart, arrive: f.arrive }, [], h && hullDef(h).perHop, `f${f.from}-${f.to}-${f.depart}`, color, seen, show, month);
    }
  });
  for (const j of shows) playJump(j);
  if (jumped) sfx.jump();
}
/** Ships through a jump gate this month: a small flash where they go in and where they come out (on the maps). */
function gates(was: Empire, now: Empire, t: { path: readonly number[]; from?: number; dest?: number; depart: number; arrive: number }, ships: Warship[], perHop: number | undefined, key: string, color: string,
  seen: (s: number) => boolean, show: (key: string, p: { at: Pt; dir: number } | null, size: number, art: string[] | undefined, out: boolean, delay?: number) => void, month: number) {
  if (ui.view === "planet" || t.path.length < 2 || (ui.view === "system" && !t.path.includes(ui.at))) return;
  const plan = navSegs(now.galaxy, t.path, t.from, t.dest, ships, perHop), k = plan.total / Math.max(1e-9, t.arrive - t.depart), a = (was.month - t.depart) * k, b = (now.month - t.depart) * k;
  for (const seg of plan.segs) {
    if (!seg.lane || !gated(now.galaxy, seg.lane[0], seg.lane[1])) continue;
    for (const [time, s, n, out] of [[seg.t0, seg.lane[0], seg.lane[1], true], [seg.t1, seg.lane[1], seg.lane[0], false]] as const) {
      if (time < a || time >= b || !seen(s) || (ui.view === "system" && s !== ui.at)) continue;
      const dir = compass(now, s, n) + (out ? 0 : Math.PI), [x, y] = ui.view === "system" ? jumpXY(s, n) : systemXY(s);
      show(`${key}g${s}${out}`, { at: ui.view === "system" ? [x, y] : [x + Math.cos(compass(now, s, n)) * 22, y + Math.sin(compass(now, s, n)) * 22], dir }, 0.6, undefined, out, ((time - a) / (b - a)) * month);
    }
  }
}
