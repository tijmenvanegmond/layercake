// Jump gates on the screen: the ring at a jump point of the system map, and a view of its own (a click on the picked gate
// opens it): the ring close up, the ships that line up outside it, fly over it to the inner orbit and jump from there to
// the inner orbit at the far end, or arrive from it. How a gate looks and the way through it: gatelook.ts; the ships are placed by movers.ts.
import { GATE, NAV, RING_LAYERS } from "../rules/data.ts";
import { RIVAL_BY_ID } from "../rules/empire.ts";
import { gateAt, laneNeighbours, sysOf } from "../rules/galaxy.ts";
import { hullDef } from "../rules/logistics.ts";
import { jumpAngle, navSegs } from "../rules/nav.ts";
import type { Seg, Trip } from "../rules/nav.ts";
import type { Block } from "../rules/types.ts";
import { tripOf } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { esc } from "./esc.ts";
import { reduced } from "./fx.ts";
import { GATE_FRAMES, gateUrl, INSIDE, OUTSIDE, outside, ROW, through } from "./gatelook.ts";
import type { GateKind, Strip } from "./gatelook.ts";
import { drawStrip, H, HULL, surfaceRow, TILE } from "./pixel.ts";
import { gateOpen, ui } from "./state.ts";
import { CX, CY } from "./util.ts";
import { holderColor } from "./war.ts";

const YOU = "#ffd36b";
const f1 = (v: number) => v.toFixed(1);
const known = (s: number) => ui.empire.known.includes(s);
const sname = (s: number) => (known(s) ? ui.empire.galaxy.systems[s].name : "an unsurveyed system");
type XY = [number, number];

/** The ring's outer edge on the system map and in its own view (map units), and the size of an art pixel in each. */
export const MAP_R = 18, VIEW_R = 340;
const MAP_PX = 1.2, VIEW_PX = (VIEW_R * ROW) / 2;
/** How far out jump points are drawn: a little inside NAV.jumpR, so a whole ring fits on the map. */
const JUMP_AT = NAV.jumpR - 16;
/** How much of a trip's spot counts on the map: ships come from the star's side there, and don't fly round first. */
const ON_MAP = 0.3;

/** What stands at the jump point of `s` toward `n`: a gate, one being built, the exit of a gate at the far end, or nothing. */
export function standing(s: number, n: number): { kind: GateKind; built: number; color: string; by?: string; left?: number } | null {
  const g = ui.empire.galaxy, here = gateAt(g, s, n), far = gateAt(g, n, s);
  if (here) return { kind: "ring", built: 1, color: holderColor(here.by), by: here.by };
  const job = ui.empire.yards.find((y) => y.kind === "gate" && y.target === n && sysOf(y.planet) === s);
  if (job) return { kind: "ring", built: Math.min(0.95, 1 - job.left / GATE.months), color: YOU, by: "player", left: job.left };
  return far ? { kind: "exit", built: 1, color: holderColor(far.by), by: far.by } : null;
}

/** The land of a gate's ring, all the way round: nobody ever builds on it. */
const LAND = ["fertile", "jungle", "jungle", "water", "water", "water", "plains", "fertile", "mountain", "mountain", "ice", "ice",
  "plains", "fertile", "jungle", "water", "water", "fertile", "fertile", "mountain", "plains", "swamp", "jungle", "fertile"]
  .map((terrain): Block => ({ terrain, height: 1, deposit: "none", district: null, building: null, level: 0, border: 0, growth: 0, owned: true, vision: 2 }));
const strips: Strip[] = [];
/** The ring in frame `f` as a ring habitat is drawn, flat (gatelook.ts bends it round). */
const landStrip = (f: number): Strip => (strips[f] ??= { data: drawStrip(LAND, f, 0, true, [], [], [], "ring"), w: LAND.length * TILE, h: H, segs: LAND.length, skin: surfaceRow(1) - HULL });

