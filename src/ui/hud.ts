// The heads-up layer over every view: breadcrumbs (galaxy › system › planet), the alerts tray, the fleet bar and the
// keys overlay. Everything here only draws; clicks go through input.ts like every other button.
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { hullShare, leadOf, shipsOf } from "../rules/navy.ts";
import { alerts } from "./alerts.ts";
import { toastLog } from "./fx.ts";
import { doing, hullPips } from "./navy.ts";
import { ui } from "./state.ts";
import { $, setHtml } from "./util.ts";

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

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
  const log = toastLog.slice(-14).reverse().map((t) => `<div class="logrow ${t.kind}"><span class="m">M${t.month}</span>${esc(t.text)}</div>`).join("");
  setHtml("tray", `<h3>Needs you <span class="sub">${list.length || ""}</span></h3>${rows || `<div class="zero hint">All quiet.</div>`}`
    + `<h3>Recent</h3>${log || `<div class="zero hint">Nothing yet.</div>`}`);
}

/** Fleets as cards along the top of the map, on every view. Click one to command it on the galaxy map. */
export function renderFleetbar() {
  const ws = ui.empire.warships ?? [];
  const list = (ui.empire.navy ?? []).filter((f) => shipsOf(ws, f.id).length);
  if (!list.length) { setHtml("fleetbar", ""); return; }
  const cards = list.map((f) => {
    const ships = shipsOf(ws, f.id), lead = leadOf(ws, f.id);
    const where = lead ? (lead.to !== undefined ? `→ ${ui.empire.galaxy.systems[lead.to].name}` : ui.empire.galaxy.systems[lead.at].name) : "";
    return `<button class="fcard ${ui.fleet === f.id ? "on" : ""} ${f.repairing ? "hurt" : ""}" data-fleetcard="${f.id}" title="${esc(f.name)}: ${doing(f).replace(/<[^>]+>/g, "")}">`
      + `<span class="fn">${esc(f.name)}</span><span class="fs">⚔${ships.length} ${hullPips(hullShare(ships))}</span><small>${esc(where)}</small></button>`;
  }).join("");
  const picked = list.find((f) => f.id === ui.fleet);
  const hint = picked ? `<div class="fhint-bar">${ui.view === "galaxy" ? `Right-click a system to send <b>${esc(picked.name)}</b> · click one for guard and patrol` : `Open the galaxy map to give <b>${esc(picked.name)}</b> orders`} · Esc to let go</div>` : "";
  setHtml("fleetbar", `<div class="fcards">${cards}</div>${hint}`);
}

const KEYS: [string, string][] = [
  ["Space", "pause / play"], ["Tab", "next colony, system, galaxy"], ["Esc", "back out: menu, fleet, view"],
  ["Q W E R", "side tabs (colony and galaxy views)"], ["T", "research tree"], ["N", "alerts and recent events"],
  ["F", "pick the next fleet"], ["1-5", "district tools"], ["G S V D X", "grow, scan, deep survey, dig, demolish"],
  ["M", "sound"], ["?", "this list"],
];
export function renderHelp() {
  const el = $("help");
  el.hidden = !ui.help;
  if (!ui.help) return;
  setHtml("help", `<h3>Keys</h3><table class="keys">${KEYS.map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join("")}</table>`
    + `<h3>Mouse</h3><table class="keys"><tr><td>Click</td><td>a block or orbit slot: what can go there</td></tr><tr><td>Right-click</td><td>drop the tool; with a fleet picked, send it to a system</td></tr><tr><td>Double-click</td><td>open a planet or system</td></tr></table>`
    + `<button data-help class="big">Got it</button>`);
}
