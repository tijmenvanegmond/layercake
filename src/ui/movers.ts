// Ships under way on the maps, redrawn several times a second between months so they glide: out from their planet to
// the jump point, along the lane, across each system on the way (jump point to jump point) and in to their planet.
// The trips come from ../rules/nav.ts; this only places them. Jump points on the system map are drawn here too.
import { NAV } from "../rules/data.ts";
import { RIVAL_BY_ID } from "../rules/empire.ts";
import type { Flight } from "../rules/empire.ts";
import { idxOf, laneNeighbours, sysOf } from "../rules/galaxy.ts";
import { jumpAngle, navAt, navSegs } from "../rules/nav.ts";
import type { NavPoint, Seg } from "../rules/nav.ts";
import { TRAVEL } from "../rules/data.ts";
import { tripOf } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { flightText, flights } from "./fleet.ts";
import { systemXY } from "./galaxy.ts";
import { clock, ui } from "./state.ts";
import { planetPos } from "./system.ts";
import { fleetGlyph } from "./war.ts";
import { CX, CY } from "./util.ts";

const YOU = "#ffd36b";
const sname = (s: number) => ui.empire.galaxy.systems[s]?.name ?? "?";
const known = (s: number) => ui.empire.known.includes(s);
type XY = [number, number];
const lerp = (a: XY, b: XY, t: number): XY => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const deg = (a: XY, b: XY) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
const f1 = (v: number) => v.toFixed(1);

/** A jump point on the system map: on the rim, toward the system its lane leads to. */
export const jumpXY = (s: number, toward: number, r = NAV.jumpR): XY => { const a = jumpAngle(ui.empire.galaxy, s, toward); return [CX + Math.cos(a) * r, CY + Math.sin(a) * r]; };
/** Where a point of a trip is drawn on system s's map. */
function sysPoint(s: number, p: NavPoint, other: NavPoint): XY {
  if (p.kind === "jump") return jumpXY(s, p.toward);
  if (p.planet !== undefined && sysOf(p.planet) === s) return planetPos(idxOf(p.planet));
  // somewhere typical, on the side the trip comes from or goes to
  return other.kind === "jump" ? jumpXY(s, other.toward, NAV.typicalR) : [CX + NAV.typicalR, CY];
}
/** Where a point of a trip is drawn on the galaxy map: inside the system's little disc. */
const DISC = 22;
function galPoint(s: number, p: NavPoint): XY {
  const [x, y] = systemXY(s);
  if (p.kind === "jump") { const a = jumpAngle(ui.empire.galaxy, s, p.toward); return [x + Math.cos(a) * DISC, y + Math.sin(a) * DISC]; }
  return [x, y];
}
const now = (depart: number, arrive: number) => ({ elapsed: ui.empire.month + clock.phase - depart, months: Math.max(1, arrive - depart) });
/** Where a trip is now on the current map: position and heading, or null when it isn't on this map. */
function place(plan: { segs: Seg[]; total: number }, depart: number, arrive: number): { xy: XY; heading: number; seg: Seg } | null {
  const t = now(depart, arrive), at = navAt(plan, t.elapsed, t.months);
  if (!at) return null;
  const { seg, f } = at;
  if (ui.view === "system") {
    if (seg.sys !== ui.at) return null;
    const a = sysPoint(ui.at, seg.a, seg.b), b = sysPoint(ui.at, seg.b, seg.a);
    return { xy: lerp(a, b, f), heading: deg(a, b), seg };
  }
  if (seg.sys === null) {
    const [s0, s1] = seg.lane!, a = galPoint(s0, seg.a), b = galPoint(s1, seg.b);
    return { xy: lerp(a, b, f), heading: deg(a, b), seg };
  }
  const a = galPoint(seg.sys, seg.a), b = galPoint(seg.sys, seg.b);
  return { xy: lerp(a, b, f), heading: a[0] === b[0] && a[1] === b[1] ? 0 : deg(a, b), seg };
}
/** The systems still ahead of a trip that is on `seg`. */
const ahead = (path: readonly number[], seg: Seg) => (seg.sys === null ? path.slice(Math.max(0, path.indexOf(seg.lane![1]))) : path.slice(path.indexOf(seg.sys) + 1));
/** The trip's path from here on, as a dashed line on the galaxy map. */
function trail(path: readonly number[], seg: Seg, color: string, from: XY, cls: string) {
  if (ui.view === "system") return "";
  const pts = [from, ...ahead(path, seg).map((s) => systemXY(s))];
  if (pts.length < 2) return "";
  return `<path class="flight-line ${cls}" d="${pts.map((p, i) => `${i ? "L" : "M"}${f1(p[0])} ${f1(p[1])}`).join(" ")}" stroke="${color}"/>`;
}

