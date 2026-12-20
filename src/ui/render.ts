// Renders the header bar and side panels, and dispatches to the planet or system view.
import { foreignPanel, invadePanel } from "./war.ts";
import { planetOf } from "../rules/galaxy.ts";
import { renderGalaxy, renderGalaxySide } from "./galaxy.ts";
import { renderNav } from "./nav.ts";
import { phoneAfterRender } from "./phone.ts";
import { othersOn } from "../rules/empire.ts";
import { AUTO_LIFT, BASE_YIELD, HAPPY, POP, BUILD_TIME, BUILDERS, CITY, DIG, FLIGHT, GOAL, LAUNCH, ORBIT_SYNERGIES, RING, SCAN, SYNERGIES, TERRAIN_ACTIONS, DAMAGE } from "../rules/data.ts";
import { buildingsOn, districtName, nextLevel, bodyOfClass, popGrowth, actionName, depotCapacity, depotTarget, depotUsed, drainLevel, feedReserve, planOf, shareOf, BUILDING_BY_ID, check, costOf, DEPOSIT_BY_ID, launchCapacity, LIFTABLE, buildEtas, builders, DISTRICT_BY_ID, FOCUS_BY_ID, economy, growthNeeded, mateOf, ORBITAL_BY_ID, orbitalCost, preview, reachOf, TECH_BY_ID, TERRAIN_BY_ID, damageSummary, sweepOf } from "../rules/engine.ts";
import type { Economy, Held } from "../rules/engine.ts";
import { OUTPUTS, RESOURCES } from "../rules/types.ts";
import type { GameState, Resource } from "../rules/types.ts";
import { isMuted } from "./fx.ts";
import { alertButton, crumbs, renderHelp, renderTray } from "./hud.ts";
import { forcesPanel } from "./command.ts";
import { queueEtas } from "../rules/research.ts";
import { renderPlanet } from "./planet.ts";
import { renderOver } from "./over.ts";
import { refreshTip } from "./tip.ts";
import "./restip.ts"; // the bar's graphs
import { renderMenu } from "./menu.ts";
import { renderResearch } from "./research.ts";
import { saveRows } from "./saveio.ts";
import { deliveriesTo } from "../rules/logistics.ts";
import { actionFor, clockRuns, ui } from "./state.ts";
import type { BlockTool, SideTab, Tool } from "./state.ts";
import { deliveryLines, hullLine, renderSystem, renderSystemSide } from "./system.ts";
import { sysBarChips } from "./sysbar.ts";
import { yardPanel } from "./yard.ts";
import { $, fmt, geo, layerName, tabStrip, moodFace, RES_SHORT, galaxySvg, ringInv, setHtml, signed, svg, sysSvg } from "./util.ts";
import { happiness, unrestLine } from "../rules/pops.ts";
import { ringLine } from "./bodies.ts";
import { syncCamera } from "./camera.ts";

// ------------------------------------------------------------------ render
let lastView = "";
let lastPick = "";
export function render() {
  draw();
  refreshTip();
  phoneAfterRender();
  // a newly picked fleet, ship, army or miner opens in the Forces tab: bring its row into view
  const pick = `${ui.fleet}:${ui.ship}:${ui.army}:${ui.miner}:${ui.civ}`;
  if (pick !== lastPick) { lastPick = pick; document.querySelector("#side .oitem")?.scrollIntoView({ block: "nearest" }); }
}
function draw() {
  const eco = economy(ui.state);
  // on a rival's planet the bar keeps showing your own colony
  const own = (ui.foreign ? ui.empire.colonies.find((c) => c.state.phase === "colony")?.state : undefined) ?? ui.state;
  const barEco = own === ui.state ? eco : economy(own);
  const sysView = ui.view === "system";
  const viewKey = `${ui.view}:${ui.colony}`;
  if (viewKey !== lastView) { lastView = viewKey; $("fx").innerHTML = ""; } // effects belong to the view they started in
  svg.style.display = ui.view === "planet" ? "" : "none";
  sysSvg.style.display = sysView ? "" : "none";
  const side = $("side");
  side.dataset.view = ui.view;
  side.dataset.tab = ui.tab;
  renderBar(barEco, own);
  renderOpts();
  renderTray();
  renderHelp();
  renderOver();
  renderNav();
  if (ui.view !== "planet") renderMenu();
  galaxySvg.style.display = ui.view === "galaxy" ? "" : "none";
  // a ring habitat is drawn inside out (ground on the rim, facing in; orbit round the hub), its size set by its segments
  const habitat = ui.view === "planet" && bodyOfClass(ui.state.planetClass) === "ring";
  geo.inv = habitat ? ringInv(ui.state.blocks.length) : 0;
  // the camera: zoom and pan, the zoom between levels, and bigger planets drawn as bigger rings (camera.ts)
  syncCamera();
  if (ui.view === "galaxy") { sysSvg.style.display = "none"; renderGalaxy(); renderGalaxySide(); renderResearch(); return; }
  if (sysView) { renderSystem(); renderSystemSide(); renderResearch(); return; }
  renderPlanet(eco);
  renderMenu();
  if (ui.foreign || ui.state.phase !== "colony") {
    // a rival's planet, or your colony ship still in orbit: the planet, and your forces
    const tab = ui.tab === "military" ? "military" : "colony";
    side.dataset.tab = tab;
    setHtml("tabs", tabStrip([["colony", ui.foreign ? "⚑ Planet" : "🚀 Landing", "Q"], ["military", "⚔ Forces", "E"]], tab, "data-tab", {}));
    for (const id of ["yards", "logistics", "synergies"]) setHtml(id, "");
    setHtml("military", forcesPanel());
  }
  if (ui.foreign) {
    setHtml("tools", "");
    setHtml("info", foreignPanel(ui.colony!));
    renderResearch();
    return;
  }
  if (ui.state.phase === "colony") renderTabs(eco);
  renderTools();
  renderYard();
  renderLogistics(eco);
  renderInfo(eco);
  renderResearch();
  renderSynergies(eco);
}

