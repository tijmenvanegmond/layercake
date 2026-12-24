// Invasions played out on the ring: every unit comes down from orbit on its own, each kind its own way (DROP: capsules,
// parachutes, gliders, sky cranes, landers, and mechs with no pod at all) onto the picked block, the defender's cities fire flak up at them,
// pods that are hit burst into pixels, and the survivors stand on the block (Tijmen 2026-12-10: pods, not invaders). Drawn like the pixel ring (a polar strip of 16 px
// block columns, bent round the planet), on a canvas over the SVG. The outcome is the rules' (empire.drops): one
// pod per unit, and exactly the pods the rules say were shot down are hit. The galaxy clock holds while it plays;
// Esc, Space or the Skip button ends it. On a ring habitat (drawn inside out) the transports wait outside the rim: the pods
// climb over the rim into the open interior, turn there, and come down onto the inner face (Tijmen 2026-12-11).
import { ui } from "./state.ts";
import { surfaceRow, TILE, R0 } from "./pixel.ts";
import { ringFace, svg } from "./util.ts";
import { makeWarp, warpGeo } from "./warp.ts";
import type { Warp } from "./warp.ts";
import { sfx, shake } from "./fx.ts";
import { hideOverlay, makeOverlay } from "./overlay.ts";
import { TROOPS } from "../rules/data.ts";
import type { UnitId } from "../rules/types.ts";
import { drawUnit, HEAVY, isHeavy, UNIT_ART, UNIT_EDGE, unitText } from "./units.ts";

const ROW = 5, AH = 70; // rows of 5 units from the deposit band out to the edge of the view (r 150..500)
/** Rows under the deposit band, down to r 40: on a ring habitat that is out past its rim, where its orbits are
 *  (screen 600..490). Rows count from the deposit band, so these are -LOW..-1. */
const LOW = 22, ROWS = AH + LOW;
const T_POD = 1.7, T_RING = 2.6, T_SPREAD = 4, T_WAVE = 0.45, SPEED = 95; // seconds one pod falls (or climbs over a ring's rim and comes down), over how long they all leave orbit at most, the pause between two kinds, flak speed in pixels/s
/** A ring's high orbit as a row (r 66, past the rim), and where the pods turn in the open interior (most of the way
 *  from the inner face to the hub, on a ring of any size). */
const RING_ORBIT_ROW = -17, turnRow = () => Math.round((warpGeo.inv - 0.6 * ringFace() - R0) / ROW);
const MAX_PODS = 120;
const rgba = (hex: string, a = 255) => { const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)); return ((a << 24) | (v[2] << 16) | (v[1] << 8) | v[0]) >>> 0; };
const FIRE = ["#ffffff", "#fff3a0", "#ffd060", "#ff9a3a", "#e0502a", "#8a3a3a", "#4a3a44"].map((c) => rgba(c));
const DOME = rgba("#90d8ff", 170), YELLOW = rgba("#ffd060"), STEALTH = rgba("#262836"), HEAVY_TRAIL = rgba("#ff5a4a", 220);
const EDGE = rgba(UNIT_EDGE), EXHAUST = rgba("#9ad0ff", 170), TRACER = rgba("#fff6c0"), TRAIL = rgba("#ffb84a", 200), MUZZLE = rgba("#ffffff"), GUN = rgba("#9aa0b0"), GUN2 = rgba("#5a6070"), DUST = rgba("#c8b088"), FLAME = [rgba("#ffd060"), rgba("#ff7a2a")];

/** What a unit comes down in, top row outermost (h the side's colour, d its shade, k dark, w window, y yellow, S steel,
 *  g dark steel, e white). Every kind has its own way down (Tijmen 2026-12-24, "different drop animations for different units"):
 *  - infantry: a capsule with retro rockets, firing just above the ground
 *  - engineers: a supply crate that drops fast, then sways down under a striped parachute
 *  - commandos: a dark glider that slips in from far off to the side, with no flame, no trail and no dust
 *  - artillery: the gun hangs on cables under a sky crane, which lowers it, lets go and flies off
 *  - tanks: ridden down on a lander deck, engines burning the whole second half
 *  - mechs: no pod. It falls behind a heat shield that breaks away, and slams down feet first */
