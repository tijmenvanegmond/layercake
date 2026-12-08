// Renders the header bar and side panels, and dispatches to the planet or system view.
import { warLine } from "./war.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { renderGalaxy, renderGalaxySide } from "./galaxy.ts";
import { renderNav } from "./nav.ts";
import { shipsLeft } from "../rules/empire.ts";
import { BASE_YIELD, POP, BUILD_TIME, CITY, DIG, GOAL, LAUNCH, LAYERS, ORBIT_SYNERGIES, SCAN_RADIUS, SYNERGIES, TECHS, TERRAIN_ACTIONS } from "../rules/data.ts";
import { popGrowth, actionName, depotCapacity, depotUsed, BUILDING_BY_ID, check, DEPOSIT_BY_ID, launchCapacity, LIFTABLE, queueEta, DISTRICT_BY_ID, economy, growthNeeded, mateOf, ORBITAL_BY_ID, orbitalCost, preview, reachOf, TECH_BY_ID, TERRAIN_BY_ID  } from "../rules/engine.ts";
import type { Economy } from "../rules/engine.ts";
import { RESOURCES } from "../rules/types.ts";
import type { Resource } from "../rules/types.ts";
import { isMuted } from "./fx.ts";
import { renderPlanet } from "./planet.ts";
import { renderMenu } from "./menu.ts";
import { renderResearch, renderTechs } from "./research.ts";
import { deliveriesTo } from "../rules/logistics.ts";
import { actionFor, clockRuns, ui } from "./state.ts";
import type { BlockTool, Tool } from "./state.ts";
import { deliveryLines, hullLine, renderSystem, renderSystemSide, shipButton, systemOrbitLine } from "./system.ts";
import { $, fmt, RES_ICON, RES_SHORT, galaxySvg, setHtml, signed, svg, sysSvg } from "./util.ts";

// ------------------------------------------------------------------ render
let lastView = "";
export function render() {
  const eco = economy(ui.state);
  const sysView = ui.view === "system";
  const viewKey = `${ui.view}:${ui.colony}`;
  if (viewKey !== lastView) { lastView = viewKey; $("fx").innerHTML = ""; } // effects belong to the view they started in
  svg.style.display = ui.view === "planet" ? "" : "none";
  sysSvg.style.display = sysView ? "" : "none";
  renderBar(eco);
  renderNav();
  if (ui.view !== "planet") renderMenu();
  galaxySvg.style.display = ui.view === "galaxy" ? "" : "none";
  if (ui.view === "galaxy") { sysSvg.style.display = "none"; renderGalaxy(); renderGalaxySide(); renderResearch(); return; }
  if (sysView) { renderSystem(); renderSystemSide(); renderResearch(); return; }
  renderPlanet(eco);
  renderMenu();
  renderTools();
  renderInfo(eco);
  renderTechs();
  renderResearch();
  renderSynergies(eco);
}