/** One resource in the top bar: surface stock and its monthly change, with what's in orbit stacked underneath. */
function chip(k: Resource, eco: Economy, landed: boolean, st: GameState) {
  const orbit = landed && k !== "research"
    ? `<span class="orb ${eco.orbitShortages.includes(k) ? "short" : ""}" data-orb="${k}">🛰${fmt(st.orbitStock[k])}${Math.abs(eco.orbitNet[k]) >= 0.05 ? ` ${signed(eco.orbitNet[k])}` : ""}</span>` : "";
  return `<span class="res ${eco.shortages.includes(k) ? "short" : ""}" data-res="${k}" data-tipk="${k}">`
    + `${RES_SHORT[k]}<span class="v"><span><b>${fmt(st.stock[k])}</b> <span class="d">${signed(eco.net[k])}</span></span>${orbit}</span></span>`;
}

/** Power in the top bar: made / used this month, and the batteries underneath (the hover tip has the breakdown). */
function powerChip(eco: Economy) {
  const p = eco.power, used = r1(p.load + p.launch), short = p.shed.length > 0;
  return `<span class="res ${short || p.flare ? "short" : ""}" data-power data-tipk="power">⚡<span class="v"><span><b>${fmt(p.supply)}/${fmt(used)}</b> <span class="d">${signed(p.net)}</span></span>`
    + `<span class="orb ${p.net < 0 && p.charge < 1 ? "short" : ""}">🔋${fmt(p.charge)}/${p.capacity}</span></span></span>`;
}
const r1 = (x: number) => Math.round(x * 10) / 10;

/** How the colony's pops feel, and its unrest (the tooltip says why). */
function moodChip(st: GameState): string {
  const m = happiness(st), { value: h, target } = m, u = st.unrest ?? 0, held = u === 0 && h < HAPPY.unrestBelow && h >= unrestLine(m);
  const trend = target > h ? `<span class="d pos">▲</span>` : target < h ? `<span class="d neg">▼</span>` : "";
  return `<span class="res mood ${u >= 0.5 ? "short" : ""}" data-tipk="mood">${moodFace(h)}<span class="v"><span><b>${h}</b> ${trend}</span>`
    + `<span class="orb ${u > 0 ? "short" : ""}">${u > 0 ? `unrest ${Math.round(u * 100)}%` : held ? "⚔ held" : "calm"}</span></span></span>`;
}

export function renderBar(eco: Economy, st: GameState = ui.state) {
  const landedHere = st.phase === "colony";
  const chips = RESOURCES.map((k) => chip(k, eco, landedHere, st));
  if (landedHere) chips.splice(1, 0, powerChip(eco));
  const res = chips.join("");
  const g = popGrowth(st, eco);
  const w = landedHere ? `<span class="res pops" data-tipk="pops">👥<span class="v"><span><b>${Math.floor(eco.pops)}/${eco.housing}</b> <span class="d ${g.change > 0 ? "pos" : g.change < 0 ? "neg" : "zero"}">${g.change ? signed(g.change) : ""}</span></span>`
    + `<span class="orb ${eco.staffing < 1 ? "short" : ""}">⚒${Math.round(eco.staffing * 100)}%</span></span></span>` + moodChip(st) : "";
  const sp = [0, 1, 3].map((s) => `<button data-speed="${s}" class="ib ${ui.speed === s ? "on" : ""}" title="${s === 0 ? "Pause (Space)" : s === 1 ? "Play" : "Fast"}">${s === 0 ? "⏸" : s === 1 ? "▶" : "⏩"}</button>`).join("");
  const n = st.blocks.length;
  const held = st.blocks.filter((b) => b.owned).length;
  const lanes = st.orbit.slice(0, n / 2).filter((o, i) => [...o, ...st.orbit[mateOf(n, i)]].some(Boolean)).length;
  const goal = ui.won ? `<span class="win">Goal reached!</span>`
    : `<span class="goal" title="${GOAL}">${held}/${n} held · ${lanes}/${n / 2} lanes</span>`;
  const time = st.phase === "orbit" ? `<span class="goal">In orbit</span>` : `<span class="month">M${st.tick}</span><span class="speed">${sp}</span>`;
  const rs = ui.empire.research?.queue[0];
  const eta = rs ? queueEtas(ui.empire)[0] : 0;
  const research = `<button data-openresearch class="rs-btn ${ui.research ? "on" : ""} ${rs ? "" : "idle"}" title="Research tree (T)">🔬<span class="rl"> ${rs ? TECH_BY_ID[rs].name : "Pick research"}</span>${rs ? ` <small>${Number.isFinite(eta) ? `${eta} mo` : "stalled"}</small>` : ""}</button>`;
  const opts = `<button data-opts class="ib ${ui.opts ? "on" : ""}" title="Options">${isMuted() ? "🔇" : "☰"}</button>`;
  setHtml("crumbs", crumbs());
  const nav = alertButton() + `<button data-help class="ib" title="Keys (?)">?</button>`;
  // the system map with no planet picked: the system's orbit (its depots, summed) instead of one colony
  const orbit = ui.view === "system" && ui.selected === null ? sysBarChips(ui.at) : "";
  if (orbit) {
    const month = `<span class="month">M${ui.empire.month}</span><span class="speed">${sp}</span>`;
    setHtml("bar", `<span class="chips">${orbit}${credits()}</span><span class="spacer"></span><span class="goal">🛰 ${ui.sys.name} orbit</span>${month}${nav}${research}${opts}`);
    return;
  }
  if (ui.colony === null) {
    const f = ui.empire.fleet.find((x) => x.kind === "colony");
    const msg = f ? `🚀 To ${planetOf(ui.empire.galaxy, f.to)!.name}: ${Math.max(0, f.arrive - ui.empire.month)} mo` : ui.empire.colonies.some((c) => c.state.phase === "colony") ? `☀ ${ui.sys.name}` : `☀ ${ui.sys.name}: pick a world to settle`;
    setHtml("bar", `<span class="logo">LAYERCAKE</span><span class="goal">${msg}</span><span class="spacer"></span>${clockRuns() ? `<span class="speed">${sp}</span>` : ""}${nav}${research}${opts}`);
    return;
  }
  setHtml("bar", `<span class="chips">${res}${w}${credits()}</span><span class="spacer"></span>${goal}${time}${nav}${research}${opts}`);
}

