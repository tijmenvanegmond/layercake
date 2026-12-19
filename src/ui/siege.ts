// The siege, live on the planet view (Tijmen 2026-12-12: "bombardment and defence battles, military district weapons
// need some life, shield isn't visual"): warships bombing the block under their slot, ground guns firing back up
// (flak bursts, rocket arcs, plasma lances), hits and explosions, and the shield domes. It draws what the rules say is
// firing this month (siegeOf: the same picks bombardment and skyFire make) on a loop of its own, in pixel squares, on a
// layer over the planet that the planet's re-renders never touch. Nothing here changes the game.
import { colonyOn, shellingOf, siegeOf } from "../rules/empire.ts";
import { buildingsOn } from "../rules/engine.ts";
import { shieldOf } from "../rules/ground.ts";
import type { Empire } from "../rules/empire.ts";
import { sideOf, sides } from "../rules/factions.ts";
import type { GameState } from "../rules/types.ts";
import { overPlanet } from "../rules/war.ts";
import type { BattleRecord, Fighter, Warship } from "../rules/war.ts";
import { showing } from "./arcade.ts";
import { burst, floatText, ring, sfx, shake } from "./fx.ts";
import { ui } from "./state.ts";
import { $, ang, bands, geo, orbitRadius, xy } from "./util.ts";
import { holderColor } from "./war.ts";

type Pt = [number, number];
const NS = "http://www.w3.org/2000/svg";
/** One art pixel, in view units (the pixel ring's own: 240 units over 48 rows): every effect is drawn in squares on this grid. */
const PX = 5;
const hash = (k: number) => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const snap = (v: number) => Math.round(v / PX) * PX;
const FIRE = ["#fff6d0", "#ffe066", "#ffb03a", "#ff6a2a", "#a8381e"];
const SMOKE = ["#d8d4cc", "#9a968e", "#6a6660", "#45423e"];
const FLAK = ["#ffffff", "#ffe8a0", "#b8b4a8", "#7a766e"];
const PLASMA = ["#ffffff", "#c8f4ff", "#6ad8ff", "#2a8ad0"];
const DOME = "#7ad8ff";

let layer: SVGGElement | null = null;
function host(): SVGGElement {
  if (layer?.isConnected) return layer;
  const svg = document.createElementNS(NS, "svg");
  svg.id = "siege"; svg.setAttribute("viewBox", "0 0 1000 1000"); svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("shape-rendering", "crispEdges");
  $("stage").insertBefore(svg, $("fx"));
  layer = document.createElementNS(NS, "g");
  svg.appendChild(layer);
  return layer;
}

/** Ground top on screen for a block's height (the same radius the pixel ring and the classic bands use). */
const groundR = (h: number) => bands(h).terrain[1];
/** Where a block's guns and bomb hits are: a little above its ground, among the buildings. */
const blockPt = (s: GameState, i: number, up = 30): Pt => xy(groundR(s.blocks[i]?.height ?? 0) + up, ang(s.blocks.length, i));
/** Where a warship sits on screen: over its slot, on its layer's orbit. */
const shipPt = (n: number, w: Warship): Pt => xy(orbitRadius(w.layer ?? 1), ang(n, w.slot ?? 0));