/** The turning frame of every gate on screen. */
const frameNow = () => (reduced ? 0 : Math.floor(performance.now() / 120) % GATE_FRAMES);
interface Pic { n: number; R: number; color: string; kind: GateKind; built: number }
const urlOf = (p: Pic) => gateUrl(p.n, p.R, p.color, frameNow(), landStrip, p.kind, p.built);
/** A gate drawn round (x, y), its outer edge `r` out, in art pixels of `px`. */
function gateImage(x: number, y: number, r: number, px: number, color: string, kind: GateKind, built = 1) {
  const R = r / px, n = Math.ceil(R + 1) * 2, w = n * px, pic: Pic = { n, R, color, kind, built };
  return `<image class="gate-img" data-gate='${JSON.stringify(pic)}' href="${urlOf(pic)}" x="${f1(x - w / 2)}" y="${f1(y - w / 2)}" width="${f1(w)}" height="${f1(w)}"/>`;
}
/** A gate as a small icon (the Yard's card). */
export const gateIcon = () => `<svg class="gate-icon" viewBox="0 0 28 28" width="28" height="28">${gateImage(14, 14, 13, 1, YOU, "ring")}</svg>`;
/** Turn the lights of every gate on the map in view: call a few times a second. */
export function turnGates() {
  if (ui.view !== "system" || reduced) return;
  for (const im of document.querySelectorAll("#system .gate-img")) {
    const url = urlOf(JSON.parse(im.getAttribute("data-gate")!) as Pic);
    if (im.getAttribute("href") !== url) im.setAttribute("href", url);
  }
}

/** Where a jump point's middle is on the system map. */
export const jumpXY = (s: number, toward: number, r = JUMP_AT): XY => { const a = jumpAngle(ui.empire.galaxy, s, toward); return [CX + Math.cos(a) * r, CY + Math.sin(a) * r]; };
/** Where ships that use the gate at a jump point line up outside it on the system map, for a trip that crosses at `spot`: here they keep to the star's side. */
export function lineUp(s: number, toward: number, way: "in" | "out", spot: number): XY {
  const [x, y] = jumpXY(s, toward), [dx, dy] = through(jumpAngle(ui.empire.galaxy, s, toward), way, way === "in" ? 0 : 1, spot * ON_MAP);
  return [x + dx * MAP_R, y + dy * MAP_R];
}
/** Where a ship on this stretch of a trip is inside gate (s, n), `f` along it, round `mid` as big as on the system map. */
export function crossing(s: number, n: number, way: "in" | "out", f: number, mid: XY, spot: number): XY {
  const [dx, dy] = through(jumpAngle(ui.empire.galaxy, s, n), way, f, spot * ON_MAP);
  return [mid[0] + dx * MAP_R, mid[1] + dy * MAP_R];
}

/** The system map's jump points: one per lane, on the rim toward the system it leads to: its gate (one-way: out of this
 *  system), the exit of a gate at the far end, or a dashed marker for the slow way. */
export function jumpPoints(s: number) {
  const g = ui.empire.galaxy;
  return laneNeighbours(g, s).map((n) => {
    const [x, y] = jumpXY(s, n), [lx, ly] = jumpXY(s, n, JUMP_AT - 36), at = standing(s, n);
    const sel = ui.empire.fleet && (ui.fleet !== null || ui.army !== null);
    return `<g class="jump ${known(n) ? "" : "dim"} ${gateAt(g, s, n) ? "open" : "shut"}" data-jump="${n}"><circle class="jump-hit" cx="${f1(x)}" cy="${f1(y)}" r="${at ? MAP_R + 3 : 18}"/>`
      + (at ? gateImage(x, y, MAP_R, MAP_PX, at.color, at.kind, at.built) : `<rect class="jump-gate" x="${f1(x - 6)}" y="${f1(y - 6)}" width="12" height="12" transform="rotate(45 ${f1(x)} ${f1(y)})"/>`)
      + `<text class="jump-name" x="${f1(lx)}" y="${f1(ly + 4)}">${known(n) ? g.systems[n].name : "?"}</text>`
      + `<title>${stateText(s, n)}${sel ? ". Right-click to send the picked fleet or army there" : at ? ". Click twice to look at it" : ". Click twice to go through"}</title></g>`;
  }).join("");
}
const builder = (by: string) => (ui.empire.rivals.find((r) => r.id === by)?.met ? RIVAL_BY_ID[by].name : "Unknown faction");
const whose = (by: string) => (by === "player" ? "yours" : builder(by) === "Unknown faction" ? "an unknown faction's" : `the ${builder(by)}'s`);
/** What a jump point is and does, for its tooltip and the gate's panel. */
function stateText(s: number, n: number) {
  const g = ui.empire.galaxy, here = gateAt(g, s, n), far = gateAt(g, n, s), at = standing(s, n), to = sname(n);
  return (here ? `Jump gate (${whose(here.by)}): to ${to} in ${GATE.lane} month` : at?.left !== undefined ? `Jump gate being built (${at.left} months). Until then ${to} is years to fly`
    : `Jump point, no gate: ${to} is years to fly. Build one at a shipyard in this system (Yard)`)
    + (far ? `. Ships from the gate on the far side (${whose(far.by)}) come out here` : here ? ". No gate on the far side: the way back is years to fly" : "");
}