const credits = () => `<span class="res" data-tipk="credits">💰<span class="v"><span><b>${fmt(ui.empire.credits)}</b></span></span></span>`;

/** The options popover: sound, ring style, save files, a new galaxy. */
function renderOpts() {
  const el = $("opts");
  el.hidden = !ui.opts;
  if (!ui.opts) return;
  setHtml("opts-body", `<h3>Options</h3><div class="optrow">`
    + `<button data-mute class="${isMuted() ? "" : "on"}">${isMuted() ? "🔇 Sound off" : "🔊 Sound on"} <kbd>M</kbd></button>`
    + `<button data-art="pixel" class="${ui.art.pixel ? "on" : ""}" title="Pixel art, or the classic labelled bands">${ui.art.pixel ? "Pixel ring" : "Classic ring"}</button>`
    + `<button data-art="night" class="${ui.art.night ? "on" : ""}" title="The sun moves round the planet">${ui.art.night ? "Day and night" : "Always day"}</button></div>` + saveRows());
}

const TABS: [SideTab, string, string][] = [["colony", "⚒ Colony", "Colony (Q)"], ["yard", "🛠 Yard", "Shipyard (W)"], ["military", "⚔ Forces", "Warships and troops (E)"], ["logistics", "📦 Freight", "Freight (R)"], ["synergies", "✦", "Links (Y)"]];
/** Planet view tabs: one panel at a time instead of a long scroll. Badges flag what wants attention. */
function renderTabs(eco: Economy) {
  const L = eco.launch, k = ui.colony;
  const badge: Record<SideTab, string> = {
    colony: ui.state.queue.length ? `${ui.state.queue.length}` : "",
    yard: k === null ? "" : `${ui.empire.yards.filter((y) => y.planet === k).length || ""}`,
    military: ui.state.blockaded || (k !== null && othersOn(ui.empire, k).some((o) => ui.empire.rivals.find((r) => r.id === o.by)?.war)) ? "!" : "",
    logistics: Object.keys(L.held).length ? "!" : "",
    synergies: `${eco.synergies.length + eco.orbitSynergies.length || ""}`,
  };
  setHtml("tabs", tabStrip(TABS, ui.tab, "data-tab", badge));
}

export const HOTKEYS: Record<string, string> = {
  "district:city": "1", "district:farm": "2", "district:mine": "3", "district:energy": "4", "district:industry": "5", "district:military": "6",
  upgrade: "G", dig: "D", demolish: "X", land: "L", fly: "V",
};
export const toolKey = (t: NonNullable<Tool>) => ("id" in t ? `${t.kind}:${t.id}` : t.kind);

export function toolButton(t: NonNullable<Tool>, label: string, sub: string, opts: { swatch?: string; cost?: Partial<Record<Resource, number>>; tech?: string } = {}) {
  const on = ui.tool && toolKey(ui.tool) === toolKey(t);
  const data = `data-tool="${t.kind}" data-id="${"id" in t ? t.id : ""}"`;
  const locked = opts.tech && !ui.state.techs.includes(opts.tech) ? TECH_BY_ID[opts.tech] : null;
  const poor = !locked && opts.cost && Object.entries(opts.cost).some(([k, v]) => ui.state.stock[k as Resource] < (v ?? 0));
  const key = HOTKEYS[toolKey(t)];
  const title = locked ? `Needs research: ${locked.name}` : poor ? "Not enough resources yet" : "";
  return `<button ${data} class="${on ? "on" : ""} ${locked ? "locked" : ""} ${poor ? "poor" : ""}" ${locked ? "disabled" : ""} title="${title}">`
    + `${opts.swatch ? `<span class="sw" style="background:${opts.swatch}"></span>` : ""}${locked ? "🔒 " : ""}${label}${key ? `<kbd>${key}</kbd>` : ""}`
    + `<small>${locked ? `needs ${locked.name}` : sub}</small></button>`;
}
export const costText = (c: Partial<Record<Resource, number>>) => Object.entries(c).map(([k, v]) => `${v} ${RES_SHORT[k as Resource]}`).join(" ");