/** Square of `size` art pixels at (x, y). */
const sq = (x: number, y: number, c: string, size = 1, o = 1) => {
  const s = size * PX;
  return `<rect x="${snap(x - s / 2)}" y="${snap(y - s / 2)}" width="${s}" height="${s}" fill="${c}"${o < 1 ? ` opacity="${o.toFixed(2)}"` : ""}/>`;
};
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** A pixel explosion at `p`, `t` 0..1 through it: a hot core, squares flying out, smoke rising (away from the ground). */
function blast(p: Pt, t: number, seed: number, big = 1, out: Pt = [0, -1]): string {
  if (t < 0 || t >= 1) return "";
  let s = "";
  const core = Math.max(0, 1 - t * 2.4);
  if (core > 0) s += sq(p[0], p[1], FIRE[0], Math.round(1 + 3 * big * core)) + sq(p[0], p[1], FIRE[1], Math.round(1 + 2 * big * core));
  const bits = Math.round(6 + 4 * big);
  for (let k = 0; k < bits; k++) {
    const a = hash(seed * 7.3 + k) * Math.PI * 2, d = (8 + 22 * big * hash(seed + k * 3.1)) * Math.min(1, t * 2.2);
    const c = FIRE[Math.min(FIRE.length - 1, 1 + Math.floor(t * 4 + hash(k + seed) * 1.5))];
    if (t < 0.75) s += sq(p[0] + Math.cos(a) * d, p[1] + Math.sin(a) * d, c, t < 0.3 && big > 1 ? 2 : 1);
  }
  // smoke drifts up, away from the ground
  for (let k = 0; k < 3 + big; k++) {
    const u = t * (18 + 10 * k) * big, j = (hash(seed + k * 9.7) - 0.5) * 14 * big;
    const c = SMOKE[Math.min(SMOKE.length - 1, Math.floor(t * SMOKE.length + k * 0.5))];
    if (t > 0.2) s += sq(p[0] + out[0] * u - out[1] * j, p[1] + out[1] * u + out[0] * j, c, k < 2 && big > 1 ? 2 : 1, 1 - t);
  }
  return s;
}
/** Unit vector from the planet's middle out through `p` (on a ring habitat: in, toward the hub). */
const outward = (p: Pt): Pt => { const dx = p[0] - 500, dy = p[1] - 500, l = Math.hypot(dx, dy) || 1, k = geo.inv ? -1 : 1; return [(dx / l) * k, (dy / l) * k]; };

/** What fires over the viewed planet, worked out once per month (the empire object) and kept: the siege, artillery,
 *  and this month's space battle there (Tijmen 2026-12-19 "battles don't pause for anim": drawn live, here). */
type Firing = ReturnType<typeof siegeOf> & { shells: ReturnType<typeof shellingOf>; fight?: BattleRecord };
let memo: { e: Empire; planet: number; siege: Firing } | null = null;
function current(): Firing | null {
  if (ui.view !== "planet" || ui.colony === null) return null;
  if (!memo || memo.e !== ui.empire || memo.planet !== ui.colony) memo = { e: ui.empire, planet: ui.colony, siege: { ...siegeOf(ui.empire, ui.colony), shells: shellingOf(ui.empire, ui.colony), fight: (ui.empire.battles ?? []).find((b) => b.planet === ui.colony) } };
  return memo.siege;
}
const shipById = (e: Empire, side: string, id: number) => (side === "player" ? e.warships : e.rivals.find((r) => r.id === side)?.warships ?? []).find((w) => w.id === id);

/** Is the side owning this block of the viewed ring being bombed right now (its shield domes are held down)? */
export function domesDown(owner: string): boolean {
  const s = current();
  return !!s && s.bombs.some((b) => b.owner === owner);
}
/** The side that holds block `b` of the viewed ring. */
export const ownerOfBlock = (b: GameState["blocks"][number]) => b.holder ?? (ui.foreign && ui.foreign !== "wild" ? ui.foreign : "player");

/** The shield domes over the viewed ring, as SVG for the planet view: a pixel bubble over each dome's block and its
 *  neighbours (its range), shimmering; held down by bombardment, it flickers, cracked. */