const POD = ["..S..", ".SSg.", "SwSwg", "hhhhd", "SSSgg", "g.g.g"];
const CRATE = ["SSSSS", "gSySg", "gyyyg", "ggggg"];
const CHUTE = ["...eheh...", ".heheheheh", "eheheheheh", "S........S", ".S......S.", "..S....S..", "...S..S..."];
const GLIDER = ["k..........", "kk...kkk...", "kkkkkkkkkkk", "...kkkkkk.."];
const CRANE = ["SSS.....SSS", ".g..SSS..g.", ".gSShhhSSg.", "...gwwg....", "....gg....."];
const DECK = ["ggggggggggggg", ".S...S.S...S."];
const SHIELD = ["d...........d", "dd.........dd", ".ddkkkkkkkdd.", "...ddddddd..."];
export type PodKind = UnitId;
const easeOut = (u: number) => Math.sin((u * Math.PI) / 2);
/** How each kind falls: `t` how long (times T), `fall` how far down it is at share u of that time, `side` how far off to
 *  the side it starts, `sway` how far it swings on the way, `tall` its height, `hot` until when it glows from re-entry. */
const DROP: Record<PodKind, { t: number; fall: (u: number) => number; side: number; sway: number; tall: number; hot: number }> = {
  infantry: { t: 1, fall: (u) => (u < 0.8 ? 0.93 * (u / 0.8) ** 1.7 : 0.93 + 0.07 * easeOut((u - 0.8) / 0.2)), side: 1, sway: 0, tall: POD.length, hot: 0.93 },
  engineer: { t: 1.7, fall: (u) => (u < 0.3 ? 0.5 * (u / 0.3) ** 1.5 : 0.5 + 0.5 * ((u - 0.3) / 0.7)), side: 0.6, sway: 1.6, tall: CRATE.length, hot: 0.4 },
  commando: { t: 1.4, fall: (u) => 1 - (1 - u) ** 1.5, side: 2.6, sway: 0, tall: GLIDER.length, hot: 0 },
  artillery: { t: 1.7, fall: (u) => 1 - (1 - u) ** 2, side: 0.5, sway: 0.5, tall: 7, hot: 0 },
  armor: { t: 1.4, fall: (u) => (u < 0.5 ? 0.68 * (u / 0.5) ** 1.6 : 0.68 + 0.32 * easeOut((u - 0.5) / 0.5)), side: 0.7, sway: 0, tall: 9, hot: 0.6 },
  mech: { t: 0.95, fall: (u) => u * u, side: 0.35, sway: 0, tall: 13, hot: 0.97 },
};
/** Seconds after landing before a unit steps aside for the next. */
const CLEAR = 0.8;
/** The share of the mech's fall at which its heat shield breaks away. */
const SHED = 0.55;

/** x0: where it leaves orbit; xt: where it turns inside a ring (unused on a planet); x1: where it lands. */
type Pod = { k: number; kind: PodKind; T: number; t0: number; x0: number; xt: number; x1: number; dieAt: number | null; dead: boolean; down: boolean; shed: boolean };
type Shot = { t0: number; t1: number; x0: number; y0: number; x1: number; y1: number; hit: boolean; heavy?: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; t0: number; life: number; dust?: boolean };
type Show = {
  n: number; W: number; sub: number; target: number; ring: boolean; T: number; turn: number; heights: number[]; color: number; dark: number; hex: string; guns: number[]; batteries: number[]; domes: number[];
  pods: Pod[]; shots: Shot[]; sparks: Spark[]; t: number; end: number; done: () => void; skirmish: boolean;
};

let show: Show | null = null;
let canvas: HTMLCanvasElement | null = null, hud: HTMLDivElement | null = null;
let warp: Warp | null = null;
const later: (() => void)[] = [];
let last = 0;

/** The block pods are coming down on right now (its new troops stay hidden until they land), or null. */
export const landingBlock = () => (show && !show.skirmish ? show.target : null);
/** A landing show is playing here: the galaxy clock and the news wait for it. (Space battles don't stop the clock:
 *  they are drawn live on the planet view, siege.ts.) */