export function renderTools() {
  if (ui.state.phase === "orbit") { setHtml("tools", shipPanel(ui.state)); return; }
  const armed = ui.tool ? `<div class="armed">⚒ <b>${toolLabel(ui.tool)}</b> <span class="zero">Esc to stop</span></div>` : "";
  setHtml("tools", `${armed}${foodPanel(economy(ui.state))}${repairPanel(ui.state)}${queuePanel()}`);
}

/** The colony ship in orbit (flight.ts): its battery, its height, and what you can have it do. */
function shipPanel(s: GameState): string {
  const sh = s.ship;
  if (!sh) return `<h3>Colony ship in orbit</h3>`;
  const pct = Math.round((100 * sh.battery) / FLIGHT.battery), sw = sweepOf(s.techs, sh);
  const where = sh.descent !== undefined ? `coming down on block ${sh.at + 1}: lands in ${sh.descent} mo` : sh.to === null ? `holding over block ${sh.at + 1}` : `${sh.land ? "flying down to land on" : "flying to"} block ${sh.to + 1}`;
  const alt = (low: boolean, label: string, tip: string) => `<button data-alt="${low ? "low" : "high"}" class="${sh.low === low ? "on" : ""}" data-tip="${tip}">${label}</button>`;
  return `<h3>Colony ship in orbit</h3>`
    + `<div class="shipbar" data-tip="Recharges ${sh.charge}🔋 a month in this world's sunlight (more near the star)"><span>🔋 ${Math.floor(sh.battery)}/${FLIGHT.battery}</span><i style="width:${pct}%"></i></div>`
    + `<div class="zero">${where} · +${sh.charge}🔋/mo</div>`
    + `<div class="grid">${alt(false, "High orbit", `Surface survey ${2 * (sh.low ? FLIGHT.sweep[1] : sw.radius) + 1} blocks wide, ${FLIGHT.speed[1]} blocks a month, ${FLIGHT.cost[1]}🔋 a new block`)}`
    + `${alt(true, "Low orbit", `Deep scan (deposits) right under the ship, ${FLIGHT.speed[0]} blocks a month, ${FLIGHT.cost[0]}🔋 a new block`)}</div>`
    + `<div class="grid">${toolButton({ kind: "fly" }, "Fly", "click or right-click a block")}${toolButton({ kind: "land" }, "Land", "flies there, touches down")}</div>`
    + `<div class="zero">Your survey drone scans too: click it to pick it. Right-click another planet on the system map to fly on.</div>`;
}

/** Devastation (damage.ts): shown once the colony has damaged blocks, with the auto repair switch. */
function repairPanel(s: GameState) {
  const d = damageSummary(s);
  if (!d.blocks && !s.noRepair) return "";
  const cost = economy(s).repair.minerals, on = !s.noRepair;
  const tip = `Damaged blocks give less and nothing new goes up on them from ${DAMAGE.noBuild}%. Repairs start ${DAMAGE.calm} months after the last hit and cost ${DAMAGE.minerals}⛏ a point: faster beside a city and with Construction Drones`;
  return `<h3 title="${tip}">Repairs <button class="mini" data-repair="${on ? 0 : 1}" title="${on ? "Stop repairing (saves minerals)" : "Repair damaged blocks again"}">🔧 Auto ${on ? "on" : "off"}</button></h3>`
    + (d.blocks ? `<div class="${d.worst >= DAMAGE.noBuild ? "neg" : "zero"} hint">🔥 ${d.blocks} block${d.blocks > 1 ? "s" : ""} damaged (worst ${Math.round(d.worst)}%)`
      + (on ? (d.mending ? ` · 🔧 ${d.mending} mending, ${fmt(cost)}⛏/mo` : " · 🔧 waiting for calm or minerals") : "") + `</div>` : `<div class="zero hint">Nothing damaged</div>`);
}

/** The Yard and Forces tabs (planet view, your colony): Forces is the outline of what is at this planet. */
function renderYard() {
  const k = ui.colony, landedHere = k !== null && ui.state.phase === "colony";
  if (!landedHere) return;
  setHtml("yards", yardPanel(k, true));
  setHtml("military", forcesPanel());
}

function toolLabel(t: NonNullable<Tool>) {
  if (t.kind === "district") return DISTRICT_BY_ID[t.id].name;
  if (t.kind === "building") return BUILDING_BY_ID[t.id].name;
  if (t.kind === "orbital") return ORBITAL_BY_ID[t.id].name;
  if (t.kind === "terrain") return TERRAIN_ACTIONS.find((x) => x.id === t.id)!.name;
  return TOOL_TEXT[t.kind][0];
}

export const monthsText = (m: number) => `${m} mo`;
/** The colony's construction queue: what its builders work on side by side (gold), and what waits its turn. Rows move
 *  up and down (builders take orders from the top) and cancel with a full refund. Self-contained, so it can sit in any panel. */
