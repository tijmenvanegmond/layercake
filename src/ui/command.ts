// Commanding fleets and armies, the way a grand-strategy player expects: pick one in the Forces tab (every fleet and
// army, with what it is doing), then right-click on the maps. Right-click a system, a planet or an orbit layer to move
// there (Shift adds a waypoint after the others), right-click an enemy fleet to hunt it down. The picked fleet's path
// is drawn with an ETA at each stop, and the mouse shows where a move would go and how long it takes.
// The rules live in ../rules/navy.ts (fleets) and ../rules/empire.ts (armies); buttons are handled in input.ts.
import { DRONE, GROUND } from "../rules/data.ts";
import { checkDisband, checkMoveArmy, progress, checkRaiseArmy, colonyOn, exposedAt, landed, landersOf, moveArmy, othersOn, over, RIVAL_BY_ID, rivalOn, stationed, travelTime } from "../rules/empire.ts";
import type { Flight, Lander, Probe } from "../rules/empire.ts";
import { idxOf, pathBetween, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import { strength } from "../rules/ground.ts";
import { BOMBARDS, bombardOf } from "../rules/berths.ts";
import type { Bombard } from "../rules/berths.ts";
import { aimFleet, checkDetach, checkMerge, checkOrder, checkScrap, fleetsForShip, shipName, checkReturn, checkSendFleet, checkSplit, endOf, etaTo, fleetMix, fleetPower, fleetsBeside, fleetStatus, fleetUpkeep, hullShare, leadOf, members, orderFleet, plannedLegs, queueFleet, sendFleet, shipsOf, STANCES, stanceOf } from "../rules/navy.ts";
import type { Fleet, FleetStatus, Stance } from "../rules/navy.ts";
import { FLEET, LAYERS, SHIP_CLASSES } from "../rules/data.ts";
import type { ShipClass } from "../rules/data.ts";
import type { Layer, Resource, Troops } from "../rules/types.ts";
import { classOf, overPlanet, layerOf, flying, maxHp } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { systemXY } from "./galaxy.ts";
import { planetPos } from "./system.ts";
import { hullPips, layerButtons } from "./navy.ts";
import { civKey, flightText } from "./fleet.ts";
import { jumpXY, spots } from "./movers.ts";
import { save, ui } from "./state.ts";
import { sfx, toast } from "./fx.ts";
import { CX, CY, RES_SHORT } from "./util.ts";
import { esc } from "./esc.ts";
import { minerCount, minerRow } from "./mining.ts";
import { blockadeLine, garrisonBody } from "./war.ts";
import { stackBody, stackDoing } from "./ground.ts";
import { garrisonCap } from "../rules/ground.ts";
import { underWay } from "../rules/bodies.ts";
import type { Miner } from "../rules/bodies.ts";

const sname = (s: number) => ui.empire.galaxy.systems[s]?.name ?? "?";
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";
const ws = () => ui.empire.warships;
/** Your fleets that still have ships. */
export const navy = () => ui.empire.navy.filter((f) => shipsOf(ws(), f.id).length);
const fleetById = (id: number | null) => (id === null ? undefined : navy().find((f) => f.id === id));
const months = (m: number) => `${Math.max(0, m)} mo`;

export const STANCE_TEXT: Record<Stance, { icon: string; name: string; tip: string }> = {
  aggressive: { icon: "⚔", name: "Aggressive", tip: "Fights to the last ship, and goes for enemy fleets anywhere in its system" },
  evasive: { icon: "↩", name: "Evasive", tip: `Pulls back to repair when outgunned or below ${Math.round(FLEET.withdrawHull * 100)}% hull, then goes back to its orders` },
  passive: { icon: "☮", name: "Passive", tip: "Avoids battle: pulls back from any armed enemy over its planet" },
  blockade: { icon: "◎", name: "Blockade", tip: "Spreads its ships evenly round high orbit and holds there, covering as many blocks as it can (a blockade holds only where ships cover). Pulls back like Evasive" },
};

// ------------------------------------------------------------------ armies
/** Every army of yours: waiting in high orbit over a planet, flying alone, or aboard a fleet. */
export interface ArmyRow { kind: "waiting" | "flying" | "aboard"; planet: number; units: number; troops: Troops; fleet?: Fleet; arrive?: number; lander?: Lander }
export function armies(): ArmyRow[] {
  const out: ArmyRow[] = landersOf(ui.empire).map((l) => ({ kind: "waiting", planet: l.planet, units: l.units, troops: l.troops, lander: l }));
  for (const f of ui.empire.fleet) if (f.kind === "troops") out.push({ kind: "flying", planet: f.to, units: f.units ?? 0, troops: f.troops ?? {}, arrive: f.arrive });
  for (const f of navy()) if (f.army) out.push({ kind: "aboard", planet: f.army.to, units: f.army.units, troops: f.army.troops, fleet: f });
  return out;
}
const pods = (a: { units: number; troops: Troops }) => Math.round(a.units + Object.values(a.troops).reduce((t, v) => t + (v ?? 0), 0));
const troopMix = (t: Troops) => Object.entries(t).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => ` · ${v} ${k}`).join("");
/** Is this planet an enemy colony you are at war with? */
const enemyColony = (p: number) => { const r = rivalOn(ui.empire, p); return !!r?.war && r.colonies.some((c) => c.planet === p && c.state.phase === "colony"); };
const ownColony = (p: number) => { const c = colonyOn(ui.empire, p); return !!c && landed(c); };
/** Where an army sent to a system goes: an enemy colony there, else your colony, else the first planet. */
function armyTarget(s: number): number {
  const ps = ui.empire.galaxy.systems[s].planets.map((_, k) => pid(s, k));
  return ps.find(enemyColony) ?? ps.find(ownColony) ?? ps.find((p) => rivalOn(ui.empire, p)) ?? ps[0];
}
/** The fleet that would carry the picked army: the one you chose, else the strongest one parked beside it (none if
 *  you said so, or there is none). */
