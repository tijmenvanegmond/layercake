// The system map: the star, orbits and planets, and the side panel for picking a world.
import { allSides, checkSend, colonyOn, knowsJump, landed, systemOrbit, RIVAL_BY_ID, rivalOn, routeThroughput, shipFor, spareShips } from "../rules/empire.ts";
import { deliveriesTo, docked, holdAt, hullDef, hullsAt, newestHull, outdated, routeMonths, routeStatus } from "../rules/logistics.ts";
import type { Route } from "../rules/logistics.ts";
import { haulerName } from "./haulers.ts";
import { hostOf, quote } from "../rules/trade.ts";
import { fleetsPanel, forcesPanel, systemPlan } from "./command.ts";
import { gatePanel, gateScene, jumpPoints } from "./gates.ts";
import { renderMovers } from "./movers.ts";
import { shipTo } from "./fleet.ts";
import { fleetTime, overPlanet } from "../rules/war.ts";
import { FREIGHT, STARS, SYSTEM } from "../rules/data.ts";
import { holderColor, sharedLine, systemFleets } from "./war.ts";
import { idxOf, laneNeighbours, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import { orbitSpan } from "../rules/nav.ts";
import { CLASS_BY_ID, LIFTABLE, shownGoods, TERRAIN_BY_ID } from "../rules/engine.ts";
import type { GameState, Resource, SystemPlanet } from "../rules/types.ts";
import { gateOpen, ui, viewable } from "./state.ts";
import type { SideTab } from "./state.ts";
import { cams, moving } from "./camera.ts";
import { beltPanel, beltShips } from "./bodies.ts";
import { debrisArt, debrisOf, debrisPanel } from "./mining.ts";
import { systemYards, yardPanel } from "./yard.ts";
import { $, CX, CY, fmt, RES_SHORT, setHtml, sysSvg, tabStrip, xy } from "./util.ts";
import { lightStep, orbUrl, starUrl } from "./orbs.ts";

// ------------------------------------------------------------------ system view
export const STAR_BY_ID = Object.fromEntries(STARS.map((s) => [s.id, s]));
export const GAS_COLOR = "#d9a066";
export const planetColor = (p: SystemPlanet) => (p.kind === "gas" ? GAS_COLOR : CLASS_BY_ID[p.planetClass].color);
export const className = (p: SystemPlanet) => (p.kind === "gas" ? "Gas giant" : CLASS_BY_ID[p.planetClass].name);
/** ", 24 blocks" (chunks on a belt, segments on a ring habitat); nothing for a gas giant. */
export const sizeText = (p: SystemPlanet, sep = ", ") => (p.kind === "gas" ? "" : `${sep}${p.size} ${p.kind === "belt" ? "berths" : p.kind === "ring" ? "segments" : "blocks"}`);
export function orbitR(k: number) {
  const ps = ui.sys.planets, [lo, hi] = orbitSpan(ps);
  return 110 + (hi > lo ? (Math.log(ps[k].orbit) - lo) / (hi - lo) : 0.5) * 360;
}
export const auR = (au: number) => {
  const [lo, hi] = orbitSpan(ui.sys.planets);
  return 110 + ((Math.log(au) - lo) / (hi - lo || 1)) * 360;
};
/** Seconds per orbit on screen: moons and ring habitats go round with their planet. */
export const period = (k: number): number => { const p = ui.sys.planets[k]; return p?.parent !== undefined ? period(p.parent) : 70 + k * 45; };
export const startAngle = (p: SystemPlanet): number => (p.parent !== undefined ? startAngle(ui.sys.planets[p.parent]) : p.seed % 360);
export const planetR = (p: SystemPlanet) => (p.kind === "gas" ? 24 : p.kind === "moon" ? 3 + p.size * 0.5 : p.kind === "ring" ? 8 : 7 + p.size * 0.5);
/** Zoomed in on the map, the orbits spread out but the bodies grow only a little (else gas giants swallow their
 *  neighbours): bodies, moon distances and the star are drawn this much smaller in the map's own units. */
export const bodyK = () => (moving() || ui.view !== "system" ? 1 : cams.system.z ** -0.8);
/** A body's radius as drawn on the system map right now. */
export const drawnR = (p: SystemPlanet) => planetR(p) * bodyK();
/** A moon's (or ring habitat's) place beside its planet, before the planet's spin: distance and angle. */
function satOffset(k: number): [number, number] {
  const p = ui.sys.planets[k], host = ui.sys.planets[p.parent!];
  const sibs = ui.sys.planets.map((q, j) => (q.parent === p.parent ? j : -1)).filter((j) => j >= 0), m = sibs.indexOf(k);
  return [(planetR(host) + 12 + m * 11) * bodyK(), ((p.seed % 360) * Math.PI) / 180];
}
/** Where planet k is drawn right now. */
export function planetPos(k: number): [number, number] {
  const p = ui.sys.planets[k];
  const a = ((startAngle(p) + (360 * ((performance.now() / 1000) % period(k))) / period(k)) * Math.PI) / 180;
  if (p.parent === undefined) return xy(orbitR(k), a);
  const [d, t] = satOffset(k), x = orbitR(p.parent) + d * Math.cos(t), y = d * Math.sin(t);
  return [CX + x * Math.cos(a) - y * Math.sin(a), CY + x * Math.sin(a) + y * Math.cos(a)];
}

/** A picked world you can open says so on hover: a click on the picked one goes in. */
const openHint = (k: number) =>
  k === ui.selected && (colonyOn(ui.empire, pid(ui.at, k)) || viewable(ui.sys.planets[k])) ? ". Click again to go in" : "";

export function renderSystem() {
  const star = STAR_BY_ID[ui.sys.star], gate = gateOpen();
  if (gate !== null) { // close up at one of its jump gates
    sysSvg.innerHTML = `<defs><radialGradient id="gsun"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${star.color}"/><stop offset="1" stop-color="${star.color}" stop-opacity="0"/></radialGradient></defs>`
      + gateScene(ui.at, gate) + `<g id="smovers"></g>`;
    renderMovers();
    return;
  }
  const lum = Math.sqrt(star.luminosity);
  const [z0, z1] = [auR(SYSTEM.temperate[0] * lum), auR(SYSTEM.temperate[1] * lum)];
  let out = `<defs><radialGradient id="sun"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${star.color}"/><stop offset="1" stop-color="${star.color}" stop-opacity="0"/></radialGradient>`
    + `</defs>`;
  out += neighbourhood();
  // the temperate band, where a colony does best
  const zr = Math.max(0, (z0 + z1) / 2), zw = Math.max(2, z1 - z0);
  out += `<circle class="zone" cx="${CX}" cy="${CY}" r="${zr.toFixed(1)}" stroke-width="${zw.toFixed(1)}"><title>Temperate zone</title></circle>`;
  ui.sys.planets.forEach((p, k) => {
    if (p.parent !== undefined) return; // moons and rings go round with their planet
    if (p.kind === "belt") { // a band of loose rock all the way round; clicking anywhere on it picks it
      const r = orbitR(k).toFixed(1);
      out += `<g class="belt ${k === ui.selected ? "sel" : ""}" data-planet="${k}"><circle class="belt-hit" cx="${CX}" cy="${CY}" r="${r}"/>`
        + `<circle class="belt-rocks" cx="${CX}" cy="${CY}" r="${r}"/><circle class="belt-rocks b2" cx="${CX}" cy="${CY}" r="${(orbitR(k) + 5).toFixed(1)}"/><title>${p.name}: asteroid belt, ${p.size} berths for mining ships</title></g>`
        + `<text class="body-name belt-name" x="${CX}" y="${(CY - orbitR(k) - 9).toFixed(1)}" font-size="${(11 * bodyK()).toFixed(1)}">${p.name}</text>` + beltShips(pid(ui.at, k), CX, CY, orbitR(k) + 2.5);
      return;
    }
    out += `<circle class="orbit-line ${k === ui.selected ? "sel" : ""}" cx="${CX}" cy="${CY}" r="${orbitR(k).toFixed(1)}"/>`;
  });
  // the star: a pixel disc with its corona, in a soft glow that stays inside the innermost orbits
  const sr = 26 + Math.min(40, star.luminosity * 6), sd = sr * 0.55 * Math.max(0.5, bodyK());
  out += `<circle class="sun-glow" cx="${CX}" cy="${CY}" r="${(sr * 1.9).toFixed(1)}" fill="url(#sun)"/>`
    + `<g class="star-body"><image class="orb" href="${starUrl(star.color, sd * 1.5)}" x="${(CX - sd * 1.5).toFixed(1)}" y="${(CY - sd * 1.5).toFixed(1)}" width="${(sd * 3).toFixed(1)}" height="${(sd * 3).toFixed(1)}"/><title>${ui.sys.name}: ${star.name}</title></g>`;
  out += `<g id="sbodies">${ui.sys.planets.map((p, k) => (p.kind === "belt" ? "" : bodySvg(p, k))).join("")}</g>`;
  out += jumpPoints(ui.at) + systemFleets(ui.at) + `<g id="smovers"></g><g id="splan" class="plan">${systemPlan(ui.at)}</g>`;
  sysSvg.innerHTML = out;
  placeBodies();
  renderMovers();
}

/** Who lives on body k of this system: you first, then the rivals, by side id. */
export const ownersOf = (k: number) => allSides(ui.empire).filter((x) => x.colonies.some((c) => c.planet === pid(ui.at, k))).map((x) => x.id);
const f1 = (v: number) => v.toFixed(1);
/** A ring split into one arc per side that lives there (a shared planet shows each of its peoples). */
function ownerRing(ids: string[], r: number) {
  if (!ids.length) return "";
  if (ids.length === 1) return `<circle class="claim" r="${f1(r)}" stroke="${holderColor(ids[0])}"/>`;
  const gap = 0.35, step = (2 * Math.PI) / ids.length;
  return ids.map((id, i) => {
    const a0 = -Math.PI / 2 + i * step + gap / 2, a1 = a0 + step - gap;
    return `<path class="claim" d="M${f1(Math.cos(a0) * r)} ${f1(Math.sin(a0) * r)} A${f1(r)} ${f1(r)} 0 ${step - gap > Math.PI ? 1 : 0} 1 ${f1(Math.cos(a1) * r)} ${f1(Math.sin(a1) * r)}" stroke="${holderColor(id)}"/>`;
  }).join("");
}
const ownerText = (ids: string[]) => (ids.length ? ` · ${ids.map((id) => (id === "player" ? "yours" : RIVAL_BY_ID[id]?.name ?? id)).join(" + ")}` : "");
/** One body on the map, drawn at 0,0 (placeBodies moves it round its orbit): its pixel picture lit from the star,
 *  a ring in the colours of whoever lives there, its name, and the paths of its moons. */
function bodySvg(p: SystemPlanet, k: number) {
  const r = drawnR(p), ids = ownersOf(k), K = bodyK();
  const cls = ["sys-planet", k === ui.selected ? "sel" : "", ids.includes("player") ? "home" : "", ids.length ? "owned" : "", p.kind].join(" ");
  const paths = ui.sys.planets.map((q, j) => (q.parent === k ? `<circle class="moon-path" r="${f1(satOffset(j)[0])}"/>` : "")).join("");
  const name = ids.length ? holderColor(ids[0]) : "";
  return `<g class="${cls}" data-planet="${k}" data-body="${k}" data-lived="${ids.length ? 1 : 0}">${paths}`
    + `<circle class="halo" r="${f1(r + (p.parent !== undefined ? 5 : 9) * K)}"/>${ownerRing(ids, r + 3.5 * K)}`
    + `<image class="orb" x="${f1(-r)}" y="${f1(-r)}" width="${f1(2 * r)}" height="${f1(2 * r)}"/>`
    + `<text class="body-name" y="${f1(r + (p.parent !== undefined ? 5 : 9) * K + 14 * K)}" font-size="${f1((p.parent !== undefined ? 11 : 14) * K)}"${name ? ` style="fill:${name}"` : ""}>${p.name}</text>`
    + debrisArt(pid(ui.at, k), 0, 0, r)
    + `<title>${p.name}: ${className(p)}${sizeText(p)}${ownerText(ids)}${openHint(k)}${debrisOf(pid(ui.at, k)) ? " · debris field" : ""}</title></g>`;
}
/** Move the bodies round their orbits and light each from the star: call every frame on the system map. */
export function placeBodies() {
  const el = ui.view === "system" ? document.getElementById("sbodies") : null;
  if (!el) return;
  el.classList.toggle("zoomed", cams.system.z >= 1.4);
  for (const g of el.children) {
    const k = Number(g.getAttribute("data-body")), p = ui.sys.planets[k];
    if (!p) continue;
    const [x, y] = planetPos(k);
    g.setAttribute("transform", `translate(${f1(x)} ${f1(y)})`);
    const img = g.querySelector("image.orb"), step = String(lightStep(Math.atan2(CY - y, CX - x)));
    if (img && img.getAttribute("data-step") !== step) {
      img.setAttribute("href", orbUrl(p, planetR(p), Number(step), g.getAttribute("data-lived") === "1"));
      img.setAttribute("data-step", step);
    }
  }
}

/** Behind the system, faint: the galaxy round it, blown up with this system in the middle, so its lanes run out
 *  through the jump points to the stars they lead to, and the galaxy's bright core glows the way it lies.
 *  Click a star to go there, the core for the galaxy map. */
function neighbourhood() {
  const g = ui.empire.galaxy, s = ui.at, known = new Set(ui.empire.known);
  const gp = (k: number): [number, number] => [Math.cos(g.pos[k].a) * g.pos[k].r, Math.sin(g.pos[k].a) * g.pos[k].r];
  const [hx, hy] = gp(s), near = laneNeighbours(g, s);
  // blown up so the nearest neighbour sits just past the jump points
  const d0 = Math.min(...near.map((n) => Math.hypot(gp(n)[0] - hx, gp(n)[1] - hy)), 1);
  const F = 600 / d0, at = (k: number): [number, number] => [CX + (gp(k)[0] - hx) * F, CY + (gp(k)[1] - hy) * F];
  const f = (v: number) => v.toFixed(1), inView = ([x, y]: [number, number]) => Math.abs(x - CX) < 1600 && Math.abs(y - CY) < 1600;
  const ca = Math.atan2(-hy, -hx), cd = Math.min(700, Math.hypot(hx, hy) * F);
  let out = `<radialGradient id="ncore"><stop offset="0" stop-color="#fff3d6" stop-opacity=".5"/><stop offset=".3" stop-color="#9a7cff" stop-opacity=".22"/><stop offset="1" stop-color="#3a2a7a" stop-opacity="0"/></radialGradient>`
    + `<g class="ctx gal" data-ctx="galaxy"><circle cx="${f(CX + Math.cos(ca) * cd)}" cy="${f(CY + Math.sin(ca) * cd)}" r="320" fill="url(#ncore)"/><title>Toward the galaxy's core: click for the galaxy map</title></g>`;
  out += `<g class="nlanes">` + g.lanes.filter(([a, b]) => a === s || b === s || (inView(at(a)) && inView(at(b))))
    .map(([a, b]) => { const [x1, y1] = at(a), [x2, y2] = at(b); return `<line class="${known.has(a) && known.has(b) ? "known" : ""}" x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}"/>`; }).join("") + `</g>`;
  // the stars next door are pulled in to the edge of what's on screen, so they show whatever the window's shape
  const r = $("planet-wrap").getBoundingClientRect(), side = Math.max(1, Math.min(r.width, r.height) - 8);
  const ex = (500 * (r.width - 8)) / side, ey = (500 * (r.height - 8)) / side;
  g.systems.forEach((sys, n) => {
    let [x, y] = at(n);
    const k = known.has(n);
    if (n === s || !inView([x, y])) return;
    if (near.includes(n)) {
      const t = Math.atan2(y - CY, x - CX), edge = Math.min(ex / Math.abs(Math.cos(t) || 1e-9), ey / Math.abs(Math.sin(t) || 1e-9)) - 22;
      const d = Math.max(505, Math.min(Math.hypot(x - CX, y - CY), edge));
      [x, y] = [CX + Math.cos(t) * d, CY + Math.sin(t) * d];
    }
    const col = k ? STAR_BY_ID[sys.star].color : "#7a80a8";
    out += `<g class="ctx far ${near.includes(n) ? "near" : ""}" data-ctx="sys:${n}"><circle cx="${f(x)}" cy="${f(y)}" r="26" fill="${col}" opacity=".14"/><circle cx="${f(x)}" cy="${f(y)}" r="${k ? 7 : 5}" fill="${col}"/>`
      + (near.includes(n) ? "" : `<text class="ctx-name" x="${f(x)}" y="${f(y + 30)}">${k ? sys.name : "?"}</text>`) // the jump point names those
      + `<title>${k ? sys.name : "An unsurveyed system"}: click to go there</title></g>`;
  });
  return out;
}

export const ZONE_TEXT: Record<string, string> = { hot: "Hot inner orbit", temperate: "Temperate zone", cold: "Cold outer orbit" };
/** The terrain a world is expected to have, as one coloured bar (the class's description and the shares in its tip). */
function terrainBar(p: SystemPlanet) {
  const w = CLASS_BY_ID[p.planetClass].weights, total = Object.values(w).reduce((a, b) => a + b, 0);
  const segs = Object.entries(w).sort((a, b) => b[1] - a[1]).map(([t, v]) => `<span style="flex:${v};background:${TERRAIN_BY_ID[t].color}"></span>`).join("");
  const tip = `${CLASS_BY_ID[p.planetClass].desc}. Expected terrain: ${Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t, v]) => `${TERRAIN_BY_ID[t].name} ${Math.round((v / total) * 100)}%`).join(", ")}`;
  return `<div class="terrbar" title="${tip}">${segs}</div>`;
}
/** Goods and research, jump fuel only where one of these colonies has a use for it. */
const resList = (...of: GameState[]): Resource[] => [...LIFTABLE.filter((k) => of.some((st) => shownGoods(st).includes(k))), "research"];
function stockLine(st: GameState) {
  return `<div title="On the surface">🏔 ${resList(st).map((k) => `${RES_SHORT[k]} ${fmt(st.stock[k])}`).join(" · ")}</div>`
    + `<div title="In orbit: ships, freight and orbitals use this">🛰 ${resList(st).filter((k) => k !== "research").map((k) => `${RES_SHORT[k]} ${fmt(st.orbitStock[k])}`).join(" · ")}</div>`;
}

const pname = (id: number) => planetOf(ui.empire.galaxy, id)!.name;
/** One route as a row: direction, rule, timing, status, priority and cancel. */
export function routeRow(r: Route, k: number | null) {
  const t = routeMonths(ui.empire, r), st = routeStatus(ui.empire, r);
  const rule = r.rule.kind === "fixed" ? `${r.rule.amount} ${RES_SHORT[r.resource]} a trip` : `keep ${r.rule.level} ${RES_SHORT[r.resource]} ${r.trade ? "here" : "there"}`;
  let ends = k === null ? `${pname(r.from)} → ${pname(r.to)}` : r.from === k ? `→ ${pname(r.to)}` : `← ${pname(r.from)}`;
  let price = "";
  if (r.trade) {
    const h = hostOf(ui.empire, r.to), q = quote(ui.empire, r);
    const who = h ? RIVAL_BY_ID[h.id]?.name ?? h.id : "gone";
    ends = `💱 ${k === null ? `${pname(r.from)}: ` : ""}${r.trade.side === "sell" ? "sell" : "buy"} at ${pname(r.to)} <small style="color:${h ? RIVAL_BY_ID[h.id]?.color : ""}">${who}</small>`;
    if (q) price = ` · ¢${q.unit.toFixed(2)} each now (tariff ${Math.round(q.tariff * 100)}%)`;
  }
  return `<div class="route ${st.stalled ? "stalled" : ""}"><span>${ends}: ${rule}</span>`
    + `<small>${t} mo each way${r.trade ? price : ` · ≈${routeThroughput(ui.empire, r).toFixed(1)}/mo per freighter`}${!r.trade && sysOf(r.from) !== sysOf(r.to) ? " · interstellar" : ""} · <span class="${st.stalled ? "neg" : "zero"}">${st.text}</span></small>`
    + `<span class="rbtns"><button data-prio="${r.id}" data-d="1" title="Higher priority: gets freighters first">▲${r.priority}</button><button data-prio="${r.id}" data-d="-1" title="Lower priority">▼</button><button data-unroute="${r.id}" title="Cancel route">✕</button></span></div>`;
}

/** Freighters at a colony: how many, docked or away (they're built at the shipyard). */
export function hullLine(k: number) {
  const hs = hullsAt(ui.empire, k), home = hs.filter((h) => docked(ui.empire, h)).length;
  const holds = [...new Set(hs.map((h) => hullDef(h).hold))].sort((a, b) => a - b).join("/") || holdAt(ui.empire, k);
  // older ones still to refit into the newest class (logistics.ts refitHulls)
  const c = colonyOn(ui.empire, k), old = c ? outdated(ui.empire, c).length : 0, to = c ? newestHull(c.state.techs) : null;
  const upgrade = old && to ? ` <span class="refit" title="${old} of ${hs.length} still to become ${to.name}s: one a month as they dock here, ${to.refit.alloys}⚙ each from this depot">⬆ ${hs.length - old}/${hs.length} ${to.name}</span>` : "";
  return `<div class="hulls"><span title="${hs.length} ${haulerName(hs)}, ${home} docked, hold ${holds}">🚚 ${home}/${hs.length} docked</span>${upgrade} ${knowsJump(ui.empire) ? `<button data-jumpfreight class="ib ${ui.empire.jumpFreight ? "on" : ""}" title="${ui.empire.jumpFreight ? "Freighters fly to save jump fuel, but a Clipper jumps with food when troops would starve first. Click: never jump" : "Freighters never burn jump fuel. Click: let a Clipper jump with food when troops would starve first"}">⛽</button> ` : ""}<button data-goyard class="ib" title="Build freighters at the shipyard">＋</button></div>`;
}

function freightPanel(k: number) {
  const routes = ui.empire.routes.filter((r) => r.from === k || r.to === k);
  const others = ui.empire.colonies.filter((c) => landed(c) && sysOf(c.planet) !== sysOf(k));
  let html = `<h3>Freight</h3>${hullLine(k)}${deliveryLines(k)}`;
  html += routes.map((r) => routeRow(r, k)).join("");
  html += tradeForm(k);
  if (!others.length) return html;
  return html + `<div class="row" style="margin-top:4px">Lane route: <select id="rt-res">${resList(...ui.empire.colonies.map((c) => c.state)).filter((r) => r !== "research").map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    to <select id="rt-to">${others.map((c) => `<option value="${c.planet}">${pname(c.planet)} (${routeMonths(ui.empire, { from: k, to: c.planet })} mo)</option>`).join("")}</select></div>
    <div class="row"><select id="rt-rule">${FREIGHT.amounts.map((a) => `<option value="fixed:${a}">carry ${a} a trip</option>`).join("")}${FREIGHT.keepLevels.map((a) => `<option value="keep:${a}">keep ${a} stocked there</option>`).join("")}</select>
    <button data-addroute="${k}">Add route</button></div>`;
}

/** Foreign depots you can trade with: colonies of factions you have a pact with, in systems you know. */
export const tradePartners = () => ui.empire.rivals.filter((r) => r.met && r.pact)
  .flatMap((r) => r.colonies.filter((c) => landed(c) && ui.empire.known.includes(sysOf(c.planet))).map((c) => ({ r, planet: c.planet })));
/** The form to open a trade route from this colony's depot to a foreign one. */
function tradeForm(k: number) {
  const ps = tradePartners();
  if (!ps.length) return "";
  return `<div class="row" style="margin-top:6px">💱 <select id="tr-side"><option value="sell">Sell</option><option value="buy">Buy</option></select>
    <select id="tr-res">${resList(...ui.empire.colonies.map((c) => c.state)).filter((r) => r !== "research").map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    at <select id="tr-to">${ps.map(({ r, planet }) => `<option value="${planet}">${pname(planet)} · ${RIVAL_BY_ID[r.id].name} (${routeMonths(ui.empire, { from: k, to: planet })} mo)</option>`).join("")}</select></div>
    <div class="row"><select id="tr-rule">${FREIGHT.amounts.map((a) => `<option value="fixed:${a}">${a} a trip</option>`).join("")}${FREIGHT.keepLevels.map((a) => `<option value="keep:${a}">buy until ${a} here</option>`).join("")}</select>
    <button data-addtrade="${k}">Add trade route</button></div>`;
}

/** Freight on its way to this colony's depot, with ETAs. */
export function deliveryLines(k: number) {
  const fs = deliveriesTo(ui.empire, k);
  if (!fs.length) return "";
  return `<div class="deliv">${fs.sort((a, b) => a.arrive - b.arrive).map((f) => `📦 ${f.cargo!.amount}${RES_SHORT[f.cargo!.resource]} from ${pname(f.from)} · ${Math.max(0, f.arrive - ui.empire.month)} mo`).join("<br>")}</div>`;
}

/** The system's orbital inventory: the total, then each depot's fill. */
export function systemOrbitLine(s: number) {
  const o = systemOrbit(ui.empire, s);
  if (!o.colonies) return "";
  const res = resList(...ui.empire.colonies.map((c) => c.state)).filter((k) => k !== "research");
  const moving = res.filter((k) => o.moving[k] > 0);
  const depots = o.depots.map((d) => {
    const pct = Math.min(100, Math.round((d.used / d.capacity) * 100));
    const plan = ui.empire.colonies.find((c) => c.planet === d.planet)?.state.plan ?? {};
    const role = (Object.entries(plan) as [Resource, string][]).filter(([, p]) => p === "drain").map(([k]) => `⬇${RES_SHORT[k]}`).join(" ");
    return `<div class="depot"><span>${pname(d.planet)}${role ? `<small class="role" title="⬇ drains: the system fills this depot's share of it">${role}</small>` : ""}</span><span class="dbar"><span style="width:${pct}%" class="${d.used > d.capacity ? "over" : ""}"></span></span><small>${fmt(d.used)}/${d.capacity}</small></div>`;
  }).join("");
  return `<div class="sysorb" title="Orbital goods belong to the whole system: they are stored in depots (every colony's orbit) and freighters bring them where they are used">`
    + `<b>🛰 ${ui.empire.galaxy.systems[s].name} depots</b>: ${res.map((k) => `${RES_SHORT[k]} ${fmt(o.held[k] + o.moving[k])}`).join(" · ")}`
    + `${moving.length ? `<small>in flight between depots: ${moving.map((k) => `${fmt(o.moving[k])}${RES_SHORT[k]}`).join(" ")}</small>` : ""}${depots}</div>`;
}

/** Who is in this system: each side's worlds (click one to pick it) and its warships here. */
function whosHere() {
  const rows = allSides(ui.empire).map((x) => {
    const worlds = x.colonies.filter((c) => sysOf(c.planet) === ui.at).map((c) => idxOf(c.planet));
    const r = ui.empire.rivals.find((y) => y.id === x.id);
    const ships = (x.id === "player" ? ui.empire.warships : r?.warships ?? []).filter((w) => w.to === undefined && w.at === ui.at).length;
    if (!worlds.length && !ships) return "";
    const name = x.id === "player" ? "You" : r?.met ? RIVAL_BY_ID[x.id].name : "Unknown faction";
    const war = r?.war ? ` <small class="neg">at war</small>` : "";
    return `<div class="who"><span class="dot" style="background:${holderColor(x.id)}"></span><b>${name}</b>${war}${ships ? `<small>⚔ ${ships}</small>` : ""}`
      + `<span class="who-worlds">${worlds.map((k) => `<button class="link" data-pick-body="${k}">${ui.sys.planets[k].name}</button>`).join(" ")}</span></div>`;
  }).join("");
  return rows ? `<div class="whos">${rows}</div>` : `<div class="zero" style="font-size:12px">Nobody lives here yet.</div>`;
}

/** The system map's tabs, the planet view's in the same places: the system and the picked world (Q), the yards and your ships (W),
 *  your troops (E), freight (R). */
const SYSTEM_TABS: [SideTab, string, string][] = [["colony", "☀ System", "Q"], ["fleets", "🚀 Fleets", "W"], ["military", "⚔ Forces", "E"], ["logistics", "📦 Freight", "R"]];
const systemTab = (): SideTab => (SYSTEM_TABS.some(([t]) => t === ui.tab) ? ui.tab : "colony");

export function renderSystemSide() {
  const star = STAR_BY_ID[ui.sys.star];
  const spare = spareShips(ui.empire).length, n = ui.empire.colonies.filter(landed).length;
  const tab = systemTab();
  $("side").dataset.tab = tab;
  setHtml("tabs", tabStrip(SYSTEM_TABS, tab, "data-tab", {}));
  // the system as a whole (the planets are listed in the left-hand sidebar and on the map)
  setHtml("tools", `<h3>${ui.sys.name} system · ${star.name}</h3>`
    + `<div class="zero" style="font-size:12px;margin-bottom:6px">${n} ${n === 1 ? "colony" : "colonies"} · ${spare > 0 ? `<b class="pos">${spare} colony ship${spare > 1 ? "s" : ""} ready</b>` : "no spare colony ship"}</div>`);
  // the picked world, if it is a colony of yours: its yard, orbit and ground, and freight go in those tabs
  const k0 = ui.selected, mine = k0 !== null && ui.sys.planets[k0]?.kind !== "belt" ? colonyOn(ui.empire, pid(ui.at, k0)) : undefined;
  const ours = mine && landed(mine) ? mine.planet : null;
  setHtml("yards", systemYards(ui.at) + (ours !== null ? yardPanel(ours, false) : ""));
  setHtml("fleets", fleetsPanel());
  setHtml("military", forcesPanel());
  setHtml("logistics", systemOrbitLine(ui.at) + (ours !== null ? freightPanel(ours) : ""));
  let html = "";
  const p = ui.selected !== null ? ui.sys.planets[ui.selected] : null;
  const gate = gateOpen();
  if (gate !== null) html = gatePanel(ui.at, gate);
  else if (!p) html = ui.empire.colonies.length ? `<h3>${ui.sys.name}</h3>${whosHere()}`
    : `<h3>Pick a world</h3><div>Your colony ship waits at ${ui.sys.name}. Click a planet to look at it, then send the ship. Temperate worlds (inside the faint green band) are the easiest start; hot and cold ones have harsher terrain and richer ore.</div>`;
  else {
    const k = ui.selected!, id = pid(ui.at, k);
    html = `<h3>${p.name}</h3><div><b>${className(p)}</b> · ${p.parent !== undefined ? `round ${ui.sys.planets[p.parent].name}` : `${ZONE_TEXT[p.zone]} · ${p.orbit} AU`}${sizeText(p, " · ")}</div>`;
    html += debrisPanel(id);
    const moons = ui.sys.planets.filter((q) => q.parent === k);
    if (moons.length) html += `<div class="zero" style="font-size:12px">${moons.map((q) => `${q.kind === "ring" ? "💍" : "☾"} ${q.name}`).join(" · ")}</div>`;
    if (p.kind === "gas") html += `<div class="zero" style="margin-top:4px">No surface to land on.${moons.some((q) => q.kind === "moon") ? " Its moons are." : ""}</div>`;
    else if (p.kind === "belt") {
      html += beltPanel(id);
    }
    else {
      const here = colonyOn(ui.empire, id), theirs = rivalOn(ui.empire, id);
      html += sharedLine(id);
      if (!here && theirs) html += `<button data-goto class="big">Look at this planet${theirs.warships.some((w) => w.to === undefined && w.planet === id) || ui.empire.warships.some((w) => w.to === undefined && w.planet === id) ? " <small>⚔ fleets in orbit</small>" : ""}</button>`;
      if (here && landed(here)) {
        html += `<div style="margin-top:4px">${stockLine(here.state)}</div>`;
        html += `<button data-goto class="big">Go to this colony (month ${here.state.tick})</button>`;
      } else {
        html += terrainBar(p);
        const why = checkSend(ui.empire, id);
        const coming = shipTo(id), left = Math.max(0, (coming?.arrive ?? 0) - ui.empire.month);
        if (here) html += `<button data-goto class="big">Back to the ship in orbit</button>`;
        else if (coming) html += `<div class="pos" style="margin-top:6px">🚀 Your colony ship is there in ${left} month${left === 1 ? "" : "s"}.</div>`;
        else if (why) html += `<div class="zero" style="margin-top:6px">${why}.</div>`;
        else {
          const w = shipFor(ui.empire, id)!, from = overPlanet(w), t = fleetTime(ui.empire.galaxy, w.at, ui.at, [w], from, id);
          html += `<button data-colonize class="big">${spare > 0 ? "Send a colony ship here" : "Redirect the ship here"} <small>${t ? `⏱ ${t} month${t === 1 ? "" : "s"} from ${pname(from)}` : "it waits right above"}</small></button>`;
        }
      }
    }
  }
  setHtml("info", html);
}