export function domesSvg(s: GameState): string {
  const n = s.blocks.length;
  let out = "";
  s.blocks.forEach((b, i) => {
    if (!b.owned && !b.holder) return;
    const range = shieldOf(s, i); // a dark block's dome is off (switched off, or shed in a brownout)
    if (range < 0) return;
    const down = domesDown(ownerOfBlock(b)), half = ((range + 0.48) * 2 * Math.PI) / n;
    const base = Math.min(...[-1, 0, 1].map((k) => groundR(s.blocks[(i + k * range + n) % n]?.height ?? 0)));
    // a bubble, not an egg: as tall as half its width, enough to cover the buildings
    const chord = 2 * base * Math.sin(half), tall = Math.max(ui.art.pixel ? 60 : 90, Math.min(ui.art.pixel ? 95 : 120, chord * 0.5)), a0 = ang(n, i);
    const pts: Pt[] = [];
    for (let k = 0; k <= 32; k++) { const t = -1 + k / 16; pts.push(xy(base - 4 + (tall + 4) * Math.sqrt(Math.max(0, 1 - t * t)), a0 + t * half)); }
    const d = pts.map((p, k) => `${k ? "L" : "M"}${snap(p[0])},${snap(p[1])}`).join(" ");
    // pixel rim: a dotted run of squares along the bubble, its sheen marching round
    out += `<g class="dome${down ? " down" : ""}" pointer-events="none"><path class="dome-fill" d="${d} Z" fill="${DOME}"/>`
      + `<path class="dome-rim" d="${d}" stroke="${DOME}"/><path class="dome-sheen" d="${d}" stroke="#ffffff"/></g>`;
  });
  return out;
}