export function escortFor(planet: number): Fleet | null {
  if (ui.escort === -1) return null;
  const here = navy().filter((f) => !f.army && (() => { const ms = members(ws(), f.id); return ms.length && ms.every((w) => !flying(w) && w.at === sysOf(planet)); })());
  return here.find((f) => f.id === ui.escort) ?? here.sort((a, b) => fleetPower(members(ws(), b.id)) - fleetPower(members(ws(), a.id)))[0] ?? null;
}
const escortsAt = (planet: number) => navy().filter((f) => !f.army && (() => { const ms = members(ws(), f.id); return ms.length && ms.every((w) => !flying(w) && w.at === sysOf(planet)); })());

// ------------------------------------------------------------------ orders from the maps
/** Picking something shows it in the Forces tab, its section unfolded (the row opens in place). Picking never moves
 *  the camera (Tijmen 2026-12-16): the Zoom to button (or Z) goes there. */
export function showForces(section: string) {
  ui.tab = "military"; ui.gtab = "military"; ui.folded.delete(section);
}
/** Pick a fleet (or nothing). */
export function pickFleet(id: number | null) {
  ui.fleet = id; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null;
  if (id === null) return;
  showForces("fleets");
  const lead = leadOf(ws(), id);
  if (lead && ui.view === "galaxy") ui.gsel = lead.to ?? lead.at;
}
export function pickArmy(planet: number | null) {
  ui.army = planet; ui.fleet = null; ui.escort = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null;
  if (planet === null) return;
  showForces("armies");
  if (ui.view === "galaxy") ui.gsel = sysOf(planet);
}

/** Pick one warship (its fleet stays picked for orders on the maps), or one of your civilian ships by its key. */
export function pickShip(id: number) {
  const w = ws().find((x) => x.id === id);
  ui.ship = id; ui.civ = null; ui.army = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null;
  ui.fleet = w?.fleet ?? null;
  showForces("fleets");
}
export function pickCiv(key: string) { ui.civ = key; ui.ship = null; ui.fleet = null; ui.army = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null; showForces("ships"); }
/** Open a colony's garrison row (or close it). */
export function pickGarrison(planet: number | null) {
  ui.garrison = planet; ui.fleet = null; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null;
  if (planet !== null) showForces("armies");
}

/** A right-click on a map: send the picked fleet or army to a system (to a planet and layer in it, if given).
 *  Returns false when nothing is picked. */
export function commandTo(s: number, planet: number | undefined, layer: Layer | undefined, queue: boolean, tile?: number): boolean {
  if (ui.army !== null) {
    const from = ui.army, to = planet ?? armyTarget(s), esc = escortFor(from);
    const why = checkMoveArmy(ui.empire, from, to, esc?.id);
    if (why) { sfx.error(); toast(why, "bad"); return true; }
    ui.empire = moveArmy(ui.empire, from, to, esc?.id);
    save(); sfx.click();
    const left = landersOf(ui.empire).some((l) => l.planet === to);
    toast(esc ? `🪖 Army aboard ${esc.name} → ${pname(to)}${left ? " (unloaded)" : `, ${months(etaTo(ui.empire, esc.id, sysOf(to)) || 0)}`}` : `🪖 Army flying alone to ${pname(to)}: enemy fleets holding a system on the way destroy it`, esc ? "good" : "info");
    // keep following it: aboard, pick the fleet; landed over the target at once, pick it there
    if (esc && !left) pickFleet(esc.id); else ui.army = left ? to : null;
    return true;
  }
  const f = fleetById(ui.fleet);
  if (!f) return false;
  const why = checkSendFleet(ui.empire, f.id, s, queue);
  if (why) { sfx.error(); toast(why, "bad"); return true; }
  const eta = etaTo(ui.empire, f.id, s, queue);
  const aimed = !queue && planet !== undefined && layer !== undefined && tile !== undefined;
  ui.empire = aimed ? aimFleet(ui.empire, f.id, planet, tile, layer) : queue ? queueFleet(ui.empire, f.id, s, planet, layer ?? 1) : sendFleet(ui.empire, f.id, s, planet, layer ?? 1);
  save(); planet !== undefined && sysOf(planet) === s && eta === 0 ? sfx.orbit() : sfx.click();
  const where = planet !== undefined ? `${pname(planet)}${layer !== undefined ? `, ${LAYERS[layer].short.toLowerCase()} orbit${aimed ? ` over block ${tile + 1}` : ""}` : ""}` : sname(s);
  if (eta > 0 || queue) toast(`${queue ? "Waypoint" : "➤"} ${f.name} → ${where}${eta ? ` · ${months(eta)}` : ""}`, "info");
  return true;
}
/** Right-click on an enemy fleet with a fleet picked: hunt it. */
/** Pick a mining ship (or nothing). */
export function pickMiner(id: number | null) {
  ui.miner = id; ui.fleet = null; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.garrison = null;
  if (id !== null) showForces("mining");
}
export function attackFleet(side: string, fleet: number): boolean {
  const f = fleetById(ui.fleet);
  if (!f) return false;
  const o = { kind: "attack" as const, side, fleet };
  const why = checkOrder(ui.empire, f.id, o);
  if (why) { sfx.error(); toast(why, "bad"); return true; }
  ui.empire = orderFleet(ui.empire, f.id, o);
  save(); sfx.click();
  toast(`⚔ ${f.name} hunts the ${RIVAL_BY_ID[side]?.name ?? "enemy"} fleet`, "info");
  return true;
}

