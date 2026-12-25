// Mouse, keyboard and button input, plus the cursor tooltip.
import { blockClimate, sealName, sealOf } from "../rules/climate.ts";
import { DEPOT, FLIGHT, SHIP_CLASS_IDS, SHIP_CLASSES, TERRAIN_ACTIONS } from "../rules/data.ts";
import { buildingsOn, districtName, mateOf, actionName, cancelOrder, moveOrder, order, planOf, setLift, setPlan, setPower, setShares, DEPOT_GOODS, BUILDING_BY_ID, check, picksSpec, goalReached, CLASS_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, ORBITAL_BY_ID, preview, ringDist, siteOf, scanOf, speedOf, sweepCost, TECH_BY_ID, TERRAIN_BY_ID, setRepair } from "../rules/engine.ts";
import { BOMBARDS } from "../rules/berths.ts";
import type { Bombard } from "../rules/berths.ts";
import { checkDetach, checkScrap, checkTransfer, detachShip, scrapShip, shipName, transferShip, checkMerge, checkOrder, checkReturn, checkSendFleet, checkSplit, leadOf, mergeFleets, mergeHere, orderFleet, renameFleet, returnToBase, sendFleet, setBombard, setReinforce, setStance, splitFleet, STANCES, stanceOf } from "../rules/navy.ts";
import type { Order, Stance } from "../rules/navy.ts";
import { buildDrone, buildGate, checkBuildGate, checkBuildDrone, droneGoal, buildMiner, buildRing, cancelYard, moveYard, checkMinerJob, checkBuildMiner, minerShip, orderMinerShip, checkBuildRing, recallFromBelt, sendMiner, checkBoard, boardGarrison, callTransports, checkBoardGarrison, checkCallTransports, checkLandFleet, checkUnload, landFleet, unload } from "../rules/empire.ts";
import { attackFleet, carriersOf, commandTo, escortShip, pickArmy, pickCiv, pickFleet, pickGarrison, pickMiner, pickShip, refreshPlan, showForces } from "./command.ts";
import { minerName } from "./mining.ts";
import { focusOn } from "./camera.ts";
import { civByKey, pickedProbe, pickedScout, shipTo } from "./fleet.ts";
import { systemXY } from "./galaxy.ts";
import { aboard, armed, fleetTime, isColonyShip, jumping, layerOf, overPlanet } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { buildWarship, checkBuildWarship, checkDeclare, checkDrop, enemyOn, checkPeace, checkTribute, declareWar, payTribute, dropOdds, offerPeace, orderDrop } from "../rules/empire.ts";
import { addRoute, buildShip, colonyOn, checkBuildShip, checkRoute, checkSend, checkSurvey, removeRoute, sendShip, setPact, setPriority, survey, checkPact, travelTime, buildFreighter, checkBuildFreighter, HULL_BY_ID } from "../rules/empire.ts";
import { openResearch } from "./research.ts";
import { quote } from "../rules/trade.ts";
import { idxOf, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import type { Route } from "../rules/logistics.ts";
import { OUTPUTS } from "../rules/types.ts";
import type { Action, Layer, Resource, UnitId } from "../rules/types.ts";
import type { SplitHow } from "../rules/ground.ts";
import { checkWin, feedback, orderFeedback, reject } from "./feedback.ts";
import { closeMenu, damageLine, menuAction, menuClick, menuEl, openMenu } from "./menu.ts";
import { copyLog, ring, sfx, shake, toast, toastLog, toggleMute } from "./fx.ts";
import { HOTKEYS, render, renderNewGame, TOOL_TEXT, toolKey } from "./render.ts";
import { actionFor, clockRuns, resetEmpire, SIDE_TABS, rewind, rewindPoint, sameTarget, save, saveArt, ui, viewable } from "./state.ts";
import { checkMove, checkRecruit, mergeStacks, muster, recruit, cancelRecruit, TROOP_BY_ID, musterSite, orderMove, setLevy, splitStack, standDown } from "../rules/ground.ts";
import { moveHint, pickedStack } from "./ground.ts";
import { checkProbeFly, checkProbeTo, droneShip, flyProbe, landed, probeHeight, sendProbe, withColony } from "../rules/empire.ts";
import { elementOf } from "./target.ts";
import type { BlockTool, GalaxyTab, SideTab, Target, Tool } from "./state.ts";
import type { Probe } from "../rules/probes.ts";
import { className, planetColor, planetPos, drawnR, STAR_BY_ID } from "./system.ts";
import { toggleNav } from "./nav.ts";
import { alerts } from "./alerts.ts";
import { tipProvider } from "./tip.ts";
import { tileArt } from "./pixel.ts";
import { blockLinkLines, linkChangeHtml, skyLinkLines, slotLinkLines } from "./links.ts";
import { holderName } from "./war.ts";
import { jobName, slipNote } from "./slipways.ts";
import { economy } from "../rules/engine.ts";
import type { Economy } from "../rules/engine.ts";
import { $, CX, CY, galaxySvg, layerAt, ORBIT_R0, ORBIT_STEP, orbitUnder, RES_SHORT, signed, svg, sysSvg } from "./util.ts";

// ------------------------------------------------------------------ tooltip
export function toolName(t: NonNullable<Tool>) {
  if (t.kind === "district") return DISTRICT_BY_ID[t.id].name;
  if (t.kind === "building") return BUILDING_BY_ID[t.id].name;
  if (t.kind === "orbital") return ORBITAL_BY_ID[t.id].name;
  if (t.kind === "terrain") return TERRAIN_ACTIONS.find((x) => x.id === t.id)!.name;
  return TOOL_TEXT[t.kind][0];
}
/** The hovered block drawn upright beside its lines. */
const withArt = (i: number, html: string) => { const art = tileArt(i); return art ? `<div class="tiprow"><img class="tileart" src="${art}" alt=""><div>${html}</div></div>` : html; };
export function tipHtml(): string {
  if (!ui.hover) return "";
  const a = actionFor(ui.tool, ui.hover);
  if (a && ui.tool) {
    const why = check(ui.state, a);
    if (why) return `<b class="neg">✗ ${toolName(ui.tool)}</b><div>${why}</div>`;
    if (a.kind === "scan") return `<b class="pos">✓ ${toolName(ui.tool)}</b><div>${revealText(a)}</div><div class="zero">click to scan</div>`;
    if (a.kind === "fly" && ui.state.ship) {
      const sh = ui.state.ship, there = a.block === sh.at, fly = there ? 0 : Math.max(1, Math.ceil(ringDist(ui.state.blocks.length, sh.at, a.block) / speedOf(sh)));
      const down = a.land ? FLIGHT.descent[sh.low ? 0 : 1] : 0, mo = fly + down;
      const how = there && a.land ? "coming down from " + (sh.low ? "low" : "high") + " orbit" : `${sh.low ? "deep scanning right under it" : "surveying the surface it passes"} (${sweepCost(sh)}🔋 a new block)${down ? `, then ${down} to come down` : ""}`;
      return `<b class="pos">✓ ${a.land ? (there ? "Land here" : "Fly there and land") : "Fly there"}</b><div>${mo} month${mo === 1 ? "" : "s"}, ${how}</div><div class="zero">click (or right-click) to go</div>`;
    }
    if (a.kind === "extend") return `<b class="pos">✓ ${toolName(ui.tool)}</b><div>New segments after block ${a.block + 1} and block ${mateOf(ui.state.blocks.length, a.block) + 1}</div><div class="zero">click to order it</div>`;
    const p = ui.state.phase === "colony" ? preview(ui.state, a) : null;
    const delta = p ? OUTPUTS.filter((k) => Math.abs(p[k]) >= 0.05).map((k) => `${signed(p[k])} ${RES_SHORT[k]}`).join(" ") : "";
    const scan = revealText(a);
    const links = ui.state.phase === "colony" ? linkChangeHtml(ui.state, a) : "";
    return `<b class="pos">✓ ${toolName(ui.tool)}</b>${delta ? `<div>${delta} /mo</div>` : ""}${links}${scan ? `<div>${scan}</div>` : ""}<div class="zero">click to do it</div>`;
  }
  if (ui.hover.level !== undefined) { const id = ui.state.orbit[ui.hover.block][ui.hover.level]; return id ? `<b>${ORBITAL_BY_ID[id].name}</b>` : ""; }
  const b = ui.state.blocks[ui.hover.block];
  if (b.vision === 0) return `<b>Block ${ui.hover.block + 1}</b><div class="zero">unknown</div>`;
  const parts = [TERRAIN_BY_ID[b.terrain].name + (b.height ? ` h${b.height}` : ""), blockClimate(ui.state, b), b.vision >= 2 && b.deposit !== "none" ? DEPOSIT_BY_ID[b.deposit].name : "",
    b.district ? (sealName(sealOf(ui.state.blocks, ui.hover.block, ui.state.climate)) || districtName(b)) + (b.district === "city" ? ` L${b.level}` : "") : "", ...buildingsOn(b).map((id) => BUILDING_BY_ID[id].name)].filter(Boolean);
  const keep = b.owned && !b.district ? (TERRAIN_BY_ID[b.terrain].keep ?? []).filter((k) => !k.tech || ui.state.techs.includes(k.tech)).map((k) => k.desc).join(", ") : "";
  return `<b>Block ${ui.hover.block + 1}${b.owned ? "" : " · wild"}</b><div>${parts.join(" · ")}</div>${keep ? `<div class="pos">${keep}</div>` : ""}`;
}
const ecoMemo = new WeakMap<object, Economy>();
const ecoOf = (st: typeof ui.state) => { let e = ecoMemo.get(st.blocks); if (!e) ecoMemo.set(st.blocks, (e = economy(st))); return e; };
/** A block's or orbital's own monthly yield, numbers first. */
function yieldLine(y: Partial<Record<string, number>> | undefined) {
  return y ? OUTPUTS.filter((k) => Math.abs(y[k] ?? 0) >= 0.05).map((k) => `${signed(y[k]!)}${RES_SHORT[k]}`).join(" ") : "";
}
// the ring: what the cursor is over, or what the armed tool would do there (no delay)
tipProvider({
  match: (el) => (ui.hover && el.closest("#planet") ? svg : null),
  html: () => {
    let html = tipHtml();
    const h = ui.hover;
    if (h && ui.drop !== null && ui.drop === ui.colony && h.level === undefined && !enemyOn(ui.empire, "player", ui.drop)) {
      const why = checkUnload(ui.empire, ui.drop, h.block);
      return `<b>Block ${h.block + 1}</b>` + (why ? `<div class="neg">${why}</div>` : `<div class="pos">⬇ Unload here: they land as troops you can march</div>`);
    }
    if (h && ui.drop !== null && ui.drop === ui.colony && h.level === undefined) {
      const why = checkDrop(ui.empire, ui.drop, h.block);
      return `<b>Block ${h.block + 1}</b>` + (why ? `<div class="neg">${why}</div>` : `<div class="pos">⬇ Drop here: about ${Math.round(dropOdds(ui.empire, ui.drop).share * 100)}% of the pods shot down</div>`);
    }
    if (h && h.level === undefined && !ui.tool && pickedStack()) return `<b>Block ${h.block + 1}</b>${moveHint(h.block).html}`;
    if (h && ui.menu && !ui.tool && sameTarget(ui.menu.target, h)) return ""; // its menu is open and tells it all
    if (!html || !h || ui.tool || ui.state.phase !== "colony") return html;
    const eco = ecoOf(ui.state);
    if (h.level !== undefined) { const y = yieldLine(eco.orbit[h.block]?.[h.level]?.yield); return html + (y ? `<div>${y}</div>` : "") + slotLinkLines(eco.orbitSynergies, { block: h.block, level: h.level }).join("") + skyLinkLines(eco.skyLinks, h.block, h.level).join(""); }
    const b = ui.state.blocks[h.block], t = TERRAIN_BY_ID[b.terrain], y = b.vision ? yieldLine(eco.blocks[h.block]?.yield) : "";
    if (y) html += `<div>${y}</div>`;
    html += blockLinkLines(eco.synergies, h.block).join("") + skyLinkLines(eco.skyLinks, h.block).join("");
    // buildable or not, said plainly (Tijmen 2026-12-12): what open ground takes, or why nothing can go here
    const site = siteOf(ui.state, h.block);
    if (site?.open.length) html += `<div class="pos">Open ground: ${site.open.map((d) => DISTRICT_BY_ID[d].name).join(", ")}</div>`;
    else if (site) html += `<div class="neg">✗ ${site.why}</div>`;
    else if (b.vision && t.blocker && !b.district) html += `<div class="zero">${t.blocker}</div>`;
    if (b.vision && !b.owned && !b.holder) html += `<div class="zero">Outside your borders: only a new city can go here</div>`;
    if (b.holder) html += `<div class="neg">Held by ${holderName(b.holder)}</div>`;
    html += damageLine(ui.state, h.block);
    return withArt(h.block, html);
  },
  delay: 0,
});

// ------------------------------------------------------------------ the depot share bar: drag a knob between two goods
document.addEventListener("pointerdown", (ev) => {
  const knob = (ev.target as Element).closest?.<HTMLElement>("[data-knob]");
  const bar = knob?.closest<HTMLElement>("[data-sharebar]");
  if (!knob || !bar) return;
  ev.preventDefault();
  const i = Number(knob.dataset.knob), shares = bar.dataset.sharebar!.split(",").map(Number);
  // the knobs sit at the running totals; the last good takes the rest of the bar
  const cuts = shares.slice(0, -1).map((_, j) => shares.slice(0, j + 1).reduce((t, v) => t + v, 0));
  const step = DEPOT.shareStep;
  bar.classList.add("dragging");
  knob.setPointerCapture(ev.pointerId);
  const draw = () => {
    const edges = [0, ...cuts, 100];
    DEPOT_GOODS.forEach((k, j) => {
      const seg = bar.querySelector<HTMLElement>(`[data-seg="${k}"]`), w = edges[j + 1] - edges[j];
      if (seg) { seg.style.left = `${edges[j]}%`; seg.style.width = `${w}%`; }
      const pct = document.querySelector<HTMLElement>(`[data-sharepct="${k}"]`);
      if (pct) pct.textContent = `${w}%`;
    });
    bar.querySelectorAll<HTMLElement>("[data-knob]").forEach((el, j) => (el.style.left = `${cuts[j]}%`));
  };
  const move = (e: PointerEvent) => {
    const r = bar.getBoundingClientRect(), x = Math.round((((e.clientX - r.left) / r.width) * 100) / step) * step;
    cuts[i] = Math.max(i ? cuts[i - 1] : 0, Math.min(i < cuts.length - 1 ? cuts[i + 1] : 100, x));
    draw();
  };
  const up = () => {
    knob.removeEventListener("pointermove", move); knob.removeEventListener("pointerup", up); knob.removeEventListener("pointercancel", up);
    bar.classList.remove("dragging");
    const edges = [0, ...cuts, 100];
    ui.state = setShares(ui.state, Object.fromEntries(DEPOT_GOODS.map((k, j) => [k, edges[j + 1] - edges[j]])));
    save(); sfx.click(); render();
  };
  knob.addEventListener("pointermove", move); knob.addEventListener("pointerup", up); knob.addEventListener("pointercancel", up);
});

// ------------------------------------------------------------------ fleet names and merges (inputs, not buttons)
document.addEventListener("change", (ev) => {
  const t = ev.target as HTMLInputElement | HTMLSelectElement;
  if (t.dataset.fleetname) { ui.empire = renameFleet(ui.empire, Number(t.dataset.fleetname), t.value); t.blur(); save(); render(); }
  else if (t.dataset.fleetmerge && t.value) {
    const from = Number(t.dataset.fleetmerge), into = Number(t.value), why = checkMerge(ui.empire, into, from);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = mergeFleets(ui.empire, into, from); if (ui.fleet === from) ui.fleet = into; save(); sfx.click(); render(); }
  }
  else if (t.dataset.minerhome) { const v = Number(t.value); minerOrder(Number(t.dataset.minerhome), { home: v < 0 ? null : v }); t.blur(); render(); }
  else if (t.dataset.shipto && t.value) {
    const ship = Number(t.dataset.shipto), into = Number(t.value), why = checkTransfer(ui.empire, ship, into);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = transferShip(ui.empire, ship, into); pickShip(ship); save(); sfx.click(); toast(`⇢ ${shipLabel(ship)} joined ${ui.empire.navy.find((f) => f.id === into)?.name ?? "the fleet"}`, "info"); }
    t.blur(); render();
  }
});
// Shift held: the move preview on the galaxy map shows a waypoint after the queued ones
const shiftTo = (on: boolean) => { if (ui.shift !== on) { ui.shift = on; refreshPlan(); } };
document.addEventListener("keydown", (e) => shiftTo(e.shiftKey));
document.addEventListener("keyup", (e) => shiftTo(e.shiftKey));
document.addEventListener("keydown", (ev) => { const t = ev.target as HTMLInputElement; if (t.dataset?.fleetname && ev.key === "Enter") t.blur(); }, true);