// ------------------------------------------------------------------ the loop
let lastDraw = 0;
/** Draw this frame of the siege over the viewed planet (called from the frame loop, about 20 times a second). */
export function drawSiege(now: number) {
  if (now - lastDraw < 50) return;
  lastDraw = now;
  const g = host();
  const s = current();
  if (!s || showing() || (!s.bombs.length && !s.guns.length && !s.shells.length && !s.fight)) { if (g.childElementCount) g.innerHTML = ""; return; }
  const e = ui.empire, st = ui.state, n = st.blocks.length, t = now / 1000;
  let out = "";
  // bombs: each bombing ship fires a salvo every couple of seconds, shells falling to the block under it
  for (const b of s.bombs) {
    const w = shipById(e, b.by, b.ship);
    if (!w) continue;
    const from = shipPt(n, w), to = blockPt(st, b.block, 22), shells = b.cls === "battleship" ? 3 : b.cls === "cruiser" ? 2 : 1;
    const big = b.cls === "battleship" ? 1.8 : b.cls === "cruiser" ? 1.3 : 1, period = 2.2, color = holderColor(b.by);
    for (let k = 0; k < shells; k++) {
      const off = hash(b.ship * 1.7) * period + k * 0.22, cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc, seed = b.ship * 31 + cyc * 7 + k;
      const jit = (hash(seed) - 0.5) * 16, land: Pt = [to[0] + jit * outward(to)[1], to[1] - jit * outward(to)[0]];
      if (p < 0.06) out += sq(from[0], from[1], "#ffffff", 3) + sq(from[0], from[1], color, 2);
      if (p < 0.42) {
        const f = p / 0.42, at = lerp(from, land, f * f);
        for (let j = 3; j >= 1; j--) { const q = lerp(from, land, Math.max(0, f - j * 0.04) ** 2); out += sq(q[0], q[1], FIRE[Math.min(4, j + 1)], 1, 1 - j * 0.25); }
        out += sq(at[0], at[1], FIRE[1], b.cls === "frigate" ? 1 : 2) + sq(at[0], at[1], "#ffffff", 1);
      } else out += blast(land, (p - 0.42) / 0.5, seed, big, outward(land));
    }
  }
  // ground guns: flak bursts round the target, rockets arcing up on smoke, plasma lances straight up
  for (const gsh of s.guns) {
    const w = shipById(e, gsh.at, gsh.ship);
    if (!w) continue;
    const from = blockPt(st, gsh.block, 34), to = shipPt(n, w), seed = gsh.block * 13 + gsh.ship;
    if (gsh.gun === "flak_battery" || gsh.gun === "city_flak") {
      const period = 0.9, off = hash(seed) * period, cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc;
      out += p < 0.1 ? sq(from[0], from[1], FLAK[1], 2) : "";
      for (let k = 0; k < 3; k++) {
        const pk = p - k * 0.12;
        if (pk < 0 || pk > 0.55) continue;
        const f = pk / 0.3, sd = seed + cyc * 5 + k, aim: Pt = [to[0] + (hash(sd) - 0.5) * 40, to[1] + (hash(sd + 1) - 0.5) * 40];
        if (f < 1) out += sq(...lerp(from, aim, f), FLAK[0], 1);
        else { const u = (pk - 0.3) / 0.25, c = FLAK[Math.min(3, Math.floor(u * 4))]; for (let j = 0; j < 5; j++) { const a = j * 1.26 + sd, d = 3 + u * 8; out += sq(aim[0] + Math.cos(a) * d, aim[1] + Math.sin(a) * d, c, 1, 1 - u * 0.6); } }
      }
    } else if (gsh.gun === "rocket_battery") {
      const period = 2.6, off = hash(seed) * period, cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc;
      // up out of the silo, then bending over toward the ship
      const up = outward(from), mid: Pt = [from[0] + up[0] * 90, from[1] + up[1] * 90];
      const bez = (f: number): Pt => { const a = lerp(from, mid, f), b2 = lerp(mid, to, f); return lerp(a, b2, f); };
      if (p < 0.5) {
        const f = p / 0.5;
        for (let j = 6; j >= 1; j--) { const q = bez(Math.max(0, f - j * 0.05)); out += sq(q[0], q[1], SMOKE[Math.min(3, j >> 1)], 1, 0.9 - j * 0.12); }
        const at = bez(f); out += sq(at[0], at[1], FIRE[2], 2) + sq(at[0], at[1], FIRE[0], 1);
      } else out += blast(to, (p - 0.5) / 0.4, seed + cyc, 1, outward(to));
    } else {
      // plasma: charge at the gun, then a lance of light straight up to the ship
      const period = 2.0, off = hash(seed) * period, cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc;
      if (p < 0.3) out += sq(from[0], from[1], PLASMA[2], 1 + Math.round(p * 10)) + sq(from[0], from[1], PLASMA[0], 1);
      else if (p < 0.5) {
        const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / PX);
        for (let k = 0; k <= steps; k++) { const q = lerp(from, to, k / steps); out += sq(q[0], q[1], PLASMA[2], 3) + sq(q[0], q[1], PLASMA[0], 1); }
        out += sq(to[0], to[1], PLASMA[1], 5);
      } else out += blast(to, (p - 0.5) / 0.4, seed + cyc, 1.2, outward(to)).replaceAll(FIRE[2], PLASMA[2]).replaceAll(FIRE[3], PLASMA[3]);
    }
  }
  out += shellsSvg(s.shells, st, t);
  if (s.fight) out += battleSvg(s.fight, n, t);
  g.innerHTML = out;
}

/** The month's space battle over the viewed planet, on a loop while the month runs: every unit fires at the enemies it
 *  hit this month (Fighter.foes): frigates and platforms in quick bolts, cruisers in beams; a battleship's salvo arcs
 *  out over the planet and comes down on the far side in a big blast; units the month destroys flicker. */
