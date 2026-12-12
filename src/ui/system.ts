// The system map: the star, orbits and planets, and the side panel for picking a world.
import { checkBuildFreighter, warshipMonths, checkBuildShip, HULL_BY_ID, shipMonths, checkSend, colonyOn, eta, landed, systemOrbit, launchSite, RIVAL_BY_ID, rivalOn, routeThroughput, shipInOrbit, shipsLeft, travelTime } from "../rules/empire.ts";
import { deliveriesTo, docked, hullsAt, routeStatus } from "../rules/logistics.ts";
import type { Route } from "../rules/logistics.ts";
import { hostOf, quote } from "../rules/trade.ts";
import { fleetList, flights } from "./fleet.ts";
import { systemPlan } from "./command.ts";
import { jumpPoints, renderMovers } from "./movers.ts";
import { COLONY_SHIP, FREIGHT, FREIGHTER, INTERSTELLAR_FREIGHT_MULT, STARS, SYSTEM, GROUND } from "../rules/data.ts";
import { blockadeLine, invadePanel, sharedLine, systemFleets, warLine } from "./war.ts";
import { laneNeighbours, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import { orbitSpan } from "../rules/nav.ts";
import { CLASS_BY_ID, TERRAIN_BY_ID } from "../rules/engine.ts";
import type { GameState, Resource, SystemPlanet } from "../rules/types.ts";
import { ui } from "./state.ts";
import { cams, moving } from "./camera.ts";
import { beltPanel, beltShips, minerButton, ringButton } from "./bodies.ts";
import { renderTechs } from "./research.ts";
import { $, CX, CY, fmt, RES_SHORT, setHtml, sysSvg, xy } from "./util.ts";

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
/** Where planet k is drawn right now (matches the CSS spin). */
export function planetPos(k: number): [number, number] {
  const p = ui.sys.planets[k];
  const a = ((startAngle(p) + (360 * ((performance.now() / 1000) % period(k))) / period(k)) * Math.PI) / 180;
  if (p.parent === undefined) return xy(orbitR(k), a);
  const [d, t] = satOffset(k), x = orbitR(p.parent) + d * Math.cos(t), y = d * Math.sin(t);
  return [CX + x * Math.cos(a) - y * Math.sin(a), CY + x * Math.sin(a) + y * Math.cos(a)];
}

export function renderSystem() {
  const star = STAR_BY_ID[ui.sys.star];
  const t = performance.now() / 1000;
  const lum = Math.sqrt(star.luminosity);
  const [z0, z1] = [auR(SYSTEM.temperate[0] * lum), auR(SYSTEM.temperate[1] * lum)];
  let out = `<defs><radialGradient id="sun"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="${star.color}"/><stop offset="1" stop-color="${star.color}" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="gas" x1="0" y1="0" x2="0" y2="1">${[0, 0.2, 0.35, 0.55, 0.7, 0.85, 1].map((o, k) => `<stop offset="${o}" stop-color="${k % 2 ? "#b77a45" : "#e8c08a"}"/>`).join("")}</linearGradient>`
    + `<radialGradient id="shade" cx=".2" cy=".5" r=".95"><stop offset=".35" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".8"/></radialGradient></defs>`;
  out += neighbourhood();
  // the temperate band, where a colony does best
  const zr = Math.max(0, (z0 + z1) / 2), zw = Math.max(2, z1 - z0);
  out += `<circle class="zone" cx="${CX}" cy="${CY}" r="${zr.toFixed(1)}" stroke-width="${zw.toFixed(1)}"><title>Temperate zone</title></circle>`;
  ui.sys.planets.forEach((p, k) => {
    if (p.parent !== undefined) return; // moons and rings go round with their planet
    if (p.kind === "belt") { // a band of loose rock all the way round; clicking anywhere on it picks it
      const r = orbitR(k).toFixed(1);
      out += `<g class="belt ${k === ui.selected ? "sel" : ""}" data-planet="${k}"><circle class="belt-hit" cx="${CX}" cy="${CY}" r="${r}"/>`
        + `<circle class="belt-rocks" cx="${CX}" cy="${CY}" r="${r}"/><circle class="belt-rocks b2" cx="${CX}" cy="${CY}" r="${(orbitR(k) + 5).toFixed(1)}"/><title>${p.name}: asteroid belt, ${p.size} berths for mining ships</title></g>` + beltShips(pid(ui.at, k), CX, CY, orbitR(k) + 2.5);
      return;
    }
    out += `<circle class="orbit-line ${k === ui.selected ? "sel" : ""}" cx="${CX}" cy="${CY}" r="${orbitR(k).toFixed(1)}"/>`;
  });
  const sr = 26 + Math.min(40, star.luminosity * 6);
  out += `<circle class="sun-glow" cx="${CX}" cy="${CY}" r="${sr * 3}" fill="url(#sun)"/><circle cx="${CX}" cy="${CY}" r="${(sr * 0.55 * Math.max(0.5, bodyK())).toFixed(1)}" fill="${star.color}"/>`;
  ui.sys.planets.forEach((p, k) => {
    if (p.kind === "belt") return;
    const r = drawnR(p);
    let x = CX + orbitR(p.parent ?? k), y = CY, extra = "";
    if (p.parent !== undefined) { // beside its planet, with a faint path round it
      const [d, t] = satOffset(k);
      extra = `<circle class="moon-path" cx="${x}" cy="${CY}" r="${d.toFixed(1)}"/>`;
      x += d * Math.cos(t); y += d * Math.sin(t);
    }
    const cls = ["sys-planet", k === ui.selected ? "sel" : "", colonyOn(ui.empire, pid(ui.at, k)) ? "home" : "", p.kind].join(" ");
    const owner = rivalOn(ui.empire, pid(ui.at, k));
    out += `<g class="spin" style="animation-duration:${period(k)}s;animation-delay:-${(t % period(k)).toFixed(2)}s"><g transform="rotate(${startAngle(p)} ${CX} ${CY})">`
      + extra + `<g class="${cls}" data-planet="${k}"><circle class="halo" cx="${x}" cy="${y}" r="${(r + (p.parent !== undefined ? 5 : 9) * bodyK()).toFixed(1)}"/>`
      + (owner ? `<circle class="claim" cx="${x}" cy="${y}" r="${(r + 3 * bodyK()).toFixed(1)}" stroke="${RIVAL_BY_ID[owner.id].color}"/>` : "")
      + (p.kind === "ring" ? `<circle class="ring-body" cx="${x}" cy="${y}" r="${r}" stroke="${planetColor(p)}"/>`
        : `<circle cx="${x}" cy="${y}" r="${r}" fill="${p.kind === "gas" ? "url(#gas)" : planetColor(p)}"/><circle class="shade" cx="${x}" cy="${y}" r="${r}"/>`)
      + `<title>${p.name}: ${className(p)}${sizeText(p)}</title></g></g></g>`;
  });
  out += `<text class="core-text" x="${CX}" y="${CY + sr + 26}" font-size="20" font-weight="700">${ui.sys.name}</text>`;
  out += `<text class="core-text" x="${CX}" y="${CY + sr + 46}" font-size="13" fill-opacity=".7">${star.name}</text>`;
  out += jumpPoints(ui.at) + systemFleets(ui.at) + `<g id="smovers"></g><g id="splan" class="plan">${systemPlan(ui.at)}</g>`;
  sysSvg.innerHTML = out;
  renderMovers();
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
export function terrainMix(p: SystemPlanet) {
  const w = CLASS_BY_ID[p.planetClass].weights, total = Object.values(w).reduce((a, b) => a + b, 0);
  return Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([t, v]) => `<span class="sw" style="background:${TERRAIN_BY_ID[t].color}"></span>${TERRAIN_BY_ID[t].name} ${Math.round((v / total) * 100)}%`).join(" · ");
}
const RES_LIST = ["minerals", "food", "alloys", "research"] as const;
function stockLine(st: GameState) {
  return `<div title="On the surface">🏔 ${RES_LIST.map((k) => `${RES_SHORT[k]} ${fmt(st.stock[k])}`).join(" · ")}</div>`
    + `<div title="In orbit: ships, freight and orbitals use this">🛰 ${RES_LIST.filter((k) => k !== "research").map((k) => `${RES_SHORT[k]} ${fmt(st.orbitStock[k])}`).join(" · ")}</div>`;
}

const pname = (id: number) => planetOf(ui.empire.galaxy, id)!.name;
/** One route as a row: direction, rule, timing, status, priority and cancel. */
export function routeRow(r: Route, k: number | null) {
  const t = travelTime(ui.empire.galaxy, r.from, r.to), st = routeStatus(ui.empire, r);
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

/** Freighters at a colony: how many, docked or away, and a button to build another. */
export function hullLine(k: number) {
  const hs = hullsAt(ui.empire, k), home = hs.filter((h) => docked(ui.empire, h)).length;
  const yard = ui.empire.yards.find((y) => y.planet === k && y.kind === "freighter");
  const holds = [...new Set(hs.map((h) => h.hold))].sort((a, b) => a - b).join("/") || FREIGHTER.hold;
  // the plain freighter, plus every researched hull type (a locked type shows once its tech is known)
  const types = Object.values(HULL_BY_ID).filter((h) => !h.tech || ui.state.techs.includes(h.tech) || colonyOn(ui.empire, k)?.state.techs.includes(h.tech));
  const button = (h: (typeof types)[number]) => {
    const why = checkBuildFreighter(ui.empire, k, h.id), cost = Object.entries(h.cost).map(([r, v]) => `${v}${RES_SHORT[r as Resource]}`).join(" ");
    return ` <button data-buildfreighter="${k}" data-hull="${h.id}" ${why ? "disabled" : ""} title="${why ?? `Build a ${h.name.toLowerCase()} (hold ${h.hold}): ${cost} from orbit, ${h.buildMonths} months`}">+ ${h.name} <small>${cost}🛰</small></button>`;
  };
  return `<div class="hulls">🚚 ${hs.length} freighter${hs.length === 1 ? "" : "s"} (${home} docked, hold ${holds})`
    + (yard ? ` · ${HULL_BY_ID[yard.hull ?? "freighter"].name.toLowerCase()} in ${yard.left} mo` : types.map(button).join("")) + `</div>`;
}

function freightPanel(k: number) {
  const routes = ui.empire.routes.filter((r) => r.from === k || r.to === k);
  const others = ui.empire.colonies.filter((c) => landed(c) && sysOf(c.planet) !== sysOf(k));
  let html = `<h3 style="margin-top:10px">Freight</h3>${hullLine(k)}${deliveryLines(k)}`
    ;
  html += routes.map((r) => routeRow(r, k)).join("");
  html += tradeForm(k);
  if (!others.length) return html + `<div class="zero" style="font-size:12px" title="Fees ${FREIGHT.creditsPerUnit * INTERSTELLAR_FREIGHT_MULT} credits a unit">Lane routes open once you settle another system.</div>`;
  return html + `<div class="row" style="margin-top:4px">Lane route: <select id="rt-res">${RES_LIST.filter((r) => r !== "research").map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    to <select id="rt-to">${others.map((c) => `<option value="${c.planet}">${pname(c.planet)} (${travelTime(ui.empire.galaxy, k, c.planet)} mo)</option>`).join("")}</select></div>
    <div class="row"><select id="rt-rule">${FREIGHT.amounts.map((a) => `<option value="fixed:${a}">carry ${a} a trip</option>`).join("")}${FREIGHT.keepLevels.map((a) => `<option value="keep:${a}">keep ${a} stocked there</option>`).join("")}</select>
    <button data-addroute="${k}">Add route</button></div>`;
}

/** Foreign depots you can trade with: colonies of factions you have a pact with, in systems you know. */
export const tradePartners = () => ui.empire.rivals.filter((r) => r.met && r.pact)
  .flatMap((r) => r.colonies.filter((c) => landed(c) && ui.empire.known.includes(sysOf(c.planet))).map((c) => ({ r, planet: c.planet })));
/** The form to open a trade route from this colony's depot to a foreign one. */
function tradeForm(k: number) {
  const ps = tradePartners();
  if (!ps.length) return `<div class="zero" style="font-size:12px;margin-top:4px">💱 Trade needs a pact (galaxy map).</div>`;
  return `<div class="row" style="margin-top:6px">💱 <select id="tr-side"><option value="sell">Sell</option><option value="buy">Buy</option></select>
    <select id="tr-res">${RES_LIST.filter((r) => r !== "research").map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    at <select id="tr-to">${ps.map(({ r, planet }) => `<option value="${planet}">${pname(planet)} · ${RIVAL_BY_ID[r.id].name} (${travelTime(ui.empire.galaxy, k, planet)} mo)</option>`).join("")}</select></div>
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
  const res = RES_LIST.filter((k) => k !== "research");
  const moving = res.filter((k) => o.moving[k] > 0);
  const depots = o.depots.map((d) => {
    const pct = Math.min(100, Math.round((d.used / d.capacity) * 100));
    const plan = ui.empire.colonies.find((c) => c.planet === d.planet)?.state.plan ?? {};
    const role = (Object.entries(plan) as [Resource, string][]).map(([k, p]) => `${p === "export" ? "⬆" : "⬇"}${RES_SHORT[k]}`).join(" ");
    return `<div class="depot"><span>${pname(d.planet)}${role ? `<small class="role" title="⬆ exports, ⬇ imports">${role}</small>` : ""}</span><span class="dbar"><span style="width:${pct}%" class="${d.used > d.capacity ? "over" : ""}"></span></span><small>${fmt(d.used)}/${d.capacity}</small></div>`;
  }).join("");
  return `<div class="sysorb" title="Orbital goods belong to the whole system: they are stored in depots (every colony's orbit) and freighters bring them where they are used">`
    + `<b>🛰 ${ui.empire.galaxy.systems[s].name} depots</b>: ${res.map((k) => `${RES_SHORT[k]} ${fmt(o.held[k] + o.moving[k])}`).join(" · ")}`
    + `${moving.length ? `<small>in flight between depots: ${moving.map((k) => `${fmt(o.moving[k])}${RES_SHORT[k]}`).join(" ")}</small>` : ""}${depots}</div>`;
}

export function shipButton(k: number) {
  const yard = ui.empire.yards.find((y) => y.planet === k);
  if (yard && yard.waiting && Object.values(yard.waiting).some((v) => (v ?? 0) > 0)) return `<div class="qrow active"><span>⏳ Shipyard (${yard.kind ?? "colony"} ${yard.kind === "freighter" ? "" : "ship"}) waiting for ${Object.entries(yard.waiting).filter(([, v]) => (v ?? 0) > 0).map(([r, v]) => `${fmt(v!)}${RES_SHORT[r as Resource]}`).join(" ")}</span></div>${deliveryLines(k)}`;
  if (yard && yard.kind === "troops") return `<div class="qrow active"><span class="qfill" style="width:${Math.round(((GROUND.troopShip.buildMonths - yard.left) / GROUND.troopShip.buildMonths) * 100)}%"></span><span>🪖 Troop ship on the slipway</span><span class="eta">${yard.left} mo</span></div>`;
  if (yard && yard.kind === "warship") { const m = warshipMonths(ui.empire, yard.cls); return `<div class="qrow active"><span class="qfill" style="width:${Math.round(((m - Math.min(yard.left, m)) / m) * 100)}%"></span><span>⚔ ${yard.cls === "cruiser" ? "Cruiser" : "Frigate"} on the slipway</span><span class="eta">${yard.left} mo</span></div>`; }
  if (yard && yard.kind !== "freighter") return `<div class="qrow active"><span class="qfill" style="width:${Math.round(((shipMonths(ui.empire) - Math.min(yard.left, shipMonths(ui.empire))) / shipMonths(ui.empire)) * 100)}%"></span><span>🚀 Colony ship on the slipway</span><span class="eta">${yard.left} mo</span></div>`;
  const why = checkBuildShip(ui.empire, k);
  const cost = Object.entries(COLONY_SHIP.cost).map(([r, v]) => `${v} ${RES_SHORT[r as Resource]}`).join(" ");
  return `<button data-buildship="${k}" class="big" ${why ? "disabled" : ""} title="${why ?? ""}">🚀 Build a colony ship <small>${cost} in orbit · ⏱ ${shipMonths(ui.empire)} mo${why ? ` · ${why}` : ""}</small></button>`;
}

function fleetBlock() {
  const here = flights().filter(({ f }) => sysOf(f.from) === ui.at || sysOf(f.to) === ui.at);
  return here.length ? `<h3 style="margin-top:10px">In flight</h3>${fleetList(here)}` : "";
}

export function renderSystemSide() {
  const star = STAR_BY_ID[ui.sys.star];
  const spare = shipsLeft(ui.empire);
  const badge = (k: number) => {
    const o = rivalOn(ui.empire, pid(ui.at, k));
    if (o) return ` <span style="color:${RIVAL_BY_ID[o.id].color}">⚑</span>`;
    const c = colonyOn(ui.empire, pid(ui.at, k)); return c ? (landed(c) ? " 🏠" : " 🚀") : ""; };
  const sub = (p: SystemPlanet, k: number) => {
    const c = colonyOn(ui.empire, pid(ui.at, k));
    if (c && landed(c)) return `month ${c.state.tick} · ${c.state.blocks.filter((b) => b.owned).length}/${c.state.blocks.length} blocks held`;
    return `${className(p)}${sizeText(p, " · ")}${p.parent !== undefined ? ` · round ${ui.sys.planets[p.parent].name}` : ` · ${p.orbit} AU`}`;
  };
  setHtml("tools", `<h3>${ui.sys.name} system · ${star.name}</h3>${systemOrbitLine(ui.at)}`
    + `<div class="zero" style="font-size:12px;margin-bottom:6px">${ui.empire.colonies.filter(landed).length} ${ui.empire.colonies.filter(landed).length === 1 ? "colony" : "colonies"} · ${spare > 0 ? `<b class="pos">${spare} colony ship${spare > 1 ? "s" : ""} ready</b>` : "no spare colony ship"}</div>`
    + `<div class="plist">${ui.sys.planets.map((p, k) =>
    `<button data-planet="${k}" class="${k === ui.selected ? "on" : ""}"><span class="dot" style="background:${planetColor(p)}"></span><b>${p.name}</b>${badge(k)}<small>${sub(p, k)}</small></button>`).join("")}</div>`
    + fleetBlock());
  let html = "";
  const p = ui.selected !== null ? ui.sys.planets[ui.selected] : null;
  if (!p) html = ui.empire.colonies.length ? `<h3>${ui.sys.name}</h3><div>Click a planet to see it. Tab cycles through your colonies, then the system and galaxy maps.</div>`
    : `<h3>Pick a world</h3><div>Your colony ship has arrived at ${ui.sys.name}. Click a planet to look at it, then send the ship. Temperate worlds (inside the faint green band) are the easiest start; hot and cold ones have harsher terrain and richer ore.</div>`;
  else {
    const k = ui.selected!, id = pid(ui.at, k);
    html = `<h3>${p.name}</h3><div><b>${className(p)}</b> · ${p.parent !== undefined ? `round ${ui.sys.planets[p.parent].name}` : `${ZONE_TEXT[p.zone]} · ${p.orbit} AU`}${sizeText(p, " · ")}</div>`;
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
        html += blockadeLine(id) + shipButton(id) + minerButton(id) + ringButton(id) + warLine(id) + freightPanel(id);
      } else {
        html += `<div style="margin-top:4px">${CLASS_BY_ID[p.planetClass].desc}</div><div class="zero" style="font-size:12px;margin-top:4px">Expected terrain: ${terrainMix(p)}</div>`;
        const why = checkSend(ui.empire, id);
        const coming = ui.empire.fleet.find((f) => f.kind === "colony" && f.to === id);
        if (here) html += `<button data-goto class="big">Back to the ship in orbit</button>`;
        else if (coming) html += `<div class="pos" style="margin-top:6px">🚀 Your colony ship arrives in ${eta(ui.empire, coming)} month${eta(ui.empire, coming) === 1 ? "" : "s"}.</div>`;
        else if (why) html += `<div class="zero" style="margin-top:6px">${why}.</div>` + invadePanel(id);
        else {
          const from = spare > 0 ? launchSite(ui.empire, id) : shipInOrbit(ui.empire)!.planet, t = travelTime(ui.empire.galaxy, from, id);
          html += `<button data-colonize class="big">${spare > 0 ? "Send a colony ship here" : "Redirect the ship here"} <small>⏱ ${t} month${t === 1 ? "" : "s"} from ${pname(from)}</small></button>`;
        }
      }
    }
  }
  setHtml("info", html);
  renderTechs();
  setHtml("synergies", "");
}
