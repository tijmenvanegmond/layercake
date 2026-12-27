// The heads-up layer over every view: breadcrumbs (galaxy › system › planet), the alerts tray and the
// keys overlay. Everything here only draws; clicks go through input.ts like every other button.
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { alerts } from "./alerts.ts";
import { toastLog } from "./fx.ts";
import { ui } from "./state.ts";
import { $, setHtml } from "./util.ts";
import { esc } from "./esc.ts";


/** Galaxy › system › planet: where you are, one click to any level. */
export function crumbs() {
  const g = ui.empire.galaxy, here = ui.colony !== null ? planetOf(g, ui.colony) : null;
  const sys = ui.view === "planet" && ui.colony !== null ? sysOf(ui.colony) : ui.view === "galaxy" ? (ui.gsel ?? ui.at) : ui.at;
  const known = ui.empire.known.includes(sys);
  const parts = [
    `<button data-view="galaxy" class="${ui.view === "galaxy" ? "on" : ""}" title="Galaxy (Tab cycles)">🌌 Galaxy</button>`,
    known ? `<button data-view="system" data-crumbsys="${sys}" class="${ui.view === "system" ? "on" : ""}" title="System map">☀ ${g.systems[sys].name}</button>` : "",
    here && sysOf(ui.colony!) === sys ? `<button data-view="planet" class="${ui.view === "planet" ? "on" : ""}" title="Your colony">🪐 ${here.name}</button>` : "",
  ].filter(Boolean);
  return `<nav class="crumbs">${parts.join(`<span class="sep">›</span>`)}</nav>`;
}

/** The bell in the bar: how many things want you, red if any is urgent. */
export function alertButton() {
  const list = alerts(ui.empire), urgent = list.filter((a) => a.kind !== "info");
  const bad = list.some((a) => a.kind === "bad");
  return `<button data-tray class="ib tray-btn ${ui.tray ? "on" : ""} ${bad ? "bad" : urgent.length ? "warn" : ""}" title="Alerts and recent events (N)">⚠${urgent.length ? `<span class="badge">${urgent.length}</span>` : ""}</button>`;
}

export function renderTray() {
  const el = $("tray");
  el.hidden = !ui.tray;
  if (!ui.tray) return;
  const list = alerts(ui.empire);
  const rows = list.map((a, i) => `<button class="alert ${a.kind}" data-alert="${i}">${a.kind === "bad" ? "⚠" : a.kind === "warn" ? "⏳" : "·"} ${esc(a.text)}</button>`).join("");
  // newest first; each line copies on its copy button (an error with its stack), the text can be selected too
  const n = toastLog.length, recent = toastLog.slice(-14).map((t, i) => [t, n - Math.min(14, n) + i] as const).reverse();
  const log = recent.map(([t, i]) => `<div class="logrow ${t.kind}"><span class="m">M${t.month}</span>`
    + (t.at ? `<button class="t go" data-golog="${i}" title="Go there">${esc(t.text)}</button>` : `<span class="t">${esc(t.text)}</span>`)
    + `<button class="cp" data-copylog="${i}" title="${t.detail ? "Copy this error with its details" : "Copy this line"}">copy</button></div>`).join("");
  const all = n ? `<button class="cp" data-copylog="all" title="Copy every recent event, errors with their details">copy all</button>` : "";
  setHtml("tray", `<h3>Needs you <span class="sub">${list.length || ""}</span></h3>${rows || `<div class="zero hint">All quiet.</div>`}`
    + `<h3>Recent ${all}</h3>${log || `<div class="zero hint">Nothing yet.</div>`}`);
}

const KEYS: [string, string][] = [
  ["Space", "pause / play"], ["Tab", "next colony, system, galaxy"], ["Esc", "back out: menu, fleet or army, view"],
  ["Q W E R", "side tabs: colony, fleets, forces, freight"], ["T", "research tree"], ["N", "alerts and recent events"],
  ["F", "pick the next fleet"], ["Shift", "held on a right-click: add a waypoint"], ["1-5", "district tools"], ["G D X", "grow, dig, demolish"],
  ["+ -", "zoom (past the limit: a level in or out)"], ["M", "sound"], ["?", "this list"],
];
export function renderHelp() {
  const el = $("help");
  el.hidden = !ui.help;
  if (!ui.help) return;
  setHtml("help", `<h3>Keys</h3><table class="keys">${KEYS.map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join("")}</table>`
    + `<h3>Mouse</h3><table class="keys"><tr><td>Click</td><td>a block or orbit slot: what can go there</td></tr><tr><td>Right-click</td><td>drop the tool; with a fleet, army or miner picked (Fleets and Forces tabs, W and E): send it to a system, planet or orbit layer, or attack an enemy fleet</td></tr><tr><td>Click again</td><td>on a picked planet or system: open it</td></tr><tr><td>Wheel, pinch, + -</td><td>zoom; keep going past the limit to go a level in or out</td></tr><tr><td>Drag</td><td>pan</td></tr><tr><td>Faint things behind</td><td>the star, planet or neighbours there: click to go</td></tr></table>`
    + `<button data-help class="big">Got it</button>`);
}