// ------------------------------------------------------------------ input
export function targetOf(e: Event): Target | null {
  const el = e.target as Element;
  const g = el.closest("[data-i]");
  if (g) return { block: Number(g.getAttribute("data-i")) };
  const s = el.closest("[data-pip]");
  if (s) { const [block, level] = s.getAttribute("data-pip")!.split("-").map(Number); return { block, level }; }
  return null;
}
export function doAction(a: Action) {
  act(a);
}
function act(a: Action) {
  const before = ui.state;
  ui.state = order(ui.state, a); save();
  if (ui.state.queue.length > before.queue.length) orderFeedback(before, ui.state, a);
  else feedback(before, ui.state, a);
  // the battery can't take another satellite, or the ship is off to land: back to flying it
  if ((a.kind === "scan" && (ui.state.ship?.battery ?? 0) < FLIGHT.satellite) || (a.kind === "fly" && a.land)) ui.tool = { kind: "fly" };
  if (a.kind === "land" || a.kind === "extend") ui.tool = null;
  checkWin();
}
/** What right-click flies on the planet in view: the picked survey drone over it, else the colony ship scouting it. */
function flier(): { drone: Probe | null } | null {
  if (ui.view !== "planet" || ui.colony === null || ui.drop !== null || (ui.fleet !== null && pickedScout() !== ui.colony) || ui.army !== null || pickedStack()) return null;
  const drone = pickedProbe();
  const dw = drone && droneShip(ui.empire, drone);
  if (drone && dw && !jumping(dw) && drone.planet === ui.colony) return { drone };
  return ui.state.phase === "orbit" && ui.state.ship && !ui.foreign ? { drone: null } : null;
}
/** The orbit spot under the mouse (svg coordinates). */
function orbitSpot(e: MouseEvent) {
  const m = svg.getScreenCTM(), p = m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null;
  return p ? orbitUnder(p.x, p.y, ui.state.blocks.length) : null;
}
svg.addEventListener("mousemove", (e) => {
  const t = targetOf(e), oh = flier() ? orbitSpot(e) : null;
  const moved = JSON.stringify(oh) !== JSON.stringify(ui.orbitHover);
  if (!sameTarget(t, ui.hover) || moved) { ui.hover = t; ui.orbitHover = oh; render(); }
});
svg.addEventListener("mouseleave", () => { ui.hover = null; ui.orbitHover = null; render(); });
svg.addEventListener("click", (e) => {
  if (goContext(e)) return;
  // a click on your colony ship or a survey drone in orbit picks it
  const orb = (e.target as Element).closest("[data-orbiter]");
  if (orb && ui.drop === null) {
    closeMenu();
    const k = orb.getAttribute("data-civ"), fleet = Number(orb.getAttribute("data-scout"));
    if (k ? ui.civ === k : pickedScout() === ui.colony) pickFleet(null); else if (k) pickCiv(k); else pickFleet(fleet);
    sfx.click(); render(); return;
  }
  // a click on your warships in orbit picks one (again: the next one in the same stack)
  const sh = (e.target as Element).closest("[data-ship]");
  if (sh && !ui.tool && ui.drop === null) {
    const ids = sh.getAttribute("data-ship")!.split(",").map(Number), i = ui.ship === null ? -1 : ids.indexOf(ui.ship);
    closeMenu(); pickShip(ids[(i + 1) % ids.length]); sfx.click(); render(); return;
  }
  // and your mining ships working or resting over the planet
  if (!ui.tool && ui.drop === null && (e.target as Element).closest("[data-miner]")) { closeMenu(); clickMiner(e); return; }
  // a click on one of your ground stacks picks it (again: lets go)
  const chip = (e.target as Element).closest("[data-stack]");
  if (chip && !ui.foreign && ui.drop === null && !ui.tool) { const id = Number(chip.getAttribute("data-stack")); ui.stack = ui.stack === id ? null : id; if (ui.stack !== null) showForces("armies"); closeMenu(); sfx.click(); render(); return; }
  const t = targetOf(e);
  if (!t) { ui.pinned = null; closeMenu(); render(); return; }
  if (ui.drop !== null && ui.drop === ui.colony && t.level === undefined && !enemyOn(ui.empire, "player", ui.drop)) {
    // picking where troops aboard transports land on your own colony
    const why = checkUnload(ui.empire, ui.drop, t.block);
    if (why) { reject(t, why); sfx.error(); }
    else {
      const p = ui.drop;
      ui.empire = unload(ui.empire, p, t.block); ui.drop = null; ui.army = null; save(); sfx.build();
      const now = !ui.empire.warships.some((w) => w.drop === t.block && aboard(w) > 0 && overPlanet(w) === p);
      toast(now ? `⬇ Troops unloaded on block ${t.block + 1}` : `⬇ Troops land on block ${t.block + 1} once the transports are in low orbit over it`, "good");
    }
    render(); return;
  }
  if (ui.drop !== null && ui.drop === ui.colony && t.level === undefined) {
    // picking where waiting troops come down
    const why = checkDrop(ui.empire, ui.drop, t.block);
    if (why) { reject(t, why); sfx.error(); }
    else { ui.empire = orderDrop(ui.empire, ui.drop, t.block); ui.drop = null; save(); sfx.build(); toast(`⬇ Troops drop on block ${t.block + 1} next month`, "good"); }
    render(); return;
  }
  if (ui.foreign) { ui.pinned = t.level === undefined ? t : null; render(); return; } // a rival's planet: look only
  if (!ui.tool && ui.state.phase === "colony") {
    // no tool armed: open the context menu for this block or orbit slot (a second click on the same spot closes it)
    if (ui.menu && sameTarget(ui.menu.target, t)) closeMenu(); else { openMenu(t, e.clientX, e.clientY); sfx.click(); }
    render();
    return;
  }
  const a = actionFor(ui.tool, t);
  const why = a ? check(ui.state, a) : null;
  // a city's level 3 is a choice: its cards, not a refusal
  if (a?.kind === "upgrade" && why && picksSpec(ui.state.blocks[t.block])) { ui.tool = null; openMenu(t, e.clientX, e.clientY); sfx.click(); }
  else if (a && !why) doAction(a);
  else { if (a && why) reject(t, why); ui.pinned = t; }
  render();
});
svg.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  // a ground stack picked: right-click a block to send it there (its own block: stop)
  const picked = !ui.tool && ui.drop === null ? pickedStack() : null;
  const m0 = svg.getScreenCTM(), p0 = m0 ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m0.inverse()) : null;
  const inOrbit = !!p0 && Math.hypot(p0.x - CX, p0.y - CY) >= ORBIT_R0 - ORBIT_STEP / 2;
  if (picked) {
    const t = targetOf(e);
    // right-click orbit: the nearest transports with seats come, and the troops board when they get here
    if (ui.colony !== null && (t ? t.level !== undefined : inOrbit)) {
      const why = checkCallTransports(ui.empire, ui.colony, picked.id);
      if (why) { sfx.error(); toast(why, "bad"); }
      else {
        const before = !checkBoard(ui.empire, ui.colony, picked.id);
        ui.empire = callTransports(ui.empire, ui.colony, picked.id); ui.stack = null; save(); sfx.orbit();
        toast(before ? "⬆ Troops aboard the transports overhead" : "⬆ Transports on their way down to low orbit over the troops: they board when they get there", "good");
      }
    } else if (t && t.level === undefined) {
      const why = checkMove(ui.state, picked.id, t.block);
      if (why) { reject(t, why); sfx.error(); }
      else { ui.state = orderMove(ui.state, picked.id, t.block); save(); sfx.click(); }
    } else { ui.stack = null; }
    closeMenu(); render(); return;
  }
  // nothing else armed, a fleet or army picked: right-click the planet to send it here (a fleet into the orbit layer
  // under the mouse, high orbit when on the ground)
  // a fleet with troops aboard picked: right-click a block to land them there (your land: unload; enemy land: a drop)
  const ground = targetOf(e);
  if (!ui.tool && ui.drop === null && !ui.menu && ui.colony !== null && ui.fleet !== null && ground && ground.level === undefined
    && ui.empire.warships.some((w) => w.fleet === ui.fleet && aboard(w) > 0)) {
    const why = checkLandFleet(ui.empire, ui.fleet, ui.colony, ground.block);
    if (why) { reject(ground, why); sfx.error(); }
    else {
      ui.empire = landFleet(ui.empire, ui.fleet, ui.colony, ground.block); save(); sfx.build();
      const here = !ui.empire.warships.some((w) => w.fleet === ui.fleet && aboard(w) > 0);
      toast(here ? `⬇ Troops landed on block ${ground.block + 1}` : `⬇ Troops land on block ${ground.block + 1} once the fleet is in low orbit over it`, "good");
    }
    closeMenu(); render(); return;
  }
  // an army aboard picked (the Forces row): right-click a block to land it there, the same as its transport fleets
  if (!ui.tool && ui.drop === null && !ui.menu && ui.colony !== null && ui.army !== null && ground && ground.level === undefined) {
    const fs = carriersOf(ui.army), p = ui.colony;
    const why = !fs.length ? "Its transports are in no fleet" : fs.map((f) => checkLandFleet(ui.empire, f.id, p, ground.block)).find((x) => x) ?? null;
    if (why) { reject(ground, why); sfx.error(); }
    else {
      for (const f of fs) ui.empire = landFleet(ui.empire, f.id, p, ground.block);
      save(); sfx.build();
      const here = !ui.empire.warships.some((w) => fs.some((f) => f.id === w.fleet) && aboard(w) > 0);
      toast(here ? `⬇ Troops landed on block ${ground.block + 1}` : `⬇ Troops land on block ${ground.block + 1} once the transports are in low orbit over it`, "good");
      ui.army = null;
    }
    closeMenu(); render(); return;
  }
  if (!ui.tool && ui.drop === null && !ui.menu && ui.colony !== null && (ui.fleet !== null || ui.army !== null) && !flier()) {
    const m = svg.getScreenCTM(), p = m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : null;
    const layer: Layer = layerAt(p ? Math.hypot(p.x - CX, p.y - CY) : 0);
    // in low orbit, the tile under the mouse: the fleet's ships take the slots round it
    const n = ui.state.blocks.length, tile = p ? (((Math.round(((Math.atan2(p.y - CY, p.x - CX) - Math.PI) * n) / (2 * Math.PI)) % n) + n) % n) : undefined;
    commandTo(sysOf(ui.colony), ui.colony, layer, e.shiftKey, tile);
    render();
    return;
  }
  // the picked survey drone, or else the colony ship: right-click a block to fly there at its height, or a spot in
  // either orbit to fly there in that orbit (changing height on the way)
  const tgt = targetOf(e), f = flier(), spot = f ? orbitSpot(e) : null, block = spot?.block ?? tgt?.block;
  if (f && block !== undefined) {
    const to: Target = { block }, drone = f.drone;
    if (drone) {
      if (spot && (spot.layer === 0) !== drone.ship.low) ui.empire = probeHeight(ui.empire, drone.id, spot.layer === 0);
      const why = block === drone.ship.at ? null : checkProbeFly(ui.empire, drone.id, block);
      if (why) { reject(to, why); sfx.error(); } else { if (block !== drone.ship.at) ui.empire = flyProbe(ui.empire, drone.id, block); save(); sfx.click(); }
    } else {
      const sh = ui.state.ship!, high: Action | null = spot && (spot.layer === 0) !== sh.low ? { kind: "altitude", low: spot.layer === 0 } : null;
      const a: Action = { kind: "fly", block }, why = (high && check(ui.state, high)) || (block === sh.at && high ? null : check(ui.state, a));
      if (why) { if (sh.at !== block || high) { reject(to, why); sfx.error(); } }
      else { if (high) doAction(high); if (block !== sh.at) doAction(a); }
    }
    render(); return;
  }
  closeMenu(); ui.drop = null; ui.tool = ui.state.phase === "orbit" ? ui.tool : null; render();
});