// ------------------------------------------------------------------ the gate's own view
/** The gate in view: the ring, its two orbits, and the way each side leads. Click the tesseract in the middle to go through. */
export function gateScene(s: number, n: number): string {
  const a = jumpAngle(ui.empire.galaxy, s, n), at = standing(s, n);
  const spot = (r: number, t: number): XY => [CX + Math.cos(a + t) * r, CY + Math.sin(a + t) * r];
  const [hx, hy] = spot(485, Math.PI), [ox, oy] = spot(452, 0);
  // the same two orbits, drawn the same, as a ring habitat's
  const orbit = (r: number, layer: 0 | 1) => `<circle class="layer-ring l${layer}" cx="${CX}" cy="${CY}" r="${f1(r * VIEW_R)}"/>`
    + `<text class="layer-lbl" x="${f1(CX + Math.cos(0.95) * r * VIEW_R)}" y="${f1(CY + Math.sin(0.95) * r * VIEW_R + 14)}">${RING_LAYERS[layer].short.toUpperCase()}</text>`;
  return `<g class="gate-view" data-jump="${n}"><rect class="jump-hit" x="-600" y="-600" width="2200" height="2200"/>`
    + orbit(OUTSIDE, 1) + (at?.built === 1 ? orbit(INSIDE, 0) : "")
    + (at ? gateImage(CX, CY, VIEW_R, VIEW_PX, at.color, at.kind, at.built) : "")
    + `<circle class="gate-door" data-gatethrough="${n}" cx="${CX}" cy="${CY}" r="96"><title>${known(n) ? `Look at the far end, in ${sname(n)}` : "It leads to an unsurveyed system"}</title></circle></g>`
    + `<text class="jump-name gate-to" x="${f1(ox)}" y="${f1(oy + 5)}">⇢ ${known(n) ? esc(sname(n)) : "?"}</text>`
    + `<g class="ctx" data-ctx="star"><circle cx="${f1(hx)}" cy="${f1(hy)}" r="20" fill="url(#gsun)"/><title>${esc(sname(s))}: back to the system map</title></g>`;
}