const shipMark = ([x, y]: XY, heading: number, color: string, title: string) =>
  `<g class="ship" transform="translate(${f1(x)} ${f1(y)}) rotate(${heading.toFixed(0)})"><path d="M9 0 L-6 -5 L-3 0 L-6 5 Z" fill="${color}"/><title>${title}</title></g>`;

/** Civilian ships (colony, survey, freight, troops, trade): their own travel times, drawn on the same routes. */
function civilians() {
  let out = "";
  const g = ui.empire.galaxy;
  for (const { f, color, owner } of flights()) {
    const path = f.path?.length ? f.path : sysOf(f.from) === sysOf(f.to) ? [sysOf(f.from)] : [sysOf(f.from), sysOf(f.to)];
    const plan = navSegs(g, path, f.from, f.kind === "survey" ? undefined : f.to, [], TRAVEL.perHop);
    const at = place(plan, f.depart, f.arrive);
    if (!at) continue;
    out += trail(path, at.seg, color, at.xy, "")
      + shipMark(at.xy, at.heading, color, `${flightText(f as Flight)} · ${Math.max(0, f.arrive - ui.empire.month)} months${owner === "you" ? "" : ` · ${owner}`}`);
  }
  return out;
}

/** Warships under way, one glyph per group flying together. */
function warships() {
  let out = "";
  const g = ui.empire.galaxy;
  const sides = [{ id: "player", color: YOU, name: "You", ws: ui.empire.warships ?? [] },
    ...ui.empire.rivals.map((r) => ({ id: r.id, color: RIVAL_BY_ID[r.id].color, name: r.met ? RIVAL_BY_ID[r.id].name : "Unknown faction", ws: r.warships ?? [], war: !!r.war }))];
  for (const sd of sides) {
    const groups = new Map<string, Warship[]>();
    for (const w of sd.ws) if (w.to !== undefined) { const k = `${w.fleet ?? ""}-${w.at}-${w.to}-${w.arrive}`; groups.set(k, [...(groups.get(k) ?? []), w]); }
    for (const list of groups.values()) {
      const w = list[0];
      if (sd.id !== "player" && !known(w.at) && !known(w.to!)) continue;
      const plan = tripOf(g, w, list), at = place(plan, w.depart ?? ui.empire.month, w.arrive ?? ui.empire.month);
      if (!at) continue;
      const path = w.path?.length ? w.path : [w.at, w.to!];
      const fleet = sd.id === "player" ? (ui.empire.navy ?? []).find((f) => f.id === w.fleet)?.name : undefined;
      const where = at.seg.sys === null ? `between ${sname(at.seg.lane![0])} and ${sname(at.seg.lane![1])}` : `crossing ${sname(at.seg.sys)}`;
      const attrs = sd.id !== "player" && w.fleet !== undefined ? `data-efleet="${sd.id}:${w.fleet}"` : "";
      const tip = `${sd.name}${fleet ? ` (${fleet})` : ""}: ${list.length} warship${list.length === 1 ? "" : "s"} ${where} → ${sname(w.to!)}, ${Math.max(0, (w.arrive ?? 0) - ui.empire.month)} months${attrs && ui.fleet !== null && "war" in sd && sd.war ? " · right-click to attack" : ""}`;
      out += trail(path, at.seg, sd.color, at.xy, "war")
        + fleetGlyph(at.xy[0], at.xy[1], at.heading, list.length, sd.color, tip, ui.view === "system" ? 1 : 0.8, attrs);
    }
  }
  return out;
}

/** The system map's jump points: one per lane, on the rim toward the system it leads to. */
export function jumpPoints(s: number) {
  return laneNeighbours(ui.empire.galaxy, s).map((n) => {
    const [x, y] = jumpXY(s, n), [lx, ly] = jumpXY(s, n, NAV.jumpR - 26), name = known(n) ? sname(n) : "?";
    return `<g class="jump ${known(n) ? "" : "dim"}" data-jump="${n}"><circle class="jump-hit" cx="${f1(x)}" cy="${f1(y)}" r="18"/>`
      + `<rect class="jump-gate" x="${f1(x - 6)}" y="${f1(y - 6)}" width="12" height="12" transform="rotate(45 ${f1(x)} ${f1(y)})"/>`
      + `<text class="jump-name" x="${f1(lx)}" y="${f1(ly + 4)}">${name}</text>`
      + `<title>Jump point to ${known(n) ? sname(n) : "an unsurveyed system"}${ui.fleet !== null || ui.army !== null ? ": right-click to send the picked fleet or army there" : ": double-click to open"}</title></g>`;
  }).join("");
}

/** The moving layer of the map in view (galaxy or system): call after each render, and a few times a second. */
export function renderMovers() {
  if (ui.view === "planet") return;
  const el = document.getElementById(ui.view === "galaxy" ? "gmovers" : "smovers");
  if (!el) return;
  const html = civilians() + warships();
  if (el.getAttribute("data-html") !== html) { el.innerHTML = html; el.setAttribute("data-html", html); }
}