// the context menu: hovering a choice previews it on the planet; clicking orders it (shift keeps it as the tool)
menuEl.addEventListener("mouseover", (e) => {
  const el = (e.target as Element).closest("[data-mi]");
  const a = el ? menuAction(Number(el.getAttribute("data-mi"))) : null;
  if (JSON.stringify(a) !== JSON.stringify(ui.preview)) { ui.preview = a; render(); }
});
menuEl.addEventListener("mouseleave", () => { if (ui.preview) { ui.preview = null; render(); } });
menuEl.addEventListener("click", (e) => {
  if (menuClick(e.target as Element)) { e.stopPropagation(); sfx.click(); render(); return; }
  const el = (e.target as Element).closest("[data-mi]");
  if (!el) return;
  e.stopPropagation();
  const a = menuAction(Number(el.getAttribute("data-mi")));
  if (!a || !("block" in a)) return;
  const why = check(ui.state, a);
  if (why) { reject({ block: a.block, level: a.kind === "orbital" || a.kind === "deorbit" ? a.layer : undefined }, why); return; }
  doAction(a);
  if (e.shiftKey) ui.tool = "id" in a ? ({ kind: a.kind, id: a.id } as NonNullable<Tool>) : ({ kind: a.kind } as NonNullable<Tool>);
  closeMenu();
  render();
});

