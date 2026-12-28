// Juice: particles and floating text on an overlay SVG (so re-rendering the planet never cuts an effect short),
// toasts and tiny synthesized sounds. Nothing here touches game state.

import type { LogEntry, NewsAt, NewsTopic } from "../rules/types.ts";
import { pxText } from "./icons.ts";
import type { SideTab } from "./state.ts";

const NS = "http://www.w3.org/2000/svg";
const MUTE_KEY = "radial-planets-muted";

let layer: SVGSVGElement | null = null;
let toastBox: HTMLElement | null = null;
export const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function initFx(fx: SVGSVGElement, toasts: HTMLElement) {
  layer = fx; toastBox = toasts;
}

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** The overlay the effects are drawn on. */
export const fxLayer = () => layer;
/** Floating text that rises and fades. */
export function floatText(x: number, y: number, text: string, color: string, opts: { size?: number; delay?: number; rise?: number } = {}) {
  if (!layer) return;
  const t = el("text", { x, y, fill: color, "font-size": opts.size ?? 22, class: "fx-text" });
  t.textContent = text;
  layer.appendChild(t);
  const a = t.animate(
    [{ opacity: 0, transform: "translateY(4px) scale(.7)" }, { opacity: 1, transform: "translateY(-6px) scale(1.1)", offset: 0.15 },
      { opacity: 1, transform: `translateY(-${(opts.rise ?? 40) * 0.6}px) scale(1)`, offset: 0.6 }, { opacity: 0, transform: `translateY(-${opts.rise ?? 40}px) scale(1)` }],
    { duration: 1400, delay: opts.delay ?? 0, easing: "ease-out", fill: "both" });
  a.onfinish = () => t.remove();
}

