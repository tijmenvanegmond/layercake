// Invasions played out on the ring: one drop pod per unit streaks down from orbit on its own (staggered, glowing from
// re-entry, retro-burning just above the ground) onto the picked block, the defender's cities fire flak up at them,
// pods that are hit burst into pixels, and the survivors stand on the block (Tijmen 2026-12-10: pods, not invaders). Drawn like the pixel ring (a polar strip of 16 px
// block columns, bent round the planet), on a canvas over the SVG. The outcome is the rules' (empire.drops): one
// pod per unit, and exactly the pods the rules say were shot down are hit. The galaxy clock holds while it plays;
// Esc, Space or the Skip button ends it. On a ring habitat (drawn inside out) the transports wait outside the rim: the pods
// climb over the rim into the open interior, turn there, and come down onto the inner face (Tijmen 2026-12-11).
import { ui } from "./state.ts";
import { battleShowing, skipBattle } from "./battle.ts";
import { surfaceRow, TILE, R0 } from "./pixel.ts";
import { ringFace, svg } from "./util.ts";
import { makeWarp, warpGeo } from "./warp.ts";
import type { Warp } from "./warp.ts";
import { hideOverlay, makeOverlay } from "./overlay.ts";

const ROW = 5, AH = 70; // rows of 5 units from the deposit band out to the edge of the view (r 150..500)
/** Rows under the deposit band, down to r 40: on a ring habitat that is out past its rim, where its orbits are
 *  (screen 600..490). Rows count from the deposit band, so these are -LOW..-1. */
const LOW = 22, ROWS = AH + LOW;
const T_POD = 1.7, T_RING = 2.6, T_SPREAD = 2.6, SPEED = 95; // seconds one pod falls (or climbs over a ring's rim and comes down), over how long the pods leave orbit, flak speed in pixels/s
/** A ring's high orbit as a row (r 66, past the rim), and where the pods turn in the open interior (most of the way
 *  from the inner face to the hub, on a ring of any size). */
const RING_ORBIT_ROW = -17, turnRow = () => Math.round((warpGeo.inv - 0.6 * ringFace() - R0) / ROW);
const MAX_PODS = 120;
const rgba = (hex: string, a = 255) => { const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)); return ((a << 24) | (v[2] << 16) | (v[1] << 8) | v[0]) >>> 0; };
const FIRE = ["#ffffff", "#fff3a0", "#ffd060", "#ff9a3a", "#e0502a", "#8a3a3a", "#4a3a44"].map((c) => rgba(c));
const DOME = rgba("#90d8ff", 170), YELLOW = rgba("#ffd060"), STEALTH = rgba("#262836"), HEAVY_TRAIL = rgba("#ff5a4a", 220);
const EXHAUST = rgba("#9ad0ff", 170), TRACER = rgba("#fff6c0"), TRAIL = rgba("#ffb84a", 200), MUZZLE = rgba("#ffffff"), GUN = rgba("#9aa0b0"), GUN2 = rgba("#5a6070"), DUST = rgba("#c8b088"), FLAME = [rgba("#ffd060"), rgba("#ff7a2a")];

/** Drop pod, top row outermost: a capsule with a window, landing legs and retro flames under it (toward the ground). */
const POD = ["..h..", ".hhh.", "hwhwh", "hhhhh", "d.d.d", ".f.f."];
/** Per troop type: armor comes in a heavy lander, engineers' pods have a yellow band, commandos' are dark. */
const PODS: Record<PodKind, string[]> = {
  infantry: POD,
  engineer: ["..h..", ".hhh.", "hwhwh", "yyyyy", "d.d.d", ".f.f."],
  commando: ["..k..", ".kkk.", "khkhk", "kkkkk", "k.k.k", ".f.f."],
  armor: ["..hhh..", ".hhhhh.", "hhwhwhh", "hhhhhhh", "hdhdhdh", "d.d.d.d", ".f.f.f."],
  artillery: ["..h..", ".hhh.", "hwhwh", "hkhkh", "d.d.d", ".f.f."],
  // the colony ship itself coming down to stand as a Landing Site (Tijmen 2026-12-17): nose first, legs out, big burn
  colony: ["...h...", "..hhh..", "..hwh..", "..hhh..", ".dhhhd.", "dhhhhhd", "d.hkh.d", "d.f.f.d", "..f.f.."],
};
export type PodKind = "infantry" | "armor" | "engineer" | "commando" | "artillery" | "colony";

