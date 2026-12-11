// Fleet management in the UI: the fleet list (galaxy panel), orders on a picked system, blockades on an enemy
// colony, and layer moves on a colony panel. The rules live in ../rules/navy.ts; buttons are handled in input.ts.
import { FLEET, LAYERS } from "../rules/data.ts";
import { pathBetween, planetOf, sysOf } from "../rules/galaxy.ts";
import { checkMerge, checkOrder, checkSendFleet, checkSplit, etaTo, hullShare, leadOf, members, shipsOf, stanceOf } from "../rules/navy.ts";
import { RIVAL_BY_ID } from "../rules/empire.ts";
import { STANCE_TEXT } from "./command.ts";
import type { Fleet, Order } from "../rules/navy.ts";
import { layerOf, overPlanet } from "../rules/war.ts";
import type { Layer } from "../rules/types.ts";
import { ui } from "./state.ts";
import { esc } from "./esc.ts";

const sname = (s: number) => ui.empire.galaxy.systems[s]?.name ?? "?";
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";
const navy = () => ui.empire.navy.filter((f) => shipsOf(ui.empire.warships, f.id).length);
const ws = () => ui.empire.warships;

/** A blocky hull gauge: ten pixels, lit by the share of hull left. */
export function hullPips(share: number) {
  const lit = Math.round(share * 10), cls = share < FLEET.withdrawHull ? "low" : share < 0.7 ? "mid" : "";
  return `<span class="pips ${cls}" title="Hull ${Math.round(share * 100)}%">${Array.from({ length: 10 }, (_, i) => `<i class="${i < lit ? "on" : ""}"></i>`).join("")}</span>`;
}

/** What a fleet is doing, in a few words. */
export function doing(f: Fleet) {
  const ms = members(ws(), f.id), lead = ms[0] ?? leadOf(ws(), f.id);
  if (!lead) return "";
  const away = lead.to !== undefined ? `→ ${sname(lead.to)}, ${Math.max(0, (lead.arrive ?? 0) - ui.empire.month)} mo` : `${pname(overPlanet(lead))}, ${LAYERS[layerOf(lead)].short.toLowerCase()}`;
  const o = f.order;
  const what = f.repairing ? `<span class="neg">pulling back to repair</span>`
    : o.kind === "patrol" ? `patrol ${o.systems.map(sname).join(" ↔ ")}`
    : o.kind === "guard" ? `guarding ${sname(o.system)}`
    : o.kind === "blockade" ? `blockading ${pname(o.planet)}`
    : o.kind === "attack" ? `hunting a ${RIVAL_BY_ID[o.side]?.name ?? "enemy"} fleet`
    : (f.route ?? []).length || lead.to !== undefined ? `moving${(f.route ?? []).length ? ` (${f.route!.length} more stop${f.route!.length > 1 ? "s" : ""})` : ""}`
    : "holding";
  const joining = shipsOf(ws(), f.id).length - ms.length;
  return `${what} · ${away}${joining ? ` · ${joining} joining` : ""}`;
}

/** The galaxy panel's fleet list: name (edit in place), ships and hull, what it does, and its standing settings. */
export function fleetsPanel() {
  const list = navy();
  let html = `<h3 style="margin-top:10px">Fleets</h3>`;
  if (!list.length) return html + `<div class="zero" style="font-size:12px">No warships yet. Build them at a Space Shipyard; they gather in your first fleet.</div>`;
  for (const f of list) {
    const ships = shipsOf(ws(), f.id), others = list.filter((o) => o.id !== f.id && !checkMerge(ui.empire, o.id, f.id));
    const split = checkSplit(ui.empire, f.id);
    html += `<div class="fleet-row${ui.fleet === f.id ? " sel" : ""}" data-fleetrow="${f.id}">`
      + `<div class="row"><input id="fn-${f.id}" class="fname" data-fleetname="${f.id}" value="${esc(f.name)}" maxlength="${FLEET.nameMax}" title="Rename">`
      + `<span>⚔${ships.length}</span>${hullPips(hullShare(ships))}</div>`
      + `<div class="fdoing">${doing(f)}</div>`
      + `<div class="row fbtns">`
      + `<button data-fleetpick="${f.id}" class="${ui.fleet === f.id ? "on" : ""}" title="Pick this fleet, then a system on the map (or an enemy colony on a system map) to give it orders">◎ Orders</button>`
      + `<button data-fleetstance="${f.id}" title="${STANCE_TEXT[stanceOf(f)].tip}. Click for the next stance">${STANCE_TEXT[stanceOf(f)].icon} ${STANCE_TEXT[stanceOf(f)].name}</button>`
      + `<button data-fleetreinforce="${f.id}" class="${f.reinforce ? "on" : ""}" title="${f.reinforce ? "New warships join this fleet (the nearest such fleet). Click to stop" : "Click to have new warships join this fleet"}">＋ Reinforce</button>`
      + `<button data-fleetsplit="${f.id}" ${split ? `disabled title="${split}"` : `title="Split off the most damaged half as a new fleet"`}>✂ Split</button>`
      + (f.order.kind !== "hold" ? `<button data-fleethold="${f.id}" title="Cancel the standing order: hold where it is">■ Hold</button>` : "")
      + (others.length ? `<select id="fm-${f.id}" data-fleetmerge="${f.id}" title="Merge this fleet into another (ships elsewhere fly over)"><option value="">Merge into…</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select>` : "")
      + `</div></div>`;
  }
  return html;
}