export function renderBar(eco: Economy) {
  const landedHere = ui.state.phase === "colony";
  const orb = (k: Resource) => (k === "research" || !landedHere ? ""
    : `<span class="orb ${eco.orbitShortages.includes(k) ? "short" : ""}" data-orb="${k}" title="${k} in orbit (ships, freight, orbitals)">🛰<b>${fmt(ui.state.orbitStock[k])}</b><span class="d">${signed(eco.orbitNet[k])}</span></span>`);
  const res = RESOURCES.map((k) => `<span class="res ${eco.shortages.includes(k) ? "short" : ""}" data-res="${k}" title="${k} on the surface">${RES_ICON[k]} <b>${fmt(ui.state.stock[k])}</b> <span class="d">${signed(eco.net[k])}</span>${orb(k)}</span>`).join("");
  const g = popGrowth(ui.state, eco);
  const popTip = `Pops ${eco.pops.toFixed(2)} of ${eco.housing} housing (cities house them), ${eco.workersDemand} jobs (districts). `
    + `Each pop eats ${POP.food} food a month. Pops grow into free housing, eating ${POP.foodPerPop} food per new pop; slower when jobless, without a food surplus or under blockade. `
    + `They starve when food runs out, leave when over housing, and are drafted for infantry (${POP.infantry} each) and specialists (${POP.specialist} each).`;
  const w = landedHere ? `<span class="res pops" title="${popTip}">👥 <b>${Math.floor(eco.pops)}/${eco.housing}</b> <span class="d ${g.change > 0 ? "pos" : g.change < 0 ? "neg" : "zero"}">${g.change ? signed(g.change) : "±0"}${g.why && g.why !== "growing" ? ` ${g.why}` : ""}</span>`
    + ` <span class="d staff ${eco.staffing < 1 ? "neg" : "zero"}" title="${Math.floor(eco.pops)} pops for ${eco.workersDemand} jobs">⚒${Math.round(eco.staffing * 100)}%</span></span>` : "";
  const sp = [0, 1, 3].map((s) => `<button data-speed="${s}" class="${ui.speed === s ? "on" : ""}">${s === 0 ? "⏸" : s === 1 ? "▶" : "⏩"}</button>`).join("");
  const n = ui.state.blocks.length;
  const held = ui.state.blocks.filter((b) => b.owned).length;
  const lanes = ui.state.orbit.slice(0, n / 2).filter((o, i) => [...o, ...ui.state.orbit[mateOf(n, i)]].some(Boolean)).length;
  const goal = ui.won ? `<span class="win">Goal reached in month ${ui.state.tick}!</span>`
    : `<span class="goal" title="${GOAL}">Held ${held}/${n} · lanes ${lanes}/${n / 2}</span>`;
  const time = ui.state.phase === "orbit" ? `<span class="goal">In orbit: scan, then land</span>` : `<span>Month ${ui.state.tick}</span>${sp}`;
  const rs = ui.empire.research?.queue[0];
  const research = `<button data-openresearch class="${ui.research ? "on" : ""}" title="Research tree (T)">🔬 ${rs ? TECH_BY_ID[rs].name : "Research"}</button>`;
  const mute = `<button data-mute title="Sound on/off (M)">${isMuted() ? "🔇" : "🔊"}</button>`
    + (ui.view === "planet" ? `<button data-art="pixel" class="${ui.art.pixel ? "on" : ""}" title="Ring style: pixel art, or classic solid bands with labels">🏙</button>`
      + `<button data-art="night" class="${ui.art.night ? "on" : ""}" title="Day and night: the sun moves round the planet">🌗</button>` : "");
  const here = ui.colony !== null ? planetOf(ui.empire.galaxy, ui.colony)! : null;
  const nav = (ui.view !== "planet" && here ? `<button data-view="planet" title="Back to your colony (Tab)">🪐 ${here.name}</button>` : "")
    + (ui.view !== "system" ? `<button data-view="system" title="System map (Tab)">☀ ${ui.empire.galaxy.systems[ui.colony !== null ? sysOf(ui.colony) : ui.at].name}</button>` : "")
    + (ui.view !== "galaxy" ? `<button data-view="galaxy" title="Galaxy map (Tab)">🌌 Galaxy</button>` : "");
  if (ui.colony === null) {
    const f = ui.empire.fleet.find((x) => x.kind === "colony");
    const msg = f ? `🚀 Colony ship on its way to ${planetOf(ui.empire.galaxy, f.to)!.name}: ${Math.max(0, f.arrive - ui.empire.month)} months` : `☀ ${ui.sys.name} system: pick a world for your colony ship`;
    setHtml("bar", `<span class="goal">${msg}</span><span class="spacer"></span>${clockRuns() ? sp : ""}${nav}${research}${mute}`);
    return;
  }
  const cr = `<span class="res" title="Credits: your treasury. Selling to other factions earns them, buying spends them">💰 <b>¢${fmt(ui.empire.credits ?? 0)}</b></span>`;
  setHtml("bar", `${res}${w}${cr}<span class="spacer"></span>${goal}${time}${nav}${research}${mute}`);
}