export const showing = () => show !== null && !show.skirmish;
/** A show ended: run what waited for it (unless another is playing now). */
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
/** End whatever show is up (main.ts: one that got stuck). */
export function skipShows() {
  if (show) { show = null; looping = false; hideOverlay({ canvas, hud }); flushLater(); }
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
const progress = (p: Pod, t: number) => Math.max(0, Math.min(1, (t - p.t0) / p.T));
/** How far down pod p is at time t: 0 at the top of its fall, 1 on the ground (DROP[..].fall). On a ring it falls from where it turned; before that it is climbing (negative). */
function fallOf(s: Show, p: Pod, t: number) {
  let u = progress(p, t);
  if (s.ring) { if (u < 0.5) return -1; u = (u - 0.5) / 0.5; }
  return DROP[p.kind].fall(u);
}
/** Where pod p is at time t (strip coordinates: x column of its middle, y row of its foot). */
function podAt(s: Show, p: Pod, t: number): [number, number] {
  const land = surfaceRow(s.heights[s.target]), sway = (f: number) => DROP[p.kind].sway * Math.sin(t * 3.2 + p.k) * Math.min(1, (1 - f) * 4);
  if (s.ring) {
    const u = progress(p, t);
    // out from the transports past the rim, over the ground and into the open middle, easing to a turn there
    if (u < 0.5) { const v = u / 0.5; return [p.x0 + (p.xt - p.x0) * v, RING_ORBIT_ROW + (s.turn - RING_ORBIT_ROW) * Math.sin((v * Math.PI) / 2)]; }
    const f = fallOf(s, p, t);
    return [p.xt + (p.x1 - p.xt) * Math.min(1, f / 0.93) + sway(f), s.turn - (s.turn - land) * f];
  }
  const top = AH + 6, f = fallOf(s, p, t);
  return [p.x0 + (p.x1 - p.x0) * Math.min(1, f / 0.93) + sway(f), top - (top - land) * f];
}
const podEnd = (p: Pod) => p.t0 + p.T;

/** The waves they leave orbit in, a kind at a time: commandos slip in first, the mechs slam down last. */
const WAVES: PodKind[] = ["commando", "infantry", "engineer", "artillery", "armor", "mech"];
/** Play a troop landing on the ring in view: one pod per entry of `pods` (those with `hit` get shot down). `guns` are
 *  the defender's city blocks, `batteries` its Flak Batteries (they fire more), `domes` its Shield Domes. */
export function playDrop(opts: { target: number; pods: { kind: PodKind; hit: boolean }[]; color: string; guns: number[]; batteries: number[]; domes: number[]; mine: boolean; done: () => void }) {
  ensure();
  if (show) finish();
  const blocks = ui.state.blocks, n = blocks.length, W = n * TILE;
  const heights = blocks.map((b) => (b.vision >= 1 ? b.height : 1));
  // one pod per unit, leaving orbit one after another in waves of a kind, each on its own line into the block
  const list = [...opts.pods].sort((a, b) => WAVES.indexOf(a.kind) - WAVES.indexOf(b.kind) || Math.random() - 0.5).slice(0, MAX_PODS);
  const ring = warpGeo.inv > 0, T = ring ? T_RING : T_POD;
  const side = Math.random() < 0.5 ? -1 : 1, pods: Pod[] = [];
  // the big ones get room to be seen: the next waits longer behind a tank, a gun or a mech
  const waits = list.map((x) => (isHeavy(x.kind) ? 3 : 1)), gap = Math.min(0.22, T_SPREAD / waits.reduce((a, b) => a + b, 0));
  let leaves = 0.3;
  list.forEach((x, k) => {
    const way = DROP[x.kind], spread = isHeavy(x.kind) ? 5 : 13;
    const x1 = colOf(opts.target) + (list.length > 1 ? ((k * 7) % spread) - (spread >> 1) : 0);
    // on a ring they come over the rim off to one side, so the climb and the fall don't overlap
    const x0 = ring ? x1 + side * (70 + Math.random() * 40) / pxAt(n, warpGeo.inv - 150) : x1 + side * way.side * (18 + Math.random() * 26);
    pods.push({ k, kind: x.kind, T: T * way.t, t0: leaves + Math.random() * gap * 0.6, x0, xt: x1 + side * (25 + Math.random() * 20) / pxAt(n, ringFace() * 0.8), x1, dieAt: null, dead: false, down: false, shed: false });
    leaves += waits[k] * gap + (list[k + 1] && list[k + 1].kind !== x.kind ? T_WAVE : 0);
  });
  const doomed = list.map((x, k) => (x.hit ? k : -1)).filter((k) => k >= 0);
  const guns = [...opts.guns, ...opts.batteries];
  const lastDown = pods.reduce((m, p) => Math.max(m, podEnd(p)), 0);
  const s: Show = { n, W, sub: subOf(n, ring), target: opts.target, ring, T, turn: turnRow(), heights, color: rgba(opts.color), dark: rgba(shade(opts.color)), hex: opts.color, guns, batteries: opts.batteries, domes: opts.domes, pods, shots: [], sparks: [], t: 0, end: lastDown + 1.1, done: opts.done, skirmish: false };
  // a doomed pod is hit somewhere on its way down, before the retro burn (on a ring: inside, once it has turned)
  const [h0, h1] = ring ? [0.58, 0.8] : [0.3, 0.7], [m0, m1] = ring ? [0.4, 0.9] : [0.2, 0.8];
  for (const k of doomed) pods[k].dieAt = pods[k].t0 + pods[k].T * (h0 + Math.random() * (h1 - h0));
  if (guns.length) {
    for (const p of pods) if (p.dieAt !== null) aim(s, p, p.dieAt, true);
    // and plenty of misses: more guns, more flak (batteries fire three times as much)
    const misses = 4 + opts.guns.length * 4 + opts.batteries.length * 12;
    for (let j = 0; j < misses; j++) { const p = pods[Math.floor(Math.random() * pods.length)], t = p.t0 + p.T * (m0 + Math.random() * (m1 - m0)); if (p.kind !== "commando" && (p.dieAt === null || p.dieAt > t)) aim(s, p, t, false); }
  }
  show = s; last = performance.now();
  const count = (k: PodKind) => opts.pods.filter((p) => p.kind === k).length;
  const what = unitText({ units: count("infantry"), troops: Object.fromEntries(TROOPS.map((t) => [t.id, count(t.id)])) });
  const def = [opts.guns.length ? `${opts.guns.length} cit${opts.guns.length === 1 ? "y" : "ies"}` : "", opts.batteries.length ? `${opts.batteries.length} flak batter${opts.batteries.length === 1 ? "y" : "ies"}` : ""].filter(Boolean).join(" and ");
  hud!.innerHTML = `<b>${opts.mine ? "Your drop pods are going in" : "Enemy drop pods incoming"}${ring ? " over the rim" : ""}</b>: ${what}${def ? `. ${def} firing` : ". No defences"} <button>Skip ⏭</button>`;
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
  const s: Show = { n, W: n * TILE, sub: subOf(n, warpGeo.inv > 0), target: fronts[0][0], ring: warpGeo.inv > 0, T: T_POD, turn: 0, heights, color: rgba(colorA), dark: rgba(colorB), hex: colorA, guns: [], batteries: [], domes: [], pods: [], shots: [], sparks: [], t: 0, end: 1.6, done: () => {}, skirmish: true };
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
  const [px, foot] = podAt(s, p, t), py = foot + DROP[p.kind].tall / 2;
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

/** A mech's landing: a wave of dirt running out along the ground both ways, and a splash of it straight up. */
function slam(s: Show, x: number, y: number) {
  for (let j = 0; j < 36; j++) { const dir = j % 2 ? 1 : -1, v = 14 + Math.random() * 34; s.sparks.push({ x: x + (dir * 4) / s.sub, y, vx: (dir * v) / s.sub, vy: 2 + Math.random() * 7, t0: s.t, life: 0.35 + Math.random() * 0.5, dust: true }); }
  burst(s, x, y, 16, 30, true); burst(s, x, y + 1, 10, 24);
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
    for (const p of s.pods) if (!p.dead && p.dieAt !== null && s.t >= p.dieAt) { p.dead = true; const [x, y] = podAt(s, p, p.dieAt), big = isHeavy(p.kind); burst(s, x, y + DROP[p.kind].tall / 2, big ? 34 : 16, big ? 34 : 26); }
    // a mech's heat shield breaks up as it lets go of it
    for (const p of s.pods) if (p.kind === "mech" && !p.dead && !p.shed && fallOf(s, p, s.t) >= SHED) { p.shed = true; const [x, y] = podAt(s, p, s.t); burst(s, x, y, 14, 22); }
    // each one that touches down kicks up dust (a glider none); a mech hits the ground like a bomb
    for (const p of s.pods) if (!p.dead && !p.down && s.t >= podEnd(p)) {
      p.down = true;
      const y = surfaceRow(s.heights[s.target]) + 1;
      if (p.kind === "mech") { slam(s, p.x1, y); shake(8); sfx.boom(); } else if (p.kind !== "commando") burst(s, p.x1, y, p.kind === "armor" ? 18 : 8, p.kind === "armor" ? 20 : 14, true);
    }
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
  // the troops on their way down, the big ones behind. Those down a while make room: one big one and a few of the rest
  // stay in sight, the way the ring shows a stack (war.ts armyOnRing)
  const settled = s.pods.filter((p) => !p.dead && t > podEnd(p) + CLEAR), stay = new Map<Pod, number>();
  const chief = HEAVY.flatMap((k) => settled.filter((p) => p.kind === k))[0];
  if (chief) stay.set(chief, 0);
  settled.filter((p) => !isHeavy(p.kind)).sort((a, b) => a.kind.localeCompare(b.kind)).filter((p, i, l) => l.findIndex((q) => q.kind === p.kind) === i)
    .slice(0, chief ? 2 : 3).forEach((p, i) => stay.set(p, chief ? [-6, 6][i] : [-5, 0, 5][i]));
  for (const p of [...s.pods].sort((a, b) => +isHeavy(b.kind) - +isHeavy(a.kind))) {
    if (p.dead || t < p.t0) continue;
    if (t <= podEnd(p) + CLEAR) drawPod(s, p, t, fr, put);
    else if (stay.has(p)) { const rows = UNIT_ART[p.kind].idle[0]; drawUnit(rows, s.hex, p.x0 > p.x1, (x, y, c) => put(colOf(s.target) + (x - (rows[0].length - 1) / 2 + stay.get(p)!) / s.sub, surfaceRow(s.heights[s.target]) + y, pack(c))); }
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

const packed = new Map<string, number>();
const pack = (c: string) => { let v = packed.get(c); if (v === undefined) packed.set(c, v = rgba(c)); return v; };
/** One unit coming down its own way (DROP), then standing on the block. */
function drawPod(s: Show, p: Pod, t: number, fr: number, put: (x: number, y: number, c: number) => void) {
  const way = DROP[p.kind], [x, y] = podAt(s, p, t), f = fallOf(s, p, t), end = podEnd(p), landed = t - end, sub = s.sub, u = progress(p, t);
  const left = p.x0 > p.x1; // flying left: gliders and units face where they are going
  /** A sprite by its letters, its middle on x, its foot on row y0. */
  const art = (rows: string[], y0: number, dx = 0, flip = false) => {
    const w = rows[0].length, at = (r: number, c: number) => rows[r]?.[flip ? w - 1 - c : c] ?? ".";
    // a dark edge, so they stand apart in a crowd
    for (let r = -1; r <= rows.length; r++) for (let c = -1; c <= w; c++)
      if (at(r, c) === "." && [at(r + 1, c), at(r - 1, c), at(r, c - 1), at(r, c + 1)].some((q) => q !== "." && q !== "k")) put(x + (c - (w - 1) / 2 + dx) / sub, y0 + rows.length - 1 - r, EDGE);
    rows.forEach((line, r) => {
    const half = (line.length - 1) / 2;
    for (let c = 0; c < line.length; c++) {
      const ch = line[flip ? line.length - 1 - c : c];
      if (ch !== ".") put(x + (c - half + dx) / sub, y0 + rows.length - 1 - r, ch === "w" || ch === "e" ? MUZZLE : ch === "d" ? s.dark : ch === "y" ? YELLOW : ch === "k" ? STEALTH : ch === "S" ? GUN : ch === "g" ? GUN2 : s.color);
    }
    });
  };
  const unit = (rows: string[], y0: number, dx = 0) => { const half = (rows[0].length - 1) / 2; drawUnit(rows, s.hex, left, (cx, cy, col) => put(x + (cx - half + dx) / sub, y0 + cy, pack(col))); };
  /** Engines burning under row y0, at these offsets. */
  const flames = (y0: number, at: number[], long: number) => { for (const dx of at) for (let k = 0; k < long + ((fr + dx + p.k) & 1); k++) put(x + dx / sub, y0 - 1 - k, FLAME[(fr + k + p.k) & 1]); };
  const idle = UNIT_ART[p.kind].idle[0];
  if (f < 0) {
    // climbing over a ring's rim: engines firing behind it, back toward the orbit it left (cold: no air out there)
    const dx = (p.x0 - p.xt) / (s.turn - RING_ORBIT_ROW);
    for (let k = 1; k <= 5; k++) put(x + dx * k, y - k, p.kind === "commando" ? STEALTH : k < 3 ? FLAME[(fr + k + p.k) % 2] : EXHAUST);
  } else if (landed < 0 && f < way.hot) {
    // re-entry: a hot shield under it and a trail back up the way it came, wider and longer for a mech
    const dx = (p.x0 - p.x1) / 40, wide = p.kind === "mech" ? 5 : p.kind === "armor" ? 4 : 1, long = p.kind === "mech" ? 18 : p.kind === "armor" ? 11 : 7;
    for (let c = -wide; c <= wide; c++) put(x + c / sub, y - 1 + (Math.abs(c) > wide - 1 && wide > 1 ? 1 : 0), FIRE[(fr + c + wide + 2 + p.k) % 3]);
    for (let k = 1; k <= long; k++) for (let c = -Math.floor(wide / 2); c <= Math.floor(wide / 2); c++) if ((k + c + fr) % 2 || k < 3)
      put(x + dx * k * 1.5 + (c + ((fr + k) % 2 ? 0.5 : -0.5)) / sub, y + way.tall + k - 1, FIRE[Math.min(FIRE.length - 1, 1 + Math.floor((k / long) * 5))]);
  }
  switch (p.kind) {
    case "engineer":
      if (landed > 0.35) { art(CRATE, y, -2); unit(idle, y, 3); break; }
      if (landed >= 0) art(CHUTE.slice(1, 3), y + 3 - Math.floor(landed * 9)); // the canopy sinks over the crate
      else if (f >= 0.5) art(CHUTE, y + CRATE.length); // open, swaying
      art(CRATE, y);
      break;
    case "commando":
      if (landed > 0.15) unit(idle, y); else art(GLIDER, y, 0, left);
      break;
    case "artillery": {
      // the cables pay out over the last stretch; empty, the crane climbs away
      const gone = Math.max(0, landed - 0.2), rope = 2 + Math.round(5 * Math.max(0, (u - 0.6) / 0.4)), up = y + idle.length + rope + Math.round(gone * gone * 70);
      unit(idle, y);
      if (landed < 0.2) for (let k = 0; k < rope; k++) { put(x - 3 / sub, y + idle.length + k, GUN2); put(x + 3 / sub, y + idle.length + k, GUN2); }
      art(CRANE, up);
      flames(up + 4, [-4, 4], gone > 0 ? 3 : 1);
      break;
    }
    case "armor":
      if (landed < 0) { art(DECK, y); unit(idle, y + DECK.length); if (f > 0.55) flames(y, [-5, -4, 4, 5], f > 0.9 ? 2 : 4); }
      else if (landed < 0.3) { art(DECK.slice(0, 1), y); unit(idle, y + 1); } else unit(idle, y);
      break;
    case "mech":
      if (landed < 0) {
        // arms in, legs tucked; then the shield is off and the legs reach for the ground
        unit(f < SHED ? idle : UNIT_ART.mech.walk[0], y);
        if (f < SHED) art(SHIELD, y - 1);
      } else {
        // the flash and the dent of the landing, down on its knees for a moment, then up
        if (landed < 0.12) for (let c = -9; c <= 9; c++) put(x + c / sub, y, MUZZLE);
        if (landed < 0.4) unit([...idle.slice(0, 8), ...UNIT_ART.mech.walk[0].slice(10)], y); else unit(idle, y);
      }
      break;
    default:
      if (landed > 0.3) { art(POD, y, -2); unit(idle, y, 3); break; }
      art(POD, y);
      if (landed < 0 && f >= 0.93) flames(y, [-1, 1], 1);
  }
}