// ------------------------------------------------------------------ the outliner
const STATUS: Record<FleetStatus, [string, string]> = {
  combat: ["⚔ In combat", "bad"], moving: ["➤ Moving", ""], repairing: ["✚ Repairing", "warn"], merging: ["⇢ Merging", ""],
  idle: ["Idle", "dim"], patrol: ["⟲ Patrol", ""], guard: ["🛡 Guard", ""], blockade: ["⛔ Blockade", "good"], attack: ["⚔ Hunting", "bad"],
};
/** What a fleet is doing, short: status, and where. */
export function statusLine(f: Fleet) {
  const st = fleetStatus(ui.empire, f.id), lead = leadOf(ws(), f.id), legs = plannedLegs(ui.empire, f.id);
  if (!lead) return "";
  const where = legs.length ? `${sname(legs[legs.length - 1].to)} · ${months(legs[legs.length - 1].arrive - ui.empire.month)}` : `${sname(lead.at)}`;
  const o = f.order;
  const more = st === "guard" && o.kind === "guard" ? sname(o.system) : st === "blockade" && o.kind === "blockade" ? pname(o.planet)
    : st === "attack" && o.kind === "attack" ? (RIVAL_BY_ID[o.side]?.name.split(" ")[0] ?? "enemy") : st === "patrol" && o.kind === "patrol" ? o.systems.map(sname).join("↔") : where;
  const [label, cls] = STATUS[st];
  return `<span class="st ${cls}">${label}</span> <span class="where">${esc(more)}</span>`;
}

/** An outliner section's header: a click folds it shut or opens it. `n`: what it holds, shown either way. */
export const osec = (key: string, label: string, n: string, shut = ui.folded.has(key)) => {
  return `<button class="osec" data-ofold="${key}" title="${shut ? "Show" : "Fold"} ${label.toLowerCase()}">${shut ? "▸" : "▾"} ${label}<span class="n">${n}</span></button>`;
};
/** A row that opens in place when picked (Tijmen 2026-12-16: no separate fleet menu, the picked row expands). */
export const openRow = (row: string, body: string) => (body ? `<div class="oitem">${row}<div class="obody">${body}</div></div>` : row);

/** What the view is about: a planet (the planet view), a system (the system map), or everything (the galaxy). */
type Ctx = { planet?: number; sys: number } | null;
const viewCtx = (): Ctx => (ui.view === "planet" && ui.colony !== null ? { planet: ui.colony, sys: sysOf(ui.colony) } : ui.view === "system" ? { sys: ui.at } : null);
/** Is something at these planets (or, on a system map, flying through these systems) part of what the view shows? */
const near = (c: Ctx, planets: number[], systems: number[] = []) =>
  !c || planets.some((p) => (c.planet !== undefined ? p === c.planet : sysOf(p) === c.sys)) || (c.planet === undefined && systems.includes(c.sys));
/** Your landed colonies the view shows: the planet, or those in the system. */
const ownHere = (c: NonNullable<Ctx>) => ui.empire.colonies.filter((x) => landed(x) && (c.planet !== undefined ? x.planet === c.planet : sysOf(x.planet) === c.sys)).map((x) => x.planet);
interface ORow { kind: "fleets" | "armies" | "mining" | "ships"; html: string; near: boolean; picked: boolean; miner?: Miner }
const SECTIONS: [ORow["kind"], string][] = [["fleets", "Fleets"], ["armies", "Armies"], ["mining", "Mining"], ["ships", "Ships"]];

/** The Forces tab, the same in every view, one outline (Tijmen 2026-12-16): your fleets (and others' warships in
 *  orbit), armies (garrisons, ground stacks, troop ships), mining ships and civilian ships at this planet (planet view)
 *  or in this system (system map), every one on the galaxy map; the rest fold away under Elsewhere. Sections fold; the
 *  picked row opens in place with its orders (a fleet's orbit layer here, a garrison's levy and muster, a stack's). */