export const HOTKEYS: Record<string, string> = {
  "district:city": "1", "district:farm": "2", "district:mine": "3", "district:energy": "4", "district:industry": "5",
  upgrade: "G", survey: "S", deep: "V", dig: "D", demolish: "X", scan: "S", land: "L",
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
  if (ui.state.phase === "orbit") {
    setHtml("tools", `<h3>Colony ship in orbit</h3>
      <div class="grid">${toolButton({ kind: "scan" }, "Scan", `${ui.state.scansLeft} left · ${2 * SCAN_RADIUS + 1} blocks`)}${toolButton({ kind: "land" }, "Land", "pick the site")}</div>
      <p class="zero" style="font-size:12px;margin:6px 0 0">Sweep the surface with the scanner, then land on any seen block that isn't water. The landing block becomes your first City; its border starts 1 step out and grows to 2 over the months. Grow cities or found new ones to reach further. Every block has an orbit above it, shared as one lane with the block opposite it.</p>`);
    return;
  }
  const eco = economy(ui.state);
  const armed = ui.tool ? `<div class="armed">Placing: <b>${toolLabel(ui.tool)}</b> · click blocks to repeat · Esc to stop</div>` : "";
  setHtml("tools", `<h3>Build</h3>
    <div class="zero" style="font-size:12px">Click a block, or an orbit slot <b>＋</b>, to see what fits there. Shift-click a choice to keep placing it. Keys: 1-5 districts, G grow, S scan, V deep, D dig, X demolish.</div>${armed}
    ${foodPanel(eco)}${queuePanel()}${logisticsPanel(eco)}
    <h3 style="margin-top:8px">Empire <span class="zero" style="text-transform:none;letter-spacing:0">(${shipsLeft(ui.empire)} ship${shipsLeft(ui.empire) === 1 ? "" : "s"} ready · Tab for the system map)</span></h3>${ui.colony !== null ? shipButton(ui.colony) : ""}`);
}

function toolLabel(t: NonNullable<Tool>) {
  if (t.kind === "district") return DISTRICT_BY_ID[t.id].name;
  if (t.kind === "building") return BUILDING_BY_ID[t.id].name;
  if (t.kind === "orbital") return ORBITAL_BY_ID[t.id].name;
  if (t.kind === "terrain") return TERRAIN_ACTIONS.find((x) => x.id === t.id)!.name;
  return TOOL_TEXT[t.kind][0];
}

export const monthsText = (m: number) => `${m} mo`;
function queuePanel() {
  const q = ui.state.queue;
  const rows = q.map((o, k) => {
    const pct = Math.round(((o.total - o.left) / o.total) * 100);
    const where = "block" in o.action ? (o.action.kind === "orbital" ? ` · ${LAYERS[o.action.layer].short.toLowerCase()} orbit ${o.action.block + 1}` : ` · block ${o.action.block + 1}`) : "";
    const wait = Object.entries(o.waiting ?? {}).filter(([, v]) => (v ?? 0) > 0);
    const coming = ui.colony !== null ? deliveriesTo(ui.empire, ui.colony).filter((f) => wait.some(([r]) => r === f.cargo!.resource)) : [];
    const lifting = wait.some(([r]) => ui.state.stock[r as Resource] >= 1);
    const waitText = wait.length ? `<small class="${coming.length || lifting ? "" : "neg"}"> · waiting for ${wait.map(([r, v]) => `${fmt(v!)}${RES_SHORT[r as Resource]}`).join(" ")}${coming.length ? `, arriving in ${Math.max(0, Math.min(...coming.map((f) => f.arrive)) - ui.empire.month)} mo` : lifting ? ": coming up by launch" : ": no free freighter or none in the system"}</small>` : "";
    return `<div class="qrow ${k === 0 ? "active" : ""}"><span class="qfill" style="width:${k === 0 ? pct : 0}%"></span>`
      + `<span>${wait.length ? "📦" : k === 0 ? "⚒" : "⏳"} ${actionName(o.action)}<small>${where}</small>${waitText}</span><span class="eta">${monthsText(queueEta(ui.state, k))}</span>`
      + `<button data-cancel="${k}" title="Cancel: full refund">✕</button></div>`;
  }).join("");
  return `<h3 style="margin-top:8px">Construction <span class="zero" style="text-transform:none;letter-spacing:0">(1 builder · ${q.length}/${BUILD_TIME.queueMax} queued)</span></h3>`
    + (rows || `<div class="zero" style="font-size:12px">Idle. Builds are paid when ordered and take months; the builder does them in order.</div>`);
}