/** Order buttons on a picked system (galaxy map) for the picked fleet, or for every fleet when none is picked. */
export function systemOrders(s: number) {
  const list = navy().filter((f) => ui.fleet === null || f.id === ui.fleet);
  if (!list.length || !ui.empire.known.includes(s)) return "";
  let html = "";
  for (const f of list) {
    const lead = leadOf(ws(), f.id)!, from = lead.to ?? lead.at;
    const send = checkSendFleet(ui.empire, f.id, s);
    const months = etaTo(ui.empire, f.id, s);
    const btn = (attr: string, label: string, why: string | null, tip: string) => `<button ${attr} ${why ? `disabled title="${why}"` : `title="${tip}"`}>${label}</button>`;
    const order = (o: Order) => checkOrder(ui.empire, f.id, o);
    const patrol: Order = { kind: "patrol", systems: [from, s], leg: 1 };
    html += `<div class="fleet-orders"><b>${esc(f.name)}</b> <small class="zero">${doing(f)}</small><div class="row">`
      + (from !== s ? btn(`data-fleetsend="${f.id}" data-fto="${s}"`, `➤ Move <small>${months} mo</small>`, send, `Fly here and hold`) : "")
      + btn(`data-fleetorder="${f.id}" data-kind="guard" data-fsys="${s}"`, "🛡 Guard", order({ kind: "guard", system: s }), `Post it here: it answers any enemy fleet at a colony system of yours within ${FLEET.guardRange} lanes, then comes back`)
      + (from !== s && pathBetween(ui.empire.galaxy, from, s).length ? btn(`data-fleetorder="${f.id}" data-kind="patrol" data-fsys="${s}"`, `⟲ Patrol ${sname(from)} ↔ here`, order(patrol), `Fly back and forth, ${FLEET.patrolStay} months at each end, in high orbit (catching enemy freight)`) : "")
      + `</div></div>`;
  }
  return `<h3 style="margin-top:10px">Fleet orders</h3>${html}`;
}

/** On an enemy colony (system map): blockade it with a fleet. */
export function blockadeOrders(planet: number) {
  const list = navy().filter((f) => ui.fleet === null || f.id === ui.fleet);
  if (!list.length) return "";
  return `<div class="row" style="margin-top:6px">${list.map((f) => {
    const why = checkOrder(ui.empire, f.id, { kind: "blockade", planet }), on = f.order.kind === "blockade" && f.order.planet === planet;
    return `<button data-fleetorder="${f.id}" data-kind="blockade" data-fplanet="${planet}" class="${on ? "on" : ""}" ${why ? `disabled title="${why}"` : `title="Fly here and sit in low orbit over it: the deepest blockade, and troops can land"`}>⛔ Blockade with ${esc(f.name)}</button>`;
  }).join("")}</div>`;
}

/** On a colony panel: your fleets in this system, with buttons to put each in a layer over this planet (instant). */
export function layerOrders(k: number) {
  const s = sysOf(k);
  const here = navy().filter((f) => { const ms = members(ws(), f.id); return ms.length && ms.every((w) => w.to === undefined && w.at === s); });
  if (!here.length) return "";
  return here.map((f) => {
    const ms = members(ws(), f.id), p = overPlanet(ms[0]), l = layerOf(ms[0]);
    const btns = ([1, 0] as Layer[]).map((x) => `<button data-fleetsend="${f.id}" data-fto="${s}" data-fplanet="${k}" data-flayer="${x}" class="${p === k && l === x ? "on" : ""}" title="${LAYERS[x].desc}">${LAYERS[x].short}</button>`).join("");
    return `<div class="orbit-row"><b>${esc(f.name)}</b> ⚔${ms.length} ${btns}${p !== k ? ` <small class="zero">over ${pname(p)}</small>` : ""}</div>`;
  }).join("");
}

/** On a blockaded colony of yours: send each fleet that isn't here to break it (high orbit over the planet). */
export function rallyOrders(planet: number) {
  const s = sysOf(planet);
  const away = navy().filter((f) => !members(ws(), f.id).every((w) => w.to === undefined && w.at === s && w.planet === planet));
  return away.map((f) => {
    const why = checkSendFleet(ui.empire, f.id, s);
    return `<button data-fleetsend="${f.id}" data-fto="${s}" data-fplanet="${planet}" data-flayer="1" ${why ? `disabled title="${why}"` : `title="Fly here and fight the blockade (${etaTo(ui.empire, f.id, s)} months)"`}>⚔ Send ${esc(f.name)}</button>`;
  }).join("");
}