/** A spray of particles flying outward from a point. */
export function burst(x: number, y: number, color: string, count = 14, spread = 60) {
  if (!layer) return;
  if (reduced) count = Math.min(count, 4);
  for (let k = 0; k < count; k++) {
    const a = Math.random() * Math.PI * 2, d = spread * (0.4 + Math.random() * 0.8);
    const r = 2 + Math.random() * 3.5;
    const c = el("circle", { cx: x, cy: y, r, fill: color, class: "fx-spark" });
    layer.appendChild(c);
    const an = c.animate(
      [{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px,${Math.sin(a) * d}px) scale(.2)`, opacity: 0 }],
      { duration: 500 + Math.random() * 450, easing: "cubic-bezier(.15,.7,.3,1)", fill: "forwards" });
    an.onfinish = () => c.remove();
  }
}

/** An expanding ring (shockwave). */
export function ring(x: number, y: number, color: string, to = 80, width = 4, duration = 700) {
  if (!layer) return;
  const c = el("circle", { cx: x, cy: y, r: to, fill: "none", stroke: color, "stroke-width": width, class: "fx-ring", "vector-effect": "non-scaling-stroke" });
  layer.appendChild(c);
  const an = c.animate([{ transform: "scale(.05)", opacity: 0.95 }, { transform: "scale(1)", opacity: 0 }], { duration, easing: "ease-out", fill: "forwards" });
  an.onfinish = () => c.remove();
}

/** Briefly flash an SVG path (e.g. a wedge outline) on the overlay. */
export function flashPath(d: string, color: string) {
  if (!layer) return;
  const p = el("path", { d, fill: color, stroke: "#fff", "stroke-width": 2, class: "fx-flash" });
  layer.appendChild(p);
  const an = p.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 650, easing: "ease-out", fill: "forwards" });
  an.onfinish = () => p.remove();
}

/** A big centred banner for war's turning points (a planet falls, troops land, war is declared). */
export function banner(text: string, color: string) {
  if (!layer) return;
  const g = el("g", { class: "fx-banner" });
  const bg = el("rect", { x: 140, y: 452, width: 720, height: 76, fill: "#070a14", "fill-opacity": 0.88, stroke: color, "stroke-width": 4, "shape-rendering": "crispEdges" });
  const t = el("text", { x: 500, y: 491, fill: color, "font-size": text.length > 56 ? 17 : text.length > 38 ? 21 : 28, class: "fx-banner-text" });
  t.textContent = text;
  g.append(bg, t);
  layer.appendChild(g);
  const a = g.animate([{ opacity: 0, transform: "scale(.85)" }, { opacity: 1, transform: "scale(1.02)", offset: 0.12 }, { opacity: 1, transform: "scale(1)", offset: 0.8 }, { opacity: 0, transform: "scale(1)" }],
    { duration: reduced ? 1800 : 2600, easing: "ease-out", fill: "forwards" });
  a.onfinish = () => g.remove();
}

/** A drop pod streaking in from (x0, y0) to (x1, y1); `land` runs when it hits. */
export function pod(x0: number, y0: number, x1: number, y1: number, color: string, land: () => void) {
  if (!layer || reduced) { land(); return; }
  const a = (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;
  const g = el("g", { class: "fx-pod" });
  g.innerHTML = `<path d="M-26 0 L-4 -2.5 L-4 2.5 Z" fill="#ffd9a0" opacity=".8"/><path d="M8 0 L-4 -5 L-6 0 L-4 5 Z" fill="${color}" stroke="#fff" stroke-width="1"/>`;
  layer.appendChild(g);
  const an = g.animate([{ transform: `translate(${x0}px,${y0}px) rotate(${a}deg) scale(.6)` }, { transform: `translate(${x1}px,${y1}px) rotate(${a}deg) scale(1.2)` }],
    { duration: 700, easing: "cubic-bezier(.5,0,.9,.6)", fill: "forwards" });
  an.onfinish = () => { g.remove(); land(); };
}

/** Where a note takes you when clicked: the place its news is about, and the side tab to open there. */
export type Place = NewsAt & { tab?: SideTab };
export type Kind = "good" | "bad" | "info" | "syn";
export type Note = { id: number; text: string; kind: Kind; month: number; topic?: NewsTopic; detail?: string; at?: Place; old?: true };
/** The news, newest last: what the alarm panel shows (tray.ts). News never pops up over the map (Tijmen 2026-12-28). An
 *  error also keeps its detail (stack, where you were) so it can be copied whole into a report. */
export let notes: Note[] = [];
const KEEP = 200;
let clock = () => 0, noteId = 0;
export function setClock(f: () => number) { clock = f; }
/** Put a line of news in the alarm panel. */
export function note(text: string, kind: Kind, more: Partial<Pick<Note, "topic" | "detail" | "at" | "month" | "old">> = {}) {
  notes = [...notes, { id: ++noteId, text, kind, month: clock(), ...more }].slice(-KEEP);
}
/** Another game is in play: its own galaxy news fills the panel (the old lines point into another galaxy), as already seen. */
export function resetNotes(news: readonly LogEntry[]) {
  notes = [];
  for (const n of news) note(n.text, n.kind, { month: n.tick, topic: n.topic, at: n.at, old: true });
}
let visit: (at: Place) => void = () => {};
/** What clicking a note with a place does (input.ts goes there). */
export function setVisit(f: (at: Place) => void) { visit = f; }

/** A short answer to something you just did, over the map: done, or why not. News goes to the panel (note). */
export function toast(text: string, kind: Kind = "info", { ms = 4200, detail, at }: { ms?: number; detail?: string; at?: Place } = {}) {
  if (detail) note(text, kind, { topic: "game", detail });
  if (!toastBox) return;
  const d = document.createElement("div");
  d.className = `toast ${kind}`;
  d.innerHTML = pxText(text);
  // an error is a button: click it to copy the whole report; one with a place is too: click it to go there
  if (detail) { d.classList.add("copy"); d.title = "Click to copy the error"; const n = notes.at(-1)!; d.onclick = () => void copyLog([n]); }
  else if (at) { d.classList.add("go"); d.title = "Click to go there"; d.onclick = () => { d.remove(); visit(at); }; }
  toastBox.prepend(d);
  while (toastBox.children.length > 5) toastBox.lastElementChild!.remove();
  d.animate([{ opacity: 0, transform: "translateY(-10px) scale(.96)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" });
  setTimeout(() => {
    const a = d.animate([{ opacity: 1 }, { opacity: 0, transform: "translateX(30px)" }], { duration: 300, fill: "forwards" });
    a.onfinish = () => d.remove();
  }, ms);
}

/** One log line as text for a bug report: month, what it said, then the detail if it has one. */
export const logText = (t: Note) => `M${t.month} ${t.text}${t.detail ? `\n${t.detail}` : ""}`;

/** Put text on the clipboard. The clipboard API can be blocked (a sandboxed page): then the old copy command. */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* blocked: try the old way */ }
  const box = document.createElement("textarea");
  box.value = text; box.style.cssText = "position:fixed;opacity:0;top:0;left:0";
  document.body.append(box); box.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* nothing left to try */ }
  box.remove();
  return ok;
}

/** Copy news lines (the alarm panel's, or one error toast) and say so. */
export async function copyLog(lines: Note[]) {
  const ok = await copyText(lines.map(logText).join("\n"));
  if (ok) { sfx.click(); toast(lines.length > 1 ? `Copied ${lines.length} events` : "Copied", "info", { ms: 1800 }); }
  else { sfx.error(); toast("Copying was blocked: open the alarm panel (N) and select the text", "bad", { ms: 6000 }); }
}

/** Pulse an HTML element (e.g. a resource counter). */
export function pulse(e: Element | null, color: string) {
  if (!e) return;
  (e as HTMLElement).animate(
    [{ transform: "scale(1)", color: "inherit" }, { transform: "scale(1.25)", color }, { transform: "scale(1)", color: "inherit" }],
    { duration: 450, easing: "ease-out" });
}

// ------------------------------------------------------------------ sound
let ctx: AudioContext | null = null;
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();
export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* storage blocked */ }
  return muted;
}

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.08, delay = 0, slideTo?: number) {
  if (muted) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  } catch { /* no audio available */ }
}

function noise(dur: number, vol = 0.06, delay = 0) {
  if (muted) return;
  try {
    ctx ??= new AudioContext();
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = "lowpass"; f.frequency.value = 900;
    g.gain.value = vol;
    src.buffer = buf;
    src.connect(f).connect(g).connect(ctx.destination);
    src.start(ctx.currentTime + delay);
  } catch { /* no audio available */ }
}

export const sfx = {
  build: () => { tone(330, 0.09, "triangle", 0.09); tone(495, 0.12, "triangle", 0.08, 0.06); noise(0.08, 0.04); },
  building: () => { tone(440, 0.08, "square", 0.04); tone(660, 0.08, "square", 0.04, 0.05); tone(880, 0.14, "triangle", 0.06, 0.1); },
  orbit: () => { tone(520, 0.25, "sine", 0.07, 0, 1040); tone(780, 0.2, "sine", 0.04, 0.08); },
  demolish: () => { noise(0.25, 0.09); tone(160, 0.2, "sawtooth", 0.04, 0, 70); },
  dig: () => { noise(0.18, 0.1); tone(110, 0.16, "square", 0.04); noise(0.12, 0.06, 0.12); },
  scan: () => { tone(900, 0.35, "sine", 0.05, 0, 300); tone(1200, 0.08, "sine", 0.03, 0.3); },
  land: () => { noise(0.6, 0.12); tone(90, 0.5, "sawtooth", 0.06, 0, 45); tone(392, 0.3, "triangle", 0.07, 0.45); tone(523, 0.4, "triangle", 0.07, 0.6); },
  error: () => { tone(180, 0.12, "square", 0.05); tone(140, 0.16, "square", 0.05, 0.08); },
  click: () => tone(700, 0.035, "triangle", 0.035),
  synergy: () => { [523, 659, 784].forEach((f, k) => tone(f, 0.22, "sine", 0.06, k * 0.07)); },
  research: () => { [392, 523, 659, 784].forEach((f, k) => tone(f, 0.18, "triangle", 0.06, k * 0.06)); },
  good: () => { tone(587, 0.15, "sine", 0.06); tone(880, 0.25, "sine", 0.05, 0.1); },
  bad: () => { tone(220, 0.3, "sawtooth", 0.04, 0, 150); },
  border: () => tone(660, 0.12, "sine", 0.035),
  boom: () => { noise(0.45, 0.13); tone(70, 0.4, "sawtooth", 0.06, 0, 35); },
  zap: () => { tone(1400, 0.12, "square", 0.03, 0, 300); noise(0.1, 0.05, 0.05); },
  pod: () => { tone(900, 0.5, "sine", 0.04, 0, 120); noise(0.35, 0.12, 0.5); tone(60, 0.3, "sawtooth", 0.07, 0.5, 30); },
  jump: () => { tone(140, 0.45, "sawtooth", 0.035, 0, 1500); noise(0.25, 0.09, 0.4); tone(1200, 0.35, "sine", 0.05, 0.4, 260); },
  horn: () => { tone(196, 0.5, "sawtooth", 0.05); tone(147, 0.7, "sawtooth", 0.05, 0.25); },
  win: () => { [523, 659, 784, 1047, 784, 1047].forEach((f, k) => tone(f, 0.25, "triangle", 0.07, k * 0.12)); },
};