export function queuePanel(s: GameState = ui.state, colony: number | null = ui.colony) {
  const q = s.queue, etas = buildEtas(s).done, crews = builders(s);
  let free = crews;
  const rows = q.map((o, k) => {
    const where = "block" in o.action ? (o.action.kind === "orbital" ? ` · ${layerName(o.action.layer, true).toLowerCase()} orbit ${o.action.block + 1}` : ` · block ${o.action.block + 1}`) : "";
    const wait = Object.entries(o.waiting ?? {}).filter(([, v]) => (v ?? 0) > 0);
    const active = !wait.length && free > 0;
    if (active) free--;
    const pct = active ? Math.round(((o.total - o.left) / o.total) * 100) : 0;
    const coming = colony !== null ? deliveriesTo(ui.empire, colony).filter((f) => wait.some(([r]) => r === f.cargo!.resource)) : [];
    const lifting = wait.some(([r]) => s.stock[r as Resource] >= 1);
    const waitText = wait.length ? `<small class="${coming.length || lifting ? "" : "neg"}" title="${coming.length ? "A freighter is bringing it" : lifting ? "Coming up by launch" : "No freighter free in this system"}"> · needs ${wait.map(([r, v]) => `${fmt(v!)}${RES_SHORT[r as Resource]}`).join(" ")}${coming.length ? ` 📦${Math.max(0, Math.min(...coming.map((f) => f.arrive)) - ui.empire.month)} mo` : lifting ? " ⬆" : ""}</small>` : "";
    return `<div class="qrow ${active ? "active" : ""}"><span class="qfill" style="width:${pct}%"></span>`
      + `<span>${wait.length ? "📦" : active ? "⚒" : "⏳"} ${actionName(o.action)}<small>${where}</small>${waitText}</span><span class="eta">${monthsText(etas[k])}</span>`
      + `<button data-qmove="${k}" data-d="-1" ${k ? "" : "disabled"} title="Earlier">▲</button><button data-qmove="${k}" data-d="1" ${k < q.length - 1 ? "" : "disabled"} title="Later">▼</button>`
      + `<button data-cancel="${k}" title="Cancel: full refund">✕</button></div>`;
  }).join("");
  const tip = `${crews} builder${crews > 1 ? "s" : ""}: ${crews > 1 ? "that many orders go up at once" : "one order at a time"}. More with cities of level ${BUILDERS.cityLevel}+ and Construction Drones`;
  return `<h3>Construction <span class="sub" title="${tip}">⚒${crews} · ${q.length}/${BUILD_TIME.queueMax}</span></h3>`
    + (rows || `<div class="zero hint">Idle. Click a block to build.</div>`);
}

/** This depot's fill, and what went down by itself to keep it from jamming. */
function depotLine(L: Economy["launch"]) {
  const used = depotUsed(ui.state), cap = depotCapacity(ui.state), pct = Math.min(100, Math.round((used / cap) * 100));
  const cleared = (Object.entries(L.cleared) as [Resource, number][]).filter(([, v]) => v >= 1).map(([k, v]) => `${fmt(v)}${RES_SHORT[k]}`).join(" ");
  return `<div class="depot" title="Orbital Depots add room"><span>🛰 Depot</span><span class="dbar"><span style="width:${pct}%" class="${used >= cap * 0.9 ? "over" : ""}"></span></span><small>${fmt(used)}/${cap}</small></div>`
    + (cleared ? `<div class="zero hint">⬇ ${cleared} sent down to make room</div>` : "");
}

/** Where the colony's food comes from and where it goes, with a warning before (and while) pops starve. */
function foodPanel(eco: Economy) {
  const blocks = eco.blocks.reduce((t, b) => t + (b.yield.food ?? 0), 0);
  const base = BASE_YIELD.food, g = popGrowth(ui.state, eco);
  const stock = ui.state.stock.food, net = eco.net.food - g.food;
  const row = (label: string, v: number, tip = "") => (v ? `<div class="food-row"${tip ? ` title="${tip}"` : ""}><span>${label}</span><b class="${v > 0 ? "pos" : "neg"}">${signed(Math.round(v * 100) / 100)}</b></div>` : "");
  let warn = "";
  if (eco.shortages.includes("food")) warn = `<div class="food-warn starving">⚠ Starving: pops die and food users run at half</div>`;
  else if (net < 0 && stock / -net < 36) {
    const months = Math.floor(stock / -net);
    warn = `<div class="food-warn ${months < 12 ? "starving" : ""}">⚠ Food runs out in ${months} mo</div>`;
  } else if (g.why === "no food in store") warn = `<div class="food-warn">Growth waits for food</div>`;
  // the breakdown only when food is going the wrong way; otherwise one line
  if (net >= 0 && !warn) return "";
  return `<h3>Food <span class="sub">🌾${Math.floor(stock)} · ${signed(Math.round(net * 100) / 100)}/mo</span></h3>`
    + `<div class="food">${row("Farms and land", blocks)}${row("Colony base", base)}`
    + row(`${Math.floor(eco.pops)} pops eat`, -eco.upkeep.pops, `${POP.food} food a month per pop`)
    + row("Troops eat", -eco.upkeep.troops, `The garrison and your stacks here eat what the pops they were drafted from ate: ${POP.food * POP.infantry} per infantry, ${POP.food * POP.specialist} per specialist. They eat from the depot first (freighters can keep it stocked), then the store; with both empty, stacks lose strength`)
    + row("Fed from the depot", eco.upkeep.depot, "The troops' food comes out of the depot in orbit first")
    + row("New pops", -g.food, `Each new pop eats ${POP.foodPerPop} food from the store as it grows`)
    + `</div>${warn}`;
}