function battleSvg(b: BattleRecord, n: number, t: number): string {
  const at = (f: Fighter): Pt => xy(orbitRadius(f.layer), ang(n, f.block ?? f.slot ?? 0));
  const sides = [{ us: b.mine, them: b.theirs, color: holderColor("player") }, { us: b.theirs, them: b.mine, color: holderColor(b.foe) }];
  let out = "";
  for (const { us, them, color } of sides) for (const f of us) {
    const from = at(f);
    // a unit going down this month: it flickers, smoking
    if (f.dmg >= f.hp && Math.floor(t * 6 + f.id) % 2) out += sq(from[0], from[1], FIRE[2], 2) + sq(from[0] + 4, from[1] - 6, SMOKE[1], 1, 0.7);
    for (const [k, id] of (f.foes ?? []).entries()) {
      const foe = them.find((x) => x.id === id);
      if (!foe) continue;
      const to = at(foe), seed = Math.abs(f.id) * 13 + Math.abs(id) * 7 + k;
      if (f.salvo) {
        // the salvo: up and out over the horizon, down on the target (longer cycle, heavy shells)
        const period = 3.4, off = hash(seed) * period, cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc;
        const mid = xy(orbitRadius(1) + 220, (ang(n, f.slot ?? 0) + ang(n, foe.block ?? foe.slot ?? 0)) / 2 + (Math.abs(ang(n, f.slot ?? 0) - ang(n, foe.block ?? foe.slot ?? 0)) > Math.PI ? Math.PI : 0));
        const arc = (u: number): Pt => lerp(lerp(from, mid, u), lerp(mid, to, u), u);
        if (p < 0.08) out += sq(from[0], from[1], "#ffffff", 4) + sq(from[0], from[1], color, 3);
        if (p < 0.6) for (let j = 0; j < 3; j++) {
          const u = p / 0.6 - j * 0.05;
          if (u < 0) continue;
          for (let q = 4; q >= 1; q--) { const r = arc(Math.max(0, u - q * 0.02)); out += sq(r[0], r[1], FIRE[Math.min(4, q)], 1, 1 - q * 0.2); }
          const r = arc(u); out += sq(r[0], r[1], FIRE[1], 2) + sq(r[0], r[1], "#ffffff", 1);
        }
        else out += blast(to, (p - 0.6) / 0.38, seed + cyc, 2.2, outward(to));
      } else if (f.what === "cruiser") {
        const period = 1.6, off = hash(seed) * period, p = (((t - off) / period) % 1 + 1) % 1;
        if (p < 0.22) {
          const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / PX));
          for (let j = 0; j <= steps; j++) { const r = lerp(from, to, j / steps); out += sq(r[0], r[1], color, 1, 0.9); }
          out += sq(to[0], to[1], "#ffffff", 2);
        }
      } else {
        const period = 0.8, off = hash(seed) * period, p = (((t - off) / period) % 1 + 1) % 1;
        if (p < 0.5) { const u = p / 0.5, r = lerp(from, to, u), r2 = lerp(from, to, Math.max(0, u - 0.06)); out += sq(r2[0], r2[1], color, 1, 0.6) + sq(r[0], r[1], "#ffffff", 1); }
        else if (p < 0.62) out += sq(to[0] + (hash(seed + 1) - 0.5) * 10, to[1] + (hash(seed + 2) - 0.5) * 10, FIRE[1], 2);
      }
    }
  }
  return out;
}

/** Artillery on the ground (Tijmen 2026-12-13): each battery lobs shells in a high arc onto the block it is shelling, a
 *  flash and a puff of smoke at the guns, a burst of fire and dirt where they land. Only what you can see: a rival's
 *  guns on ground you haven't scouted stay dark. */