export function pickTool(next: NonNullable<Tool>) {
  closeMenu();
  const same = ui.tool && toolKey(ui.tool) === toolKey(next);
  ui.tool = same && ui.state.phase === "colony" ? null : next;
  sfx.click();
}
document.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toUpperCase();
  if (k === "T") { openResearch(); render(); return; }
  if (ui.research) {
    if (e.key === "Escape") openResearch(false);
    else if (e.key === " ") { e.preventDefault(); if (clockRuns()) { ui.speed = ui.speed ? 0 : 1; sfx.click(); render(); } }
    else if (k === "M") { toast(toggleMute() ? "🔇 Sound off" : "🔊 Sound on"); render(); }
    return;
  }
  if (e.key === "Escape") {
    if (ui.help) ui.help = false; else if (ui.opts) ui.opts = false; else if (ui.tray) ui.tray = false; else if (ui.drop !== null) ui.drop = null;
    else if (ui.stack !== null) ui.stack = null;
    else if (ui.menu) closeMenu(); else if (ui.fleet !== null || ui.army !== null || ui.ship !== null || ui.civ !== null || ui.miner !== null || ui.garrison !== null) pickFleet(null); else goUp();
    render(); return;
  }
  if (e.key === "?" || (e.key === "/" && e.shiftKey)) { ui.help = !ui.help; render(); return; }
  if (k === "N") { ui.tray = !ui.tray; sfx.click(); render(); return; }
  if (k === "F") { cycleFleet(); render(); return; }
  if (k === "Z") { const what = zoomTarget(); if (what) { zoomTo(what); sfx.click(); render(); } return; }
  const tabKey = ["Q", "W", "E", "R", "Y"].indexOf(k);
  // the side panel's tabs: Q W E R (and Y, Trade on the galaxy map): Fleets on W, Forces on E, Freight on R in every view
  if (tabKey >= 0 && ui.view === "galaxy") { ui.gtab = (["factions", "fleets", "military", "freight", "trade"] as const)[tabKey]; sfx.click(); render(); return; }
  if (tabKey >= 0 && tabKey < 4 && ui.view === "planet" && ui.state.phase === "colony" && !ui.foreign) { ui.tab = SIDE_TABS[tabKey]; sfx.click(); render(); return; }
  if (tabKey >= 0 && tabKey <= 2 && ui.view === "planet") { ui.tab = SIDE_TABS[tabKey]; sfx.click(); render(); return; }
  if (tabKey >= 0 && tabKey <= 3 && ui.view === "system") { ui.tab = SIDE_TABS[tabKey]; sfx.click(); render(); return; }
  if (e.key === " ") { e.preventDefault(); if (clockRuns()) { ui.speed = ui.speed ? 0 : 1; sfx.click(); render(); } return; }
  if (e.key === "Tab" && ui.empire.colonies.length) { e.preventDefault(); cycleView(); render(); return; }
  if (k === "M") { toast(toggleMute() ? "🔇 Sound off" : "🔊 Sound on"); render(); return; }
  if (ui.view !== "planet") return;
  const drone = pickedProbe();
  if (k === "A" && drone) { ui.empire = probeHeight(ui.empire, drone.id, !drone.ship.low); save(); sfx.click(); render(); return; }
  if (k === "A" && ui.state.phase === "orbit" && ui.state.ship && !ui.foreign) { doAction({ kind: "altitude", low: !ui.state.ship.low }); render(); return; }
  const orbitKinds = ["land", "fly"];
  const hit = Object.entries(HOTKEYS).find(([key, v]) => v === k && orbitKinds.includes(key) === (ui.state.phase === "orbit"));
  if (!hit) return;
  const [kind, id] = hit[0].split(":");
  const next = (id ? { kind, id } : { kind }) as NonNullable<Tool>;
  const tech = id && kind === "district" ? DISTRICT_BY_ID[id].tech : undefined;
  if (tech && !ui.state.techs.includes(tech)) { sfx.error(); toast(`🔒 Needs ${TECH_BY_ID[tech].name}`, "bad"); return; }
  pickTool(next);
  render();
});
document.addEventListener("click", (e) => {
  const t = elementOf(e.target);
  if (!t) return;
  // a click anywhere outside a popover closes it
  if (ui.opts && !t.closest("#opts, [data-opts]")) { ui.opts = false; render(); }
  if (ui.tray && !t.closest("#tray, [data-tray]")) { ui.tray = false; render(); }
  const el = t.closest("button");
  if (!el) return;
  if (el.dataset.tool) {
    const k = el.dataset.tool as NonNullable<Tool>["kind"];
    const id = el.dataset.id;
    pickTool(k === "district" || k === "building" || k === "terrain" || k === "orbital" ? { kind: k, id: id! } : { kind: k as BlockTool });
  } else if (el.dataset.alt && ui.state.ship) { const low = el.dataset.alt === "low"; if (ui.state.ship.low !== low) doAction({ kind: "altitude", low }); }
  else if (el.dataset.speed) { ui.speed = Number(el.dataset.speed); sfx.click(); }
  else if (el.dataset.tab) { ui.tab = el.dataset.tab as SideTab; sfx.click(); }
  else if (el.dataset.goyard !== undefined) { ui.tab = "fleets"; sfx.click(); }
  else if (el.dataset.gtab) { ui.gtab = el.dataset.gtab as GalaxyTab; sfx.click(); }
  else if (el.dataset.tray !== undefined) { ui.tray = !ui.tray; ui.opts = false; sfx.click(); }
  else if (el.dataset.copylog) { const k = el.dataset.copylog; void copyLog(k === "all" ? toastLog.slice() : [toastLog[Number(k)]].filter(Boolean)); return; }
  else if (el.dataset.help !== undefined) { ui.help = !ui.help; sfx.click(); }
  else if (el.dataset.alert) { goAlert(Number(el.dataset.alert)); sfx.click(); }
  // picking a fleet or army only picks it: the camera stays (Tijmen 2026-12-16); its menu has Zoom to
  // outliner rows: a click opens the row in place, a click on the open row closes it
  else if (el.dataset.fleetcard) { const id = Number(el.dataset.fleetcard); closeMenu(); pickFleet(ui.fleet === id && ui.ship === null && el.classList.contains("orow") ? null : id); sfx.click(); }
  else if (el.dataset.armycard) { const p = Number(el.dataset.armycard); closeMenu(); pickArmy(ui.army === p && el.classList.contains("orow") ? null : p); sfx.click(); }
  else if (el.dataset.garrison) { const k = Number(el.dataset.garrison); pickGarrison(ui.garrison === k ? null : k); sfx.click(); }
  else if (el.dataset.probealt) { const [id, h] = el.dataset.probealt.split(":"); ui.empire = probeHeight(ui.empire, Number(id), h === "low"); save(); sfx.click(); }
  else if (el.dataset.civpick) { const key = el.dataset.civpick; if (ui.civ === key) pickFleet(null); else pickCiv(key); sfx.click(); }
  else if (el.dataset.shipclose) { ui.ship = null; ui.scrapArm = null; sfx.click(); }
  else if (el.dataset.zoomto) { zoomTo(el.dataset.zoomto); sfx.click(); }
  else if (el.dataset.shippick) { pickShip(Number(el.dataset.shippick)); sfx.click(); }
  else if (el.dataset.shipdetach) {
    const id = Number(el.dataset.shipdetach), why = checkDetach(ui.empire, id);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = detachShip(ui.empire, id); pickShip(id); save(); sfx.click(); toast(`⇱ ${shipLabel(id)} left its fleet: it is ${ui.empire.navy.find((f) => f.id === ui.fleet)?.name ?? "a fleet"} now`, "info"); }
  }
  else if (el.dataset.shipscrap) {
    const id = Number(el.dataset.shipscrap), why = checkScrap(ui.empire, id);
    if (why) { sfx.error(); toast(why, "bad"); }
    else if (ui.scrapArm !== id) { ui.scrapArm = id; sfx.click(); }
    else { const name = shipLabel(id); ui.empire = scrapShip(ui.empire, id); pickFleet(null); save(); sfx.click(); toast(`✖ ${name} scrapped`, "info"); }
  }
  else if (el.dataset.more) { ui.more = ui.more === el.dataset.more ? null : el.dataset.more; sfx.click(); }
  else if (el.dataset.ofold) { const k = el.dataset.ofold; if (ui.folded.has(k)) ui.folded.delete(k); else ui.folded.add(k); sfx.click(); }
  else if (el.dataset.fleetmergehere) { ui.empire = mergeHere(ui.empire, Number(el.dataset.fleetmergehere)); save(); sfx.click(); }
  else if (el.dataset.fleetreturn) {
    const id = Number(el.dataset.fleetreturn), why = checkReturn(ui.empire, id);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = returnToBase(ui.empire, id); save(); sfx.click(); }
  }
  else if (el.dataset.fleetjump) { ui.jumping = !ui.jumping; sfx.click(); }
  else if (el.dataset.jumpfreight !== undefined) { ui.empire = { ...ui.empire, jumpFreight: !ui.empire.jumpFreight }; save(); sfx.click(); }
  else if (el.dataset.fleetstop) {
    // (a colony ship setting off or under way turns back to the world it left)
    const id = Number(el.dataset.fleetstop), lead = leadOf(ui.empire.warships, id);
    ui.empire = lead && isColonyShip(lead) && jumping(lead) ? sendFleet(ui.empire, id, lead.at, lead.from ?? overPlanet(lead), layerOf(lead)) : orderFleet(ui.empire, id, { kind: "hold" });
    save(); sfx.click();
  }
  else if (el.dataset.boardg) {
    const p = Number(el.dataset.boardg), why = checkBoardGarrison(ui.empire, p);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = boardGarrison(ui.empire, p); save(); sfx.orbit(); toast("⬆ The garrison is aboard: pick the army to send it", "good"); }
  }
  else if (el.dataset.unload) {
    const p = Number(el.dataset.unload), why = checkUnload(ui.empire, p, null);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = unload(ui.empire, p, null); ui.army = null; save(); sfx.click(); toast("🪖 The army came down into the garrison", "info"); }
  }
  else if (el.dataset.recruit) {
    const [p, at, unit] = el.dataset.recruit.split(":"), k = Number(p), i = Number(at), u = unit as UnitId;
    const st = k === ui.colony ? ui.state : colonyOn(ui.empire, k)?.state, why = st ? checkRecruit(st, i, u) : "No colony";
    if (why || !st) { sfx.error(); toast(why ?? "No colony", "bad"); }
    else { if (k === ui.colony) ui.state = recruit(st, i, u); else ui.empire = withColony(ui.empire, k, recruit(st, i, u)); save(); sfx.build(); toast(`🪖 ${TROOP_BY_ID[u].name} in training: they form up on block ${i + 1}`, "good"); }
  }
  else if (el.dataset.unrecruit) {
    const [k, i, n] = el.dataset.unrecruit.split(":").map(Number), st = k === ui.colony ? ui.state : colonyOn(ui.empire, k)?.state;
    if (st) { if (k === ui.colony) ui.state = cancelRecruit(st, i, n); else ui.empire = withColony(ui.empire, k, cancelRecruit(st, i, n)); save(); sfx.click(); }
  }
  else if (el.dataset.opts !== undefined) { ui.opts = !ui.opts; sfx.click(); }
  else if (el.dataset.mute !== undefined) toggleMute();
  else if (el.dataset.art) { const k = el.dataset.art as "pixel" | "night"; ui.art[k] = !ui.art[k]; saveArt(); sfx.click(); }
  else if (el.dataset.view === "system") { showSystem(el.dataset.crumbsys ? Number(el.dataset.crumbsys) : ui.colony !== null ? sysOf(ui.colony) : ui.at); sfx.click(); }
  else if (el.dataset.view === "galaxy") { ui.view = "galaxy"; ui.gsel = ui.at; sfx.click(); }
  else if (el.dataset.view === "planet" && ui.colony !== null) { viewColony(ui.colony); sfx.click(); }
  else if (el.dataset.sys) { ui.gsel = Number(el.dataset.sys); sfx.click(); }
  else if (el.dataset.navToggle !== undefined) toggleNav();
  else if (el.dataset.pickBody) { ui.selected = Number(el.dataset.pickBody); sfx.click(); } // a world in the system panel's roster
  else if (el.dataset.navPlanet) {
    const id = Number(el.dataset.navPlanet);
    if (colonyOn(ui.empire, id)) viewColony(id);
    else { showSystem(sysOf(id)); ui.selected = idxOf(id); }
    sfx.click();
  }
  else if (el.dataset.navSys) {
    const s = Number(el.dataset.navSys);
    if (ui.empire.known.includes(s)) showSystem(s); else { ui.view = "galaxy"; ui.gsel = s; }
    sfx.click();
  }
  else if (el.dataset.pact) {
    const on = el.dataset.on === "1", why = on ? checkPact(ui.empire, el.dataset.pact) : null;
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = setPact(ui.empire, el.dataset.pact, on); save(); const n = ui.empire.news.at(-1)!; toast(n.text, n.kind); if (on) sfx.synergy(); else sfx.bad(); }
  }
  else if (el.dataset.opensys) { showSystem(Number(el.dataset.opensys)); sfx.click(); }
  else if (el.dataset.survey) {
    const target = Number(el.dataset.survey), from = Number(($("sv-from") as HTMLSelectElement).value);
    const why = checkSurvey(ui.empire, from, target);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = survey(ui.empire, from, target); save(); sfx.scan(); toast(`🛰 Survey drone ${slipNote(from)}, then flies there (${fleetTime(ui.empire.galaxy, sysOf(from), target, [{ cls: "probe" }], from, droneGoal(ui.empire, target))} months)`, "good"); }
  }
  else if (el.dataset.planet) { if (el.dataset.yardpick !== undefined) ui.tab = "fleets"; pickPlanet(Number(el.dataset.planet)); return; }
  else if (el.dataset.placeyard) { viewColony(Number(el.dataset.placeyard)); ui.tab = "colony"; pickTool({ kind: "orbital", id: "shipyard" }); }
  else if (el.dataset.colonize !== undefined && ui.selected !== null) colonize(ui.selected);
  else if (el.dataset.goto !== undefined) { viewColony(pid(ui.at, ui.selected!)); sfx.click(); }
  else if (el.dataset.builddrone) {
    const k = Number(el.dataset.builddrone), why = checkBuildDrone(ui.empire, k);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildDrone(ui.empire, k); save(); sfx.click(); toast(`🛰 Survey drone ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.buildgate) {
    const k = Number(el.dataset.buildgate), n = Number(el.dataset.toward), why = checkBuildGate(ui.empire, k, n);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildGate(ui.empire, k, n); save(); sfx.build(); toast(`Jump gate ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.buildminer) {
    const k = Number(el.dataset.buildminer), why = checkBuildMiner(ui.empire, k);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildMiner(ui.empire, k); save(); sfx.build(); toast(`⛏ Mining ship ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.sendminer || el.dataset.salvage) {
    const job = el.dataset.sendminer ? { kind: "belt" as const, at: Number(el.dataset.sendminer) } : { kind: "salvage" as const, at: Number(el.dataset.salvage) };
    const why = checkMinerJob(ui.empire, job);
    if (why) { sfx.error(); toast(why, "bad"); }
    else {
      const idle = new Set(ui.empire.miners.filter((x) => !x.job && !x.auto).map((x) => x.id));
      ui.empire = sendMiner(ui.empire, job); save(); sfx.build();
      const m = ui.empire.miners.find((x) => idle.has(x.id) && x.job), mw = m && minerShip(ui.empire, m.id);
      if (m) { ui.miner = m.id; toast(`⛏ ${minerName(m)} on its way: ${mw?.to !== undefined ? `there in ${Math.max(0, (mw.arrive ?? 0) - ui.empire.month)} months` : "starts work now"}`, "good"); }
    }
  }
  else if (el.dataset.recallminer) { ui.empire = recallFromBelt(ui.empire, Number(el.dataset.recallminer)); save(); sfx.click(); }
  else if (el.dataset.minercard) { const id = Number(el.dataset.minercard); closeMenu(); pickMiner(ui.miner === id ? null : id); sfx.click(); }
  else if (el.dataset.minerjob) minerOrder(Number(el.dataset.minerjob), { job: { kind: el.dataset.kind as "belt" | "salvage", at: Number(el.dataset.at) } });
  else if (el.dataset.minerauto) { const m = ui.empire.miners.find((x) => x.id === Number(el.dataset.minerauto)); if (m) minerOrder(m.id, { auto: !m.auto }); }
  else if (el.dataset.minerstop) minerOrder(Number(el.dataset.minerstop), { job: null, auto: false });
  else if (el.dataset.minerhomego) {
    const m = ui.empire.miners.find((x) => x.id === Number(el.dataset.minerhomego));
    if (m) minerOrder(m.id, { unload: true });
  }
  else if (el.dataset.extend !== undefined) {
    const why = check(ui.state, { kind: "extend", block: 0 });
    if (why) { sfx.error(); toast(why, "bad"); } else pickTool({ kind: "extend" }); // then pick where on the ring
  }
  else if (el.dataset.buildring) {
    const k = Number(el.dataset.buildring), why = checkBuildRing(ui.empire, k);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildRing(ui.empire, k); save(); sfx.land(); shake(4); toast(`💍 Ring habitat ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.buildship) {
    const k = Number(el.dataset.buildship), why = checkBuildShip(ui.empire, k);
    if (why) { sfx.error(); toast(why, "bad"); }
    else {
      ui.empire = buildShip(ui.empire, k); save();
      sfx.land(); shake(4);
      toast(`🚀 Colony ship ${slipNote(k)}`, "good");
    }
  }
  else if (el.dataset.addroute) {
    const val = (id: string) => ($(id) as HTMLSelectElement).value;
    const [kind, n] = val("rt-rule").split(":");
    const r = { from: Number(el.dataset.addroute), to: Number(val("rt-to")), resource: val("rt-res") as Resource,
      rule: (kind === "keep" ? { kind: "keep", level: Number(n) } : { kind: "fixed", amount: Number(n) }) as Route["rule"] };
    const why = checkRoute(ui.empire, r);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = addRoute(ui.empire, r); save(); sfx.orbit(); toast(`Freight route to ${planetOf(ui.empire.galaxy, r.to)!.name}: ${r.rule.kind === "fixed" ? `${r.rule.amount} ${r.resource} a trip` : `keep ${r.rule.level} ${r.resource} stocked`}, ${2 * travelTime(ui.empire.galaxy, r.from, r.to)} months a round trip`, "good"); }
  }
  else if (el.dataset.addtrade) {
    const val = (id: string) => ($(id) as HTMLSelectElement).value;
    const [kind, n] = val("tr-rule").split(":");
    const side = val("tr-side") as "sell" | "buy";
    const r = { from: Number(el.dataset.addtrade), to: Number(val("tr-to")), resource: val("tr-res") as Resource, trade: { side },
      rule: (kind === "keep" ? { kind: "keep", level: Number(n) } : { kind: "fixed", amount: Number(n) }) as Route["rule"] };
    const why = checkRoute(ui.empire, r);
    if (why) { sfx.error(); toast(why, "bad"); }
    else {
      ui.empire = addRoute(ui.empire, r); save(); sfx.orbit();
      const q = quote(ui.empire, ui.empire.routes[ui.empire.routes.length - 1]);
      toast(`💱 Trade route: ${side} ${r.resource} at ${planetOf(ui.empire.galaxy, r.to)!.name}${q ? `, ¢${q.unit.toFixed(2)} each at today's prices` : ""}`, "good");
    }
  }
  else if (el.dataset.embargo) {
    const k = el.dataset.embargo as Resource, cur = ui.empire.embargo;
    ui.empire = { ...ui.empire, embargo: cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k] }; save(); sfx.click();
    toast(cur.includes(k) ? `Rivals may buy ${k} from your depots again` : `Embargo: rivals can't buy ${k} from your depots`);
  }
  else if (el.dataset.unroute) { ui.empire = removeRoute(ui.empire, Number(el.dataset.unroute)); save(); sfx.demolish(); }
  else if (el.dataset.prio) {
    const r = ui.empire.routes.find((x) => x.id === Number(el.dataset.prio));
    if (r) { ui.empire = setPriority(ui.empire, r.id, Math.max(0, r.priority + Number(el.dataset.d))); save(); sfx.click(); }
  }
  else if (el.dataset.buildwarship) {
    const k = Number(el.dataset.buildwarship), cls = SHIP_CLASS_IDS.find((c) => c === el.dataset.cls) ?? "frigate", why = checkBuildWarship(ui.empire, k, cls);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildWarship(ui.empire, k, cls); save(); sfx.build(); toast(`⚔ ${SHIP_CLASSES[cls].name} ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.fleetstance) {
    const id = Number(el.dataset.fleetstance), f = ui.empire.navy?.find((x) => x.id === id);
    const next = (el.dataset.stance as Stance | undefined) ?? (f ? STANCES[(STANCES.indexOf(stanceOf(f)) + 1) % STANCES.length] : undefined);
    if (f && next) { ui.empire = setStance(ui.empire, id, next); save(); sfx.click(); }
  }
  else if (el.dataset.fleetbomb) {
    const id = Number(el.dataset.fleetbomb), mode = el.dataset.bomb as Bombard;
    if (BOMBARDS.includes(mode)) { ui.empire = setBombard(ui.empire, id, mode); save(); sfx.click(); }
  }
  else if (el.dataset.fleetreinforce) {
    const id = Number(el.dataset.fleetreinforce), f = ui.empire.navy?.find((x) => x.id === id);
    if (f) { ui.empire = setReinforce(ui.empire, id, !f.reinforce); save(); sfx.click(); }
  }
  else if (el.dataset.fleetsplit) {
    const id = Number(el.dataset.fleetsplit), why = checkSplit(ui.empire, id);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = splitFleet(ui.empire, id); save(); sfx.click(); }
  }
  else if (el.dataset.fleetsend) {
    const id = Number(el.dataset.fleetsend), to = Number(el.dataset.fto), why = checkSendFleet(ui.empire, id, to);
    const planet = el.dataset.fplanet ? Number(el.dataset.fplanet) : undefined, layer = el.dataset.flayer ? Number(el.dataset.flayer) as Layer : 1;
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = sendFleet(ui.empire, id, to, planet, layer); save(); planet !== undefined ? sfx.orbit() : sfx.click(); }
  }
  else if (el.dataset.fleetorder) {
    const id = Number(el.dataset.fleetorder), k = el.dataset.kind, lead = leadOf(ui.empire.warships, id);
    const o: Order | null = !lead ? null : k === "guard" ? { kind: "guard", system: Number(el.dataset.fsys) }
      : k === "patrol" ? { kind: "patrol", systems: [lead.to ?? lead.at, Number(el.dataset.fsys)], leg: 1 }
      : k === "blockade" ? { kind: "blockade", planet: Number(el.dataset.fplanet) } : null;
    const why = o ? checkOrder(ui.empire, id, o) : "No such fleet";
    if (why || !o) { sfx.error(); toast(why ?? "No such fleet", "bad"); }
    else { ui.empire = orderFleet(ui.empire, id, o); save(); sfx.click(); }
  }
  else if (el.dataset.gp !== undefined) {
    // ground stacks (src/ui/ground.ts): muster from the garrison, pick, stop, stand down
    const k = Number(el.dataset.gp), st = colonyOn(ui.empire, k)?.state;
    if (st) {
      const put = (next: typeof st) => { ui.empire = withColony(ui.empire, k, next); save(); };
      if (el.dataset.muster) { const musterAt = musterSite(st); put(muster(st, Number(el.dataset.muster))); sfx.build(); const x = colonyOn(ui.empire, k)!.state.stacks?.find((y) => y.block === musterAt && y.to === undefined); if (x) { if (ui.colony !== k) viewColony(k); ui.stack = x.id; } toast("🪖 Troops formed up: right-click a block to send them", "good"); }
      else if (el.dataset.stackpick) { const id = Number(el.dataset.stackpick), pick = ui.stack === id ? null : id; if (pick !== null && ui.colony !== k) viewColony(k); ui.stack = pick; sfx.click(); }
      else if (el.dataset.stackstop) { const id = Number(el.dataset.stackstop), x = st.stacks?.find((y) => y.id === id); if (x) put(orderMove(st, id, x.block)); sfx.click(); }
      else if (el.dataset.split) { const id = Number(el.dataset.sid), next = splitStack(st, id, el.dataset.split as SplitHow); put(next); ui.stack = Math.max(...(next.stacks ?? []).map((y) => y.id)); sfx.click(); toast("🪖 Split: the new stack is picked, right-click a block to send it", "good"); }
      else if (el.dataset.merge) { put(mergeStacks(st, Number(el.dataset.merge))); ui.stack = colonyOn(ui.empire, k)!.state.stacks?.find((y) => y.block === Number(el.dataset.merge))?.id ?? null; sfx.click(); }
      else if (el.dataset.board) { const id = Number(el.dataset.board), now = !checkBoard(ui.empire, k, id); ui.empire = callTransports(ui.empire, k, id); save(); if (ui.stack === id) ui.stack = null; sfx.orbit(); toast(now ? "⬆ Troops aboard the transports: pick the army to send it" : "⬆ Transports on their way down to low orbit over the troops: they board when they get there", "good"); }
      else if (el.dataset.standdown) { put(standDown(st, Number(el.dataset.standdown))); if (ui.stack === Number(el.dataset.standdown)) ui.stack = null; sfx.click(); }
    }
  }
  else if (el.dataset.levy) {
    const on = el.dataset.levy === "on", k = el.dataset.levyat !== undefined ? Number(el.dataset.levyat) : ui.colony;
    // the garrison of the colony in view, or (system map) of the one the button names
    if (k === ui.colony) ui.state = setLevy(ui.state, on);
    else if (k !== null) { const c = colonyOn(ui.empire, k); if (c) ui.empire = withColony(ui.empire, k, setLevy(c.state, on)); }
    save(); sfx.click();
    toast(on ? "📯 Levy called: your cities draft more infantry" : "📯 Levy stood down: the extra infantry go back to work", "info");
  }
  else if (el.dataset.droppick) {
    const p = Number(el.dataset.droppick);
    ui.drop = ui.drop === p ? null : p;
    if (ui.drop !== null && ui.colony !== p) viewColony(p);
    sfx.click();
  }
  else if (el.dataset.dropcancel) { ui.empire = orderDrop(ui.empire, Number(el.dataset.dropcancel), null); save(); sfx.click(); toast("Drop called off: the troops wait in high orbit", "info"); }
  else if (el.dataset.war) {
    const why = checkDeclare(ui.empire, el.dataset.war);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = declareWar(ui.empire, el.dataset.war); save(); shake(6); sfx.bad(); const n = ui.empire.news.at(-1)!; toast(n.text, n.kind); }
  }
  else if (el.dataset.tribute) {
    const why = checkTribute(ui.empire, el.dataset.tribute);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = payTribute(ui.empire, el.dataset.tribute); save(); sfx.synergy(); const n = ui.empire.news.at(-1)!; toast(n.text, n.kind); }
  }
  else if (el.dataset.peace) {
    const why = checkPeace(ui.empire, el.dataset.peace);
    if (why) { sfx.error(); toast(why, "bad"); } else { ui.empire = offerPeace(ui.empire, el.dataset.peace); save(); sfx.synergy(); const n = ui.empire.news.at(-1)!; toast(n.text, n.kind); }
  }
  else if (el.dataset.buildfreighter) {
    const k = Number(el.dataset.buildfreighter), hull = el.dataset.hull ?? "freighter", why = checkBuildFreighter(ui.empire, k, hull);
    if (why) { sfx.error(); toast(why, "bad"); }
    else { ui.empire = buildFreighter(ui.empire, k, hull); save(); sfx.build(); toast(`🚚 ${HULL_BY_ID[hull].name} ${slipNote(k)}`, "good"); }
  }
  else if (el.dataset.openresearch !== undefined) openResearch(true);
  else if (el.dataset.mclose !== undefined) closeMenu();
  else if (el.dataset.qmove) { ui.state = moveOrder(ui.state, Number(el.dataset.qmove), Number(el.dataset.d) as -1 | 1); save(); sfx.click(); }
  else if (el.dataset.ymove) { ui.empire = moveYard(ui.empire, Number(el.dataset.ymove), Number(el.dataset.d) as -1 | 1); save(); sfx.click(); }
  else if (el.dataset.ycancel) {
    const y = ui.empire.yards[Number(el.dataset.ycancel)];
    if (y) { ui.empire = cancelYard(ui.empire, Number(el.dataset.ycancel)); save(); sfx.demolish(); toast(`Cancelled ${jobName(y).replace(/^\S+ /, "")}: goods and crew back`); }
  }
  else if (el.dataset.cancel) {
    const o = ui.state.queue[Number(el.dataset.cancel)];
    if (o) { ui.state = cancelOrder(ui.state, Number(el.dataset.cancel)); save(); sfx.demolish(); toast(`Cancelled ${actionName(o.action)}: costs refunded`); }
  }
  else if (el.dataset.addlift !== undefined) {
    const val = (id: string) => ($(id) as HTMLSelectElement).value;
    const l = { resource: val("lf-res") as Resource, amount: Number(val("lf-amt")), up: val("lf-dir") === "up" };
    ui.state = setLift(ui.state, l); save(); sfx.orbit();
    toast(`${l.up ? "⬆ Launching" : "⬇ Landing"} ${l.amount} ${l.resource} a month`, "good");
  }
  else if (el.dataset.repair !== undefined) {
    ui.state = setRepair(ui.state, el.dataset.repair === "1"); save(); sfx.click();
  }
  else if (el.dataset.power) {
    const block = Number(el.dataset.power), on = el.dataset.on === "1";
    ui.state = setPower(ui.state, block, on); save(); on ? sfx.click() : sfx.demolish();
  }
  else if (el.dataset.plan) {
    const k = el.dataset.plan as Resource, p = planOf(ui.state, k) === "feed" ? "drain" : "feed";
    ui.state = setPlan(ui.state, k, p); save(); sfx.orbit();
    toast(p === "feed" ? `⬆ This planet feeds its depot's ${k}` : `⬇ This planet drains its depot's ${k}: the system fills it`, "good");
  }
  else if (el.dataset.unlift) { ui.state = { ...ui.state, lifts: ui.state.lifts.filter((_, k) => k !== Number(el.dataset.unlift)) }; save(); sfx.demolish(); }
  else if (el.dataset.overNew !== undefined) { ui.over = null; newGame(Math.floor(Math.random() * 100000)); return; }
  else if (el.dataset.overRewind !== undefined) {
    const back = rewindPoint();
    if (back) { rewind(back); sfx.orbit(); toast("Rewound. Paused: press ▶ when ready", "info", 6000); }
  }
  else if (el.dataset.overPlay !== undefined) { ui.empire = { ...ui.empire, playOn: true }; ui.over = null; save(); sfx.good(); }
  else if (el.id === "ng-go") { newGame(Number(($("ng-seed") as HTMLInputElement).value) || 1); return; } else return;
  render();
});

function newGame(seed: number) {
  {
    resetEmpire(seed);
    save(); renderNewGame();
    sfx.scan(); ring(CX, CY, STAR_BY_ID[ui.sys.star].color, 480, 4, 1200);
    toast(`New galaxy. Home system: ${ui.sys.name}, ${ui.sys.planets.length} planets around a ${STAR_BY_ID[ui.sys.star].name.toLowerCase()}.`);
  }
  render();
}

export function colonize(k: number) {
  const id = pid(ui.at, k);
  const why = checkSend(ui.empire, id);
  if (why) { sfx.error(); toast(why, "bad"); return; }
  const p = ui.sys.planets[k];
  ui.empire = sendShip(ui.empire, id);
  if (ui.colony !== null && !colonyOn(ui.empire, ui.colony)) { closeMenu(); ui.colony = null; ui.view = "system"; } // the ship left the planet you were looking at
  ui.selected = k;
  save();
  sfx.orbit();
  const w = shipTo(id), left = (w?.arrive ?? 0) - ui.empire.month;
  const [x, y] = planetPos(k);
  ring(x, y, CLASS_BY_ID[p.planetClass].color, 60, 3);
  toast(w ? `🚀 Colony ship on its way to ${p.name} (${className(p)}, ${p.size} blocks): there in ${left} month${left === 1 ? "" : "s"}` : `🚀 Colony ship over ${p.name}: scan, then land`, "good");
  if (!w) viewColony(id); // it was waiting right above
}
/** A jump point has no selection of its own: this is the one clicked last, so a second click goes through. */
let pickedJump: string | null = null;
/** Change a mining ship's orders, or say why not. */
function minerOrder(id: number, o: Parameters<typeof orderMinerShip>[2]) {
  const jump = ui.jumping && !!o.job; // its jump button is on: this order is the jump
  try { ui.empire = orderMinerShip(ui.empire, id, o, jump); if (jump) ui.jumping = false; save(); sfx.click(); } catch (err) { sfx.error(); toast((err as Error).message, "bad"); }
}
/** A click on one of your mining ships on the map picks it. */
function clickMiner(e: Event) {
  const m = (e.target as Element).closest("[data-miner]");
  if (!m) return false;
  pickMiner(Number(m.getAttribute("data-miner")));
  sfx.click(); render();
  return true;
}
/** A click on one of your fleet markers picks that fleet (again: the next fleet in the same stack). */
function clickMyFleet(e: Event) {
  const c = (e.target as Element).closest("[data-civ]");
  if (c) { pickCiv(c.getAttribute("data-civ")!); sfx.click(); render(); return true; }
  const m = (e.target as Element).closest("[data-myfleet]");
  if (!m) return false;
  const ids = m.getAttribute("data-myfleet")!.split(",").map(Number), i = ui.fleet === null ? -1 : ids.indexOf(ui.fleet);
  pickFleet(ids[(i + 1) % ids.length]);
  render();
  return true;
}
galaxySvg.addEventListener("click", (e) => {
  if (clickMiner(e) || clickMyFleet(e)) return;
  const g = (e.target as Element).closest("[data-gsys]");
  const s = g ? Number(g.getAttribute("data-gsys")) : null;
  // one click picks a system; a click on the picked one opens it
  if (s !== null && s === ui.gsel && ui.empire.known.includes(s)) { showSystem(s); sfx.click(); render(); return; }
  ui.gsel = s;
  if (g) sfx.click();
  render();
});
// with a fleet or army picked: right-click a system to send it there (Shift: as a waypoint), an enemy fleet to attack it
const enemyFleetAt = (e: Event) => {
  const g = (e.target as Element).closest("[data-efleet]");
  if (!g) return null;
  const [side, f] = g.getAttribute("data-efleet")!.split(":");
  return { side, fleet: Number(f) };
};
galaxySvg.addEventListener("contextmenu", (e) => {
  if (ui.miner !== null || pickedProbe()) {
    const s = (e.target as Element).closest("[data-gsys]");
    if (!s) return;
    e.preventDefault(); workerToSystem(Number(s.getAttribute("data-gsys"))); render(); return;
  }
  if (ui.fleet === null && ui.army === null) return;
  e.preventDefault();
  const ward = escortee(e);
  if (ward !== null) { escortShip(ward); render(); return; }
  const foe = enemyFleetAt(e);
  if (foe && ui.fleet !== null) { attackFleet(foe.side, foe.fleet); render(); return; }
  const g = (e.target as Element).closest("[data-gsys]");
  if (!g) return;
  const s = Number(g.getAttribute("data-gsys"));
  if (commandTo(s, undefined, undefined, e.shiftKey)) ui.gsel = s;
  render();
});
galaxySvg.addEventListener("mousemove", (e) => {
  if (ui.fleet === null && ui.army === null) { if (ui.hoverSys !== null) { ui.hoverSys = null; refreshPlan(); } return; }
  const g = (e.target as Element).closest("[data-gsys]"), s = g ? Number(g.getAttribute("data-gsys")) : null;
  if (s !== ui.hoverSys || e.shiftKey !== ui.shift) { ui.hoverSys = s; ui.shift = e.shiftKey; refreshPlan(); }
});
galaxySvg.addEventListener("mouseleave", () => { if (ui.hoverSys !== null) { ui.hoverSys = null; refreshPlan(); } });
// on the system map: right-click a planet to send the picked fleet (high orbit) or army over it, an enemy fleet to attack
sysSvg.addEventListener("contextmenu", (e) => {
  if (ui.miner !== null && minerRightClick(e)) return;
  if (ui.civ !== null && civRightClick(e)) return;
  if (ui.fleet === null && ui.army === null) return;
  e.preventDefault();
  const ward = escortee(e);
  if (ward !== null) { escortShip(ward); render(); return; }
  const foe = enemyFleetAt(e);
  if (foe && ui.fleet !== null) { attackFleet(foe.side, foe.fleet); render(); return; }
  const j = (e.target as Element).closest("[data-jump]");
  if (j) { commandTo(Number(j.getAttribute("data-jump")), undefined, undefined, e.shiftKey); render(); return; }
  const g = (e.target as Element).closest("[data-planet]");
  if (!g) return;
  commandTo(ui.at, pid(ui.at, Number(g.getAttribute("data-planet"))), 1, e.shiftKey);
  render();
});
/** With a survey drone picked, a right-click on a planet of the system map flies it there. */
function civRightClick(e: MouseEvent): boolean {
  const g = (e.target as Element).closest("[data-planet]"), drone = pickedProbe();
  if (!g || !drone) return false;
  e.preventDefault();
  const to = pid(ui.at, Number(g.getAttribute("data-planet"))), name = planetOf(ui.empire.galaxy, to)?.name ?? "?";
  const why = checkProbeTo(ui.empire, drone.id, to);
  if (why) { sfx.error(); toast(why, "bad"); render(); return true; }
  flyDrone(drone.id, to, name); render();
  return true;
}
/** Send a drone of yours to a planet: it jumps when its jump button is on. */
function flyDrone(id: number, to: number, name: string) {
  const jump = ui.jumping;
  try { ui.empire = sendProbe(ui.empire, id, to, jump); ui.jumping = false; save(); sfx.click(); toast(`🛰 Survey drone ${id} ${jump ? "jumps" : "flies"} to ${name}`, "info"); }
  catch (err) { sfx.error(); toast((err as Error).message, "bad"); }
}
/** With a mining ship or a drone picked, a right-click on a system of the galaxy map: to a belt or debris there, or to
 *  the first world there it can scan. */
function workerToSystem(s: number) {
  const e = ui.empire, drone = pickedProbe();
  if (!e.known.includes(s)) { sfx.error(); toast("Survey that system first", "bad"); return; }
  if (drone) {
    const to = droneGoal(e, s), why = checkProbeTo(e, drone.id, to);
    if (why) { sfx.error(); toast(why, "bad"); } else flyDrone(drone.id, to, planetOf(e.galaxy, to)?.name ?? "?");
    return;
  }
  const field = (e.debris ?? []).find((d) => sysOf(d.planet) === s), belt = e.galaxy.systems[s].planets.findIndex((p) => p.kind === "belt");
  if (field) minerOrder(ui.miner!, { job: { kind: "salvage", at: field.planet } });
  else if (belt >= 0) minerOrder(ui.miner!, { job: { kind: "belt", at: pid(s, belt) } });
  else { sfx.error(); toast("Nothing to mine there", "bad"); }
}
/** The ship without guns of yours under the mouse, that a picked fleet could escort. */
function escortee(e: Event): number | null {
  const el = (e.target as Element).closest("[data-miner],[data-civ],[data-scout],[data-myfleet],[data-ship]");
  if (!el || ui.fleet === null) return null;
  const at = (k: string) => el.getAttribute(k), ws = ui.empire.warships;
  if (at("data-miner")) return Number(at("data-miner"));
  if (at("data-civ")) return at("data-civ")!.startsWith("probe:") ? Number(at("data-civ")!.slice(6)) : null;
  const ids = (at("data-myfleet") ?? at("data-scout") ?? "").split(",").filter((x) => x).map(Number);
  const list = at("data-ship") ? ws.filter((w) => at("data-ship")!.split(",").includes(String(w.id))) : ws.filter((w) => ids.includes(w.fleet ?? -1));
  return list.length && list.every((w) => !armed(w) && w.fleet !== ui.fleet) ? list[0].id : null;
}
/** With a mining ship picked, a right-click on the system map: a belt or a debris field is its new job, your colony its
 *  new home. */
function minerRightClick(e: MouseEvent): boolean {
  const g = (e.target as Element).closest("[data-planet]");
  if (!g) return false;
  e.preventDefault();
  const id = pid(ui.at, Number(g.getAttribute("data-planet"))), p = planetOf(ui.empire.galaxy, id);
  if (p?.kind === "belt") minerOrder(ui.miner!, { job: { kind: "belt", at: id } });
  else if ((ui.empire.debris ?? []).some((d) => d.planet === id)) minerOrder(ui.miner!, { job: { kind: "salvage", at: id } });
  else if (ui.empire.colonies.some((c) => c.planet === id && landed(c))) { minerOrder(ui.miner!, { home: id }); toast(`⛏ It unloads at ${p?.name ?? "?"} from now on`, "info"); }
  else { sfx.error(); toast("Nothing to mine there: right-click a belt, a debris field or your colony", "bad"); }
  render();
  return true;
}
sysSvg.addEventListener("click", (e) => {
  if (clickMiner(e) || clickMyFleet(e) || goContext(e)) return;
  // a jump point: a second click goes through to the system it leads to
  const j = (e.target as Element).closest("[data-jump]");
  if (j) { const n = Number(j.getAttribute("data-jump")); const key = `${ui.at}:${n}`; if (pickedJump !== key) { pickedJump = key; sfx.click(); render(); } else { pickedJump = null; if (ui.empire.known.includes(n)) showSystem(n); else { ui.view = "galaxy"; ui.gsel = n; } sfx.click(); render(); } return; }
  const g = (e.target as Element).closest("[data-planet]");
  pickedJump = null;
  if (!g) { ui.selected = null; render(); return; }
  // one click picks a planet; a click on the picked one opens it
  const k = Number(g.getAttribute("data-planet"));
  if (ui.selected === k) { openPlanet(k); render(); return; }
  pickPlanet(k);
});
/** A click on the faint context behind a view (the star, a neighbouring world, the galaxy core): go there. */
function goContext(e: Event) {
  const el = (e.target as Element).closest("[data-ctx]");
  if (!el) return false;
  const [what, arg] = el.getAttribute("data-ctx")!.split(":"), n = Number(arg);
  closeMenu();
  if (what === "star") showSystem(ui.at);
  else if (what === "galaxy") { ui.view = "galaxy"; ui.gsel = ui.at; }
  else if (what === "sys") { if (ui.empire.known.includes(n)) showSystem(n); else { ui.view = "galaxy"; ui.gsel = n; } }
  else if (what === "body") { openPlanet(n); if (ui.view !== "planet" || ui.colony !== pid(ui.at, n)) { showSystem(ui.at); ui.selected = n; } }
  sfx.click();
  render();
  return true;
}
export function pickPlanet(k: number) {
  ui.selected = k;
  sfx.click();
  const [x, y] = planetPos(k);
  ring(x, y, planetColor(ui.sys.planets[k]), drawnR(ui.sys.planets[k]) + 40, 3);
  render();
}

/** Act on an alert from the tray: go where it points. */
function goAlert(i: number) {
  const a = alerts(ui.empire)[i];
  if (!a) return;
  ui.tray = false;
  const g = a.go;
  if (g.research) { openResearch(true); return; }
  if (g.colony !== undefined) { viewColony(g.colony); if (g.tab) ui.tab = g.tab; return; }
  if (g.fleet !== undefined) { pickFleet(g.fleet); zoomTo(`fleet:${g.fleet}`); return; }
  if (g.sys !== undefined) { closeMenu(); ui.view = "galaxy"; ui.gsel = g.sys; }
}
const shipLabel = (id: number) => { const w = ui.empire.warships.find((x) => x.id === id); return w ? shipName(w) : "The ship"; };
/** What Z zooms to: the ship, fleet or army picked. */
function zoomTarget(): string | null {
  return ui.ship !== null ? `ship:${ui.ship}` : ui.civ !== null ? `civ:${ui.civ}` : ui.fleet !== null ? `fleet:${ui.fleet}` : ui.army !== null ? `army:${ui.army}` : ui.miner !== null ? `miner:${ui.miner}` : null;
}
/** A point partway along a trip on the galaxy map. */
function alongPath(path: readonly number[], depart: number, arrive: number): [number, number] {
  const t = Math.min(1, Math.max(0, (ui.empire.month - depart) / Math.max(1, arrive - depart))) * (path.length - 1), i = Math.min(path.length - 2, Math.floor(t));
  if (path.length < 2) return systemXY(path[0]);
  const [a, b] = [systemXY(path[i]), systemXY(path[i + 1])], f = t - i;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
/** Look at a planet on its system map: the camera centres on it. */
function lookAtPlanet(p: number, z = 1.7) {
  const s = sysOf(p);
  if (ui.view !== "system" || ui.at !== s) showSystem(s);
  ui.selected = idxOf(p);
  focusOn("system", planetPos(idxOf(p)), z);
}
/** Zoom to (the menus' button, Z): the camera goes to a fleet ("fleet:id"), an army ("army:planet"), a warship
 *  ("ship:id": the planet view it is drawn on, when that world can be looked at) or a civilian ship ("civ:key").
 *  Something flying between systems is shown on the galaxy map; something in a system you know, on its map. */
function zoomTo(what: string) {
  const i = what.indexOf(":"), kind = what.slice(0, i), arg = what.slice(i + 1);
  closeMenu();
  const known = (s: number) => ui.empire.known.includes(s);
  const onGalaxy = (xy: [number, number], s: number) => { ui.view = "galaxy"; ui.gsel = s; focusOn("galaxy", xy, 2.2); };
  /** A ship under way: on the map it crosses. */
  const followTrip = (w: Warship) => {
    if (w.to !== w.at) { onGalaxy(alongPath(w.path ?? [w.at, w.to!], w.depart ?? 0, w.arrive ?? 0), w.to!); return; }
    if (ui.view !== "system" || ui.at !== w.at) showSystem(w.at);
    focusOn("system", [CX, CY], 1);
  };
  const warship = (w: Warship, ship: boolean) => {
    const p = overPlanet(w), k = idxOf(p);
    if (ship && known(w.at) && (colonyOn(ui.empire, p) || viewable(ui.empire.galaxy.systems[w.at].planets[k]))) {
      if (ui.view !== "planet" || ui.colony !== p) viewColony(p);
      return;
    }
    if (known(w.at)) lookAtPlanet(p); else onGalaxy(systemXY(w.at), w.at);
  };
  if (kind === "fleet") { const l = leadOf(ui.empire.warships, Number(arg)); if (l) warship(l, false); }
  else if (kind === "ship") { const w = ui.empire.warships.find((x) => x.id === Number(arg)); if (w) warship(w, true); }
  else if (kind === "army") lookAtPlanet(Number(arg));
  else if (kind === "miner") {
    // a mining ship: its system map, centred on the body it is at (or the star while it flies in the system)
    const w = minerShip(ui.empire, Number(arg));
    if (w?.flying) followTrip(w); else if (w) lookAtPlanet(overPlanet(w));
  }
  else if (kind === "civ" && arg.startsWith("probe:")) {
    const d = ui.empire.probes.find((x) => x.id === Number(arg.slice(6)));
    if (!d) return;
    const p = d.planet;
    const w = droneShip(ui.empire, d);
    if (w?.flying) { followTrip(w); return; }
    if (ui.view !== "planet" || ui.colony !== p) viewColony(p);
  }
  else if (kind === "civ") {
    const f = civByKey(arg);
    if (!f) return;
    const a = sysOf(f.from), b = sysOf(f.to);
    if (a === b && known(a)) { if (ui.view !== "system" || ui.at !== a) showSystem(a); focusOn("system", [CX, CY], 1); }
    else onGalaxy(alongPath(f.path?.length ? f.path : [a, b], f.depart, f.arrive), b);
  }
}
/** F: pick the next fleet (the camera stays: Z zooms to it). */
function cycleFleet() {
  const ws = ui.empire.warships;
  const ids = ui.empire.navy.filter((f) => ws.some((w) => w.fleet === f.id)).map((f) => f.id);
  if (!ids.length) return;
  const next = ids[(ids.indexOf(ui.fleet ?? -1) + 1) % ids.length];
  closeMenu(); pickFleet(next);
  sfx.click();
}

/** Show a colony's planet. */
export function viewColony(k: number) {
  closeMenu();
  ui.colony = k; ui.at = sysOf(k); ui.selected = idxOf(k); ui.view = "planet"; ui.pinned = null; ui.hover = null;
  ui.tool = ui.state.phase === "orbit" && !ui.foreign ? { kind: "fly" } : null;
  ui.won = !ui.foreign && goalReached(ui.state);
}
/** Tab: each colony in turn → its system map → the galaxy → the first colony again. */
function cycleView() {
  const ks = ui.empire.colonies.map((c) => c.planet).sort((a, b) => a - b);
  if (ui.view === "galaxy") viewColony(ks[0]);
  else if (ui.view === "system") { ui.view = "galaxy"; ui.gsel = ui.at; }
  else {
    const next = ks.find((k) => k > ui.colony!);
    if (next === undefined) showSystem(sysOf(ui.colony!)); else viewColony(next);
  }
  sfx.click();
}
export function showSystem(s: number) {
  closeMenu();
  ui.view = "system"; ui.at = s;
  ui.selected = ui.colony !== null && sysOf(ui.colony) === s ? idxOf(ui.colony) : null;
}

/** Click a picked planet again (or zoom into it): any world with ground opens, yours to work, anyone else's to look at;
 *  a gas giant or a belt is just selected. */
export function openPlanet(k: number) {
  const id = pid(ui.at, k);
  if (colonyOn(ui.empire, id) || viewable(ui.sys.planets[k])) { viewColony(id); sfx.click(); }
  else { ui.selected = k; }
}

/** Esc: drop the tool, else clear the selection, else go up a level (planet → system → galaxy). */
function goUp() {
  if (ui.view === "planet") {
    if (ui.tool && ui.state.phase === "colony") ui.tool = null;
    else if (ui.colony !== null && (ui.state.phase === "colony" || ui.foreign)) showSystem(sysOf(ui.colony));
  } else if (ui.view === "system") {
    if (ui.selected !== null) ui.selected = null; else { ui.view = "galaxy"; ui.gsel = ui.at; }
  } else ui.gsel = null;
}

/** What a scan would uncover, without giving away what is there. */
function revealText(a: Action) {
  const sc = scanOf(ui.state, a), n = ui.state.blocks.length;
  if (!sc) return "";
  const fresh = ui.state.blocks.filter((b, i) => ringDist(n, i, sc.block) <= sc.radius && b.vision < sc.depth).length;
  const what = sc.depth > 1 ? "deep-scans" : "scans";
  return fresh ? `${what[0].toUpperCase() + what.slice(1)} ${fresh} new block${fresh === 1 ? "" : "s"} (radius ${sc.radius})` : `Nothing new to scan (radius ${sc.radius})`;
}