/** x0: where it leaves orbit; xt: where it turns inside a ring (unused on a planet); x1: where it lands. */
type Pod = { k: number; kind: PodKind; t0: number; x0: number; xt: number; x1: number; dieAt: number | null; dead: boolean; down: boolean };
type Shot = { t0: number; t1: number; x0: number; y0: number; x1: number; y1: number; hit: boolean; heavy?: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; t0: number; life: number; dust?: boolean };
type Show = {
  n: number; W: number; sub: number; target: number; ring: boolean; T: number; turn: number; heights: number[]; color: number; dark: number; guns: number[]; batteries: number[]; domes: number[];
  pods: Pod[]; shots: Shot[]; sparks: Spark[]; t: number; end: number; done: () => void; skirmish: boolean;
};

let show: Show | null = null;
let canvas: HTMLCanvasElement | null = null, hud: HTMLDivElement | null = null;
let warp: Warp | null = null;
const later: (() => void)[] = [];
let last = 0;

/** The block pods are coming down on right now (its new troops stay hidden until they land), or null. */
export const landingBlock = () => (show && !show.skirmish ? show.target : null);
/** A show is playing, a landing here or a space battle (battle.ts): the galaxy clock and the news wait for it. */
export const showing = () => (show !== null && !show.skirmish) || battleShowing();
/** A space battle ended: run what waited for it (unless a landing is playing now). */
export function flushLater() { if (!showing()) for (const fn of later.splice(0)) fn(); }

function ensure() {
  if (canvas) return;
  ({ canvas, hud } = makeOverlay("arcade", showing, skip));
  warp = makeWarp(canvas, R0 - LOW * ROW, R0 + AH * ROW);
}

/** Run fn once the show is over (news that would give the ending away waits for it). */
export function afterShow(fn: () => void) { if (showing()) later.push(fn); else fn(); }

/** Stop the show now; its ending (the landing effects) still runs. */
export function skip() { if (show) finish(); }
/** End whatever show is up, landing and space battle both (main.ts: one that got stuck). */
export function skipShows() {
  try { skipBattle(); } finally { if (show) { show = null; looping = false; hideOverlay({ canvas, hud }); flushLater(); } }
}

function finish() {
  const s = show!; show = null;
  hideOverlay({ canvas, hud });
  s.done();
  flushLater();
}

const colOf = (block: number) => block * TILE + 8;
/** Screen units (of the 1000-unit view) one strip pixel spans round a ring of n blocks, at screen radius r. */
const pxAt = (n: number, r: number) => (2 * Math.PI * r) / (n * TILE);
/** Strip pixels are cut this many times finer round the ring than the ground's art, so pods and sparks stay square
 *  where they fly (small rings and habitats stretch a strip pixel wide). */
const subOf = (n: number, ring: boolean) => Math.max(1, Math.round(pxAt(n, ring ? warpGeo.inv - 250 : 400) / ROW));
/** Where a city's gun stands: on its art's left (mirrored on a ring, whose tiles are drawn flipped). */
const gunX = (s: Show, block: number) => block * TILE + (s.ring ? 13 : 2);
/** Shortest signed column distance round the ring. */
const wrapDx = (W: number, dx: number) => ((((dx + W / 2) % W) + W) % W) - W / 2;

/** How far along pod p is at time t, 0..1 (on a ring the first half is the climb over the rim). */
const progress = (s: Show, p: Pod, t: number) => Math.max(0, Math.min(1, (t - p.t0) / s.T));
/** How far down pod p is at time t: 0 at the top of its fall, 1 on the ground (fast, then a retro burn the last
 *  stretch). On a ring it falls from where it turned; before that it is climbing (negative). */