function shellsSvg(shells: Firing["shells"], st: GameState, t: number): string {
  const n = st.blocks.length, seen = (i: number) => (st.blocks[i]?.vision ?? 0) >= 1;
  let out = "";
  for (const sh of shells) {
    if (sh.by !== "player" && !(seen(sh.from) && seen(sh.block))) continue;
    const from = blockPt(st, sh.from, 14), to = blockPt(st, sh.block, 8), up = outward(from), color = holderColor(sh.by);
    const lift = 70 + 25 * Math.min(2, Math.round(Math.abs(((sh.block - sh.from + n + n / 2) % n) - n / 2)));
    const mid: Pt = [(from[0] + to[0]) / 2 + up[0] * lift, (from[1] + to[1]) / 2 + up[1] * lift];
    const arc = (f: number): Pt => lerp(lerp(from, mid, f), lerp(mid, to, f), f);
    for (let k = 0; k < Math.min(3, sh.guns); k++) {
      const period = 1.7, seed = sh.from * 17 + sh.block * 5 + k * 3, off = hash(seed) * period + k * 0.45;
      const cyc = Math.floor((t - off) / period), p = (t - off) / period - cyc;
      // the gun: a muzzle flash in the side's colour, then smoke drifting up
      if (p < 0.08) out += sq(from[0], from[1], "#ffffff", 2) + sq(from[0] + up[0] * PX, from[1] + up[1] * PX, color, 2);
      else if (p < 0.35) { const u = (p - 0.08) / 0.27; out += sq(from[0] + up[0] * (8 + u * 18), from[1] + up[1] * (8 + u * 18), SMOKE[Math.min(3, Math.floor(u * 4))], 1, 1 - u * 0.7); }
      // the shell: a hot dot with a short trail, up and over
      if (p < 0.55) {
        const f = p / 0.55;
        for (let j = 3; j >= 1; j--) { const q = arc(Math.max(0, f - j * 0.035)); out += sq(q[0], q[1], FIRE[Math.min(4, j + 1)], 1, 1 - j * 0.25); }
        const at = arc(f); out += sq(at[0], at[1], FIRE[1], 1);
      } else {
        const jit = (hash(seed + cyc) - 0.5) * 18, land: Pt = [to[0] + jit * outward(to)[1], to[1] - jit * outward(to)[0]];
        out += blast(land, (p - 0.55) / 0.4, seed + cyc, 0.8, outward(land));
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------ what fell this month
/** After a month: a big blast where a warship over the viewed planet went down, and one on every structure the bombs
 *  knocked down there (named as it falls). */
export function siegeFeedback(was: Empire, now: Empire) {
  if (ui.view !== "planet" || ui.colony === null || showing()) return;
  const planet = ui.colony, st = ui.state, n = st.blocks.length;
  let booms = 0;
  // ships lost over this planet (in a slot here last month, gone now)
  for (const id of sides(was)) {
    const before = id === "player" ? was.warships : was.rivals.find((r) => r.id === id)?.warships ?? [];
    const alive = new Set((id === "player" ? now.warships : now.rivals.find((r) => r.id === id)?.warships ?? []).map((w) => w.id));
    for (const w of before) {
      if (alive.has(w.id) || overPlanet(w) !== planet || w.slot === undefined) continue;
      const p = shipPt(n, w);
      setTimeout(() => { burst(p[0], p[1], "#fff3c4", 14, 40); burst(p[0], p[1], holderColor(id), 18, 70); ring(p[0], p[1], "#ffb057", 70, 4); }, booms * 200);
      booms++;
    }
  }
  // structures knocked down by bombs: compare every colony on this ring before and after, on the blocks bombed
  const hit = new Set(siegeOf(was, planet).bombs.map((b) => b.block));
  for (const id of sides(now)) {
    const c = sideOf(now, id).find((x) => x.planet === planet), o = (id === "player" ? colonyOn(was, planet) : sideOf(was, id).find((x) => x.planet === planet));
    if (!c || !o || c.state.blocks.length !== o.state.blocks.length) continue;
    c.state.blocks.forEach((b, i) => {
      const ob = o.state.blocks[i];
      const lost = buildingsOn(ob).filter((x) => !buildingsOn(b).includes(x)).length + (b.district === ob.district && b.level < ob.level ? 1 : 0);
      if (!lost || !hit.has(i)) return;
      const p = blockPt(st, i, 40);
      setTimeout(() => { burst(p[0], p[1], "#fff3c4", 12, 34); burst(p[0], p[1], "#ff7a3a", 20, 60); ring(p[0], p[1], "#ffb057", 60, 4); floatText(p[0], p[1] - 24, "destroyed", "#ff9b8b", { size: 15 }); }, booms * 200);
      booms++;
    });
  }
  if (booms) { sfx.boom(); shake(Math.min(8, 2 + booms * 2)); }
}
