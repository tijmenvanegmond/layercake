// Space battles played out in orbit, like the invasions (arcade.ts): the two fleets face each other on their orbit
// layers over the planet in view, defence platforms fire from their slots, beams and bolts fly, hull bars drop and
// ships burst into pixels. The outcome is the rules' (empire.battles, from war.ts battle()): every unit takes exactly
// the damage the month's battle gave it, and exactly the units the rules destroyed explode. The galaxy clock holds
// while it plays; Esc, Space or Skip ends it.
import { ORBITAL_ART, SHIP_ART, spriteCanvas } from "./sprites.ts";
import type { BattleRecord, Fighter } from "../rules/war.ts";
import { ang, CX, CY, orbitRadius, rad, svg } from "./util.ts";
import { sfx } from "./fx.ts";
import { hideOverlay, makeOverlay } from "./overlay.ts";

const T_IN = 0.6, T_FIGHT = 3.2, T_OUT = 1.1; // seconds: ships glide in, the exchange, the smoke clears
const MAX_SIDE = 24; // units drawn per side at most (the destroyed ones always among them)
const FIRE = ["#ffffff", "#fff3a0", "#ffd060", "#ff9a3a", "#e0502a", "#8a3a3a", "#4a3a44"];

type Unit = { f: Fighter; mine: boolean; x: number; y: number; flip: boolean; art: string[]; color: string; hp: number; dieAt: number | null; dead: boolean; fx: number; fy: number };
type Shot = { from: Unit; to: Unit; t0: number; t1: number; dmg: number; hit: boolean; heavy: boolean; ox: number; oy: number; landed: boolean };
type Spark = { x: number; y: number; vx: number; vy: number; t0: number; life: number; color?: string };
type Show = { units: Unit[]; shots: Shot[]; sparks: Spark[]; t: number; end: number; done: () => void; title: string };

let show: Show | null = null;
let canvas: HTMLCanvasElement | null = null, hud: HTMLDivElement | null = null;
let last = 0;
const ends: (() => void)[] = [];

/** A battle is playing (the clock waits, and the planet view leaves the warships to the show). */
export const battleShowing = () => show !== null;
/** Run fn whenever a show ends (main.ts re-renders the planet). */
export function onBattleEnd(fn: () => void) { ends.push(fn); }
export function skipBattle() { if (show) finish(); }

function ensure() {
  if (canvas) return;
  ({ canvas, hud } = makeOverlay("battle", () => show !== null, skipBattle));
}