export function forcesPanel(): string {
  const c = viewCtx(), rows = forceRows(c);
  // a blockade over a colony in view comes first, with buttons sending fleets to break it
  let html = `<div class="outliner">${c ? ownHere(c).map(blockadeLine).join("") : ""}`;
  const by = (k: ORow["kind"], list: ORow[]) => list.filter((r) => r.kind === k);
  const close = rows.filter((r) => r.near), far = rows.filter((r) => !r.near);
  for (const [k, label] of SECTIONS) {
    const list = by(k, close);
    if (!list.length) continue;
    const shut = ui.folded.has(k) && !list.some((r) => r.picked);
    html += osec(k, label, k === "mining" ? minerCount(list.map((r) => r.miner!)) : `${list.length}`, shut);
    if (!shut) html += list.map((r) => r.html).join("");
  }
  if (!close.length) html += `<div class="oempty">${c ? `Nothing of yours ${c.planet !== undefined ? "at this planet" : "in this system"}.` : "No warships yet: build them at a Space Shipyard."}</div>`;
  if (far.length) {
    // the rest, one section: open when picked from the map
    const open = !ui.folded.has("elsewhere") || far.some((r) => r.picked);
    html += osec("elsewhere", "Elsewhere", `${far.length}`, !open);
    if (open) for (const [k, label] of SECTIONS) {
      const list = by(k, far);
      if (list.length) html += `<div class="osub">${label}</div>` + list.map((r) => r.html).join("");
    }
  }
  return html + `</div>`;
}
/** Every row the Forces tab can show, with whether it belongs to the view. */
function forceRows(c: Ctx): ORow[] {
  const out: ORow[] = [];
  for (const f of navy()) {
    const ms = shipsOf(ws(), f.id), open = ui.fleet === f.id;
    const row = `<button class="orow ${open ? "on" : ""} ${f.repairing ? "hurt" : ""}" data-fleetcard="${f.id}" title="${open ? "Close" : `Pick ${esc(f.name)}: right-click the maps to give it orders`}">`
      + `<span class="on">${esc(f.name)}${f.army ? " 🪖" : ""}</span><span class="os">⚔${ms.length} ◆${fleetPower(ms)}</span>`
      + `<span class="ol">${statusLine(f)}</span>${hullPips(hullShare(ms))}</button>`;
    const parked = ms.filter((w) => !flying(w)), moving = ms.filter(flying);
    out.push({ kind: "fleets", html: openRow(row, open ? fleetBody(f) : ""), near: near(c, parked.map(overPlanet), moving.flatMap((w) => [w.at, w.to!])), picked: open });
  }
  // other sides' warships over the planet (or in the system) in view, by side and layer: you can't order them
  if (c) for (const r of ui.empire.rivals) for (const l of [1, 0] as Layer[]) {
    const there = c.planet !== undefined ? over(r.warships, c.planet, l) : stationed(r.warships, c.sys).filter((w) => layerOf(w) === l);
    if (!there.length || !ui.empire.known.includes(c.sys)) continue;
    const def = RIVAL_BY_ID[r.id];
    out.push({ kind: "fleets", near: true, picked: false, html: `<div class="orow ro theirs" title="${LAYERS[l].desc}"><span class="on" style="color:${def.color}">⚑ ${esc(def.name)}</span><span class="os">⚔${there.length} ◆${fleetPower(there)}</span>`
      + `<span class="ol"><span class="st ${r.war ? "bad" : "dim"}">${r.war ? "Hostile" : "Not at war"}</span> <span class="where">${LAYERS[l].short.toLowerCase()} orbit${c.planet === undefined ? "" : ` over ${esc(pname(c.planet))}`}</span></span>${hullPips(hullShare(there))}</div>` });
  }
  // a picked warship outside any fleet (it shouldn't happen, but show it rather than nothing)
  const loose = ui.ship !== null ? ws().find((w) => w.id === ui.ship && w.fleet === undefined) : undefined;
  if (loose) out.push({ kind: "fleets", html: `<div class="oitem"><div class="obody">${shipBody(loose)}</div></div>`, near: true, picked: true });
  // ground stacks on your colonies' rings (src/ui/ground.ts): a click views the ring and picks the stack
  // each colony's garrison in view (it defends, never attacks): open it for the levy, mustering, raising an army
  if (c) for (const k of ownHere(c)) {
    const s = colonyOn(ui.empire, k)!.state, open = ui.garrison === k;
    const war = othersOn(ui.empire, k).some((o) => ui.empire.rivals.find((r) => r.id === o.by)?.war);
    const st = war ? `<span class="st bad">⚔ Ground war</span>` : s.levy ? `<span class="st warn">📯 Levy</span>` : `<span class="st dim">Defending</span>`;
    out.push({ kind: "armies", near: true, picked: open, html: openRow(`<button class="orow army ${open ? "on" : ""}" data-garrison="${k}" title="${open ? "Close" : "Open: levy, muster, raise an army"}">`
      + `<span class="on">Garrison · ${esc(pname(k))}</span><span class="os">🪖${Math.floor(s.units ?? 0)}/${Math.floor(garrisonCap(s))}</span><span class="ol">${st} <span class="where">every block you hold</span></span></button>`, open ? garrisonBody(k) : "") });
  }
  for (const col of ui.empire.colonies) for (const x of col.state.stacks ?? []) {
    const on = ui.colony === col.planet && ui.stack === x.id;
    out.push({ kind: "armies", near: near(c, [col.planet]), picked: on, html: openRow(`<button class="orow army ${on ? "on" : ""}" data-stackpick="${x.id}" data-gp="${col.planet}" title="${on ? "Close" : "Pick these troops on the ring: right-click a block to send them"}">`
      + `<span class="on">Troops · ${esc(pname(col.planet))}</span><span class="os">🪖${pods(x)}</span><span class="ol"><span class="st ${x.to !== undefined ? "warn" : "dim"}">${x.to !== undefined ? `➜ block ${x.to + 1}` : "Holding"}</span> <span class="where">${esc(stackDoing(col.planet, x))}</span></span></button>`, on ? stackBody(col.planet, x) : "") });
  }
  const arms = armies();
  for (const a of arms) {
    const n = Math.floor(a.units);
    if (a.kind === "waiting") {
      const st = a.lander!.drop !== undefined ? `<span class="st bad">⬇ Dropping</span>` : exposedAt(ui.empire, a.planet) ? `<span class="st bad">⚠ Under fire</span>`
        : enemyColony(a.planet) ? `<span class="st warn">Ready to drop</span>` : `<span class="st dim">Waiting</span>`;
      const open = ui.army === a.planet;
      out.push({ kind: "armies", near: near(c, [a.planet]), picked: open, html: openRow(`<button class="orow army ${open ? "on" : ""}" data-armycard="${a.planet}" title="${open ? "Close" : "Pick this army: right-click a planet or system to send it"}">`
        + `<span class="on">Army · ${esc(pname(a.planet))}</span><span class="os">🪖${n}</span><span class="ol">${st} <span class="where">high orbit</span></span></button>`, open ? armyBody(a) : "") });
    } else if (a.kind === "flying") {
      out.push({ kind: "armies", near: near(c, [a.planet]), picked: false, html: `<div class="orow army ro"><span class="on">Troop ship</span><span class="os">🪖${n}</span><span class="ol"><span class="st">➤ Flying</span> <span class="where">${esc(pname(a.planet))} · ${months((a.arrive ?? 0) - ui.empire.month)}</span></span></div>` });
    } else {
      const ms = members(ws(), a.fleet!.id);
      out.push({ kind: "armies", near: near(c, [a.planet, ...ms.filter((w) => !flying(w)).map(overPlanet)]), picked: false, html: `<button class="orow army" data-fleetcard="${a.fleet!.id}" title="Aboard ${esc(a.fleet!.name)}: it unloads over ${esc(pname(a.planet))}"><span class="on">Army aboard</span><span class="os">🪖${n}</span><span class="ol"><span class="st">⛴ ${esc(a.fleet!.name)}</span> <span class="where">→ ${esc(pname(a.planet))}</span></span></button>` });
    }
  }
  if (ui.army !== null && !arms.some((x) => x.kind === "waiting" && x.planet === ui.army)) ui.army = null;
  for (const m of ui.empire.miners) {
    const away = underWay(m, ui.empire.month);
    out.push({ kind: "mining", html: minerRow(m), picked: ui.miner === m.id, miner: m,
      near: near(c, [...(away ? [] : [m.at]), ...(m.job ? [m.job.at] : [])], away ? [sysOf(m.at), sysOf(m.to!)] : []) });
  }
  // your civilian ships under way (survey, colony and freight)
  const civ = ui.empire.fleet.filter((f) => f.kind !== "troops");
  for (const f of civ) {
    const key = civKey(f), open = ui.civ === key, done = Math.round(progress(ui.empire, f) * 100);
    const to = f.kind === "survey" ? sname(sysOf(f.to)) : pname(f.to);
    out.push({ kind: "ships", near: near(c, [f.from, f.to]), picked: open, html: openRow(`<button class="orow civrow ${open ? "on" : ""}" data-civpick="${esc(key)}" title="${open ? "Close" : "Pick it"}">`
      + `<span class="on">${esc(flightText(f))}</span><span class="os">${months(f.arrive - ui.empire.month)}</span>`
      + `<span class="ol"><span class="st dim">→ ${esc(to)}</span></span><span class="hold"><span style="width:${done}%"></span></span></button>`, open ? civBody(f) : "") });
  }
  // your colony ships in orbit, not landed yet (flight.ts), and your survey drones (probes.ts)
  for (const col of ui.empire.colonies) if (col.state.phase === "orbit" && col.state.ship) {
    const key = `orbit:${col.planet}`, open = ui.civ === key, sh = col.state.ship;
    out.push({ kind: "ships", near: near(c, [col.planet]), picked: open, html: openRow(`<button class="orow civrow ${open ? "on" : ""}" data-civpick="${key}" title="${open ? "Close" : "Pick it"}">`
      + `<span class="on">Colony ship</span><span class="os">🔋${Math.floor(sh.battery)}</span><span class="ol"><span class="st dim">In orbit</span> <span class="where">${esc(pname(col.planet))}</span></span></button>`, open ? orbitBody(col.planet) : "") });
  }
  for (const d of ui.empire.probes) {
    const key = `probe:${d.id}`, open = ui.civ === key, where = d.trip ? `→ ${pname(d.trip.to)} · ${months(d.trip.arrive - ui.empire.month)}` : pname(d.planet);
    out.push({ kind: "ships", near: near(c, d.trip ? [d.planet, d.trip.to] : [d.planet]), picked: open, html: openRow(`<button class="orow civrow ${open ? "on" : ""}" data-civpick="${key}" title="${open ? "Close" : "Pick it"}">`
      + `<span class="on">Survey drone ${d.id}</span><span class="os">🔋${Math.floor(d.ship.battery)}</span><span class="ol"><span class="st dim">${d.trip ? "➤ Flying" : d.ship.low ? "Low orbit" : "High orbit"}</span> <span class="where">${esc(where)}</span></span></button>`, open ? probeBody(d) : "") });
  }
  const live = (k: string) => civ.some((f) => civKey(f) === k) || (k.startsWith("probe:") && ui.empire.probes.some((d) => `probe:${d.id}` === k))
    || (k.startsWith("orbit:") && ui.empire.colonies.some((x) => `orbit:${x.planet}` === k && x.state.phase === "orbit"));
  if (ui.civ !== null && !live(ui.civ)) ui.civ = null;
  return out;
}

