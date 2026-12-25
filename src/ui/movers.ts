// Ships under way on the maps, redrawn several times a second between months so they glide: out from their planet to
// the jump point, along the lane, across each system on the way (jump point to jump point) and in to their planet.
// The trips come from ../rules/nav.ts; this only places them. Jump points on the system map are drawn here too.
import { LAYERS, NAV } from "../rules/data.ts";
import { droneShip, minersWithShips, RIVAL_BY_ID } from "../rules/empire.ts";
import type { Flight } from "../rules/empire.ts";
import { gateAt, idxOf, laneNeighbours, planetOf, sysOf } from "../rules/galaxy.ts";
import { holderColor } from "./war.ts";
import { jumpAngle, navAt, navSegs } from "../rules/nav.ts";
import type { NavPoint, Seg } from "../rules/nav.ts";
import { GATE, TRAVEL } from "../rules/data.ts";
import { armed, classOf, isWorker, layerOf, maxHp, overPlanet, tripOf } from "../rules/war.ts";
import { fleetPower } from "../rules/navy.ts";
import type { Warship } from "../rules/war.ts";
import { civKey, flightText, flights } from "./fleet.ts";
import { systemXY } from "./galaxy.ts";
import { clock, ui } from "./state.ts";
import { beltAngle } from "./bodies.ts";
import { orbitR, planetPos } from "./system.ts";
import { chargeGlow, fleetMarker, shipIcon } from "./fleetart.ts";
import { refreshPlan } from "./command.ts";
import { CX, CY, xy } from "./util.ts";
import { goodsIn } from "../rules/debris.ts";
import { minerArt, minerName, minerStatus } from "./mining.ts";
import { haulerArt, haulers, haulerTitle, heavyFirst, inOrbit, legPath } from "./haulers.ts";
import type { Hauler } from "./haulers.ts";
import { hullDef } from "../rules/logistics.ts";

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
function place(plan: { segs: Seg[]; total: number }, depart: number, arrive: number): { xy: XY; a: XY; heading: number; seg: Seg } | null {
  const t = now(depart, arrive), at = navAt(plan, t.elapsed, t.months);
  if (!at) return null;
  const { seg, f } = at;
  if (ui.view === "system") {
    if (seg.sys !== ui.at) return null;
    const a = sysPoint(ui.at, seg.a, seg.b), b = sysPoint(ui.at, seg.b, seg.a);
    return { xy: lerp(a, b, f), a, heading: deg(a, b), seg };
  }
  if (seg.sys === null) {
    const [s0, s1] = seg.lane!, a = galPoint(s0, seg.a), b = galPoint(s1, seg.b);
    return { xy: lerp(a, b, f), a, heading: deg(a, b), seg };
  }
  const a = galPoint(seg.sys, seg.a), b = galPoint(seg.sys, seg.b);
  return { xy: lerp(a, b, f), a, heading: a[0] === b[0] && a[1] === b[1] ? 0 : deg(a, b), seg };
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

/** A civilian ship: its own pixel sprite (the same in every view), pointing where it flies. */
const shipMark = (kind: string, heading: number, color: string, title: string) => `<g class="ship">${shipIcon(kind, color, heading, ui.view === "galaxy" ? 1.2 : 2)}<title>${title}</title></g>`;

/** Something drawn on the moving layer: a marker placed with a translate (its inner part stays put between frames). */
interface Item { key: string; xy: XY; inner: string }

/** Civilian ships (survey, freight, trade): their own travel times, drawn on the same routes. */
function civilians(items: Item[]) {
  let lines = "";
  const g = ui.empire.galaxy;
  flights().forEach(({ f, color, owner }, i) => {
    if (f.hull !== undefined) return; // a freighter's trip: haulerMarks draws the ship where it is
    const path = f.path?.length ? f.path : sysOf(f.from) === sysOf(f.to) ? [sysOf(f.from)] : [sysOf(f.from), sysOf(f.to)];
    const plan = navSegs(g, path, f.from, f.kind === "survey" ? undefined : f.to, [], TRAVEL.perHop);
    const at = place(plan, f.depart, f.arrive);
    if (!at) return;
    lines += trail(path, at.seg, color, at.a, "");
    const mine = owner === "you", key = mine ? civKey(f) : "", on = mine && ui.civ === key;
    const mark = shipMark(f.kind, at.heading, color, `${flightText(f as Flight)} · ${Math.max(0, f.arrive - ui.empire.month)} months${mine ? " · click for its menu" : ` · ${owner}`}`);
    items.push({ key: `c${i}`, xy: at.xy, inner: mine ? `<g data-civ="${key}" class="civ ${on ? "on" : ""}">${on ? `<circle class="civ-sel" r="13"/>` : ""}<circle class="civ-hit" r="12"/>${mark}</g>` : mark });
  });
  return lines;
}

interface Side { id: string; k: number; color: string; name: string; ws: Warship[]; war: boolean }
const sides = (): Side[] => [{ id: "player", k: 0, color: YOU, name: "You", ws: ui.empire.warships.filter((w) => !isWorker(w)), war: false },
  ...ui.empire.rivals.map((r, i) => ({ id: r.id, k: i + 1, color: RIVAL_BY_ID[r.id].color, name: r.met ? RIVAL_BY_ID[r.id].name : "Unknown faction", ws: r.warships.filter((w) => !isWorker(w)), war: !!r.war }))];
const fleetNames = (sd: Side, list: readonly Warship[]) => {
  if (sd.id !== "player") return [];
  const ids = new Set(list.map((w) => w.fleet));
  return ui.empire.navy.filter((f) => ids.has(f.id)).map((f) => f.name);
};
const hasPicked = (sd: Side, list: readonly Warship[]) => sd.id === "player" && ui.fleet !== null && list.some((w) => w.fleet === ui.fleet);
const efleet = (sd: Side, list: readonly Warship[]) => {
  if (sd.id === "player") { const ids = [...new Set(list.map((w) => w.fleet).filter((f) => f !== undefined))]; return ids.length ? `data-myfleet="${ids.join(",")}"` : ""; }
  const f = list.find((w) => w.fleet !== undefined)?.fleet;
  return f === undefined ? "" : `data-efleet="${sd.id}:${f}"`;
};
const hull = (ws: readonly Warship[]) => `${Math.round((ws.reduce((t, w) => t + w.hp, 0) / Math.max(1, ws.reduce((t, w) => t + maxHp(w), 0))) * 100)}%`;
const mix = (ws: readonly Warship[]) => {
  const n = new Map<string, number>();
  for (const w of ws) { const c = classOf(w).name.toLowerCase(); n.set(c, (n.get(c) ?? 0) + 1); }
  return [...n].map(([c, k]) => `${k} ${c}${k === 1 ? "" : "s"}`).join(", ");
};
const attackHint = (sd: Side) => (sd.id === "player" ? " · click to pick" : sd.war && ui.fleet !== null ? " · right-click to attack" : "");
const ownColonyIn = (s: number) => ui.empire.colonies.some((c) => sysOf(c.planet) === s);

/** Where side k's fleets parked in system s sit on the galaxy map: a column of badges right of the star. */
export const galaxySpot = (s: number, k: number): XY => { const [x, y] = systemXY(s); return [x + 30, y - 18 + k * 17]; };
/** Where side k's fleets parked over planet p sit on its system map: yours up-left of the planet, rivals to the right. */
export const systemSpot = (p: number, k: number): XY => {
  // over a belt: by the first ship digging there
  const [x, y] = ui.sys.planets[idxOf(p)]?.kind === "belt" ? xy(orbitR(idxOf(p)), beltAngle(p)) : planetPos(idxOf(p));
  return k ? [x + 40, y - 34 + (k - 1) * 46] : [x - 40, y - 34];
};

/** Your fleets' marker positions on the map in view (the command layer starts its paths there). */
export const spots = new Map<number, XY>();
/** The way ahead of your fleets under way on the galaxy map, from where each is now. */
export const courses = new Map<number, XY[]>();
const note = (sd: Side, list: readonly Warship[], xy: XY) => { if (sd.id === "player") for (const w of list) if (w.fleet !== undefined && !spots.has(w.fleet)) spots.set(w.fleet, xy); };

/** Warships parked: one badge per side per system on the galaxy map, one marker per side per planet on a system map. */
function parked(items: Item[]) {
  for (const sd of sides()) {
    const groups = new Map<number, Warship[]>();
    for (const w of sd.ws) {
      if (w.flying || (ui.view === "system" && w.at !== ui.at)) continue;
      const key = ui.view === "galaxy" ? w.at : overPlanet(w);
      groups.set(key, [...(groups.get(key) ?? []), w]);
    }
    for (const [key, list] of groups) {
      const s = ui.view === "galaxy" ? key : ui.at;
      if (sd.id !== "player" && !known(s)) continue;
      const names = fleetNames(sd, list), where = ui.view === "galaxy" ? sname(s) : (planetOf(ui.empire.galaxy, key)?.name ?? sname(s));
      const layers = [...new Set(list.map(layerOf))].sort().reverse().map((l) => LAYERS[l].name.toLowerCase()).join(", ");
      const threat = sd.war && ownColonyIn(s) && list.some(armed);
      const title = `${sd.name}${names.length ? ` (${names.join(", ")})` : ""}: ${mix(list)} at ${where}, ${layers} · strength ${fleetPower(list)} · hull ${hull(list)}${threat ? " · threatens your colony" : ""}${attackHint(sd)}`;
      const xy = ui.view === "galaxy" ? galaxySpot(s, sd.k) : systemSpot(key, sd.k);
      note(sd, list, xy);
      const inner = fleetMarker({ ships: list, color: sd.color, heading: sd.id === "player" ? -20 : 200, title, attrs: efleet(sd, list), sel: hasPicked(sd, list), hostile: sd.war, threat,
        style: ui.view === "galaxy" ? "badge" : "full", scale: 2, label: ui.view === "system" && names.length ? (names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0]) : undefined });
      const spool = list.find((w) => w.jump);
      items.push({ key: `p${sd.id}:${key}`, xy, inner: (spool ? chargeGlow(0, 0, ui.view === "galaxy" ? 11 : 20, sd.color, (spool.arrive ?? 0) - ui.empire.month) : "") + inner });
    }
  }
}

