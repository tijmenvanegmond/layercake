// The heads-up layer over every view: breadcrumbs (galaxy › system › planet) and the
// keys overlay. Everything here only draws; clicks go through input.ts like every other button.
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { ui } from "./state.ts";
import { $, setHtml } from "./util.ts";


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

const KEYS: [string, string][] = [
  ["Space", "pause / play"], ["Tab", "next colony, system, galaxy"], ["Esc", "back out: menu, fleet or army, view"],
  ["Q W E R", "side tabs: colony, fleets, forces, freight"], ["T", "research tree"], ["N", "alarm panel: what needs you, and the news"],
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