/** This depot's fill, what fills it when it's nearly full, and what went down by itself to keep it from jamming. */
function depotLine(L: Economy["launch"]) {
  const used = depotUsed(ui.state), cap = depotCapacity(ui.state), full = used >= cap * 0.9;
  const hogs = [...LIFTABLE].filter((k) => ui.state.orbitStock[k] >= 1).sort((a, b) => ui.state.orbitStock[b] - ui.state.orbitStock[a]).slice(0, 2)
    .map((k) => `${fmt(ui.state.orbitStock[k])} ${RES_SHORT[k]}`).join(", ");
  const cleared = (Object.entries(L.cleared) as [Resource, number][]).filter(([, v]) => v >= 1).map(([k, v]) => `${fmt(v)} ${RES_SHORT[k]}`).join(", ");
  return `<div class="${full ? "neg" : "zero"}" style="font-size:12px">This depot: ${fmt(used)}/${cap}${full ? ` · nearly full (mostly ${hogs})` : ""}. Build an Orbital Depot for more.</div>`
    + (cleared ? `<div class="zero" style="font-size:12px">⬇ ${cleared} going down this month to keep room for what builds and launches need.</div>` : "")
    + `<div class="zero" style="font-size:12px">Orbital builds and ships can use goods anywhere in the system or on this surface: launches lift them and freighters bring them here. Goods nobody needs go down by themselves when the depot fills up.</div>`;
}

/** Where the colony's food comes from and where it goes, with a warning before (and while) pops starve. */
function foodPanel(eco: Economy) {
  const blocks = eco.blocks.reduce((t, b) => t + (b.yield.food ?? 0), 0);
  const base = BASE_YIELD.food, g = popGrowth(ui.state, eco);
  const stock = ui.state.stock.food, net = eco.net.food - g.food;
  const row = (label: string, v: number, tip = "") => (v ? `<div class="food-row"${tip ? ` title="${tip}"` : ""}><span>${label}</span><b class="${v > 0 ? "pos" : "neg"}">${signed(Math.round(v * 100) / 100)}</b></div>` : "");
  let warn = "";
  if (eco.shortages.includes("food")) warn = `<div class="food-warn starving">⚠ Starving: the store is empty. Pops die each month and everything that eats food runs at half. Build farms, or stand the garrison down.</div>`;
  else if (net < 0) {
    const months = Math.floor(stock / -net);
    warn = `<div class="food-warn ${months < 12 ? "starving" : ""}">⚠ Eating more than you grow: the store runs out in ${months} month${months === 1 ? "" : "s"}, then pops starve.</div>`;
  } else if (g.why === "no food in store") warn = `<div class="food-warn">Growth waits for food: each new pop eats ${POP.foodPerPop} 🌾 from the store.</div>`;
  return `<h3 style="margin-top:8px">Food <span class="zero" style="text-transform:none;letter-spacing:0">(🌾 ${Math.floor(stock)} in store · ${signed(Math.round(net * 100) / 100)} a month)</span></h3>`
    + `<div class="food">${row("Farms and land", blocks)}${row("Colony base", base)}`
    + row(`${Math.floor(eco.pops)} pops eat`, -eco.upkeep.pops, `${POP.food} food a month per pop`)
    + row("Garrison eats", -eco.upkeep.troops, `Soldiers eat what the pops they were drafted from ate: ${POP.food * POP.infantry} per infantry, ${POP.food * POP.specialist} per specialist`)
    + row("New pops", -g.food, `Each new pop eats ${POP.foodPerPop} food from the store as it grows`)
    + `</div>${warn}`;
}