function fallOf(s: Show, p: Pod, t: number) {
  let u = progress(s, p, t);
  if (s.ring) { if (u < 0.5) return -1; u = (u - 0.5) / 0.5; }
  return u < 0.8 ? 0.93 * (u / 0.8) ** 1.7 : 0.93 + 0.07 * Math.sin(((u - 0.8) / 0.2) * Math.PI / 2);
}
/** Where pod p is at time t (strip coordinates: x column, y row). */
function podAt(s: Show, p: Pod, t: number): [number, number] {
  const land = surfaceRow(s.heights[s.target]) + PODS[p.kind].length - 1;
  if (s.ring) {
    const u = progress(s, p, t);
    // out from the transports past the rim, over the ground and into the open middle, easing to a turn there
    if (u < 0.5) { const v = u / 0.5; return [p.x0 + (p.xt - p.x0) * v, RING_ORBIT_ROW + (s.turn - RING_ORBIT_ROW) * Math.sin((v * Math.PI) / 2)]; }
    const f = fallOf(s, p, t);
    return [p.xt + (p.x1 - p.xt) * Math.min(1, f / 0.93), s.turn - (s.turn - land) * f];
  }
  const top = AH + 6, f = fallOf(s, p, t);
  return [p.x0 + (p.x1 - p.x0) * Math.min(1, f / 0.93), top - (top - land) * f];
}
const podEnd = (s: Show, p: Pod) => p.t0 + s.T;

/** The colony ship touching down on `target` in the view (a ring in orbit phase), then `done` (which lands it in the rules). */
export function playTouchdown(target: number, color: string, done: () => void) {
  playDrop({ target, pods: [{ kind: "colony", hit: false }], color, guns: [], batteries: [], domes: [], mine: true, done, slow: 1.8, title: `Your colony ship is coming down on block ${target + 1}` });
}
/** Play a troop landing on the ring in view: one pod per entry of `pods` (those with `hit` get shot down). `guns` are
 *  the defender's city blocks, `batteries` its Flak Batteries (they fire more), `domes` its Shield Domes. */