/** Bombing orders: what the fleet's ships in low orbit hit on the block right under them. */
const BOMB_TEXT: Record<Bombard, { label: string; tip: string }> = {
  off: { label: "🚫 Hold fire", tip: "Drop no bombs from low orbit" },
  military: { label: "🎯 Military", tip: "From low orbit, bomb troops and defence buildings on the block right under each ship" },
  all: { label: "💥 Everything", tip: "From low orbit, bomb troops, every building and the district levels under each ship" },
};
/** The picked fleet, opened under its row: what it is made of, what it costs, its stance, its path, the quick buttons,
 *  and the picked ship of it (if any). */
function fleetBody(f: Fleet) {
  const ships = shipsOf(ws(), f.id), ms = members(ws(), f.id), lead = ms[0] ?? ships[0];
  const mix = fleetMix(ships).map(([c, n]) => `${n}× ${SHIP_CLASSES[c as ShipClass].name}`).join(" · ");
  const stance = stanceOf(f), beside = fleetsBeside(ui.empire, f.id), split = checkSplit(ui.empire, f.id), ret = checkReturn(ui.empire, f.id);
  const legs = plannedLegs(ui.empire, f.id);
  const where = lead ? (flying(lead) ? `flying ${sname(lead.at)} → ${sname(lead.to!)}` : `${pname(overPlanet(lead))}, ${LAYERS[layerOf(lead)].short.toLowerCase()} orbit`) : "";
  const btn = (attr: string, label: string, why: string | null, tip: string, on = false) => `<button ${attr} class="${on ? "on" : ""}" ${why ? `disabled title="${why}"` : `title="${tip}"`}>${label}</button>`;
  const others = navy().filter((o) => o.id !== f.id && !checkMerge(ui.empire, o.id, f.id));
  let html = `<div class="row ptitle"><span class="zero" title="Rename">✎</span><input id="fn-op-${f.id}" class="fname" data-fleetname="${f.id}" value="${esc(f.name)}" maxlength="${FLEET.nameMax}" title="Rename">`
    + `${ZOOM_BTN(`fleet:${f.id}`)}</div>`
    + `<div class="fmix">${mix}${ships.length > ms.length ? ` <small class="zero">(${ships.length - ms.length} joining)</small>` : ""}</div>`
    + `<div class="ships">${ships.map((w) => `<button data-shippick="${w.id}" class="${w.hp < maxHp(w) ? "hurt" : ""} ${ui.ship === w.id ? "on" : ""}" title="${esc(shipName(w))}: hull ${w.hp}/${maxHp(w)}${w.joining ? ", on its way to join" : ""}. Click for its orders">${SHIP_ICON[classOf(w).id] ?? "▸"}${w.id}${w.joining ? "…" : ""}</button>`).join("")}</div>`
    + `<div class="fstats"><span title="Fighting strength: each ship counts √(guns × hull left)">◆ ${fleetPower(ships)}</span><span title="Upkeep a month, from a depot in its system or one lane away">⚙ ${fleetUpkeep(ships)}/mo</span>${hullPips(hullShare(ships))}</div>`
    + `<div class="fwhere"><small class="zero">${where}</small></div>`;
  // in the planet view: put it in high or low orbit over this planet, right here
  const lift = ui.view === "planet" && ui.colony !== null && !ui.foreign ? layerButtons(f.id, ui.colony) : "";
  if (lift) html += `<div class="row orbit-row">Orbit over ${esc(pname(ui.colony!))}: ${lift}</div>`;
  if (legs.length) html += `<div class="froute">${legs.map((l, i) => `<span>${i ? "→" : "➤"} ${esc(sname(l.to))} <small>${months(l.arrive - ui.empire.month)}</small></span>`).join(" ")}</div>`;
  if (f.army) html += `<div class="fcargo">🪖 Army aboard: ${Math.floor(f.army.units)} infantry${troopMix(f.army.troops)} → unloads over ${esc(pname(f.army.to))}</div>`;
  const one = ui.ship !== null ? ships.find((w) => w.id === ui.ship) : undefined;
  if (one) html += `<div class="oship">${shipBody(one)}</div>`;
  html += `<div class="row stances">${STANCES.map((s) => btn(`data-fleetstance="${f.id}" data-stance="${s}"`, `${STANCE_TEXT[s].icon} ${STANCE_TEXT[s].name}`, null, STANCE_TEXT[s].tip, stance === s)).join("")}</div>`
    + `<div class="row stances">${BOMBARDS.map((b) => btn(`data-fleetbomb="${f.id}" data-bomb="${b}"`, BOMB_TEXT[b].label, null, BOMB_TEXT[b].tip, bombardOf(f) === b)).join("")}</div>`
    + `<div class="row fbtns">`
    + btn(`data-fleetmergehere="${f.id}"`, `⇉ Merge${beside.length ? ` ${beside.length}` : ""}`, beside.length ? null : "No other fleet of yours parked in this system", `Merge ${beside.map((b) => b.name).join(", ")} into this fleet`)
    + btn(`data-fleetsplit="${f.id}"`, "✂ Split", split, "Split off the most damaged half as a new fleet")
    + btn(`data-fleetreinforce="${f.id}"`, "＋ Reinforce", null, f.reinforce ? "New warships join this fleet. Click to stop" : "New warships join this fleet", !!f.reinforce)
    + btn(`data-fleetreturn="${f.id}"`, "⌂ Return", ret, "Back to the nearest home system to repair, and hold there")
    + btn(`data-fleetstop="${f.id}"`, "■ Stop", f.order.kind === "hold" && !(f.route ?? []).length ? "Nothing to stop" : null, "Drop its orders and waypoints: it holds once this leg is over")
    + (others.length ? `<select id="fm-${f.id}" data-fleetmerge="${f.id}" title="Merge this fleet into another (ships elsewhere fly over)"><option value="">⇢ Merge into…</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select>` : "")
    + `</div><div class="fhint">Right-click a system, planet or orbit (low: over that tile): move · Shift: add a waypoint · Right-click an enemy fleet: attack</div>`;
  return html;
}