function finish() {
  const s = show!; show = null;
  hideOverlay({ canvas, hud });
  s.done();
  for (const fn of ends) fn();
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const layerR = (l: number) => rad(orbitRadius(l)); // ring habitats: out past the rim

/** Play one month's battle over the planet in view (`n` blocks on its ring). `mineColor`/`theirColor` tint the hulls. */
export function playBattle(rec: BattleRecord, n: number, mineColor: string, theirColor: string, title: string, done: () => void) {
  ensure();
  if (show) finish();
  // the two fleets meet over the upper right of the planet (there is room there): yours above, theirs below
  const top = -Math.PI / 4, units: Unit[] = [], atSlot = new Map<string, number>();
  const place = (list: Fighter[], mine: boolean) => {
    const keep = [...list].sort((a, b) => Number(b.dmg >= b.hp) - Number(a.dmg >= a.hp) || b.dmg - a.dmg).slice(0, MAX_SIDE);
    const perLayer = [0, 0];
    for (const f of keep) {
      const color = mine ? mineColor : theirColor;
      if (f.block !== undefined) { // a platform: where it really is
        const a = ang(n, f.block), r = layerR(f.layer);
        const art = ORBITAL_ART[f.what] ?? ORBITAL_ART.defence;
        units.push({ f, mine, x: CX + r * Math.cos(a), y: CY + r * Math.sin(a), flip: false, art, color, hp: f.hp, dieAt: null, dead: false, fx: 0, fy: 0 });
        continue;
      }
      if (f.slot !== undefined && f.slot < n) { // a ship where it really sits (formations.ts): stacks pile outward, so edges read
        const key = `${f.slot}-${f.layer}`, k = (atSlot.get(key) ?? 0) + (mine ? 0 : 0.5);
        atSlot.set(key, (atSlot.get(key) ?? 0) + 1);
        const a = ang(n, f.slot) + (mine ? -0.5 : 0.5) * (Math.PI / n), r = layerR(f.layer) + (k % 4) * 14 - 10;
        const x = CX + r * Math.cos(a), y = CY + r * Math.sin(a);
        units.push({ f, mine, x, y, flip: !mine, art: SHIP_ART[f.what] ?? SHIP_ART.frigate, color, hp: f.hp, dieAt: null, dead: false, fx: Math.cos(a) * 40, fy: Math.sin(a) * 40 });
        continue;
      }
      const k = perLayer[f.layer]++, r = layerR(f.layer);
      const step = (f.what === "battleship" ? 70 : f.what === "cruiser" ? 50 : 34) / r;
      const a = top + (mine ? -1 : 1) * (0.16 + k * step);
      const x = CX + r * Math.cos(a), y = CY + r * Math.sin(a);
      // they glide in along the orbit from further round
      const a0 = a + (mine ? -1 : 1) * 0.5;
      units.push({ f, mine, x, y, flip: !mine, art: SHIP_ART[f.what] ?? SHIP_ART.frigate, color, hp: f.hp, dieAt: null, dead: false, fx: CX + r * Math.cos(a0) - x, fy: CY + r * Math.sin(a0) - y });
    }
  };
  place(rec.mine, true); place(rec.theirs, false);
  const shots: Shot[] = [];
  // every unit's damage arrives as shots from the other side (each shot about one attacker's monthly hit, split up)
  for (const to of units) {
    if (to.f.dmg <= 0) continue;
    // the units that really fired at it (their contact edge), else any of the other side
    const fired = units.filter((u) => u.mine !== to.mine && u.f.attack > 0 && u.f.foes?.includes(to.f.id));
    const shooters = fired.length ? fired : units.filter((u) => u.mine !== to.mine && u.f.attack > 0);
    if (!shooters.length) continue;
    const pieces = Math.max(1, Math.min(10, Math.round(to.f.dmg / 6)));
    const times = Array.from({ length: pieces }, () => rand(T_IN + 0.1, T_IN + T_FIGHT - 0.3)).sort((a, b) => a - b);
    times.forEach((t0, j) => {
      const from = shooters[Math.floor(Math.random() * shooters.length)];
      const dmg = j === pieces - 1 ? to.f.dmg - Math.floor(to.f.dmg / pieces) * (pieces - 1) : Math.floor(to.f.dmg / pieces);
      const len = Math.hypot(to.x - from.x, to.y - from.y), heavy = from.f.what !== "frigate" || from.f.block !== undefined;
      shots.push({ from, to, t0, t1: t0 + len / (heavy ? 420 : 700), dmg, hit: true, heavy, ox: rand(-4, 4), oy: rand(-4, 4), landed: false });
    });
    if (to.f.dmg >= to.f.hp) to.dieAt = Math.max(...shots.filter((s) => s.to === to).map((s) => s.t1));
  }
  // and misses streaking past, so nobody in the fight stands idle
  const positional = units.some((u) => u.f.foes);
  for (const from of units) {
    if (from.f.attack <= 0) continue;
    // only across its own contact edge: ships out of reach of the enemy sit the month out
    const foes = positional ? units.filter((u) => u.mine !== from.mine && !!from.f.foes?.includes(u.f.id)) : units.filter((u) => u.mine !== from.mine);
    if (!foes.length) continue;
    for (let k = 0; k < 2; k++) {
      const to = foes[Math.floor(Math.random() * foes.length)], t0 = rand(T_IN, T_IN + T_FIGHT - 0.4);
      const len = Math.hypot(to.x - from.x, to.y - from.y), heavy = from.f.what !== "frigate" || from.f.block !== undefined;
      shots.push({ from, to, t0, t1: t0 + len / (heavy ? 420 : 700), dmg: 0, hit: false, heavy, ox: rand(-26, 26), oy: rand(-26, 26), landed: false });
    }
  }
  // nobody shoots after it died
  for (const s of shots) if (s.from.dieAt !== null && s.t0 > s.from.dieAt - 0.05) { s.t0 = rand(T_IN, Math.max(T_IN + 0.05, s.from.dieAt - 0.3)); s.t1 = s.t0 + (s.t1 - s.t0); }
  shots.sort((a, b) => a.t1 - b.t1);
  show = { units, shots, sparks: [], t: 0, end: T_IN + T_FIGHT + T_OUT, done, title };
  last = performance.now();
  hud!.innerHTML = `${title} <button>Skip ⏭</button>`;
  hud!.style.display = "";
  canvas!.style.display = "";
  sfx.horn();
  startLoop();
}

function burst(s: Show, x: number, y: number, k: number, speed: number, color?: string) {
  for (let j = 0; j < k; j++) {
    const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
    s.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t0: s.t, life: 0.5 + Math.random() * 0.7, color });
  }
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
  let zap = false, boom = false;
  for (const sh of s.shots) {
    if (sh.landed || s.t < sh.t1) continue;
    sh.landed = true;
    if (sh.hit) { sh.to.hp = Math.max(sh.to.f.hp - sh.to.f.dmg, sh.to.hp - sh.dmg); burst(s, sh.to.x + sh.ox, sh.to.y + sh.oy, 4, 30); zap = true; }
  }
  for (const u of s.units) if (!u.dead && u.dieAt !== null && s.t >= u.dieAt) {
    u.dead = true; u.hp = 0; boom = true;
    burst(s, u.x, u.y, u.f.what === "battleship" ? 70 : u.f.what === "cruiser" || u.f.block !== undefined ? 46 : 26, u.f.what === "battleship" ? 100 : u.f.what === "cruiser" ? 70 : 50);
    burst(s, u.x, u.y, 10, 30, u.color);
  }
  if (boom) sfx.boom(); else if (zap && Math.random() < 0.5) sfx.zap();
  if (s.t >= s.end) { looping = false; finish(); return; }
  draw(s);
  requestAnimationFrame(frame);
}