const HELD_ICON: Record<Held, string> = { capacity: "🚀", power: "⚡", "depot full": "📦", "surface keeps": "🏔", "surface empty": "🏔", blockade: "🔒" };
const HELD_SHORT: Record<Held, string> = {
  capacity: "launch capacity full", power: "no spare power for launches", "depot full": "depot full",
  "surface keeps": "the surface keeps its reserve", "surface empty": "none on the surface", blockade: "enemy fleet in low orbit",
};
/** What stops launches, and what to do about it. */
function heldFix(why: Held, eco: Economy): string {
  const L = eco.launch;
  switch (why) {
    case "capacity": return `All ${L.capUp} units of launch capacity are used this month. A Spaceport adds ${LAUNCH.spaceport}, a Space Elevator ${LAUNCH.elevator}, and Freight Lines research half again.`;
    case "power": return `Launches draw ${L.energyPerUnit}⚡ a unit from spare power, and the batteries only down to half. Spare power now: ${fmt(Math.max(0, eco.power.supply - eco.power.load))}. Build a generator, or switch a block off.`;
    case "depot full": return "This depot is full. An Orbital Depot adds room, or freighters move goods to depots with room.";
    case "surface keeps": return `The surface keeps ${AUTO_LIFT.keepSurface} of a good (or ${AUTO_LIFT.feedMonths} months of its own use, if more) and feeds the depot only the rest.`;
    case "surface empty": return "There is none on the surface to lift. Make more, or set ⬇ drain to have the system bring it.";
    case "blockade": return "An enemy fleet in low orbit stops every launch. Drive it off.";
  }
}
/** One good's launch this month, for the stock table: going up, held (and why), coming down, or stocked. */
function launchNow(st: GameState, eco: Economy, k: Resource): { text: string; cls: string; tip: string } {
  const L = eco.launch, h = L.held[k], target = depotTarget(st, k);
  const went = L.auto.filter((a) => a.resource === k).reduce((t, a) => t + a.amount, 0)
    + st.lifts.reduce((t, l, i) => t + (l.resource === k && l.up ? Math.max(0, L.moved[i] ?? 0) : 0), 0);
  const why = [...new Set(L.auto.filter((a) => a.resource === k).map((a) => a.why))].join(", ");
  if (h) return { text: `${went ? `⬆${fmt(went)} ` : ""}${HELD_ICON[h.why]}`, cls: "neg", tip: `${fmt(h.left)} more ${k} wanted up (${why || "its depot share"}): ${HELD_SHORT[h.why]}. ${heldFix(h.why, eco)}` };
  if (went) return { text: `⬆${fmt(went)}`, cls: "pos", tip: `Going up this month: ${fmt(went)} ${k}${why ? ` (${why})` : ""}` };
  if (L.imported[k]) return { text: `⬇${fmt(L.imported[k]!)}`, cls: "pos", tip: `Coming down this month: ${fmt(L.imported[k]!)} ${k} for the surface (it drains the depot)` };
  if (planOf(st, k) === "drain") return { text: "·", cls: "zero", tip: `Draining ${k}: the surface has its ${drainLevel(eco.surfaceUse, k)} (${AUTO_LIFT.drainMonths} months of use), so nothing comes down this month. Freighters keep the depot's share of ${target} filled from depots that feed it.` };
  return { text: "·", cls: "zero", tip: `Share full: orbit holds ${fmt(st.orbitStock[k])} of the ${target} this depot keeps, and nothing waits for more. Give it a bigger share to keep more up; freighters take it to depots that drain it.` };
}