/** The Zoom to button of a menu: the camera goes to the thing (see zoomTo in input.ts; Z does the same). */
export const ZOOM_BTN = (what: string) => `<button class="zoomto" data-zoomto="${what}" title="Zoom to it (Z)">⌖ Zoom to</button>`;
const SHIP_ICON: Record<string, string> = { frigate: "▸", cruiser: "◆", battleship: "■" };

/** One warship, opened inside its fleet: what it is, where it is, and what can be done with it alone. */
function shipBody(w: Warship) {
  const c = classOf(w);
  const where = flying(w) ? `flying ${sname(w.at)} → ${sname(w.to!)} · ${months((w.arrive ?? 0) - ui.empire.month)}` : `${pname(overPlanet(w))}, ${LAYERS[layerOf(w)].short.toLowerCase()} orbit${w.slot !== undefined ? ` over block ${w.slot + 1}` : ""}`;
  const detach = checkDetach(ui.empire, w.id), scrap = checkScrap(ui.empire, w.id), into = fleetsForShip(ui.empire, w.id);
  const armed = ui.scrapArm === w.id;
  const btn = (attr: string, label: string, why: string | null, tip: string, cls = "") => `<button ${attr} class="${cls}" ${why ? `disabled title="${why}"` : `title="${tip}"`}>${label}</button>`;
  let html = `<div class="row ptitle"><b>${SHIP_ICON[c.id] ?? "▸"} ${esc(shipName(w))}</b>${ZOOM_BTN(`ship:${w.id}`)}<button class="ib" data-shipclose="${w.id}" title="Back to the fleet">✕</button></div>`
    + `<div class="shipdesc">${esc(c.desc)}</div>`
    + `<div class="fstats"><span title="Hull left of full">✚ ${w.hp}/${maxHp(w)}</span><span title="Guns">⚔ ${c.attack}</span><span title="Upkeep a month">⚙ ${c.upkeep.alloys ?? 0}/mo</span>${hullPips(hullShare([w]))}</div>`
    + `<div class="fwhere"><small class="zero">${esc(where)}</small></div>`;
  if (w.joining) html += `<div class="shipdesc">On its way to join the fleet</div>`;
  html += `<div class="row fbtns">`
    + btn(`data-shipdetach="${w.id}"`, "⇱ Detach", detach, "Leave the fleet: this ship becomes a fleet of its own, holding here (then move it on its own)")
    + (into.length
      ? `<select id="shipto-sel" data-shipto="${w.id}" title="Move it into another fleet parked here"><option value="">⇢ Move to fleet…</option>${into.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>`
      : btn(`data-shiptonone`, "⇢ Move to fleet", "No other fleet of yours parked in this system", ""))
    + btn(`data-shipscrap="${w.id}"`, armed ? "✖ Sure? Click again" : "✖ Scrap", scrap, armed ? "Scrap it now: no refund" : "Take it out of service: no refund, no more upkeep", armed ? "on" : "")
    + `</div><div class="fhint">Orders on the maps go to its fleet: Detach first to send it alone</div>`;
  return html;
}
/** One of your civilian ships under way, opened under its row: what it carries, from where to where. */
function civBody(f: Flight) {
  const left = Math.max(0, f.arrive - ui.empire.month), done = Math.round(progress(ui.empire, f) * 100);
  const from = f.kind === "survey" ? sname(sysOf(f.from)) : pname(f.from), to = f.kind === "survey" ? sname(sysOf(f.to)) : pname(f.to);
  const hull = f.hull === undefined ? undefined : ui.empire.hulls.find((h) => h.id === f.hull);
  let html = `<div class="row ptitle"><span class="fwhere">${esc(from)} → ${esc(to)} · ${months(left)} · ${done}%</span>${ZOOM_BTN(`civ:${civKey(f)}`)}</div>`;
  if (f.cargo) html += `<div class="fcargo">${f.cargo.amount} ${RES_SHORT[f.cargo.resource]} aboard</div>`;
  if (hull) html += `<div class="shipdesc">Freighter ${hull.id}, hold ${hull.hold}, docks at ${esc(pname(hull.home))}${f.route !== undefined ? " · on a freight route" : " · balancing depots"}</div>`;
  if (f.kind === "troops") html += `<div class="shipdesc">Lands its troops on ${esc(to)}: enemy fleets holding a system on the way destroy it</div>`;
  if (f.kind === "colony") html += `<div class="shipdesc">Settles ${esc(to)} when it arrives</div>`;
  return html;
}

