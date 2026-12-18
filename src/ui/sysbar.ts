// The top bar on the system map with no planet picked: what this system holds in orbit. Orbital goods belong to the
// whole system (every colony's depot, logistics.ts), so the bar sums the depots, the cargo flying between them and
// their monthly change, then how full the depots are and what else is up there (stations, freighters, warships).

import { economy, LIFTABLE, ORBITAL_BY_ID } from "../rules/engine.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { colonyView, hullsAt, systemOrbit } from "../rules/logistics.ts";
import type { Empire } from "../rules/empire.ts";
import type { Colony } from "../rules/factions.ts";
import type { Resource } from "../rules/types.ts";
import { historyOf } from "./history.ts";
import { spark } from "./restip.ts";
import { ui } from "./state.ts";
import { tipProvider } from "./tip.ts";
import { fmt, RES_COLOR, RES_NAME, RES_SHORT, signed } from "./util.ts";

/** Your landed colonies in a system. */
const landedIn = (e: Empire, s: number) => e.colonies.filter((c) => c.state.phase === "colony" && sysOf(c.planet) === s);
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";

/** The system's orbit, summed: per good what is held (plus in flight), its change this month, and whether a depot is short. */
function sysStock(s: number) {
  const o = systemOrbit(ui.empire, s), here = landedIn(ui.empire, s);
  const ecos = here.map((c) => ({ c, eco: economy(colonyView(ui.empire, c)) }));
  const net = (k: Resource) => ecos.reduce((t, x) => t + x.eco.orbitNet[k], 0);
  const short = (k: Resource) => ecos.some((x) => x.eco.orbitShortages.includes(k));
  const used = o.depots.reduce((t, d) => t + d.used, 0);
  return { o, ecos, net, short, used };
}

/** What else is up there: stations on your colonies here, freighters based here, warships in the system. */
function whatsUp(s: number, here: Colony[]) {
  const stations = new Map<string, number>();
  for (const c of here) for (const lane of c.state.orbit) for (const id of lane) if (id) stations.set(id, (stations.get(id) ?? 0) + 1);
  const hulls = here.reduce((t, c) => t + hullsAt(ui.empire, c.planet).length, 0);
  const ships = ui.empire.warships.filter((w) => w.to === undefined && w.at === s).length;
  return { stations, nStations: [...stations.values()].reduce((t, n) => t + n, 0), hulls, ships };
}

/** The bar's chips for system `s`, or "" when you have no depot there (the bar then shows what it always did). */
export function sysBarChips(s: number): string {
  const here = landedIn(ui.empire, s);
  if (!here.length) return "";
  const { o, net, short, used } = sysStock(s);
  const goods = LIFTABLE.map((k) => {
    const n = net(k), fly = o.moving[k];
    return `<span class="res ${short(k) ? "short" : ""}" data-tipo="${k}">${RES_SHORT[k]}<span class="v"><span><b>${fmt(o.held[k] + fly)}</b>`
      + ` <span class="d">${Math.abs(n) >= 0.05 ? signed(n) : ""}</span></span><span class="orb">${fly >= 1 ? `🚚${fmt(fly)}` : "🛰 orbit"}</span></span></span>`;
  }).join("");
  const full = used > o.capacity;
  const depots = `<span class="res ${full ? "short" : ""}" data-tipo="depots">📦<span class="v"><span><b>${fmt(used)}/${fmt(o.capacity)}</b></span>`
    + `<span class="orb ${full ? "short" : ""}">${o.depots.length} depot${o.depots.length > 1 ? "s" : ""}</span></span></span>`;
  const u = whatsUp(s, here);
  const up = `<span class="res" data-tipo="up">🛰<span class="v"><span><b>${u.nStations}</b> <span class="d zero">stations</span></span>`
    + `<span class="orb">⚔${u.ships} 🚚${u.hulls}</span></span></span>`;
  return goods + depots + up;
}

// ------------------------------------------------------------------ tooltips

/** The system's orbit stock of one good: two years summed over the depots here, then each depot. */
function goodTip(k: Resource): string {
  const s = ui.at, { o, ecos, net, short } = sysStock(s);
  // each colony keeps its own history; line them up by their latest month and add them
  const hs = ecos.map((x) => historyOf(x.c.planet)), len = Math.max(0, ...hs.map((h) => h.length));
  const sum = Array.from({ length: len }, (_, i) => hs.reduce((t, h) => t + (h[h.length - len + i]?.orbit[k] ?? 0), 0));
  const rows = ecos.map(({ c, eco }) => `<div class="tr"><span>${pname(c.planet)}${eco.orbitShortages.includes(k) ? ` <span class="neg">short</span>` : ""}</span>`
    + `<span style="white-space:nowrap"><b>${fmt(c.state.orbitStock[k])}</b> ${Math.abs(eco.orbitNet[k]) >= 0.05 ? signed(eco.orbitNet[k]) : ""}</span></div>`).join("");
  return `<div class="th"><span>🛰 ${RES_SHORT[k]} ${RES_NAME[k]} in orbit</span><span><b>${fmt(o.held[k] + o.moving[k])}</b> ${signed(net(k))}/mo</span></div>`
    + spark(sum, RES_COLOR[k]) + rows
    + (o.moving[k] >= 1 ? `<div class="tr"><span>🚚 In flight between depots</span><span>${fmt(o.moving[k])}</span></div>` : "")
    + (short(k) ? `<div class="neg">A depot here is short</div>` : "")
    + `<div class="zero">Shared by the whole system: freighters bring it where it is used</div>`;
}

function depotsTip(): string {
  const { o, used } = sysStock(ui.at);
  return `<div class="th"><span>📦 Depots</span><span><b>${fmt(used)}</b>/${fmt(o.capacity)}</span></div>`
    + o.depots.map((d) => `<div class="tr"><span>${pname(d.planet)}</span><span class="${d.used > d.capacity ? "neg" : ""}">${fmt(d.used)}/${fmt(d.capacity)}</span></div>`).join("")
    + `<div class="zero">Each colony's orbit is a depot; Orbital Depots add room</div>`;
}

function upTip(): string {
  const s = ui.at, u = whatsUp(s, landedIn(ui.empire, s));
  const list = [...u.stations].sort((a, b) => b[1] - a[1]).map(([id, n]) => `<div class="tr"><span>${ORBITAL_BY_ID[id]?.name ?? id}</span><span>${n}</span></div>`).join("");
  return `<div class="th"><span>🛰 Up there</span><span>${ui.empire.galaxy.systems[s].name}</span></div>`
    + (list || `<div class="zero">No stations yet</div>`)
    + `<div class="tr"><span>⚔ Your warships here</span><span>${u.ships}</span></div>`
    + `<div class="tr"><span>🚚 Freighters based here</span><span>${u.hulls}</span></div>`;
}

tipProvider({
  match: (el) => el.closest("[data-tipo]"),
  html: (a) => {
    const k = a.getAttribute("data-tipo")!;
    if (k === "depots") return depotsTip();
    if (k === "up") return upTip();
    return (LIFTABLE as readonly string[]).includes(k) ? goodTip(k as Resource) : "";
  },
  delay: 120,
});
