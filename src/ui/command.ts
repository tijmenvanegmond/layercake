// Commanding fleets and armies, the way a grand-strategy player expects: pick one in the Fleets or Forces tab (every fleet and
// army, with what it is doing), then right-click on the maps. Right-click a system, a planet or an orbit layer to move
// there (Shift adds a waypoint after the others), right-click an enemy fleet to hunt it down. The picked fleet's path
// is drawn with an ETA at each stop, and the mouse shows where a move would go and how long it takes.
// The rules live in ../rules/navy.ts (fleets) and ../rules/empire.ts (armies); buttons are handled in input.ts.
import { hullDef } from "../rules/logistics.ts";
import { FLIGHT, JUMP } from "../rules/data.ts";
import { checkJump, checkUnload, fuelIn, jumpFleet, jumpFuel, knowsJump, progress, colonyOn, droneShip, exposedAt, landed, landersOf, minersWithShips, othersOn, over, RIVAL_BY_ID, rivalOn, scoutAt, stationed } from "../rules/empire.ts";
import type { Flight, Lander, Probe } from "../rules/empire.ts";
import { idxOf, laneNeighbours, pathBetween, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import { strength } from "../rules/ground.ts";
import { BOMBARDS, bombardOf } from "../rules/berths.ts";
import type { Bombard } from "../rules/berths.ts";
import { aimFleet, checkDetach, checkMerge, checkOrder, checkScrap, fleetsForShip, shipName, checkReturn, checkSendFleet, checkSplit, endOf, etaTo, fleetMix, fleetPower, fleetsBeside, fleetStatus, fleetUpkeep, hullShare, leadOf, members, orderFleet, plannedLegs, queueFleet, sendFleet, shipsOf, STANCES, stanceOf } from "../rules/navy.ts";
import type { Fleet, FleetStatus, Stance } from "../rules/navy.ts";
import { FLEET, LAYERS, SHIP_CLASSES } from "../rules/data.ts";
import type { ShipClass } from "../rules/data.ts";
import type { Layer, Troops } from "../rules/types.ts";
import { aboard, classOf, isColonyShip, isWorker, overPlanet, layerOf, jumping, maxHp } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { forceText } from "./fleetart.ts";
import { systemXY } from "./galaxy.ts";
import { planetPos } from "./system.ts";
import { hullPips, layerButtons } from "./navy.ts";
import { civKey, flightText, pickedScout } from "./fleet.ts";
import { courses, jumpXY, spots } from "./movers.ts";
import { save, ui } from "./state.ts";
import { sfx, toast } from "./fx.ts";
import { CX, CY, RES_SHORT } from "./util.ts";
import { esc } from "./esc.ts";
import { minerCount, minerRow } from "./mining.ts";
import { blockadeLine, garrisonBody } from "./war.ts";
import { recruitCards, unitChips, unitText } from "./units.ts";
import { larderChip, stackBody, stackDoing } from "./ground.ts";
import { garrisonCap } from "../rules/ground.ts";
import { headedFor } from "../rules/bodies.ts";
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
/** Every army of yours aboard transports: parked over a planet (a Lander), or flying with its transport fleet. */
export interface ArmyRow { kind: "waiting" | "flying"; planet: number; units: number; troops: Troops; fleet?: Fleet; arrive?: number; lander?: Lander }
export function armies(): ArmyRow[] {
  const out: ArmyRow[] = landersOf(ui.empire).map((l) => ({ kind: "waiting", planet: l.planet, units: l.units, troops: l.troops, lander: l }));
  // in flight: one row per fleet carrying troops
  const moving = new Map<number, ArmyRow>();
  for (const w of ws()) {
    if (!jumping(w) || !w.load || aboard(w) <= 0) continue;
    const k = w.fleet ?? -w.id, r = moving.get(k) ?? { kind: "flying", planet: w.dest ?? pid(w.to!, 0), units: 0, troops: {}, fleet: fleetById(w.fleet ?? null) ?? undefined, arrive: w.arrive };
    r.units += w.load.units;
    for (const [t, v] of Object.entries(w.load.troops)) r.troops[t as keyof Troops] = (r.troops[t as keyof Troops] ?? 0) + (v ?? 0);
    moving.set(k, r);
  }
  return [...out, ...moving.values()];
}
const pods = (a: { units: number; troops: Troops }) => Math.round(a.units + Object.values(a.troops).reduce((t, v) => t + (v ?? 0), 0));
const troopMix = (t: Troops) => (Object.values(t).some((v) => v) ? ` · ${unitText({ troops: t })}` : "");
/** Is this planet an enemy colony you are at war with? */
const enemyColony = (p: number) => { const r = rivalOn(ui.empire, p); return !!r?.war && r.colonies.some((c) => c.planet === p && c.state.phase === "colony"); };
const ownColony = (p: number) => { const c = colonyOn(ui.empire, p); return !!c && landed(c); };
/** Where an army sent to a system goes: an enemy colony there, else your colony, else the first planet. */
function armyTarget(s: number): number {
  const ps = ui.empire.galaxy.systems[s].planets.map((_, k) => pid(s, k));
  return ps.find(enemyColony) ?? ps.find(ownColony) ?? ps.find((p) => rivalOn(ui.empire, p)) ?? ps[0];
}
/** The fleets whose transports carry the army over `planet` (every one of them moves when the army is sent). */
export function carriersOf(planet: number): Fleet[] {
  const l = landersOf(ui.empire).find((x) => x.planet === planet);
  const ids = new Set(ws().filter((w) => l?.ships.includes(w.id) && w.fleet !== undefined).map((w) => w.fleet!));
  return navy().filter((f) => ids.has(f.id));
}

// ------------------------------------------------------------------ orders from the maps
/** Picking something shows it in its tab (Forces for armies, Fleets for every ship), its section unfolded (the row opens in place). Picking never moves
 *  the camera (Tijmen 2026-12-16): the Zoom to button (or Z) goes there. */
export function showForces(section: string) {
  ui.tab = ui.gtab = section === "armies" ? "military" : "fleets"; ui.folded.delete(section);
}
/** Pick a fleet (or nothing). */
export function pickFleet(id: number | null) {
  ui.fleet = id; ui.jumping = false; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null;
  if (id === null) return;
  showForces("fleets");
  const lead = leadOf(ws(), id);
  if (lead && ui.view === "galaxy") ui.gsel = lead.to ?? lead.at;
}
export function pickArmy(planet: number | null) {
  ui.army = planet; ui.fleet = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null;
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
export function pickCiv(key: string) { ui.civ = key; ui.jumping = false; ui.ship = null; ui.fleet = null; ui.army = null; ui.scrapArm = null; ui.miner = null; ui.garrison = null; showForces("ships"); }
/** Open a colony's garrison row (or close it). */
export function pickGarrison(planet: number | null) {
  ui.garrison = planet; ui.fleet = null; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.miner = null;
  if (planet !== null) showForces("armies");
}

/** A right-click on a map: send the picked fleet or army to a system (to a planet and layer in it, if given).
 *  Returns false when nothing is picked. */
export function commandTo(s: number, planet: number | undefined, layer: Layer | undefined, queue: boolean, tile?: number): boolean {
  if (ui.army !== null) {
    // the army goes where its transports go: every fleet carrying it is sent, high orbit over the target
    const from = ui.army, to = planet ?? armyTarget(s), fs = carriersOf(from);
    if (!fs.length) { sfx.error(); toast("Its transports are in no fleet", "bad"); return true; }
    const why = fs.map((x) => checkSendFleet(ui.empire, x.id, sysOf(to))).find((x) => x) ?? null;
    if (why) { sfx.error(); toast(why, "bad"); return true; }
    for (const x of fs) ui.empire = sendFleet(ui.empire, x.id, sysOf(to), to, 1);
    save(); sfx.click();
    const eta = Math.max(...fs.map((x) => etaTo(ui.empire, x.id, sysOf(to)) || 0));
    toast(`🪖 Army aboard ${fs.map((x) => x.name).join(", ")} → ${pname(to)}${eta ? `, ${months(eta)}` : ""}`, "good");
    if (sysOf(to) === sysOf(from) && eta === 0) ui.army = to; else pickFleet(fs[0].id);
    return true;
  }
  const f = fleetById(ui.fleet);
  if (!f) return false;
  if (ui.jumping && s !== leadOf(ws(), f.id)?.at) {
    const no = checkJump(ui.empire, f.id, s);
    if (no) { sfx.error(); toast(no, "bad"); return true; }
    ui.empire = jumpFleet(ui.empire, f.id, s, planet); ui.jumping = false;
    save(); sfx.orbit(); toast(`⛽ ${f.name} charges to jump to ${sname(s)}: there next month`, "info");
    return true;
  }
  const why = checkSendFleet(ui.empire, f.id, s);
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
  ui.miner = id; ui.jumping = false; ui.fleet = null; ui.army = null; ui.ship = null; ui.civ = null; ui.scrapArm = null; ui.garrison = null;
  if (id !== null) showForces("mining");
}
/** The name of the ship a fleet escorts. */
const escorted = (id: number) => { const w = ws().find((x) => x.id === id); return w && shipName(w); };
/** Right-click on a ship of yours without guns, with a fleet picked: go with it wherever it flies. */
export function escortShip(id: number): boolean {
  const f = fleetById(ui.fleet);
  if (!f) return false;
  const o = { kind: "escort" as const, ship: id }, why = checkOrder(ui.empire, f.id, o);
  if (why) { sfx.error(); toast(why, "bad"); return true; }
  ui.empire = orderFleet(ui.empire, f.id, o);
  save(); sfx.click(); toast(`🛡 ${f.name} escorts ${escorted(id)}`, "info");
  return true;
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
  idle: ["Idle", "dim"], patrol: ["⟲ Patrol", ""], guard: ["🛡 Guard", ""], blockade: ["⛔ Blockade", "good"], attack: ["⚔ Hunting", "bad"], escort: ["🛡 Escort", ""],
};
/** What a fleet is doing, short: status, and where. */
export function statusLine(f: Fleet) {
  const st = fleetStatus(ui.empire, f.id), lead = leadOf(ws(), f.id), legs = plannedLegs(ui.empire, f.id);
  if (!lead) return "";
  const where = legs.length ? `${sname(legs[legs.length - 1].to)} · ${months(legs[legs.length - 1].arrive - ui.empire.month)}` : `${sname(lead.at)}`;
  const scouted = ui.empire.colonies.find((c) => c.state.phase === "orbit" && scoutAt(ui.empire, c.planet)?.fleet === f.id);
  if (st === "idle" && isColonyShip(lead)) return `<span class="st ${scouted ? "" : "dim"}">${!scouted ? "Waiting" : scouted.state.ship!.descent !== undefined ? "⬇ Landing" : "🛰 Scouting"}</span> <span class="where">${esc(pname(overPlanet(lead)))}</span>`;
  const o = f.order;
  const more = st === "guard" && o.kind === "guard" ? sname(o.system) : st === "blockade" && o.kind === "blockade" ? pname(o.planet)
    : st === "escort" && o.kind === "escort" ? (escorted(o.ship) ?? where)
    : st === "attack" && o.kind === "attack" ? (RIVAL_BY_ID[o.side]?.name.split(" ")[0] ?? "enemy") : st === "patrol" && o.kind === "patrol" ? o.systems.map(sname).join("↔") : where;
  const [label, cls] = lead.jump ? ["⛽ Charging", ""] : STATUS[st];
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

/** The Fleets tab, the same in every view (Tijmen 2026-12-24: "fleets and forces tabs, with recruitment options at the
 *  top"; on a planet or system the shipyard, yard.ts, comes first): your fleets (and others' warships in orbit), mining
 *  ships and civilian ships at this planet (planet view) or in this system (system map), every one on the galaxy map;
 *  the rest fold away under Elsewhere. Sections fold; the picked row opens in place with its orders. */
export function fleetsPanel(): string {
  const c = viewCtx();
  // a blockade over a colony in view comes first, with buttons sending fleets to break it
  return outline(c, (k) => k !== "armies", c ? ownHere(c).map(blockadeLine).join("") : "", "No warships yet: build them at a Space Shipyard.");
}
/** The Forces tab: recruiting first, then your troops the same way (garrisons, ground stacks, armies aboard). */
export function forcesPanel(): string {
  const c = viewCtx();
  return outline(c, (k) => k === "armies", c ? recruitSection(ownHere(c)) : "", "No armies aboard ships.");
}
/** One outline of the kinds `show` lets through, under `head`; `none`: what the galaxy map says when there are none. */
function outline(c: Ctx, show: (k: ORow["kind"]) => boolean, head: string, none: string): string {
  const rows = forceRows(c).filter((r) => show(r.kind));
  let html = `<div class="outliner">${head}`;
  const by = (k: ORow["kind"], list: ORow[]) => list.filter((r) => r.kind === k);
  const close = rows.filter((r) => r.near), far = rows.filter((r) => !r.near);
  for (const [k, label] of SECTIONS) {
    const list = by(k, close);
    if (!list.length) continue;
    const shut = ui.folded.has(k) && !list.some((r) => r.picked);
    html += osec(k, label, k === "mining" ? minerCount(list.map((r) => r.miner!)) : `${list.length}`, shut);
    if (!shut) html += list.map((r) => r.html).join("");
  }
  if (!close.length) html += `<div class="oempty">${c ? `Nothing of yours ${c.planet !== undefined ? "at this planet" : "in this system"}.` : none}</div>`;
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
/** Recruiting, at the top of the Forces tab (Tijmen 2026-12-24: "just be under forces, not under garrison"): the
 *  cards of each colony in view that has somewhere to recruit, named when there are several. */
function recruitSection(planets: number[]): string {
  const at = planets.map((k) => ({ k, s: colonyOn(ui.empire, k)!.state })).map((x) => ({ ...x, cards: recruitCards(x.k, x.s) })).filter((x) => x.cards);
  if (!at.length) return "";
  const n = at.reduce((t, x) => t + (x.s.training?.length ?? 0), 0);
  return osec("recruit", "Recruit", n ? `⏳${n}` : "")
    + (ui.folded.has("recruit") ? "" : at.map((x) => (at.length > 1 ? `<div class="osub">${esc(pname(x.k))}</div>` : "") + x.cards).join(""));
}
/** Every row the Fleets and Forces tabs can show, with whether it belongs to the view. */
function forceRows(c: Ctx): ORow[] {
  const out: ORow[] = [];
  for (const f of navy()) {
    const ms = shipsOf(ws(), f.id), open = ui.fleet === f.id;
    const row = `<button class="orow ${open ? "on" : ""} ${f.repairing ? "hurt" : ""}" data-fleetcard="${f.id}" title="${open ? "Close" : `Pick ${esc(f.name)}: right-click the maps to give it orders${ms.some((w) => aboard(w) > 0) ? ", a block on the ring to land its troops" : ""}`}">`
      + `<span class="on">${esc(f.name)}${ms.some((w) => aboard(w) > 0) ? " 🪖" : ""}</span><span class="os">${forceText(ms)}</span>`
      + `<span class="ol">${statusLine(f)}</span>${hullPips(hullShare(ms))}</button>`;
    out.push({ kind: "fleets", html: openRow(row, open ? fleetBody(f) : ""), near: near(c, ms.map(overPlanet), ms.filter(jumping).map((w) => w.to!)), picked: open });
  }
  // other sides' warships over the planet (or in the system) in view, by side and layer: you can't order them
  if (c) for (const r of ui.empire.rivals) for (const l of [1, 0] as Layer[]) {
    const there = (c.planet !== undefined ? over(r.warships, c.planet, l) : stationed(r.warships, c.sys).filter((w) => layerOf(w) === l)).filter((w) => !isWorker(w));
    if (!there.length || !ui.empire.known.includes(c.sys)) continue;
    const def = RIVAL_BY_ID[r.id];
    out.push({ kind: "fleets", near: true, picked: false, html: `<div class="orow ro theirs" title="${LAYERS[l].desc}"><span class="on" style="color:${def.color}">⚑ ${esc(def.name)}</span><span class="os">${forceText(there)}</span>`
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
    out.push({ kind: "armies", near: true, picked: open, html: openRow(`<button class="orow army ${open ? "on" : ""}" data-garrison="${k}" title="${open ? "Close" : "Open: levy, muster, board"}">`
      + `<span class="on">Garrison · ${esc(pname(k))}</span><span class="os">🪖${Math.floor(s.units ?? 0)}/${Math.floor(garrisonCap(s))}</span><span class="ol">${st} <span class="where">every block you hold</span></span></button>`, open ? garrisonBody(k) : "") });
  }
  for (const col of ui.empire.colonies) for (const x of col.state.stacks ?? []) {
    const on = ui.colony === col.planet && ui.stack === x.id;
    out.push({ kind: "armies", near: near(c, [col.planet]), picked: on, html: openRow(`<button class="orow army ${on ? "on" : ""}" data-stackpick="${x.id}" data-gp="${col.planet}" title="${on ? "Close" : "Pick these troops on the ring: right-click a block to send them, or orbit to call transports up"}">`
      + `<span class="on">Troops · ${esc(pname(col.planet))}</span><span class="os">🪖${pods(x)}</span><span class="ol"><span class="st ${x.to !== undefined ? "warn" : "dim"}">${x.to !== undefined ? `➜ block ${x.to + 1}` : "Holding"}</span> <span class="where">${esc(stackDoing(col.planet, x).replace(/^holding /, ""))}</span> ${larderChip(col.planet)}</span></button>`, on ? stackBody(col.planet, x) : "") });
  }
  const arms = armies();
  for (const a of arms) {
    const n = Math.floor(a.units);
    if (a.kind === "waiting") {
      const st = a.lander!.drop !== undefined ? `<span class="st bad">⬇ Dropping</span>` : exposedAt(ui.empire, a.planet) ? `<span class="st bad">⚠ Under fire</span>`
        : enemyColony(a.planet) ? `<span class="st warn">Ready to drop</span>` : `<span class="st dim">Waiting</span>`;
      const open = ui.army === a.planet;
      out.push({ kind: "armies", near: near(c, [a.planet]), picked: open, html: openRow(`<button class="orow army ${open ? "on" : ""}" data-armycard="${a.planet}" title="${open ? "Close" : "Pick this army: right-click a planet or system to send it"}">`
        + `<span class="on">Army aboard · ${esc(pname(a.planet))}</span><span class="os">🪖${n}</span><span class="ol">${st} <span class="where">${a.lander!.ships.length} transport${a.lander!.ships.length > 1 ? "s" : ""}, ${ui.empire.warships.some((w) => a.lander!.ships.includes(w.id) && w.layer === 0) ? "low" : "high"} orbit</span></span></button>`, open ? armyBody(a) : "") });
    } else {
      const ms = a.fleet ? members(ws(), a.fleet.id) : [];
      const body = `<span class="on">Army aboard</span><span class="os">🪖${n}</span><span class="ol"><span class="st">➤ ${a.fleet ? esc(a.fleet.name) : "Transport"}</span> <span class="where">${esc(pname(a.planet))} · ${months((a.arrive ?? 0) - ui.empire.month)}</span></span>`;
      out.push({ kind: "armies", near: near(c, [a.planet], ms.flatMap((w) => [w.at, w.to ?? w.at])), picked: false,
        html: a.fleet ? `<button class="orow army" data-fleetcard="${a.fleet.id}" title="Pick ${esc(a.fleet.name)}, the transports carrying it">${body}</button>` : `<div class="orow army ro">${body}</div>` });
    }
  }
  if (ui.army !== null && !arms.some((x) => x.kind === "waiting" && x.planet === ui.army)) ui.army = null;
  for (const { m, w } of minersWithShips(ui.empire)) {
    out.push({ kind: "mining", html: minerRow(m), picked: ui.miner === m.id, miner: m,
      near: near(c, [headedFor(w), ...(m.job ? [m.job.at] : [])], jumping(w) ? [w.at] : []) });
  }
  // your civilian ships under way (survey and freight)
  const civ = ui.empire.fleet;
  for (const f of civ) {
    const key = civKey(f), open = ui.civ === key, done = Math.round(progress(ui.empire, f) * 100);
    const to = f.kind === "survey" ? sname(sysOf(f.to)) : pname(f.to);
    out.push({ kind: "ships", near: near(c, [f.from, f.to]), picked: open, html: openRow(`<button class="orow civrow ${open ? "on" : ""}" data-civpick="${esc(key)}" title="${open ? "Close" : "Pick it"}">`
      + `<span class="on">${esc(flightText(f))}</span><span class="os">${months(f.arrive - ui.empire.month)}</span>`
      + `<span class="ol"><span class="st dim">→ ${esc(to)}</span></span><span class="hold"><span style="width:${done}%"></span></span></button>`, open ? civBody(f) : "") });
  }
  // your survey drones (probes.ts)
  for (const d of ui.empire.probes) {
    const w = droneShip(ui.empire, d);
    if (!w) continue;
    const key = `probe:${d.id}`, open = ui.civ === key, away = jumping(w), where = away ? `→ ${pname(headedFor(w))} · ${months((w.arrive ?? 0) - ui.empire.month)}` : pname(d.planet);
    out.push({ kind: "ships", near: near(c, [d.planet, headedFor(w)]), picked: open, html: openRow(`<button class="orow civrow ${open ? "on" : ""}" data-civpick="${key}" title="${open ? "Close" : "Pick it"}">`
      + `<span class="on">Survey drone ${d.id}</span><span class="os">🔋${Math.floor(d.ship.battery)}</span><span class="ol"><span class="st dim">${away ? (w.jump ? "⛽ Jumping" : "➤ Flying") : d.ship.low ? "Low orbit" : "High orbit"}</span> <span class="where">${esc(where)}</span></span></button>`, open ? probeBody(d, w) : "") });
  }
  const live = (k: string) => civ.some((f) => civKey(f) === k) || (k.startsWith("probe:") && ui.empire.probes.some((d) => `probe:${d.id}` === k));
  if (ui.civ !== null && !live(ui.civ)) ui.civ = null;
  return out;
}

/** Bombing orders: what the fleet's ships in low orbit hit on the block right under them. */
const BOMB_TEXT: Record<Bombard, { icon: string; name: string; tip: string }> = {
  off: { icon: "🚫", name: "Hold fire", tip: "Drop no bombs from low orbit" },
  military: { icon: "🎯", name: "Military", tip: "From low orbit, bomb troops and defence buildings on the block right under each ship" },
  all: { icon: "💥", name: "Everything", tip: "From low orbit, bomb troops, every building and the district levels under each ship" },
};
/** A button of a menu: greyed with the reason as its tip when it can't be used. */
export const obtn = (attr: string, label: string, why: string | null, tip: string, on = false) => `<button ${attr} class="${on ? "on" : ""}" ${why ? `disabled title="${esc(why)}"` : `title="${esc(tip)}"`}>${label}</button>`;
/** The rare options of a menu, folded behind ⋯ (Tijmen 2026-12-18: a few main verbs, the rest out of the way): the
 *  button goes at the end of the verbs row, the options in a row of their own under it while open. */
export const moreBtn = (key: string) => `<button class="ib more ${ui.more === key ? "on" : ""}" data-more="${key}" title="${ui.more === key ? "Fewer" : "More orders"}">⋯</button>`;
export const moreRow = (key: string, html: string) => (ui.more === key && html ? `<div class="row fbtns morerow">${html}</div>` : "");
/** The picked fleet, opened under its row: its ships (hull, power, upkeep in the tips), the main verbs (orbit layer
 *  here, stance, bombing, return, stop), the rest under ⋯, and the picked ship of it (if any). */
function fleetBody(f: Fleet) {
  const ships = shipsOf(ws(), f.id), ms = members(ws(), f.id), lead = ms[0] ?? ships[0], fuel = lead ? Math.floor(fuelIn(ui.empire.colonies, lead.at)) : 0;
  const mix = fleetMix(ships).map(([c, n]) => `${n}× ${SHIP_CLASSES[c as ShipClass].name}`).join(", ");
  const stance = stanceOf(f), beside = fleetsBeside(ui.empire, f.id), split = checkSplit(ui.empire, f.id), ret = checkReturn(ui.empire, f.id);
  const legs = plannedLegs(ui.empire, f.id);
  const where = lead ? (jumping(lead) ? `${pname(lead.from ?? overPlanet(lead))} ⇢ ${pname(lead.dest ?? pid(lead.to!, 0))}` : `${pname(overPlanet(lead))} ${LAYERS[layerOf(lead)].short.toLowerCase()}`) : "";
  const others = navy().filter((o) => o.id !== f.id && !checkMerge(ui.empire, o.id, f.id));
  // a colony ship on its own: over a world it scouts, its battery; no guns, so no stance, bombing or reinforcements
  const settler = ships.every(isColonyShip), scouted = settler ? pickedScout() : undefined, flight = scouted === undefined ? undefined : colonyOn(ui.empire, scouted)!.state.ship!;
  let html = `<div class="row ptitle"><span class="ships" title="${esc(mix)}">${ships.map((w) => `<button data-shippick="${w.id}" class="${w.hp < maxHp(w) ? "hurt" : ""} ${ui.ship === w.id ? "on" : ""}" title="${esc(shipName(w))}: hull ${w.hp}/${maxHp(w)}${w.joining ? ", on its way to join" : ""}">${SHIP_ICON[classOf(w).id] ?? "▸"}${w.joining ? "…" : ""}</button>`).join("")}</span>${moreBtn(`fleet:${f.id}`)}${ZOOM_BTN(`fleet:${f.id}`)}</div>`
    + `<div class="fstats">${settler ? `<span title="Hull left of full. No guns: merge it into a fleet for an escort">✚${ships.reduce((t, w) => t + w.hp, 0)}/${ships.reduce((t, w) => t + maxHp(w), 0)}</span>`
      : `<span title="Fighting strength: each ship counts √(guns × hull left)">◆${fleetPower(ships)}</span><span title="Upkeep a month, from a depot in its system or one lane away">⚙${fleetUpkeep(ships)}</span>`}<span class="zero">${esc(where)}</span></div>`;
  if (legs.length) html += `<div class="froute">${legs.map((l, i) => `<span>${i ? "→" : "➤"} ${esc(sname(l.to))} <small>${months(l.arrive - ui.empire.month)}</small></span>`).join(" ")}</div>`;
  const seats = ships.filter((w) => classOf(w).hold), aboardAll = seats.reduce((t, w) => t + aboard(w), 0);
  if (seats.length) html += `<div class="fcargo" title="Seats taken on its transports. Troops board from your own land (a stack's ⬆) and come down with Unload or a drop">🪖${Math.round(aboardAll)}/${seats.reduce((t, w) => t + (classOf(w).hold ?? 0), 0)}${aboardAll ? troopMix(seats.reduce((m: Troops, w) => { for (const [k, v] of Object.entries(w.load?.troops ?? {})) m[k as keyof Troops] = (m[k as keyof Troops] ?? 0) + (v ?? 0); return m; }, {})) : ""}</div>`;
  const one = ui.ship !== null ? ships.find((w) => w.id === ui.ship) : undefined;
  if (one) html += `<div class="oship">${shipBody(one)}</div>`;
  if (flight) html += `<div class="shipbar"><span>🔋 ${Math.floor(flight.battery)}/${FLIGHT.battery} · +${flight.charge}/mo</span><i style="width:${Math.round((100 * flight.battery) / FLIGHT.battery)}%"></i></div>`;
  // the main verbs: in the planet view high or low orbit over this planet; stance and bombing cycle on a click
  const lift = ui.view === "planet" && ui.colony !== null && !ui.foreign && !flight ? layerButtons(f.id, ui.colony) : "";
  const st = STANCE_TEXT[stance], nextSt = STANCE_TEXT[STANCES[(STANCES.indexOf(stance) + 1) % STANCES.length]];
  const bomb = bombardOf(f), nextB = BOMBARDS[(BOMBARDS.indexOf(bomb) + 1) % BOMBARDS.length];
  html += `<div class="row fverbs">${lift}`
    + (settler ? "" : obtn(`data-fleetstance="${f.id}"`, `${st.icon} ${st.name}`, null, `${st.name}: ${st.tip}. Click: ${nextSt.name}`)
    + obtn(`data-fleetbomb="${f.id}" data-bomb="${nextB}"`, BOMB_TEXT[bomb].icon, null, `Bombing: ${BOMB_TEXT[bomb].name}. ${BOMB_TEXT[bomb].tip}. Click: ${BOMB_TEXT[nextB].name}`))
    + obtn(`data-fleetreturn="${f.id}"`, "⌂", ret, "Return: back to the nearest home system to repair, and hold there")
    + (knowsJump(ui.empire) ? obtn(`data-fleetjump="${f.id}"`, "⛽ Jump", ms.some(jumping) ? "Under way: it can jump once it is in orbit" : fuel ? null : `No jump fuel in your depots at ${sname(lead.at)}`, `Jump without a gate: then right-click a system, however far, and it is there in ${JUMP.charge} month. Burns ${jumpFuel(ui.empire.galaxy, 0, laneNeighbours(ui.empire.galaxy, 0)[0], ms)} fuel a lane, ${fuel} at hand here`, ui.jumping) : "")
    + obtn(`data-fleetstop="${f.id}"`, "■ Stop", f.order.kind === "hold" && !(f.route ?? []).length && !(settler && jumping(lead)) ? "Nothing to stop" : null, settler ? "Call it off: back to the world it left" : "Drop its orders and waypoints, it holds once this leg is over")
    + `</div>`
    + moreRow(`fleet:${f.id}`, `<span class="zero" title="Rename">✎</span><input id="fn-op-${f.id}" class="fname" data-fleetname="${f.id}" value="${esc(f.name)}" maxlength="${FLEET.nameMax}" title="Rename">`
      + obtn(`data-fleetmergehere="${f.id}"`, `⇉ Merge${beside.length ? ` ${beside.length}` : ""}`, beside.length ? null : "No other fleet of yours parked in this system", `Merge ${beside.map((b) => b.name).join(", ")} into this fleet`)
      + obtn(`data-fleetsplit="${f.id}"`, "✂ Split", split, "Split off the most damaged half as a new fleet")
      + (settler ? "" : obtn(`data-fleetreinforce="${f.id}"`, "＋ Reinforce", null, f.reinforce ? "New warships join this fleet. Click to stop" : "New warships join this fleet", !!f.reinforce))
      + (others.length ? `<select id="fm-${f.id}" data-fleetmerge="${f.id}" title="Merge this fleet into another (ships elsewhere fly over)"><option value="">⇢ Merge into…</option>${others.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select>` : ""));
  return html;
}

/** The Zoom to button of a menu: the camera goes to the thing (see zoomTo in input.ts; Z does the same). */
export const ZOOM_BTN = (what: string) => `<button class="zoomto" data-zoomto="${what}" title="Zoom to it (Z)">⌖ Zoom to</button>`;
const SHIP_ICON: Record<string, string> = { frigate: "▸", cruiser: "◆", battleship: "■", transport: "▭", colony: "▲", miner: "⛏", probe: "🛰" };

/** One warship, opened inside its fleet: what it is (its class in the tip), its hull and guns, and what can be done
 *  with it alone. Orders on the maps go to its fleet: Detach first to send it alone. */
function shipBody(w: Warship) {
  const c = classOf(w);
  const where = jumping(w) ? `${w.jump ? "jump " : ""}⇢ ${pname(w.dest ?? pid(w.to!, 0))} · ${months((w.arrive ?? 0) - ui.empire.month)}` : `${pname(overPlanet(w))} ${LAYERS[layerOf(w)].short.toLowerCase()}${w.slot !== undefined ? ` #${w.slot + 1}` : ""}`;
  const detach = checkDetach(ui.empire, w.id), scrap = checkScrap(ui.empire, w.id), into = fleetsForShip(ui.empire, w.id);
  const armed = ui.scrapArm === w.id;
  return `<div class="row ptitle"><b title="${esc(c.desc)}">${SHIP_ICON[c.id] ?? "▸"} ${esc(shipName(w))}${w.joining ? "…" : ""}</b>${ZOOM_BTN(`ship:${w.id}`)}<button class="ib" data-shipclose="${w.id}" title="Back to the fleet">✕</button></div>`
    + `<div class="fstats"><span title="Hull left of full">✚${w.hp}/${maxHp(w)}</span><span title="Guns">⚔${c.attack}</span><span title="Upkeep a month">⚙${c.upkeep.alloys ?? 0}</span><span class="zero">${esc(where)}</span></div>`
    + `<div class="row fbtns">`
    + obtn(`data-shipdetach="${w.id}"`, "⇱ Detach", detach, "Leave the fleet: this ship becomes a fleet of its own, holding here. Orders on the maps go to its fleet, so detach it to send it alone")
    + (into.length ? `<select id="shipto-sel" data-shipto="${w.id}" title="Move it into another fleet parked here"><option value="">⇢ Fleet…</option>${into.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>` : "")
    + obtn(`data-shipscrap="${w.id}"`, armed ? "✖ Sure?" : "✖", scrap, armed ? "Scrap it now: no refund" : "Scrap: take it out of service, no refund, no more upkeep", armed)
    + `</div>`;
}
/** One of your civilian ships under way, opened under its row: what it carries, from where to where. */
function civBody(f: Flight) {
  const left = Math.max(0, f.arrive - ui.empire.month), done = Math.round(progress(ui.empire, f) * 100);
  const from = f.kind === "survey" ? sname(sysOf(f.from)) : pname(f.from), to = f.kind === "survey" ? sname(sysOf(f.to)) : pname(f.to);
  const hull = f.hull === undefined ? undefined : ui.empire.hulls.find((h) => h.id === f.hull);
  let html = `<div class="row ptitle"><span class="fwhere">${esc(from)} → ${esc(to)} · ${months(left)} · ${done}%</span>${ZOOM_BTN(`civ:${civKey(f)}`)}</div>`;
  if (f.cargo) html += `<div class="fcargo">${f.cargo.amount} ${RES_SHORT[f.cargo.resource]} aboard</div>`;
  if (hull) html += `<div class="shipdesc">${hullDef(hull).name} ${hull.id}, hold ${hullDef(hull).hold}, docks at ${esc(pname(hull.home))}${f.route !== undefined ? " · on a freight route" : " · balancing depots"}</div>`;
  return html;
}

/** The Jump button of a ship in no fleet (a mining ship, a drone): then its next order to another system is a jump. */
export function jumpBtn(w: Warship): string {
  if (!knowsJump(ui.empire)) return "";
  const fuel = Math.floor(fuelIn(ui.empire.colonies, w.at));
  return obtn(`data-fleetjump="ship"`, "⛽ Jump", jumping(w) ? "Under way: it can jump once it is in orbit" : fuel ? null : `No jump fuel in your depots at ${sname(w.at)}`,
    `Jump without a gate: its next order to another system takes ${JUMP.charge} month. Burns ${classOf(w).fuel} fuel a lane, ${fuel} at hand here`, ui.jumping);
}

/** The picked survey drone: its battery, its height, and how to send it. */
function probeBody(d: Probe, w: Warship) {
  const pct = Math.round((100 * d.ship.battery) / FLIGHT.battery);
  const alt = (low: boolean, label: string) => `<button data-probealt="${d.id}:${low ? "low" : "high"}" class="${d.ship.low === low ? "on" : ""}">${label}</button>`;
  return `<div class="row ptitle"><span class="fwhere">${jumping(w) ? `${esc(pname(d.planet))} → ${esc(pname(headedFor(w)))}` : `Over ${esc(pname(d.planet))}`}</span><span class="fstats"><span title="Hull left of full. No guns: pick a fleet and right-click this drone to escort it">✚${w.hp}/${maxHp(w)}</span></span>${ZOOM_BTN(`civ:probe:${d.id}`)}</div>`
    + `<div class="shipbar"><span>🔋 ${Math.floor(d.ship.battery)}/${FLIGHT.battery} · +${d.ship.charge}/mo</span><i style="width:${pct}%"></i></div>`
    + `<div class="row fbtns">${alt(false, "High orbit")}${alt(true, "Low orbit")}${jumpBtn(w)}</div>`
    + `<div class="shipdesc">High orbit surveys the surface, low orbit scans underground. Right-click a block to fly there, a planet on the system map to fly on</div>`;
}

/** The picked army: its troops and strength, the main verbs (drop, or unload onto a block / into the garrison) and the fleets carrying it. */
function armyBody(a: ArmyRow) {
  const l = a.lander!, p = a.planet, fs = carriersOf(p);
  let html = `<div class="row ptitle"><span class="fstats"><span title="${unitText(l)}, aboard ${l.ships.length} transport${l.ships.length > 1 ? "s" : ""}">${unitChips(l)}</span><span title="Ground strength">◆${Math.round(strength(l))}</span></span>${ZOOM_BTN(`army:${p}`)}</div>`;
  if (exposedAt(ui.empire, p)) html += `<div class="neg fcargo" title="Enemy warships here and none of yours: they shoot the transports once your warships are gone">⚠ unescorted</div>`;
  let verbs = "";
  if (enemyColony(p)) {
    verbs += l.drop !== undefined ? `<button data-dropcancel="${p}" class="on" title="Dropping on block ${l.drop + 1} next month. Click to call it off">⬇ ${l.drop + 1} ✕</button>`
      : `<button data-droppick="${p}" class="${ui.drop === p ? "on" : ""}" title="${ui.drop === p ? "Click a block on the ring (Esc to stop)" : "Pick the block to drop on"}">⬇ Drop</button>`;
  } else if (ownColony(p)) {
    const g = checkUnload(ui.empire, p, null);
    verbs += obtn(`data-droppick="${p}"`, ui.drop === p ? "⬇ Pick a block" : "⬇ Unload", g, ui.drop === p ? "Click a block of yours (Esc to stop)" : "Pick a block of yours: they land there as troops you can march")
      + obtn(`data-unload="${p}"`, "⌂ Garrison", g, "They come down into the garrison here");
  }
  verbs += fs.map((f) => `<button data-fleetcard="${f.id}" title="Its transports: pick the fleet. Right-click a planet or system with the army picked to send them; merge warships in to escort them">⛴ ${esc(f.name)}</button>`).join("");
  html += `<div class="row fverbs">${verbs}</div>`;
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
    const lead = members(ws(), f.id)[0];
    plannedLegs(ui.empire, f.id).forEach((l, i) => {
      const course = i ? undefined : courses.get(f.id), pts = course ?? l.path.map(at); // (under way: from where it is now)
      // a tick at each system passed on the way, the stop itself a ring with the ETA
      out += `<path class="plan-line" d="${d(pts)}"/>` + (course ? [] : l.path.slice(1, -1)).map((p) => `<circle class="plan-tick" cx="${at(p)[0].toFixed(1)}" cy="${at(p)[1].toFixed(1)}" r="4"/>`).join("") + `<circle class="plan-stop" cx="${pts[pts.length - 1][0].toFixed(1)}" cy="${pts[pts.length - 1][1].toFixed(1)}" r="6"/>`
        + label(at(l.to), months(l.arrive - ui.empire.month));
    });
    const h = ui.hoverSys;
    if (h !== null && ui.empire.known.includes(h)) {
      const from = ui.shift ? endOf(ui.empire, f.id) : (lead?.to ?? lead?.at ?? h);
      const why = checkSendFleet(ui.empire, f.id, h), spot = lead?.flying ? spots.get(f.id) : undefined;
      if (ui.jumping && lead && h !== lead.at) {
        const no = checkJump(ui.empire, f.id, h);
        out += `<path class="plan-ghost jump ${no ? "bad" : ""}" d="${d([at(lead.at), at(h)])}"/>` + label(at(h), no ?? `${jumpFuel(ui.empire.galaxy, lead.at, h, members(ws(), f.id))} fuel · ${months(JUMP.charge)}`, no ? "bad" : "ghost");
      } else if (spot && !ui.shift) {
        out += `<path class="plan-ghost ${why ? "bad" : ""}" d="${d([spot, at(h)])}"/>` + label(at(h), why ?? months(etaTo(ui.empire, f.id, h)), why ? "bad" : "ghost");
      } else if (h !== from) {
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
      const to = armyTarget(h), fs = carriersOf(p);
      const why = !fs.length ? "Its transports are in no fleet" : fs.map((x) => checkSendFleet(ui.empire, x.id, h)).find((x) => x) ?? null;
      const path = pathBetween(ui.empire.galaxy, sysOf(p), h);
      if (path.length) out += `<path class="plan-ghost ${why ? "bad" : ""}" d="${d(path.map(at))}"/>`;
      out += label(at(h), why ?? `🪖 ${pname(to)} · ${months(Math.max(...fs.map((x) => etaTo(ui.empire, x.id, h) || 0)))}`, why ? "bad" : "ghost");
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
  if (leg && !(lead.flying && lead.at === s && !spots.has(f.id))) { // (not once it has left this system)
    const next = leg.path[leg.path.indexOf(s) + 1], edge = jumpXY(s, next);
    const from: [number, number] = spots.get(f.id) ?? (lead.at === s && !lead.flying ? planetPos(idxOf(overPlanet(lead))) : [CX, CY]);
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