/** The picked colony ship in orbit: what it can do from here. */
function orbitBody(p: number) {
  return `<div class="row ptitle"><span class="fwhere">Over ${esc(pname(p))}</span>${ZOOM_BTN(`civ:orbit:${p}`)}</div>`
    + `<div class="shipdesc">Right-click a block on the planet to fly there and scan; right-click another planet on the system map to fly on</div>`;
}
/** The picked survey drone: its battery, its height, and how to send it. */
function probeBody(d: Probe) {
  const pct = Math.round((100 * d.ship.battery) / DRONE.battery);
  const alt = (low: boolean, label: string) => `<button data-probealt="${d.id}:${low ? "low" : "high"}" class="${d.ship.low === low ? "on" : ""}">${label}</button>`;
  return `<div class="row ptitle"><span class="fwhere">${d.trip ? `${esc(pname(d.planet))} → ${esc(pname(d.trip.to))}` : `Over ${esc(pname(d.planet))}`}</span>${ZOOM_BTN(`civ:probe:${d.id}`)}</div>`
    + `<div class="shipbar"><span>🔋 ${Math.floor(d.ship.battery)}/${DRONE.battery} · +${d.ship.charge}/mo</span><i style="width:${pct}%"></i></div>`
    + `<div class="row fbtns">${alt(false, "High orbit")}${alt(true, "Low orbit")}</div>`
    + `<div class="shipdesc">High orbit surveys the surface, low orbit scans underground. Right-click a block to fly there, a planet on the system map to fly on</div>`;
}

