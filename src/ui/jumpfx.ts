// What a jump looks like: when ships jump on fuel (jump.ts) they vanish from their orbit and burst out over the far world
// at once, wherever either end is in view; ships that go through a jump gate flash there on the maps. The drawing
// itself is jumplook.ts. Reads two empires, never rules.
import type { Empire } from "../rules/empire.ts";
import { gated, idxOf, sysOf } from "../rules/galaxy.ts";
import { hullDef } from "../rules/logistics.ts";
import { jumpAngle, navSegs } from "../rules/nav.ts";
import { classOf, layerOf, tripOf } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { sfx } from "./fx.ts";
import { FOLD_AT } from "./hub.ts";
import { systemXY } from "./galaxy.ts";
import { playJump } from "./jumplook.ts";
import type { JumpShow } from "./jumplook.ts";
import { galaxySpot, jumpXY, systemSpot } from "./movers.ts";
import { foldGate, layerR, midR } from "./planet.ts";
import { freighterRows, SHIP_ART } from "./sprites.ts";
import { ui } from "./state.ts";
import { planetPos } from "./system.ts";
import { ang, xy } from "./util.ts";
import { holderColor } from "./war.ts";

type Pt = [number, number];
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
  if (w?.mid) return { at: xy(midR(), a), dir }; // from the middle of a ring, toward where it goes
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
        const gate = !!w.mid && ui.view === "planet" && ui.colony === w.planet; // it folds up round them first
        if (gate && !shows.length) foldGate();
        if (seen(w.at)) show(`${w.fleet}:out${w.id}`, spot(was, k, w.planet ?? w.at * 100, w, x.at, false), SIZE[cls] ?? 1, art, true, (gate ? FOLD_AT : 0) + n * (gate ? 60 : 130));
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