interface Pass { who: string; color: string; way: "in" | "out"; left: number; ships: number; fleet?: number }
/** When a trip goes through gate (s, n) and which way, if it still has to. */
function passes(t: Trip, s: number, n: number, ships: Warship[], perHop?: number): { way: "in" | "out"; left: number } | null {
  const plan = navSegs(ui.empire.galaxy, t.path, t.from, t.dest, ships, perHop), k = (t.arrive - t.depart) / Math.max(1e-9, plan.total);
  const seg = plan.segs.find((x) => x.gate && x.sys === s && x.a.kind === "jump" && x.a.toward === n);
  if (!seg) return null;
  const left = Math.ceil(t.depart + seg.t1 * k - ui.empire.month);
  return left > 0 ? { way: seg.gate!, left } : null;
}
/** Everything you know of that is on its way through: warships by fleet, freighters together. */
function traffic(s: number, n: number): Pass[] {
  const e = ui.empire, out: Pass[] = [];
  const sides = [{ id: "player", x: e as { warships: Warship[]; hulls: typeof e.hulls } }, ...e.rivals.filter((r) => r.met).map((r) => ({ id: r.id, x: r as { warships: Warship[]; hulls: typeof e.hulls } }))];
  for (const { id, x } of sides) {
    const you = id === "player", color = holderColor(id), groups = new Map<string, Warship[]>();
    for (const w of x.warships) if (w.flying && w.to !== undefined && !w.jump) { const k = `${w.fleet}:${w.arrive}`; groups.set(k, [...(groups.get(k) ?? []), w]); }
    for (const ws of groups.values()) {
      const p = passes(tripOf(ws[0]), s, n, ws), name = you ? e.navy.find((f) => f.id === ws[0].fleet)?.name ?? "Your ships" : RIVAL_BY_ID[id].name;
      if (p) out.push({ ...p, who: name, color, ships: ws.length, fleet: you ? ws[0].fleet : undefined });
    }
    for (const way of ["in", "out"] as const) {
      const due = x.hulls.flatMap((h) => {
        const f = (you ? e.fleet : e.rivals.find((r) => r.id === id)!.fleet).find((y) => y.hull === h.id && y.depart <= e.month && y.arrive > e.month && !y.jump && (y.path?.length ?? 0) > 1);
        const p = f && passes({ path: f.path!, from: f.from, dest: f.to, depart: f.depart, arrive: f.arrive }, s, n, [], hullDef(h).perHop);
        return p?.way === way ? [p.left] : [];
      });
      if (due.length) out.push({ who: you ? "Your freighters" : `${RIVAL_BY_ID[id].name} freighters`, color, way, left: Math.min(...due), ships: due.length });
    }
  }
  return out.sort((a, b) => a.left - b.left);
}
/** The side panel while a gate is in view. */
export function gatePanel(s: number, n: number): string {
  const at = standing(s, n), rows = traffic(s, n), name = known(n) ? ui.empire.galaxy.systems[n].name : "?";
  const title = at?.kind === "exit" ? `Exit from ${name}` : `Gate to ${name}`;
  const line = at?.kind === "exit" ? "Ships come out here, none go in." : at?.left !== undefined ? `Ready in ${at.left} months.` : at ? `Free, ${GATE.lane} month, for everyone's ships.` : "No gate here yet.";
  return `<h3 title="${esc(stateText(s, n))}">💍 ${esc(title)}</h3>`
    + (at ? `<div class="who"><span class="dot" style="background:${at.color}"></span><b>${at.by === "player" ? "Yours" : esc(builder(at.by!))}</b><small>${line}</small></div>` : `<div class="zero hint">${line}</div>`)
    + `<h3>Coming through</h3>`
    + (rows.map((r) => `<div class="who"><span class="dot" style="background:${r.color}"></span>${r.fleet !== undefined ? `<button class="link" data-fleetcard="${r.fleet}">${esc(r.who)}</button>` : `<b>${esc(r.who)}</b>`}<small>${r.ships} ship${r.ships > 1 ? "s" : ""} ${r.way === "in" ? "leaving" : "arriving"} in ${r.left} mo</small></div>`).join("") || `<div class="zero hint">Nobody for now.</div>`)
    + `<button data-gatethrough="${n}" class="big">${known(n) ? "See the far end" : "Galaxy map"}</button>`;
}

// ------------------------------------------------------------------ where ships are drawn in it
/** Where a trip on stretch `i` of `segs`, `f` along it, is drawn in the gate's own view: on its way along the outside orbit,
 *  going over the ring, or leaving; null when it isn't near. */
export function inGateView(segs: readonly Seg[], i: number, f: number, spot: number): XY | null {
  const n = gateOpen(), seg = segs[i];
  if (n === null || seg.sys !== ui.at) return null;
  const angle = jumpAngle(ui.empire.galaxy, ui.at, n), at = ([x, y]: XY): XY => [CX + x * VIEW_R, CY + y * VIEW_R];
  const leads = (x: Seg | undefined, way: "in" | "out") => x?.gate === way && x.sys === ui.at && x.a.kind === "jump" && x.a.toward === n;
  if (leads(seg, "in") || leads(seg, "out")) return at(through(angle, seg.gate!, f, spot));
  if (leads(segs[i + 1], "in") && f > 0.5) return at(outside(angle, "in", f * 2 - 1, spot));
  if (leads(segs[i - 1], "out") && f < 0.5) return at(outside(angle, "out", f * 2, spot));
  return null;
}