/** Freighters (haulers.ts): the docked ones (and one charging a jump) one marker per side per planet beside it on the
 *  system map, a count per side per system on the galaxy map; the rest fly along their trip. */
function haulerMarks(items: Item[]) {
  let lines = "";
  const groups = new Map<string, Hauler[]>(), away = new Map<string, Hauler[]>();
  for (const x of haulers()) {
    if (!inOrbit(x)) { const k = `${x.side}>${x.at.planet}>${x.at.to}>${x.at.arrive}`; away.set(k, [...(away.get(k) ?? []), x]); continue; }
    if (ui.view === "system" && sysOf(x.at.planet) !== ui.at) continue;
    const key = `${x.side}|${ui.view === "galaxy" ? sysOf(x.at.planet) : x.at.planet}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  for (const [key, list] of away) {
    const x = heavyFirst(list)[0], path = legPath(x);
    const at = place(navSegs(ui.empire.galaxy, path, x.at.planet, x.at.to, [], hullDef(x.h).perHop), x.at.depart!, x.at.arrive!);
    if (!at) continue;
    if (x.cargo && x.side === "player") lines += trail(path, at.seg, x.color, at.xy, "haul");
    const count = list.length > 1 ? `<text class="ostack" x="9" y="-6" fill="${x.color}">${list.length}</text>` : "";
    items.push({ key: `a${key}`, xy: at.xy, inner: `<g class="ship hauler">${shipIcon(haulerArt(x), x.color, at.heading, ui.view === "galaxy" ? 1 : 2)}${count}<title>${haulerTitle(list)}</title></g>` });
  }
  for (const [key, list] of groups) {
    const x = list[0], k = x.side === "player" ? 0 : 1 + ui.empire.rivals.findIndex((r) => r.id === x.side);
    let xy: XY;
    if (ui.view === "galaxy") { const [gx, gy] = systemXY(sysOf(x.at.planet)); xy = [gx - 30, gy - 10 + k * 12]; }
    else { const [px, py] = planetPos(idxOf(x.at.planet)), a = Math.PI - 0.25 + k * 0.5; xy = [px + Math.cos(a) * 44, py + Math.sin(a) * 44]; }
    const busy = list.filter((y) => y.at.jump).length;
    const count = list.length > 1 ? `<text class="ostack" x="9" y="-6" fill="${x.color}">${list.length}</text>` : "";
    const glow = busy ? chargeGlow(0, 0, ui.view === "galaxy" ? 8 : 12, x.color, Math.min(...list.filter((y) => y.at.jump).map((y) => y.at.left))) : "";
    items.push({ key: `h${key}`, xy, inner: glow + `<g class="ship hauler ${busy ? "" : "idle"}">${shipIcon(haulerArt(heavyFirst(list)[0]), x.color, 0, ui.view === "galaxy" ? 1 : 2)}${count}<title>${haulerTitle(list)}</title></g>` });
  }
  return lines;
}

/** Warships on a trip: under way, a marker where they fly now; setting off or charging a jump, still parked where they are
 *  (parked() draws them). Either way a dotted line on to where they go and the months left. */
function warships(items: Item[]) {
  let lines = "";
  const g = ui.empire.galaxy;
  for (const sd of sides()) {
    const groups = new Map<string, Warship[]>();
    for (const w of sd.ws) if (w.to !== undefined) { const k = `${w.fleet ?? ""}-${w.at}-${w.to}-${w.arrive}-${w.from ?? w.planet}`; groups.set(k, [...(groups.get(k) ?? []), w]); }
    for (const [key, list] of groups) {
      const w = list[0], to = w.to!, t = tripOf(w), path = t.path, left = Math.max(0, (w.arrive ?? 0) - ui.empire.month);
      let pts: XY[];
      if (w.flying) {
        const at = place(navSegs(g, path, t.from, t.dest, list), t.depart, t.arrive);
        if (!at || (sd.id !== "player" && !(at.seg.sys === null ? at.seg.lane!.some(known) : known(at.seg.sys)))) continue;
        const names = fleetNames(sd, list), where = `${mix(list)} on the way to ${known(to) ? (w.dest !== undefined && planetOf(g, w.dest)?.name) || sname(to) : "somewhere beyond your charts"}`;
        items.push({ key: `w${sd.id}:${key}`, xy: at.xy, inner: fleetMarker({ ships: list, color: sd.color, heading: at.heading, title: `${sd.name}${names.length ? ` (${names.join(", ")})` : ""}: ${where}, there in ${left} months · hull ${hull(list)}${sd.id === "player" ? " · click to pick" : ""}`,
          attrs: efleet(sd, list), sel: hasPicked(sd, list), hostile: sd.war, style: ui.view === "galaxy" ? "badge" : "full", scale: 2, label: ui.view === "system" ? names[0] : undefined }) });
        note(sd, list, at.xy);
        pts = ui.view === "galaxy" ? [at.xy, ...ahead(path, at.seg).map(systemXY)] : [at.xy, sysPoint(ui.at, at.seg.b, at.seg.a)];
        if (sd.id === "player" && ui.view === "galaxy" && w.fleet !== undefined && !courses.has(w.fleet)) courses.set(w.fleet, pts);
        if (pts.length < 2) continue;
      } else {
        if (sd.id !== "player" && !known(w.at)) continue;
        if (ui.view === "galaxy") { if (w.at === to) continue; pts = path.map(systemXY); }
        else if (w.at === ui.at) pts = [planetPos(idxOf(overPlanet(w))), w.at === to && w.dest !== undefined ? planetPos(idxOf(w.dest)) : jumpXY(w.at, path[1] ?? to)];
        else continue;
      }
      const end = pts[pts.length - 1];
      lines += `<path class="flight-line war jump" d="${pts.map(([x, y], i) => `${i ? "L" : "M"}${f1(x)} ${f1(y)}`).join(" ")}" stroke="${sd.color}"/>`
        + `<g class="eta-tick"><circle cx="${f1(end[0])}" cy="${f1(end[1])}" r="12"/><text x="${f1(end[0])}" y="${f1(end[1] - 16)}">⇢ ${left} mo</text></g>`;
    }
  }
  return lines;
}

/** Where a ship under way is on the map in view (null: not on it). */
const whereNow = (w: Warship) => { const t = tripOf(w); return place(navSegs(ui.empire.galaxy, t.path, t.from, t.dest, [w]), t.depart, t.arrive); };
/** The glow of a ship charging a jump. */
const chargeMark = (w: Warship, color: string) => (w.jump ? chargeGlow(0, 0, 14, color, (w.arrive ?? 0) - ui.empire.month) : "");

/** Mining ships: under way on their hauls (both maps), and at rest beside a planet on the system map (the ones working
 *  a belt are drawn on the belt, system.ts). Yours can be picked with a click. */
function miners(items: Item[]) {
  let lines = "";
  const g = ui.empire.galaxy;
  for (const sd of sides()) {
    const f = sd.id === "player" ? ui.empire : ui.empire.rivals.find((r) => r.id === sd.id)!;
    const rest = new Map<number, number>();
    for (const { m, w } of minersWithShips(f)) {
      const mine = sd.id === "player", sel = mine && ui.miner === m.id, loaded = goodsIn(m.hold) > 0;
      const attrs = mine ? `data-miner="${m.id}"` : "", title = `${sd.name === "You" ? "Your" : `${sd.name}:`} mining ship${mine ? ` (${minerName(m)}): ${minerStatus(m).label} ${minerStatus(m).where}. Click to pick` : ""}`;
      if (w.flying) {
        const at = whereNow(w);
        if (!at || (!mine && !(at.seg.sys === null ? at.seg.lane!.some(known) : known(at.seg.sys)))) continue;
        if (sel) lines += trail(tripOf(w).path, at.seg, sd.color, at.a, "");
        items.push({ key: `m${sd.id}:${m.id}`, xy: at.xy, inner: minerArt(sd.color, at.heading, loaded, sel, attrs, title) });
        continue;
      }
      const p = overPlanet(w);
      if (ui.view !== "system" || sysOf(p) !== ui.at || planetOf(g, p)?.kind === "belt") continue;
      const k = rest.get(p) ?? 0, a = -2.2 + k * 0.55, [x, y] = planetPos(idxOf(p)), r = 30 + (k % 2) * 8;
      rest.set(p, k + 1);
      items.push({ key: `m${sd.id}:${m.id}`, xy: [x + Math.cos(a) * r, y + Math.sin(a) * r], inner: chargeMark(w, sd.color) + minerArt(sd.color, (a * 180) / Math.PI + 90, loaded, sel, attrs, title) });
    }
  }
  return lines;
}

/** Your survey drones (on their trips on both maps, round their planet on the system map) the
 *  same sprite as on the planet view. A click picks one. */
function orbiting(items: Item[]) {
  let lines = "";
  const g = ui.empire.galaxy, month = ui.empire.month, rest = new Map<number, number>();
  const mark = (civ: string, heading: number, title: string) => {
    const on = ui.civ === civ;
    return `<g data-civ="${civ}" class="civ ${on ? "on" : ""}">${on ? `<circle class="civ-sel" r="13"/>` : ""}<circle class="civ-hit" r="12"/><g class="ship">${shipIcon("probe", YOU, heading, ui.view === "galaxy" ? 1.2 : 2)}<title>${title}</title></g></g>`;
  };
  for (const d of ui.empire.probes) {
    const civ = `probe:${d.id}`, w = droneShip(ui.empire, d);
    if (!w) continue;
    if (w.flying) {
      const at = whereNow(w);
      if (!at) continue;
      if (ui.civ === civ) lines += trail(tripOf(w).path, at.seg, YOU, at.a, "");
      items.push({ key: `d${d.id}`, xy: at.xy, inner: mark(civ, at.heading, `Survey drone ${d.id} → ${planetOf(g, w.dest ?? -1)?.name ?? "?"}, ${Math.max(0, (w.arrive ?? 0) - month)} months · click to pick`) });
      continue;
    }
    if (ui.view !== "system" || sysOf(d.planet) !== ui.at) continue;
    const k = rest.get(d.planet) ?? 0, a = 2.4 + k * 0.5, [x, y] = planetPos(idxOf(d.planet)), r = 34 + (k % 2) * 6;
    rest.set(d.planet, k + 1);
    items.push({ key: `d${d.id}`, xy: [x + Math.cos(a) * r, y + Math.sin(a) * r], inner: chargeMark(w, YOU) + mark(civ, (a * 180) / Math.PI + 90, `Survey drone ${d.id} over ${planetOf(g, d.planet)?.name ?? "?"}, battery ${Math.floor(d.ship.battery)} · click to pick, right-click a planet to send it`) });
  }
  return lines;
}

/** A jump gate drawn in pixels: a ring of 16 squares round the jump point, in its builder's colour, dark inside. */
export function gateArt(x: number, y: number, color: string) {
  let out = `<circle class="gate-core" cx="${f1(x)}" cy="${f1(y)}" r="7"/>`;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * 2 * Math.PI, px = Math.round(x + Math.cos(a) * 11 - 2), py = Math.round(y + Math.sin(a) * 11 - 2);
    out += `<rect x="${px}" y="${py}" width="4" height="4" fill="${k % 4 === 0 ? "#fff3d6" : color}"/>`;
  }
  return `<g class="gate-art">${out}</g>`;
}
/** The system map's jump points: one per lane, on the rim toward the system it leads to; a gate where one is built
 *  (one-way: out of this system), else a dashed marker for the slow way. */