function draw(s: Show) {
  // the canvas covers the whole stage (ships near the edge of the square view stay whole); view units map as the SVG's
  const cv = canvas!, box = { width: svg.clientWidth, height: svg.clientHeight }, side = Math.min(box.width, box.height);
  if (side <= 0) return;
  const dpr = window.devicePixelRatio || 1, W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  Object.assign(cv.style, { width: `${box.width}px`, height: `${box.height}px`, left: "0px", top: "0px" });
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext("2d")!, k = (side * dpr) / 1000, P = 2; // art pixel = 2 view units
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  g.setTransform(k, 0, 0, k, ((box.width - side) / 2) * dpr, ((box.height - side) / 2) * dpr); g.imageSmoothingEnabled = false;
  const t = s.t, glide = Math.min(1, t / T_IN), ease = 1 - (1 - glide) ** 3;
  const dot = (x: number, y: number, c: string, w = P) => { g.fillStyle = c; g.fillRect(Math.round(x / P) * P - w / 2, Math.round(y / P) * P - w / 2, w, w); };
  const at = (u: Unit): [number, number] => [u.x + u.fx * (1 - ease), u.y + u.fy * (1 - ease)];
  // beams and bolts: fast frigate lasers in the shooter's colour, slow heavy bolts with a hot core
  for (const sh of s.shots) {
    if (t < sh.t0 || t > sh.t1 + 0.06) continue;
    const [x0, y0] = at(sh.from), x1 = sh.to.x + sh.ox, y1 = sh.to.y + sh.oy;
    const u = Math.min(1, (t - sh.t0) / (sh.t1 - sh.t0)), x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1, dx = (x1 - x0) / len, dy = (y1 - y0) / len;
    if (sh.heavy) {
      for (let j = 3; j >= 1; j--) dot(x - dx * j * 4, y - dy * j * 4, j === 1 ? "#ffd060" : "#ff7a2a", P);
      dot(x, y, "#ffffff", P * 2);
    } else {
      for (let j = 0; j < 7; j++) dot(x - dx * j * 3, y - dy * j * 3, j < 2 ? "#ffffff" : sh.from.color, P);
    }
    if (t - sh.t0 < 0.07) dot(x0 + dx * 10, y0 + dy * 10, "#fff6c0", P * 2); // muzzle flash
  }
  // the fighters, with a hull bar over each one
  for (const u of s.units) {
    if (u.dead) continue;
    const [x, y] = at(u), img = spriteCanvas(u.art, u.color, u.flip), sc = u.f.block === undefined ? 2.5 : 3, w = img.width * sc, h = img.height * sc;
    const flash = s.shots.some((sh) => sh.hit && sh.to === u && t >= sh.t1 && t < sh.t1 + 0.08);
    // parallel to the surface below: the sprite's top faces outward
    g.save(); g.translate(x, y); g.rotate(Math.atan2(y - CY, x - CX) + Math.PI / 2);
    g.globalAlpha = u.f.block === undefined ? Math.min(1, 0.3 + ease) : 1;
    g.drawImage(img, -w / 2, -h / 2, w, h);
    if (flash) { g.globalAlpha = 0.7; g.drawImage(spriteCanvas(u.art, u.color, u.flip, "#ffffff"), -w / 2, -h / 2, w, h); }
    g.restore(); g.globalAlpha = 1;
    const bw = Math.max(16, Math.round(w * 0.8)), share = Math.max(0, u.hp / u.f.max);
    g.fillStyle = "#161826"; g.fillRect(Math.round(x - bw / 2) - 1, Math.round(y - h / 2) - 7, bw + 2, 4);
    g.fillStyle = share > 0.5 ? "#7dffa8" : share > 0.25 ? "#ffd060" : "#ff6b6b";
    g.fillRect(Math.round(x - bw / 2), Math.round(y - h / 2) - 6, Math.round(bw * share), 2);
  }
  // explosions: sparks cool from white to smoke
  for (const p of s.sparks) {
    const age = t - p.t0;
    if (age < 0 || age > p.life) continue;
    const c = p.color && age < p.life * 0.4 ? p.color : FIRE[Math.min(FIRE.length - 1, Math.floor((age / p.life) * FIRE.length))];
    dot(p.x + p.vx * age, p.y + p.vy * age, c);
  }
}