function logisticsPanel(eco: Economy) {
  const L = eco.launch, cap = launchCapacity(ui.state);
  const src = [cap.elevators ? `${cap.elevators}× Elevator: ${LAUNCH.elevator * cap.elevators} at ${LAUNCH.elevatorEnergy}⚡` : "", cap.ports ? `${cap.ports}× Spaceport: ${LAUNCH.spaceport * cap.ports} at ${LAUNCH.spaceportEnergy}⚡` : "",
    `shuttles: ${LAUNCH.base} at ${LAUNCH.upEnergy}⚡`].filter(Boolean).join(", then ") + ". A Space Elevator is the fast, cheap way up.";
  const table = `<table class="stocks"><tr><th></th>${LIFTABLE.map((k) => `<th title="${k}">${RES_SHORT[k]}</th>`).join("")}</tr>`
    + `<tr><td title="Surface: districts, buildings, cities">🏔</td>${LIFTABLE.map((k) => `<td>${fmt(ui.state.stock[k])}</td>`).join("")}</tr>`
    + `<tr><td title="Orbit: orbitals, ships, freight">🛰</td>${LIFTABLE.map((k) => `<td>${fmt(ui.state.orbitStock[k])}</td>`).join("")}</tr></table>`;
  const orders = ui.state.lifts.map((l, i) => {
    const moved = Math.abs(L.moved[i] ?? 0), stalled = moved < l.amount;
    return `<div class="route">${l.up ? "⬆" : "⬇"} ${l.amount} ${RES_SHORT[l.resource]} ${l.resource}/mo <span class="${stalled ? "neg" : "zero"}">(${moved} moving${stalled ? `: ${l.up && depotUsed(ui.state) >= depotCapacity(ui.state) - 1 ? "depot full" : "capacity or stock"}` : ""})</span> <button data-unlift="${i}" title="Stop this launch order">✕</button></div>`;
  }).join("");
  const sys = ui.colony !== null ? sysOf(ui.colony) : ui.at;
  // automatic launches: what went up this month and why, and what still waits (on capacity: the thing to invest in)
  const byWhy = new Map<string, string[]>();
  for (const a of L.auto) byWhy.set(a.why, [...(byWhy.get(a.why) ?? []), `${a.amount} ${RES_SHORT[a.resource]}`]);
  const autoLine = byWhy.size ? [...byWhy].map(([why, xs]) => `⬆ ${xs.join(" ")} for ${why}`).join(" · ") : "Nothing to lift this month.";
  const list = (x: Partial<Record<Resource, number>>) => (Object.entries(x) as [Resource, number][]).map(([k, v]) => `${fmt(v)} ${RES_SHORT[k]}`).join(" ");
  const waitCap = list(L.short.capacity), waitSurf = list(L.short.surface);
  const auto = `<div class="zero" style="font-size:12px" title="Launches lift what orbit waits for by themselves (builds first, then ships, upkeep and routes), then manual orders, then top up a small buffer">🤖 ${autoLine}</div>`
    + (waitCap ? `<div class="neg" style="font-size:12px">⏳ ${waitCap} waiting on launch capacity: a Spaceport or Space Elevator lifts more each month</div>` : "")
    + (waitSurf ? `<div class="neg" style="font-size:12px">⏳ ${waitSurf} needed in orbit that isn't on the surface either</div>` : "");
  return `<h3 style="margin-top:8px">Logistics <span class="zero" style="text-transform:none;letter-spacing:0">(surface ⇄ orbit)</span></h3>${table}
    <div class="caps"><span title="${src}">⬆ ${L.usedUp}/${L.capUp} per mo</span><span>⬇ ${L.usedDown}/${L.capDown} per mo</span><span title="Surface energy per unit sent up, cheapest capacity first: ${src}">⚡ from ${L.energyPerUnit}/unit up${L.energy ? ` (${L.energy}/mo)` : ""}</span></div>
    ${auto}
    <details id="lf-manual" class="manual"><summary>Manual launch orders${ui.state.lifts.length ? ` (${ui.state.lifts.length})` : ""}</summary>
    ${orders || `<div class="zero" style="font-size:12px">None. Launches already lift what orbit needs; a manual order sends more of one good up or down every month, on top.</div>`}
    <div class="row" style="margin-top:4px"><select id="lf-dir"><option value="up">⬆ Up</option><option value="down">⬇ Down</option></select>
    <select id="lf-amt">${LAUNCH.amounts.map((a) => `<option>${a}</option>`).join("")}</select>
    <select id="lf-res">${LIFTABLE.map((r) => `<option value="${r}">${RES_SHORT[r]} ${r}</option>`).join("")}</select>
    <span>/mo</span><button data-addlift>Set</button></div></details>
    ${ui.colony !== null ? depotLine(L) + hullLine(ui.colony) + warLine(ui.colony) + deliveryLines(ui.colony) : ""}${systemOrbitLine(sys)}`;
}