export function jumpPoints(s: number) {
  const g = ui.empire.galaxy;
  return laneNeighbours(g, s).map((n) => {
    const [x, y] = jumpXY(s, n), [lx, ly] = jumpXY(s, n, NAV.jumpR - 30), name = known(n) ? sname(n) : "?", to = known(n) ? sname(n) : "an unsurveyed system";
    const here = gateAt(g, s, n), far = gateAt(g, n, s), open = !!here;
    const job = ui.empire.yards.find((y) => y.kind === "gate" && y.target === n && sysOf(y.planet) === s);
    const who = (by: string) => (by === "player" ? "yours" : `the ${RIVAL_BY_ID[by]?.name ?? "rivals"}'`);
    const slow = "years to fly";
    const state = (here ? `jump gate (${who(here.by)}): to ${to} in ${GATE.lane} month` : job ? `jump gate being built (${job.left} months). Until then ${to} is ${slow}` : `no jump gate: ${to} is ${slow}. Build one at a shipyard in this system (Yard)`)
      + (far ? `. The gate on the far side (${who(far.by)}) brings ships in` : here ? `. No gate on the far side: the way back is ${slow}` : "");
    return `<g class="jump ${known(n) ? "" : "dim"} ${open ? "open" : "shut"}" data-jump="${n}"><circle class="jump-hit" cx="${f1(x)}" cy="${f1(y)}" r="18"/>`
      + (here ? gateArt(x, y, holderColor(here.by)) : `<rect class="jump-gate" x="${f1(x - 6)}" y="${f1(y - 6)}" width="12" height="12" transform="rotate(45 ${f1(x)} ${f1(y)})"/>`)
      + `<text class="jump-name" x="${f1(lx)}" y="${f1(ly + 4)}">${name}</text>`
      + `<title>Jump point, ${state}${ui.fleet !== null || ui.army !== null ? ". Right-click to send the picked fleet or army there" : ". Click twice to go through"}</title></g>`;
  }).join("");
}

/** The moving layer of the map in view (galaxy or system): call after each render, and a few times a second.
 * Only the markers' positions change between frames, so the DOM (and any tooltip on it) stays when nothing else does. */
export function renderMovers() {
  if (ui.view === "planet") return;
  const el = document.getElementById(ui.view === "galaxy" ? "gmovers" : "smovers");
  if (!el) return;
  spots.clear(); courses.clear();
  const items: Item[] = [];
  const lines = civilians(items) + haulerMarks(items) + warships(items) + miners(items) + orbiting(items);
  parked(items);
  const sig = lines + items.map((i) => `${i.key}|${i.inner}`).join("");
  const at = (xy: XY) => `translate(${f1(xy[0])} ${f1(xy[1])})`;
  if (el.getAttribute("data-sig") !== sig) {
    el.innerHTML = `<g class="mv-lines">${lines}</g>` + items.map((i) => `<g class="mv" transform="${at(i.xy)}">${i.inner}</g>`).join("");
    el.setAttribute("data-sig", sig);
  } else {
    const gs = el.querySelectorAll(":scope > g.mv");
    items.forEach((i, n) => gs[n]?.setAttribute("transform", at(i.xy)));
  }
  refreshPlan();
}
