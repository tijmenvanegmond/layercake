// The galaxy map: star systems on the galaxy ring, FTL lanes, and the side panel for surveying.
import type { GalaxyTab } from "./state.ts";
import { checkDeclare, checkPeace, checkPact, checkSurvey, surveyCost, HOME, landed, mood, RIVAL_BY_ID, surveyable, travelTime } from "../rules/empire.ts";
import type { Rival } from "../rules/empire.ts";
import { DIPLOMACY } from "../rules/data.ts";
import { gated, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import type { Resource } from "../rules/types.ts";
import { ui } from "./state.ts";
import { routeRow, STAR_BY_ID } from "./system.ts";
import { convoys, logisticsReport } from "../rules/logistics.ts";
import { atWarSince, galaxyFleets, holderColor, systemWarPanel, warButtons } from "./war.ts";
import { systemOrders } from "./navy.ts";
import { fleetsPanel, forcesPanel, galaxyPlan } from "./command.ts";
import { renderMovers } from "./movers.ts";
import { CX, CY, fmt, galaxySvg, RES_SHORT, setHtml, tabStrip } from "./util.ts";
import { market, PLAYER, tariff, tradeRoutesOf } from "../rules/trade.ts";
import { LIFTABLE, shownGoods } from "../rules/engine.ts";
import { MARKET } from "../rules/data.ts";

const R = 430;
export function systemXY(s: number): [number, number] {
  const p = ui.empire.galaxy.pos[s];
  return [CX + Math.cos(p.a) * p.r * R, CY + Math.sin(p.a) * p.r * R];
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const coloniesIn = (s: number) => ui.empire.colonies.filter((c) => sysOf(c.planet) === s);
/** Rivals you can see holding this system (you must know the system). */
const rivalsIn = (s: number) => (ui.empire.known.includes(s) ? ui.empire.rivals.filter((r) => r.colonies.some((c) => sysOf(c.planet) === s)) : []);
const rcolor = (r: Rival) => RIVAL_BY_ID[r.id].color;
const rname = (r: Rival) => (r.met ? RIVAL_BY_ID[r.id].name : "Unknown faction");

export function renderGalaxy() {
  const g = ui.empire.galaxy, known = new Set(ui.empire.known), next = new Set(surveyable(ui.empire));
  let out = `<defs><radialGradient id="gcore"><stop offset="0" stop-color="#fff3d6" stop-opacity=".55"/><stop offset=".25" stop-color="#9a7cff" stop-opacity=".18"/><stop offset="1" stop-color="#3a2a7a" stop-opacity="0"/></radialGradient></defs>`;
  out += `<circle cx="${CX}" cy="${CY}" r="260" fill="url(#gcore)" class="gcore"/>`;
  out += `<circle class="galaxy-ring" cx="${CX}" cy="${CY}" r="${R * 0.84}"/>`;
  for (const [a, b] of g.lanes) {
    const [x1, y1] = systemXY(a), [x2, y2] = systemXY(b);
    const cls = (known.has(a) && known.has(b) ? "lane-known" : known.has(a) || known.has(b) ? "lane-edge" : "lane-dark") + (gated(g, a, b) && gated(g, b, a) ? "" : gated(g, a, b) || gated(g, b, a) ? " oneway" : " shut");
    out += `<line class="ftl ${cls}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }
  g.systems.forEach((sys, s) => {
    const [x, y] = systemXY(s);
    const k = known.has(s), cols = coloniesIn(s).length;
    const color = k ? STAR_BY_ID[sys.star].color : "#3a4060";
    const cls = ["gsys", k ? "known" : "unknown", next.has(s) ? "next" : "", s === ui.gsel ? "sel" : "", cols ? "held" : ""].join(" ");
    const theirs = rivalsIn(s);
    out += `<g class="${cls}" data-gsys="${s}"><circle class="halo" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="26"/>`
      + theirs.map((r, k) => `<circle class="claim" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${18 + k * 5}" stroke="${rcolor(r)}"/>`).join("")
      + `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${k ? 11 : 7}" fill="${color}"/>`
      + `<text class="gname" x="${x.toFixed(1)}" y="${(y + 30).toFixed(1)}">${k ? sys.name : "?"}${s === HOME ? " ⌂" : ""}${cols ? ` 🏠${cols > 1 ? cols : ""}` : ""}</text>`
      + `<title>${k ? `${sys.name}: ${STAR_BY_ID[sys.star].name}, ${sys.planets.length} planets${theirs.length ? `; held by ${theirs.map(rname).join(", ")}` : ""}${s === ui.gsel ? ". Click again to open" : ""}` : "Unsurveyed system"}</title></g>`;
  });
  out += galaxyFleets() + `<g id="gmovers"></g><g id="gplan" class="plan">${galaxyPlan()}</g>`;
  galaxySvg.innerHTML = out;
  renderMovers();
}

export function renderGalaxySide() {
  const g = ui.empire.galaxy, known = ui.empire.known;
  // tabs, like the planet view's (Fleets on W, Forces on E and Freight on R in every view)
  const fleets = ui.empire.navy.filter((f) => ui.empire.warships.some((w) => w.fleet === f.id)).length;
  const atWar = ui.empire.rivals.some((r) => r.war);
  const tabs: [GalaxyTab, string, string][] = [["factions", "⚑ Factions", "Q"], ["fleets", "🚀 Fleets", "W"], ["military", "⚔ Forces", "E"], ["freight", "📦 Freight", "R"], ["trade", "💰 Trade", "Y"]];
  setHtml("tabs", tabStrip(tabs, ui.gtab, "data-gtab", { factions: atWar ? "!" : "", fleets: fleets ? `${fleets}` : "" }));
  const body = ui.gtab === "fleets" ? fleetsPanel() : ui.gtab === "military" ? forcesPanel()
    : ui.gtab === "factions" ? `<h3>Factions <span class="sub">${known.length}/${g.systems.length} systems known · ${plural(ui.empire.colonies.filter(landed).length, "colony", "colonies")}</span></h3>${ui.empire.rivals.map(factionRow).join("")}`
    : ui.gtab === "trade" ? tradeOverview()
    : logisticsOverview();
  setHtml("tools", body);
  const s = ui.gsel;
  let html = "";
  if (s === null) html = "";
  else if (known.includes(s)) {
    const sys = g.systems[s];
    const rocky = sys.planets.filter((p) => p.kind === "rocky").length;
    html = `<h3>${sys.name} <span class="sub" title="${STAR_BY_ID[sys.star].name}: ${sys.planets.length} planets, ${rocky} rocky">${sys.planets.length} planets · ${rocky} rocky</span></h3>`;
    const cols = coloniesIn(s), rivals = rivalsIn(s);
    const chips = cols.map((c) => `<span class="chip" style="color:${holderColor("player")}" title="Your colony">🏠 ${planetOf(g, c.planet)!.name}</span>`).join("")
      + rivals.map((r) => `<span class="chip" style="color:${rcolor(r)}" title="${rname(r)}: ${r.colonies.filter((c) => sysOf(c.planet) === s).map((c) => planetOf(g, c.planet)!.name).join(", ")}">⚑ ${r.colonies.filter((c) => sysOf(c.planet) === s).length}</span>`).join("");
    if (chips) html += `<div class="row chips">${chips}</div>`;
    html += systemWarPanel(s) + (ui.fleet !== null ? systemOrders(s) : "");
    html += `<button data-opensys="${s}" title="Open the system map (or click the star again)">Open ›</button>`;
  } else {
    html = `<h3>Unsurveyed system</h3>`;
    const from = ui.empire.colonies.filter(landed);
    const cost = Object.entries(surveyCost(ui.empire)).map(([r, v]) => `${v} ${RES_SHORT[r as Resource]}`).join(" ");
    if (!surveyable(ui.empire).includes(s)) html += `<div class="zero">No FTL lane reaches it from a system you know. Survey closer systems first.</div>`;
    else if (!from.length) html += `<div class="zero">Land a colony first: survey drones are built in a colony's Yard.</div>`;
    else {
      const def = ui.colony !== null && from.some((c) => c.planet === ui.colony) ? ui.colony : from[0].planet;
      const why = checkSurvey(ui.empire, def, s);
      html += `<div class="row" style="margin-top:6px">From <select id="sv-from">${from.map((c) => `<option value="${c.planet}" ${c.planet === def ? "selected" : ""}>${planetOf(g, c.planet)!.name} (${travelTime(g, c.planet, pid(s, 0))} mo)</option>`).join("")}</select></div>`
        + `<button data-survey="${s}" class="big" ${why ? "disabled" : ""} title="${why ?? "Build a survey drone that flies there: it reveals the star and planets, then stays to scan a world"}">🛰 Survey <small>${cost}</small></button>`;
    }
  }
  setHtml("info", html);
}

/** Every route, freighter count, and where goods are stuck or short, empire-wide. */
function logisticsOverview() {
  const rep = logisticsReport(ui.empire);
  const name = (p: number) => planetOf(ui.empire.galaxy, p)!.name;
  const short = rep.shortages.map((s) => `<div class="neg" style="font-size:12px">⚠ ${name(s.planet)}: short of ${s.resource} ${s.where === "orbit" ? "in orbit 🛰" : "on the surface"}</div>`).join("");
  return `<h3 style="margin-top:10px">Logistics</h3>`
    + `<div class="zero" style="font-size:12px">🚚 ${rep.hulls.kinds.map((x) => `${x.n} ${x.name}${x.n === 1 ? "" : "s"}`).join(" · ") || "No freighters"} · ${rep.hulls.docked} docked · ${rep.hulls.away} away · ${rep.routes.length} routes${rep.stalled.length ? ` · <span class="neg">${rep.stalled.length} stalled</span>` : ""}</div>`
    + (rep.routes.length ? rep.routes.sort((a, b) => Number(b.stalled) - Number(a.stalled)).map((r) => routeRow(r.route, null)).join("") : `<div class="zero" style="font-size:12px">No lane routes.</div>`)
    + convoyRows(name)
    + rep.waiting.map((w) => `<div style="font-size:12px" class="${w.coming ? "" : "neg"}">📦 ${name(w.planet)} waits for ${Math.round(w.missing)} ${w.resource}${w.coming ? ` (${Math.round(w.coming)} on the way)` : ": nothing on the way"}</div>`).join("")
    + short;
}

/** Convoys flying between your systems by themselves (drained depots pulling from feeding ones), per lane pair and good. */
function convoyRows(name: (p: number) => string) {
  const e = ui.empire, rows = new Map<string, { from: number; to: number; k: Resource; n: number; eta: number }>();
  for (const f of convoys(e)) {
    const key = `${f.from}>${f.to}>${f.cargo!.resource}`, r = rows.get(key);
    if (r) { r.n += f.cargo!.amount; r.eta = Math.min(r.eta, f.arrive); } else rows.set(key, { from: f.from, to: f.to, k: f.cargo!.resource, n: f.cargo!.amount, eta: f.arrive });
  }
  const tip = "Convoys: a depot that drains a good and finds no feeder in its own system pulls it from your other systems. Lane fee per unit; Freight Lines halves it.";
  return `<div style="font-size:12px;margin-top:4px" title="${tip}">🚚 Convoys${rows.size ? "" : ": none flying"}</div>`
    + [...rows.values()].map((r) => `<div style="font-size:12px" title="${tip}">${name(r.from)} → ${name(r.to)}: ${Math.round(r.n)} ${RES_SHORT[r.k]} · ${Math.max(0, r.eta - e.month)} mo</div>`).join("");
}

/** The trade panel: your treasury, every market you can see, your trade routes, rivals' routes to you, recent deals. */
function tradeOverview() {
  const e = ui.empire, met = e.rivals.filter((r) => r.met);
  const goods = LIFTABLE.filter((k) => e.colonies.some((c) => shownGoods(c.state).includes(k)));
  const mine = market(e.colonies);
  const theirs = met.map((r) => ({ r, m: market(r.colonies, true) }));
  const name = (p: number) => planetOf(e.galaxy, p)!.name;
  const who = (id: string) => (id === PLAYER ? "you" : rname(e.rivals.find((r) => r.id === id)!));
  const cell = (m: ReturnType<typeof market>, k: Resource) => {
    const ratio = m[k].price / (MARKET.base[k] ?? 1);
    return `<td class="${ratio > 1.25 ? "neg" : ratio < 0.8 ? "pos" : ""}" title="holds ${fmt(m[k].have)} · keeps back ${fmt(m[k].want)}">¢${m[k].price.toFixed(2)}</td>`;
  };
  const embargo = e.embargo;
  let html = `<h3 style="margin-top:10px">Trade</h3><div class="zero" style="font-size:12px" title="Prices follow supply and demand (red: scarce, green: glut). Visitors pay the host's price plus a tariff.">💰 <b class="pos">¢${fmt(e.credits)}</b></div>`;
  html += `<table class="market"><tr><th></th><th>You</th>${theirs.map(({ r }) => `<th style="color:${rcolor(r)}" title="${r.pact ? `pact · your tariff ${Math.round(tariff(r.relation) * 100)}%` : "no pact: no trade"}">${rname(r).split(" ")[0]}${r.pact ? "" : " ✕"}</th>`).join("")}<th title="Goods rival freighters may not buy from your depots">Embargo</th></tr>`
    + goods.map((k) => `<tr><td>${RES_SHORT[k]}</td>${cell(mine, k)}${theirs.map(({ m }) => cell(m, k)).join("")}`
      + `<td><button data-embargo="${k}" class="${embargo.includes(k) ? "on" : ""}" title="${embargo.includes(k) ? "Embargoed: rivals can't buy this from you. Click to lift" : "Embargo: stop rivals buying this from your depots"}">${embargo.includes(k) ? "🚫 on" : "off"}</button></td></tr>`).join("")
    + `</table>`;
  const { mine: routes, incoming } = tradeRoutesOf(e);
  html += routes.map((r) => routeRow(r, null)).join("");
  if (incoming.length) html += `<div style="font-size:12px;margin-top:4px" title="Rival freighters buying from your depots: they pay your price plus your tariff, and take only what your depots can spare">Rivals buying from you: ${incoming.map(({ rival, route }) => `<span style="color:${RIVAL_BY_ID[rival].color}">${route.rule.kind === "fixed" ? route.rule.amount : ""}${RES_SHORT[route.resource]} at ${name(route.to)}</span>`).join(" · ")}</div>`;
  if (!routes.length && !incoming.length) html += `<div class="zero" style="font-size:12px">No trade routes yet.</div>`;
  const seen = (e.deals ?? []).filter((d) => d.buyer === PLAYER || d.seller === PLAYER || (met.some((r) => r.id === d.buyer) && met.some((r) => r.id === d.seller))).slice(-6).reverse();
  if (seen.length) html += `<div style="font-size:12px;margin-top:4px">${seen.map((d) => `<div class="${d.seller === PLAYER ? "pos" : d.buyer === PLAYER ? "" : "zero"}">month ${d.month}: ${who(d.seller)} sold ${d.amount}${RES_SHORT[d.resource]} to ${who(d.buyer)} at ${name(d.planet)}, ¢${d.price.toFixed(2)} each</div>`).join("")}</div>`;
  return html;
}

function factionRow(r: Rival) {
  if (!r.met) return `<div class="faction unknown"><span class="dot" style="background:#3a4060"></span>Unknown faction <small>not met yet: survey further</small></div>`;
  const why = checkPact(ui.empire, r.id);
  const m = r.war ? "hostile" : mood(r);
  const btn = warButtons(r, checkDeclare(ui.empire, r.id), checkPeace(ui.empire, r.id)) + " " + (r.war ? "" : r.pact ? `<button data-pact="${r.id}" data-on="0" title="Ending a pact costs relation">End pact</button>`
    : `<button data-pact="${r.id}" data-on="1" ${why ? `disabled title="${why}"` : ""}>Trade pact</button>`);
  const pact = r.pact ? `Pact: +${DIPLOMACY.pactResearch} 🔬 a month per colony, trade at ${Math.round(tariff(r.relation) * 100)}% tariff` : "No pact";
  return `<div class="faction"><span class="dot" style="background:${rcolor(r)}"></span><b>${rname(r)}</b> ${btn}`
    + `<small><span class="mood ${m}" title="Relation ${Math.round(r.relation)}">${m} ${Math.round(r.relation)}</span> · <span title="Colonies">🏠${r.colonies.length}</span> · <span title="Credits">¢${fmt(r.credits)}</span>${r.pact ? ` · <span title="${pact}">🤝</span>` : ""}${atWarSince(r)}</small></div>`;
}