export function yieldList(y: Partial<Record<string, number>>) {
  const keys = (["workers", ...RESOURCES] as const).filter((k) => (y[k] ?? 0) !== 0);
  return keys.length ? keys.map((k) => `${RES_ICON[k]} ${signed(y[k]!)}`).join(" · ") : `<span class="zero">nothing</span>`;
}

export const TOOL_TEXT: Record<BlockTool, [string, string]> = {
  scan: ["Scan", `Reveals terrain and height of the block you click and ${SCAN_RADIUS} either side.`],
  land: ["Land", "Pick the landing site. It becomes your first City and the game clock starts."],
  upgrade: ["Grow city", `Raise a city one level (max ${CITY.maxLevel}). A city's border grows outward over the months, up to level + ${CITY.baseReach} steps, but only into scanned blocks; crossing a cliff costs ${CITY.cliffSteps} steps. Each level houses 2 more pops (who eat food) and costs 1 energy.`],
  survey: ["Ground scan", "Scan a block next to your land: reveals its terrain and height. Borders only grow into scanned blocks."],
  deep: ["Deep survey", "Probe a scanned block's underground: reveals its deposit (minerals, crystals, oil). Works at any range."],
  dig: ["Dig", `Lower an empty block one level for ${DIG.minerals} minerals. Digs out its deposit for a one-off payout (minerals +200, crystals +60 research, oil +250 energy). Mountains and ore veins become plains.`],
  demolish: ["Demolish", "Removes the building, or the district if there's no building. Half the cost back."],
};