function renderLogistics(eco: Economy) {
  if (ui.state.phase !== "colony") { setHtml("logistics", ""); return; }
  const L = eco.launch, cap = launchCapacity(ui.state);
  const src = [cap.elevators ? `${cap.elevators}× Elevator` : "", cap.ports ? `${cap.ports}× Spaceport` : "", "shuttles"].filter(Boolean).join(", ");
  const st = ui.state;
  // the depot's capacity split into a share per good (one bar, a knob between each pair); per good the planet feeds
  // its share or drains it
  const room = depotCapacity(st);
  const keep = (k: Resource) => {
    const p = planOf(st, k), t = depotTarget(st, k);
    const tip = p === "feed"
      ? `Feeds: launches fill this depot's ${t} ${k} from what the surface can spare (it keeps ${feedReserve(eco.surfaceUse, k)}), and freighters take it to depots in the system that drain it. Click: drain`
      : `Drains: freighters fill this depot's ${t} ${k} from depots that feed it, and launches bring it down to keep ${drainLevel(eco.surfaceUse, k)} on the surface. Click: feed`;
    return `<button data-plan="${k}" class="ib ${p}" title="${tip}">${RES_SHORT[k]}${p === "feed" ? "⬆" : "⬇"} <span data-sharepct="${k}">${shareOf(st, k)}%</span></button>`;
  };
  let at = 0;
  const segs = LIFTABLE.map((k) => { const w = shareOf(st, k), x = at; at += w; return `<span class="seg ${k}" data-seg="${k}" style="left:${x}%;width:${w}%"></span>`; }).join("");
  const knobs = LIFTABLE.slice(0, -1).map((k, i) => {
    const x = LIFTABLE.slice(0, i + 1).reduce((t, g) => t + shareOf(st, g), 0);
    return `<span class="knob" data-knob="${i}" style="left:${x}%" title="Drag: ${k} | ${LIFTABLE[i + 1]}"></span>`;
  }).join("");
  const bar = `<div class="sharebar" data-sharebar="${LIFTABLE.map((k) => shareOf(st, k)).join(",")}" title="This depot's ${room} split per good: drag a knob to move room from one good to the next">${segs}${knobs}</div>`;
  const table = `<table class="stocks"><tr><th></th>${LIFTABLE.map((k) => `<th title="${k}">${RES_SHORT[k]}</th>`).join("")}</tr>`
    + `<tr><td title="Surface">🏔</td>${LIFTABLE.map((k) => `<td>${fmt(st.stock[k])}</td>`).join("")}</tr>`
    + `<tr><td title="Orbit">🛰</td>${LIFTABLE.map((k) => `<td>${fmt(st.orbitStock[k])}</td>`).join("")}</tr>`
    + `<tr class="now"><td title="This month: what goes up, or why nothing does">⇡</td>${LIFTABLE.map((k) => { const n = launchNow(st, eco, k); return `<td class="${n.cls}" title="${n.tip}">${n.text}</td>`; }).join("")}</tr>`
    + `</table>`;
  const orders = ui.state.lifts.map((l, i) => {
    const moved = Math.abs(L.moved[i] ?? 0), stalled = moved < l.amount;
    return `<div class="route">${l.up ? "⬆" : "⬇"} ${l.amount}${RES_SHORT[l.resource]}/mo <span class="${stalled ? "neg" : "zero"}">${moved} moving</span> <button data-unlift="${i}" class="ib" title="Stop">✕</button></div>`;
  }).join("");
  const byWhy = new Map<string, string[]>();
  for (const a of L.auto) byWhy.set(a.why, [...(byWhy.get(a.why) ?? []), `${a.amount}${RES_SHORT[a.resource]}`]);
  const list = (x: Partial<Record<Resource, number>>) => (Object.entries(x) as [Resource, number][]).map(([k, v]) => `${fmt(v)}${RES_SHORT[k]}`).join(" ");
  const drained = list(L.imported);
  // what holds launches back, one line per cause, with the fix in the tip
  const causes = new Map<Held, Resource[]>();
  for (const k of LIFTABLE) { const h = L.held[k]; if (h) causes.set(h.why, [...(causes.get(h.why) ?? []), k]); }
  const heldLines = [...causes].map(([why, ks]) => `<div class="neg hint" title="${HELD_SHORT[why]}. ${heldFix(why, eco)}">${HELD_ICON[why]} ${ks.map((k) => RES_SHORT[k]).join("")} held</div>`).join("");
  const auto = [...[...byWhy].map(([why, xs]) => `Auto ⬆ ${xs.join(" ")} (${why}).`), drained ? `Auto ⬇ ${drained} (drains the depot).` : ""].filter(Boolean).join(" ");
  // launch capacity in the heading; what went up or down this month and why is in the table's ⇡ row tips
  const caps = `Launches this month: ⬆ ${L.usedUp}/${L.capUp} (${src}), ⬇ ${L.usedDown}/${L.capDown}, ${L.energyPerUnit}⚡ a unit.${auto ? ` ${auto}` : ""}`;
  setHtml("logistics", `<h3>Surface ⇄ orbit <span class="sub" title="${caps.replace(/<[^>]+>/g, " ").replace(/"/g, "'")}">⬆${L.usedUp}/${L.capUp}</span></h3>${table}
    <div class="keeps" title="This depot's ${room} split per good. ⬆ feed: this planet fills its share. ⬇ drain: the system fills it and the planet takes it down">${bar}<div class="plans">${LIFTABLE.map(keep).join("")}</div></div>
    ${heldLines}${ui.colony !== null ? depotLine(L) + hullLine(ui.colony) + deliveryLines(ui.colony) : ""}
    <details id="lf-manual" class="manual"><summary>Manual launches${ui.state.lifts.length ? ` (${ui.state.lifts.length})` : ""}</summary>
    ${orders}
    <div class="row"><select id="lf-dir"><option value="up">⬆ Up</option><option value="down">⬇ Down</option></select>
    <select id="lf-amt">${LAUNCH.amounts.map((a) => `<option>${a}</option>`).join("")}</select>
    <select id="lf-res">${LIFTABLE.map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    <button data-addlift>Set</button></div></details>`);
}

export function yieldList(y: Partial<Record<string, number>>) {
  const keys = (["workers", ...OUTPUTS] as const).filter((k) => (y[k] ?? 0) !== 0);
  return keys.length ? keys.map((k) => `${k === "workers" ? "👥" : RES_SHORT[k]}${signed(y[k]!)}`).join(" ") : `<span class="zero">nothing</span>`;
}

export const TOOL_TEXT: Record<BlockTool, [string, string]> = {
  scan: ["Satellite", `A survey satellite (${FLIGHT.satellite}🔋): shows ${2 * SCAN.survey + 1} blocks' surface.`],
  land: ["Land", "The ship flies there and touches down: your first city."],
  fly: ["Fly", "The colony ship flies there, scanning the ground it passes over."],
  upgrade: ["Level up", `+1 district level (max ${CITY.maxLevel}).`],
  dig: ["Dig", `Lower a block one level for ${DIG.minerals}⛏ and dig out its deposit.`],
  demolish: ["Demolish", "Half the cost back."],
  extend: ["Grow the ring", "Pick a block: a new segment goes in after it, and one after its partner across the ring."],
};

