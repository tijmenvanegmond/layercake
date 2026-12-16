// The neighbours sidebar: what is next to where you are looking (planets in this system, systems one FTL lane away),
// with owner colours and a key stat, one click to jump there.
import { colonyOn, landed, RIVAL_BY_ID } from "../rules/empire.ts";
import { depotCapacity, depotUsed } from "../rules/engine.ts";
import { laneNeighbours, pid, sysOf } from "../rules/galaxy.ts";
import { ui } from "./state.ts";
import { fleetList } from "./fleet.ts";
import { className, sizeText, planetColor, STAR_BY_ID } from "./system.ts";
import { $, setHtml } from "./util.ts";

const NAV_KEY = "radial-planets-nav-open";
export let navOpen = (() => { try { return localStorage.getItem(NAV_KEY) !== "0"; } catch { return true; } })();
export function toggleNav() {
  navOpen = !navOpen;
  try { localStorage.setItem(NAV_KEY, navOpen ? "1" : "0"); } catch { /* storage blocked */ }
}

function planetRows(s: number, skip: number | null) {
  return ui.empire.galaxy.systems[s].planets.map((p, k) => {
    const id = pid(s, k);
    if (id === skip) return "";
    const mine = colonyOn(ui.empire, id), theirs = ui.empire.rivals.filter((r) => r.colonies.some((c) => c.planet === id));
    // everyone on it (a shared planet has several): yours by name, rivals by flag, named when they are alone there
    const owner = (mine ? `<span class="own you">${landed(mine) ? "🏠 yours" : "🚀 your ship"}</span>` : "")
      + theirs.map((r) => `<span class="own" style="color:${RIVAL_BY_ID[r.id].color}">⚑${mine || theirs.length > 1 ? "" : ` ${r.met ? RIVAL_BY_ID[r.id].name.split(" ")[0] : "someone"}`}</span>`).join("");
    const stat = mine && landed(mine) ? `${mine.state.blocks.filter((b) => b.owned).length}/${mine.state.blocks.length} held · 🛰 depot ${Math.floor(depotUsed(mine.state))}/${depotCapacity(mine.state)}${mine.state.queue.length ? ` · ⚒${mine.state.queue.length}` : ""}`
      : `${className(p)}${sizeText(p, " · ")}`;
    const on = ui.view === "system" && ui.at === s && ui.selected === k;
    return `<button class="nrow ${on ? "on" : ""}" data-nav-planet="${id}"><span class="dot" style="background:${planetColor(p)}"></span><b>${p.name}</b>${owner}<small>${stat}</small></button>`;
  }).join("");
}

function systemRows(center: number, includeCenter: boolean) {
  const g = ui.empire.galaxy;
  const list = [...(includeCenter ? [center] : []), ...laneNeighbours(g, center)];
  return [...new Set(list)].map((s) => {
    const known = ui.empire.known.includes(s), sys = g.systems[s];
    const mine = ui.empire.colonies.filter((c) => sysOf(c.planet) === s).length;
    const rivals = known ? ui.empire.rivals.filter((r) => r.colonies.some((c) => sysOf(c.planet) === s)) : [];
    const flags = rivals.map((r) => `<span class="own" style="color:${RIVAL_BY_ID[r.id].color}">⚑</span>`).join("");
    const stat = known ? `${STAR_BY_ID[sys.star].name} · ${sys.planets.length} planets${mine ? ` · ${mine} yours` : ""}` : "unsurveyed";
    const on = ui.view === "galaxy" ? ui.gsel === s : ui.at === s;
    return `<button class="nrow ${on ? "on" : ""} ${known ? "" : "dim"}" data-nav-sys="${s}"><span class="dot" style="background:${known ? STAR_BY_ID[sys.star].color : "#3a4060"}"></span><b>${known ? sys.name : "?"}</b>${mine ? `<span class="own you">🏠</span>` : ""}${flags}<small>${stat}</small></button>`;
  }).join("");
}

export function renderNav() {
  $("nav").classList.toggle("closed", !navOpen);
  const toggle = `<button class="nav-toggle" data-nav-toggle title="${navOpen ? "Hide" : "Show"} neighbours">${navOpen ? "◀" : "▶"}</button>`;
  if (!navOpen) { setHtml("nav", toggle); return; }
  const g = ui.empire.galaxy;
  let html = toggle;
  if (ui.view === "galaxy") {
    const c = ui.gsel ?? ui.at;
    html += `<h3>Near ${ui.empire.known.includes(c) ? g.systems[c].name : "this system"}</h3>${systemRows(c, true)}`;
  } else if (ui.view === "system") {
    html += `<h3>Planets in ${g.systems[ui.at].name}</h3>${planetRows(ui.at, null)}<h3>Nearby systems</h3>${systemRows(ui.at, false)}`;
  } else {
    const s = ui.colony !== null ? sysOf(ui.colony) : ui.at;
    html += `<h3>Also in ${g.systems[s].name}</h3>${planetRows(s, ui.colony)}<h3>Nearby systems</h3>${systemRows(s, false)}`;
  }
  const mine = ui.empire.fleet.map((f) => ({ f, owner: "you", color: "#ffd36b" }));
  if (mine.length) html += `<h3>Your ships in flight</h3>${fleetList(mine)}`;
  html += `<div class="zero nav-hint">Click to jump · on the maps, click a picked star or planet again to open it · Esc to go back up</div>`;
  setHtml("nav", html);
}