export function renderInfo(eco: Economy) {
  const target = ui.hover ?? ui.pinned;
  let html = "";
  if (ui.tool) {
    const t = ui.tool;
    let name = "", desc = "";
    if (t.kind === "district") { name = DISTRICT_BY_ID[t.id].name + " district"; }
    else if (t.kind === "building") { name = BUILDING_BY_ID[t.id].name; desc = BUILDING_BY_ID[t.id].desc; }
    else if (t.kind === "terrain") { const ta = TERRAIN_ACTIONS.find((x) => x.id === t.id)!; name = ta.name; desc = ta.desc; }
    else if (t.kind === "orbital") { const o = ORBITAL_BY_ID[t.id]; name = o.name; desc = `${o.desc}. Click a block to build it in ${LAYERS[o.layers[0]].name.toLowerCase()} over it, or click an orbit slot to pick the layer (${o.layers.map((l) => LAYERS[l].short).join("/")}). You can build over a block you hold, or over the block opposite it if nobody holds that; each layer up costs more and takes longer.`; }
    else [name, desc] = TOOL_TEXT[t.kind];
    html += `<h3>Tool: ${name}</h3>${desc ? `<div>${desc}</div>` : ""}<div class="zero" style="font-size:12px">Green outline = allowed. Right-click or Esc to drop the tool.</div>`;
  }
  if (target && target.level !== undefined) {
    const { block, level } = target, id = ui.state.orbit[block][level];
    if (id) {
      const oe = eco.orbit[block][level]!;
      html += `<h3 style="margin-top:6px">${ORBITAL_BY_ID[id].name}, ${LAYERS[level].name.toLowerCase()} over block ${block + 1}</h3>`;
      html += `<div>${yieldList(oe.yield)}</div><ul>${oe.sources.map((s) => `<li>${s}</li>`).join("")}</ul>`;
    } else html += `<h3 style="margin-top:6px">${LAYERS[level].name} over block ${block + 1}: free</h3><div class="zero" style="font-size:12px">${LAYERS[level].desc}</div>`;
  } else if (target) {
    const i = target.block, b = ui.state.blocks[i], be = eco.blocks[i];
    const n = ui.state.blocks.length, stack = ui.state.orbit[i];
    html += `<h3 style="margin-top:6px">Block ${i + 1}${b.owned ? "" : " (not yours)"} · lane with block ${mateOf(n, i) + 1}</h3>`;
    if (stack.some(Boolean)) html += `<div class="zero" style="font-size:12px">Orbit: ${([2, 1, 0] as const).filter((l) => stack[l]).map((l) => `${LAYERS[l].short} ${ORBITAL_BY_ID[stack[l]!].name}`).join(", ")}</div>`;
    if (b.vision === 0) html += `<div class="zero">Unknown. Ground-scan it from a neighbouring block you hold.</div>`;
    else {
      if (b.district === "city" && b.owned) html += `<div>Houses ${be.yield.workers ?? 0} pops (the colony has ${Math.floor(eco.pops)} of ${eco.housing}).</div>`;
      if (b.district === "city") html += `<div>City level ${b.level}: border ${Math.min(b.border, reachOf(b))} of ${reachOf(b)} steps${b.border < reachOf(b) ? `, grows in ${growthNeeded(b) - b.growth} months` : ""}. Borders only spread into scanned land; cliffs cost ${CITY.cliffSteps} steps.</div>`;
      html += `<div>${TERRAIN_BY_ID[b.terrain].name} (height ${b.height}) · ${b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "underground unknown"}${b.district ? ` · ${DISTRICT_BY_ID[b.district].name}` : ""}${b.building ? ` · ${BUILDING_BY_ID[b.building].name}` : ""}</div>`;
      if (b.district) {
        html += `<div>${yieldList(be.yield)}${be.efficiency < 1 ? ` <span class="neg">(${Math.round(be.efficiency * 100)}% efficiency)</span>` : ""}</div>`;
        if (be.sources.length) html += `<ul>${be.sources.map((s) => `<li>${s}</li>`).join("")}</ul>`;
      }
    }
  } else if (!ui.tool) {
    html += `<h3>How to play</h3><div>Each block stacks a deposit (innermost), terrain, a district, and a building. Higher ground makes the terrain band thicker; neighbours 2+ levels apart are split by a cliff (orange) and share no synergies. City borders grow outward over the months into scanned land (up to city level + 1 steps, cliffs cost 2; faint gold = where a border is growing). Ground-scan past the edge, then found a new city there or grow one. Orbit has three layers (low, mid, high) with one slot over each block; the lane across the planet links a block's orbit with the opposite block's. Synergies show as glowing arcs (green good, red bad).</div>`;
  }
  const a = actionFor(ui.tool, target);
  if (a) {
    const why = check(ui.state, a);
    if (why) html += `<div class="why">✗ ${why}</div>`;
    else if (a.kind === "upgrade") html += `<div>Level ${ui.state.blocks[a.block].level + 1} for ${CITY.upgradeCost[ui.state.blocks[a.block].level + 1]} minerals. Per month: ${yieldList(preview(ui.state, a)!)}</div>`;
    else if (a.kind === "orbital") html += `<div>${LAYERS[a.layer].name} for ${costText(orbitalCost(ui.state, a.id, a.block, a.layer))}. Per month: ${yieldList(preview(ui.state, a)!)}</div>`;
    else if (ui.state.phase === "colony") html += `<div>If done, per month: ${yieldList(preview(ui.state, a)!)}</div>`;
  }
  setHtml("info", html);
}

export function renderSynergies(eco: Economy) {
  const count = (id: string) => eco.synergies.filter((s) => s.synergy.id === id).length;
  const ocount = (id: string) => eco.orbitSynergies.filter((s) => s.synergy.id === id).length;
  const row = (c: number, desc: string, bad?: boolean) => `<div class="syn ${c ? "active" : "idle"} ${bad ? "bad" : ""}">${c ? `×${c} ` : ""}${desc}</div>`;
  setHtml("synergies", `<h3>Synergies</h3>${SYNERGIES.map((s) => row(count(s.id), s.desc, s.bad)).join("")}${ORBIT_SYNERGIES.map((s) => row(ocount(s.id), s.desc)).join("")}`);
}

export function renderNewGame() {
  $("newgame").innerHTML = `<h3>New game</h3><div class="row">
    <label>Seed <input id="ng-seed" type="number" value="${Math.floor(Math.random() * 100000)}"></label>
    <button id="ng-go">New galaxy</button></div>`;
}