export function renderInfo(eco: Economy) {
  const target = ui.hover ?? ui.pinned;
  let html = target || ui.tool ? "" : ringLine(ui.state);
  // a foothold, or a planet you are invading: the invasion first (it is what this colony is for)
  if (!target && !ui.tool && ui.colony !== null && ui.state.beachhead) html = invadePanel(ui.colony) + html;
  if (ui.tool) {
    const t = ui.tool;
    let name = "", desc = "";
    if (t.kind === "district") { name = DISTRICT_BY_ID[t.id].name + " district"; }
    else if (t.kind === "building") { name = BUILDING_BY_ID[t.id].name; desc = BUILDING_BY_ID[t.id].desc; }
    else if (t.kind === "terrain") { const ta = TERRAIN_ACTIONS.find((x) => x.id === t.id)!; name = ta.name; desc = ta.desc; }
    else if (t.kind === "orbital") { const o = ORBITAL_BY_ID[t.id]; name = o.name; desc = `${o.desc} (${o.layers.map((l) => layerName(l, true)).join("/")})`; }
    else [name, desc] = TOOL_TEXT[t.kind];
    html += `<h3>${name}</h3>${desc ? `<div class="zero">${desc}</div>` : ""}`;
  }
  if (target && target.level !== undefined) {
    const { block, level } = target, id = ui.state.orbit[block][level];
    if (id) {
      const oe = eco.orbit[block][level]!;
      html += `<h3>${ORBITAL_BY_ID[id].name} <span class="sub">${layerName(level, true)} · block ${block + 1}</span></h3>`;
      html += `<div>${oe.dark ? `<span class="neg">🔌 No power</span>` : yieldList(oe.yield)}</div><ul>${oe.sources.map((s) => `<li>${s}</li>`).join("")}</ul>`;
    } else html += `<h3>${layerName(level)} · block ${block + 1}</h3><div class="zero">free</div>`;
  } else if (target) {
    const i = target.block, b = ui.state.blocks[i], be = eco.blocks[i];
    const n = ui.state.blocks.length, stack = ui.state.orbit[i];
    html += `<h3>Block ${i + 1} <span class="sub">${b.owned ? "" : "wild · "}lane ${mateOf(n, i) + 1}</span></h3>`;
    if (stack.some(Boolean)) html += `<div class="zero">🛰 ${([1, 0] as const).filter((l) => stack[l]).map((l) => `${layerName(l, true)} ${ORBITAL_BY_ID[stack[l]!].name}`).join(" · ")}</div>`;
    if (b.vision === 0) html += `<div class="zero">Unknown ground</div>`;
    else {
      html += `<div>${TERRAIN_BY_ID[b.terrain].name} h${b.height} · ${b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "?"}${b.district ? ` · ${districtName(b)}${b.district === "city" ? ` L${b.level}` : ""}` : ""}${buildingsOn(b).map((id) => ` · ${BUILDING_BY_ID[id].name}`).join("")}${b.focus && b.district === "city" ? ` · ${FOCUS_BY_ID[b.focus]?.name ?? ""}` : ""}</div>`;
      if (b.district === "city") html += `<div class="zero">Border ${Math.min(b.border, reachOf(b))}/${reachOf(b)}${b.border < reachOf(b) ? ` · grows in ${growthNeeded(b) - b.growth} mo` : ""}</div>`;
      if (b.district) {
        if (be.dark) html += `<div class="neg">🔌 ${(ui.state.off ?? []).includes(i) ? "Switched off" : "No power"}</div>`;
        else html += `<div>${yieldList(be.yield)}${be.efficiency < 1 ? ` <span class="neg">(${Math.round(be.efficiency * 100)}% efficiency)</span>` : ""}</div>`;
        if (be.sources.length) html += `<ul>${be.sources.map((s) => `<li>${s}</li>`).join("")}</ul>`;
      }
    }
  }
  const a = actionFor(ui.tool, target);
  if (a) {
    const why = check(ui.state, a);
    if (why) html += `<div class="why">✗ ${why}</div>`;
    else if (a.kind === "upgrade") html += `<div>L${nextLevel(ui.state.blocks[a.block])} · ${costText(costOf(ui.state, a).surface)} → ${yieldList(preview(ui.state, a)!)}/mo</div>`;
    else if (a.kind === "extend") html += `<div>${costText(costOf(ui.state, a).surface)} · ${RING.extend.months} mo</div>`;
    else if (a.kind === "orbital") html += `<div>${costText(orbitalCost(ui.state, a.id, a.block, a.layer))} → ${yieldList(preview(ui.state, a)!)}/mo</div>`;
    else if (ui.state.phase === "colony") html += `<div>→ ${yieldList(preview(ui.state, a)!)}/mo</div>`;
  }
  setHtml("info", html);
}

export function renderSynergies(eco: Economy) {
  const count = (id: string) => eco.synergies.filter((s) => s.synergy.id === id).length;
  const ocount = (id: string) => eco.orbitSynergies.filter((s) => s.synergy.id === id).length;
  const rows = [...SYNERGIES.map((s) => ({ c: count(s.id), desc: s.desc + (s.tech && !ui.state.techs.includes(s.tech) ? ` 🔒 ${TECH_BY_ID[s.tech].name}` : ""), bad: s.bad })), ...ORBIT_SYNERGIES.map((s) => ({ c: ocount(s.id), desc: s.desc, bad: false }))]
    .sort((a, b) => Number(b.c > 0) - Number(a.c > 0));
  setHtml("synergies", `<h3>Neighbour links</h3>${rows.map((r) => `<div class="syn ${r.c ? "active" : "idle"} ${r.bad ? "bad" : ""}"><span class="n">${r.c ? `×${r.c}` : ""}</span>${r.desc}</div>`).join("")}`);
}

export function renderNewGame() {
  $("newgame").innerHTML = `<h3>New galaxy</h3><div class="row">
    <label>Seed <input id="ng-seed" type="number" value="${Math.floor(Math.random() * 100000)}"></label>
    <button id="ng-go" class="danger">Start over</button></div>`;
}