/** The picked army: its troops, where it waits, its escort, and what it can do there. */
function armyBody(a: ArmyRow) {
  const l = a.lander!, p = a.planet, esc0 = escortFor(p), escorts = escortsAt(p);
  let html = `<div class="row ptitle"><span class="fmix">${Math.floor(l.units)} infantry${troopMix(l.troops)}</span>${ZOOM_BTN(`army:${p}`)}</div>`
    + `<div class="fstats"><span title="Ground strength">◆ ${Math.round(strength(l))}</span><span>${pods(l)} pods</span></div>`;
  if (exposedAt(ui.empire, p)) html += `<div class="neg" style="font-size:12px">Enemy warships here and no escort: it loses ${Math.round(GROUND.exposed * 100)}% a month</div>`;
  if (enemyColony(p)) {
    html += l.drop !== undefined ? `<div class="row"><b class="neg">Dropping on block ${l.drop + 1} next month</b> <button data-dropcancel="${p}">Call off</button></div>`
      : `<button data-droppick="${p}" class="big ${ui.drop === p ? "on" : ""}">${ui.drop === p ? "Click a block on the ring (Esc to stop)" : "⬇ Pick where to drop"}</button>`;
  }
  if (ownColony(p)) {
    const why = checkDisband(ui.empire, p), raise = checkRaiseArmy(ui.empire, p);
    const cost = Object.entries(GROUND.troopShip.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
    html += `<div class="row fbtns"><button data-armydisband="${p}" ${why ? `disabled title="${why}"` : `title="Bring it down into the garrison here"`}>⬇ Stand down</button>`
      + `<button data-raisearmy="${p}" ${raise ? `disabled title="${raise}"` : `title="Another troop ship joins this army (${cost}, ${GROUND.troopShip.buildMonths} mo)"`}>＋ Troop ship</button></div>`;
  }
  html += `<div class="row escort">Escort <select id="escort-sel" data-escort>`
    + escorts.map((f) => `<option value="${f.id}" ${esc0?.id === f.id ? "selected" : ""}>${esc(f.name)} (◆${fleetPower(members(ws(), f.id))})</option>`).join("")
    + `<option value="-1" ${!esc0 ? "selected" : ""}>${escorts.length ? "None: fly alone" : "No fleet here: flies alone"}</option></select></div>`
    + `<div class="fhint">Right-click a planet or system: send it there${esc0 ? ` aboard ${esc(esc0.name)}` : ", alone (enemy fleets holding a system on the way destroy it)"}</div>`;
  return html;
}

// ------------------------------------------------------------------ paths on the maps
const at = (s: number) => systemXY(s);
const d = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
const label = ([x, y]: [number, number], text: string, cls = "") => `<g class="plan-tag ${cls}"><rect x="${(x - 4 - text.length * 3.6).toFixed(1)}" y="${(y - 30).toFixed(1)}" width="${(8 + text.length * 7.2).toFixed(1)}" height="16" rx="2"/><text x="${x.toFixed(1)}" y="${(y - 18).toFixed(1)}">${esc(text)}</text></g>`;
/** The galaxy map's command layer: the picked fleet's path with ETAs, and a preview of the move under the mouse. */
export function galaxyPlan() {
  let out = "";
  const f = fleetById(ui.fleet);
  if (f) {
    const here = spots.get(f.id);
    const lead = members(ws(), f.id)[0];
    plannedLegs(ui.empire, f.id).forEach((l, i) => {
      const pts = l.path.map(at);
      if (i === 0 && lead && flying(lead) && here) pts.splice(0, 1, here);
      // a tick at each system passed on the way, the stop itself a ring with the ETA
      out += `<path class="plan-line" d="${d(pts)}"/>` + l.path.slice(1, -1).map((p) => `<circle class="plan-tick" cx="${at(p)[0].toFixed(1)}" cy="${at(p)[1].toFixed(1)}" r="4"/>`).join("") + `<circle class="plan-stop" cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="6"/>`
        + label(at(l.to), months(l.arrive - ui.empire.month));
    });
    const h = ui.hoverSys;
    if (h !== null && ui.empire.known.includes(h)) {
      const from = ui.shift ? endOf(ui.empire, f.id) : (lead?.to ?? lead?.at ?? h);
      const why = checkSendFleet(ui.empire, f.id, h, ui.shift);
      if (h !== from) {
        const path = pathBetween(ui.empire.galaxy, from, h);
        if (path.length) out += `<path class="plan-ghost ${why ? "bad" : ""}" d="${d(path.map(at))}"/>`;
        out += label(at(h), why ? why : `${ui.shift ? "+ " : ""}${months(etaTo(ui.empire, f.id, h, ui.shift))}`, why ? "bad" : "ghost");
      }
    }
  } else if (ui.army !== null) {
    const p = ui.army, h = ui.hoverSys;
    const [x, y] = at(sysOf(p));
    out += `<circle class="sel-ring army" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="34"/>`;
    if (h !== null && h !== sysOf(p) && ui.empire.known.includes(h)) {
      const to = armyTarget(h), e0 = escortFor(p), why = checkMoveArmy(ui.empire, p, to, e0?.id);
      const path = pathBetween(ui.empire.galaxy, sysOf(p), h, e0 ? [] : ui.empire.avoid);
      if (path.length) out += `<path class="plan-ghost ${why ? "bad" : ""}" d="${d(path.map(at))}"/>`;
      out += label(at(h), why ?? `🪖 ${pname(to)} · ${months(e0 ? etaTo(ui.empire, e0.id, h) : travelTime(ui.empire.galaxy, p, to, ui.empire.avoid))}${e0 ? "" : " alone"}`, why ? "bad" : "ghost");
    }
  }
  return out;
}

/** The system map's command layer: the picked fleet, and where it is headed out of the system. */
export function systemPlan(s: number) {
  const f = fleetById(ui.fleet);
  if (!f) return "";
  const lead = members(ws(), f.id)[0];
  if (!lead) return "";
  let out = "";
  const leg = plannedLegs(ui.empire, f.id).find((l) => l.path.includes(s) && l.path[l.path.length - 1] !== s);
  if (leg) {
    const next = leg.path[leg.path.indexOf(s) + 1], edge = jumpXY(s, next);
    const from: [number, number] = spots.get(f.id) ?? (!flying(lead) && lead.at === s ? planetPos(idxOf(overPlanet(lead))) : [CX, CY]);
    out += `<path class="plan-line" d="${d([from, edge])}"/>` + label(edge, `→ ${sname(leg.to)} · ${months(leg.arrive - ui.empire.month)}`);
  }
  return out;
}
/** Redraw just the command layer of the map in view (on mouse moves and with the movers, without a full render). */
export function refreshPlan() {
  const g = document.getElementById(ui.view === "galaxy" ? "gplan" : "splan");
  if (!g) return;
  const html = ui.view === "galaxy" ? galaxyPlan() : systemPlan(ui.at);
  if (g.getAttribute("data-html") !== html) { g.innerHTML = html; g.setAttribute("data-html", html); }
}