export function playDrop(opts: { target: number; pods: { kind: PodKind; hit: boolean }[]; color: string; guns: number[]; batteries: number[]; domes: number[]; mine: boolean; done: () => void; title?: string; slow?: number }) {
  ensure();
  if (show) finish();
  const blocks = ui.state.blocks, n = blocks.length, W = n * TILE;
  const heights = blocks.map((b) => (b.vision >= 1 ? b.height : 1));
  // one pod per unit, leaving orbit one after another (heavy landers first), each on its own line into the block
  const list = [...opts.pods].sort((a, b) => (a.kind === "armor" ? 0 : 1) - (b.kind === "armor" ? 0 : 1) || Math.random() - 0.5).slice(0, MAX_PODS);
  const ring = warpGeo.inv > 0, T = (ring ? T_RING : T_POD) * (opts.slow ?? 1);
  const side = Math.random() < 0.5 ? -1 : 1, gap = Math.min(0.22, T_SPREAD / Math.max(1, list.length)), pods: Pod[] = [];
  list.forEach((x, k) => {
    const x1 = colOf(opts.target) + (list.length > 1 ? ((k * 7) % 13) - 6 : 0);
    // on a ring they come over the rim off to one side, so the climb and the fall don't overlap
    const x0 = ring ? x1 + side * (70 + Math.random() * 40) / pxAt(n, warpGeo.inv - 150) : x1 + side * (18 + Math.random() * 26);
    pods.push({ k, kind: x.kind, t0: 0.3 + k * gap + Math.random() * gap * 0.6, x0, xt: x1 + side * (25 + Math.random() * 20) / pxAt(n, ringFace() * 0.8), x1, dieAt: null, dead: false, down: false });
  });
  const doomed = list.map((x, k) => (x.hit ? k : -1)).filter((k) => k >= 0);
  const guns = [...opts.guns, ...opts.batteries];
  const lastDown = pods.reduce((m, p) => Math.max(m, p.t0 + T), 0);
  const s: Show = { n, W, sub: subOf(n, ring), target: opts.target, ring, T, turn: turnRow(), heights, color: rgba(opts.color), dark: rgba(shade(opts.color)), guns, batteries: opts.batteries, domes: opts.domes, pods, shots: [], sparks: [], t: 0, end: lastDown + 1.1, done: opts.done, skirmish: false };
  // a doomed pod is hit somewhere on its way down, before the retro burn (on a ring: inside, once it has turned)
  const [h0, h1] = ring ? [0.58, 0.8] : [0.3, 0.7], [m0, m1] = ring ? [0.4, 0.9] : [0.2, 0.8];
  for (const k of doomed) pods[k].dieAt = pods[k].t0 + T * (h0 + Math.random() * (h1 - h0));
  if (guns.length) {
    for (const p of pods) if (p.dieAt !== null) aim(s, p, p.dieAt, true);
    // and plenty of misses: more guns, more flak (batteries fire three times as much)
    const misses = 4 + opts.guns.length * 4 + opts.batteries.length * 12;
    for (let j = 0; j < misses; j++) { const p = pods[Math.floor(Math.random() * pods.length)], t = p.t0 + T * (m0 + Math.random() * (m1 - m0)); if (p.kind !== "commando" && (p.dieAt === null || p.dieAt > t)) aim(s, p, t, false); }
  }
  show = s; last = performance.now();
  const count = (k: PodKind) => opts.pods.filter((p) => p.kind === k).length;
  const what = [`${count("infantry")} infantry`, count("armor") ? `${count("armor")} armor` : "", count("engineer") ? `${count("engineer")} engineer${count("engineer") > 1 ? "s" : ""}` : "", count("commando") ? `${count("commando")} commando${count("commando") > 1 ? "s" : ""}` : "", count("artillery") ? `${count("artillery")} artillery` : ""].filter(Boolean).join(", ");
  const def = [opts.guns.length ? `${opts.guns.length} cit${opts.guns.length === 1 ? "y" : "ies"}` : "", opts.batteries.length ? `${opts.batteries.length} flak batter${opts.batteries.length === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" and ");
  hud!.innerHTML = opts.title ? `<b>${opts.title}</b> <button>Skip ⏭</button>` : `<b>${opts.mine ? "Your drop pods are going in" : "Enemy drop pods incoming"}${ring ? " over the rim" : ""}</b>: ${what}${def ? `. ${def} firing` : ". No defences"} <button>Skip ⏭</button>`;
  hud!.style.display = "";
  canvas!.style.display = "";
  startLoop();
}

/** A month of ground fighting on the ring in view: flak traded across each front, a few hits. Doesn't hold the clock. */
export function playSkirmish(fronts: [number, number][], colorA: string, colorB: string) {
  if (show || !fronts.length) return;
  ensure();
  const blocks = ui.state.blocks, n = blocks.length;
  const heights = blocks.map((b) => (b.vision >= 1 ? b.height : 1));
  const s: Show = { n, W: n * TILE, sub: subOf(n, warpGeo.inv > 0), target: fronts[0][0], ring: warpGeo.inv > 0, T: T_POD, turn: 0, heights, color: rgba(colorA), dark: rgba(colorB), guns: [], batteries: [], domes: [], pods: [], shots: [], sparks: [], t: 0, end: 1.6, done: () => {}, skirmish: true };
  for (const [a, b] of fronts.slice(0, 4)) for (let k = 0; k < 6; k++) {
    const [from, to] = k % 2 ? [b, a] : [a, b], t0 = Math.random() * 0.9;
    const x0 = colOf(from) + (Math.random() * 6 - 3), y0 = surfaceRow(heights[from]) + 2 + Math.random() * 3;
    const x1 = colOf(to) + (Math.random() * 8 - 4), y1 = surfaceRow(heights[to]) + 1 + Math.random() * 4;
    s.shots.push({ t0, t1: t0 + Math.hypot(wrapDx(s.W, x1 - x0), y1 - y0) / (SPEED * 0.7), x0, y0, x1: x0 + wrapDx(s.W, x1 - x0), y1, hit: k % 3 === 0 });
  }
  show = s; last = performance.now();
  canvas!.style.display = "";
  startLoop();
}

function shade(hex: string) { const v = [1, 3, 5].map((k) => Math.round(parseInt(hex.slice(k, k + 2), 16) * 0.55)); return `#${v.map((x) => x.toString(16).padStart(2, "0")).join("")}`; }

/** Fire from the nearest gun so the round meets pod p at time t (or just misses it). */
function aim(s: Show, p: Pod, t: number, hit: boolean) {
  const [px, py] = podAt(s, p, t);
  const g = s.guns.reduce((best, b) => (Math.abs(wrapDx(s.W, colOf(b) - px)) < Math.abs(wrapDx(s.W, colOf(best) - px)) ? b : best), s.guns[0]);
  const x0 = gunX(s, g), y0 = surfaceRow(s.heights[g]) + 3;
  const x1 = x0 + wrapDx(s.W, px - x0) + (hit ? 0 : (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 4)), y1 = py + (hit ? 0 : Math.random() * 6);
  const t0 = t - Math.hypot(x1 - x0, y1 - y0) / SPEED;
  if (t0 < 0.15) return;
  // a miss flies on past its mark
  s.shots.push({ t0, t1: hit ? t : t + 0.6, x0, y0, x1: hit ? x1 : x0 + (x1 - x0) * 1.6, y1: hit ? y1 : y0 + (y1 - y0) * 1.6, hit, heavy: s.batteries.includes(g) });
}

function burst(s: Show, x: number, y: number, k: number, speed: number, dust = false) {
  for (let j = 0; j < k; j++) { const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7); s.sparks.push({ x, y, vx: (Math.cos(a) * v) / s.sub, vy: Math.sin(a) * v * 0.8 + (dust ? 4 : 0), t0: s.t, life: 0.4 + Math.random() * 0.5, dust }); }
}

/** One animation loop at a time: a show started while another runs reuses the loop (two loops ran it twice as fast). */
let looping = false;
function startLoop() { if (!looping) { looping = true; requestAnimationFrame(frame); } }

/** One frame of the show. If drawing it throws, the show ends there (its ending still runs): a show left up holds the
 *  galaxy clock, which looked like the game had stopped. */
function frame(now: number) {
  try { play(now); } catch (err) { looping = false; if (show) { try { finish(); } finally { show = null; } } throw err; }
}
function play(now: number) {
  const s = show;
  if (!s) { looping = false; return; }
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  s.t += dt;
  if (!s.skirmish) {
    for (const p of s.pods) if (!p.dead && p.dieAt !== null && s.t >= p.dieAt) { p.dead = true; const [x, y] = podAt(s, p, p.dieAt); burst(s, x, y, 16, 26); }
    // each pod that touches down kicks up dust
    for (const p of s.pods) if (!p.dead && !p.down && s.t >= podEnd(s, p)) { p.down = true; const big = p.kind === "colony"; burst(s, p.x1, surfaceRow(s.heights[s.target]) + 1, big ? 40 : 8, big ? 24 : 14, true); }
  } else {
    for (const sh of s.shots) if (sh.hit && s.t >= sh.t1 && s.t - dt < sh.t1) burst(s, sh.x1, sh.y1, 6, 14);
  }
  // heavy flak bursts in the air where it ends, hit or miss
  if (!s.skirmish) for (const sh of s.shots) if (sh.heavy && !sh.hit && s.t >= sh.t1 && s.t - dt < sh.t1) burst(s, sh.x1, sh.y1, 5, 10);
  if (s.t >= s.end) { looping = false; finish(); return; }
  draw(s);
  requestAnimationFrame(frame);
}

function draw(s: Show) {
  const cv = canvas!, box = { width: svg.clientWidth, height: svg.clientHeight }, side = Math.min(box.width, box.height);
  if (side <= 0) return;
  const size = Math.min(1400, Math.round(side * (window.devicePixelRatio || 1)));
  Object.assign(cv.style, { width: `${side}px`, height: `${side}px`, left: `${(box.width - side) / 2}px`, top: `${(box.height - side) / 2}px` });
  warp!.resize(size);
  const sub = s.sub, W = s.W * sub, buf = new Uint32Array(W * ROWS);
  // x in strip pixels of the ground's art; drawn at the finer cut (art offsets go in as fractions: 1 / sub per pixel)
  const put = (x: number, y: number, c: number) => {
    let xi = ((Math.round((x - 8) * sub + 8) % W) + W) % W; const yi = Math.round(y) + LOW;
    if (yi < 0 || yi >= ROWS) return;
    // a ring's tiles are drawn mirrored (its art faces in): mirror back, so pods travel smoothly round it
    if (s.ring) xi = xi - (xi % TILE) + TILE - 1 - (xi % TILE);
    buf[(ROWS - 1 - yi) * W + xi] = c;
  };
  const t = s.t, fr = Math.floor(t * 8);
  // the defenders' guns: a turret on each city block, flashing as it fires
  // shield domes: a shimmering bubble over the block and its neighbours
  for (const d of s.domes) {
    const cx = colOf(d), y0 = surfaceRow(s.heights[d]);
    for (let j = (-TILE - 6) * sub; j <= (TILE + 6) * sub; j++) { const dx = j / sub, r = Math.round(10 * Math.sqrt(Math.max(0, 1 - (dx / (TILE + 7)) ** 2))); if ((j + fr) % 3) put(cx + dx, y0 + r, DOME); }
  }
  for (const g of s.guns) {
    const x = gunX(s, g), y = surfaceRow(s.heights[g]), l = x - 1 / sub, r = x + 1 / sub;
    put(l, y, GUN2); put(x, y, GUN); put(r, y, GUN2); put(x, y + 1, GUN); put(x, y + 2, GUN2);
    if (s.batteries.includes(g)) { put(l, y + 1, GUN); put(r, y + 1, GUN); put(l, y + 2, GUN2); put(r, y + 2, GUN2); }
    if (s.shots.some((sh) => Math.abs(sh.x0 - x) < 1 && t >= sh.t0 && t < sh.t0 + 0.08)) { put(x, y + 3, MUZZLE); put(l, y + 3, FIRE[2]); put(r, y + 3, FIRE[2]); }
  }
  // pods: a glowing streak on the way in, retro flames near the ground, then standing on the block
  for (const p of s.pods) {
    if (p.dead || t < p.t0) continue;
    const [x, y] = podAt(s, p, t), f = fallOf(s, p, t), sprite = PODS[p.kind], half = (sprite[0].length - 1) / 2, burn = f >= 0.93 && t < podEnd(s, p);
    if (f < 0) {
      // climbing over a ring's rim: engines firing behind it, back toward the orbit it left (cold: no air out there)
      const dx = (p.x0 - p.xt) / (s.turn - RING_ORBIT_ROW);
      for (let k = 1; k <= 5; k++) put(x + dx * k, y - sprite.length - k + 1, p.kind === "commando" ? STEALTH : k < 3 ? FLAME[(fr + k + p.k) % 2] : EXHAUST);
    } else if (f < 0.93 && p.kind !== "commando") {
      // re-entry: a hot shield under the pod and a trail back up the way it came
      const dx = (p.x0 - p.x1) / 40;
      for (let c = -1; c <= 1; c++) put(x + c / sub, y - sprite.length, FIRE[(fr + c + 3 + p.k) % 3]);
      for (let k = 1; k <= 7; k++) put(x + dx * k * 1.5 + ((fr + k) % 2 ? 0.5 : -0.5) / sub, y + k, FIRE[Math.min(FIRE.length - 1, 1 + Math.floor(k / 1.5))]);
    } else if (f < 0.93) for (let k = 1; k <= 4; k++) put(x + ((p.x0 - p.x1) / 40) * k * 1.5, y + k, STEALTH);
    const flames = burn || f < 0;
    sprite.forEach((line, r) => {
      for (let c = 0; c < line.length; c++) {
        const ch = line[c];
        if (ch === ".") continue;
        if (ch === "f") { if (flames && (fr + p.k + c) % 2 && p.kind !== "commando") put(x + (c - half) / sub, y - r, FLAME[(fr + c) % 2]); continue; }
        put(x + (c - half) / sub, y - r, ch === "w" ? MUZZLE : ch === "d" ? s.dark : ch === "y" ? YELLOW : ch === "k" ? STEALTH : s.color);
      }
    });
  }
  // flak: a bright round with a short trail
  for (const sh of s.shots) {
    if (t < sh.t0 || t > sh.t1) continue;
    const u = (t - sh.t0) / (sh.t1 - sh.t0), x = sh.x0 + (sh.x1 - sh.x0) * u, y = sh.y0 + (sh.y1 - sh.y0) * u;
    const len = Math.hypot(sh.x1 - sh.x0, sh.y1 - sh.y0) || 1, dx = (sh.x1 - sh.x0) / len, dy = (sh.y1 - sh.y0) / len;
    put(x - dx * 2, y - dy * 2, sh.heavy ? HEAVY_TRAIL : TRAIL); put(x - dx, y - dy, sh.heavy ? HEAVY_TRAIL : TRAIL); put(x, y, s.skirmish ? (sh.hit ? FIRE[1] : TRACER) : TRACER);
  }
  // explosions: sparks cool from white to smoke and fall toward the ground
  for (const p of s.sparks) {
    const age = t - p.t0;
    if (age < 0 || age > p.life) continue;
    const x = p.x + p.vx * age, y = p.y + p.vy * age - 14 * age * age;
    put(x, y, p.dust ? DUST : FIRE[Math.min(FIRE.length - 1, Math.floor((age / p.life) * FIRE.length))]);
  }
  warp!.draw(new Uint8Array(buf.buffer), s.n * sub, ROWS);
}
