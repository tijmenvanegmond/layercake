// The shipyard panel: one place to build every ship a colony's orbit can make, and what its slipways are working on.
// The planet view's Fleets tab and the system map (pick one of your colonies) show the same panel, and the system map
// lists every yard in the system so a ship is two clicks away from anywhere you can see it.
import { BODIES, COLONY_SHIP, FREIGHT, GATE, RING, SHIP_CLASS_IDS, SHIP_CLASSES, SURVEY_SHIP, TRAVEL } from "../rules/data.ts";
import type { ShipClass } from "../rules/data.ts";
import { checkBuildDrone, checkBuildGate, checkBuildFreighter, checkBuildMiner, surveyCost, checkBuildRing, checkBuildShip, checkBuildWarship, colonyOn, holdOf, empireTechs, HULL_BY_ID, landed, newestHull, shipMonths, shipyardsAt, yardQueue, warshipMonths, yardCheck } from "../rules/empire.ts";
import type { Yard } from "../rules/empire.ts";
import { gated, idxOf, laneNeighbours, planetOf, sysOf } from "../rules/galaxy.ts";
import { gateArt } from "./movers.ts";
import type { Resource, Stock } from "../rules/types.ts";
import { minerRows, SHIP_ART, spriteUrl } from "./sprites.ts";
import { ui } from "./state.ts";
import { osec } from "./command.ts";
import { fmt, RES_SHORT } from "./util.ts";

const YOU = "#ffd36b";
const costText = (c: Partial<Stock>) => (Object.entries(c) as [Resource, number][]).map(([k, v]) => `${v}${RES_SHORT[k]}`).join(" ");
/** A ship's pixel sprite in your colour, for the build cards and slipway rows. */
const shipArt = (cls: string, scale = 3) => {
  const art = SHIP_ART[cls] ?? SHIP_ART.frigate;
  return `<img class="sprite" alt="" src="${spriteUrl(art, YOU)}" style="width:${art[0].length * scale}px;height:${art.length * scale}px">`;
};

const sysName = (s: number) => (ui.empire.known.includes(s) ? ui.empire.galaxy.systems[s].name : "unknown system");
/** A jump gate as a small pixel icon (the ring the system map draws at a jump point). */
const gateIcon = () => `<svg class="gate-icon" viewBox="0 0 28 28" width="28" height="28">${gateArt(14, 14, YOU)}</svg>`;

/** The mining ship's own sprite (the one it flies as on every map), empty hold, in your colour. */
const minerSprite = (scale: number) => { const art = minerRows(false); return `<img class="sprite" alt="" src="${spriteUrl(art, YOU)}" style="width:${art[0].length * scale}px;height:${art.length * scale}px">`; };

/** What a slipway job is, for its row: art, name, and how many months it takes in all (for the progress bar). */
function jobInfo(y: Yard): { art: string; name: string; months: number } {
  const e = ui.empire;
  switch (y.kind) {
    case "warship": return { art: shipArt(y.cls ?? "frigate", 2), name: SHIP_CLASSES[y.cls ?? "frigate"].name, months: warshipMonths(e, y.cls) };
    case "freighter": { const h = HULL_BY_ID[y.hull ?? "freighter"]; return { art: shipArt(h.id, 2), name: h.name, months: h.buildMonths }; }
    case "miner": return { art: minerSprite(2), name: "Mining ship", months: SHIP_CLASSES.miner.buildMonths };
    case "ring": return { art: "💍", name: "Ring habitat", months: RING.buildMonths };
    case "survey": return { art: shipArt("probe", 2), name: y.target === undefined ? "Survey drone" : `Survey drone to ${e.galaxy.systems[y.target].name}`, months: SURVEY_SHIP.prepMonths };
    case "gate": return { art: gateIcon(), name: `Jump gate to ${sysName(y.target!)}`, months: GATE.months };
    default: return { art: "🚀", name: "Colony ship", months: shipMonths(e) };
  }
}

/** This colony's shipyard queue (rules: yardQueue): jobs a slipway works now fill gold, the rest wait their turn; each
 *  moves up or down and cancels with its goods and crew back. */
export function slipwayList(k: number): string {
  const rows = yardQueue(ui.empire, k);
  if (!rows.length) return "";
  return `<div class="slipways">` + rows.map((r, n) => {
    const y = r.job, { art, name, months } = jobInfo(y);
    const wait = Object.entries(y.waiting ?? {}).filter(([, v]) => (v ?? 0) > 0) as [Resource, number][];
    const pct = r.active ? Math.round(((months - Math.min(y.left, months)) / Math.max(1, months)) * 100) : 0;
    const note = wait.length ? ` <small class="neg" title="Freighters bring it from the system's depots">needs ${wait.map(([res, v]) => `${fmt(v)}${RES_SHORT[res]}`).join(" ")}</small>` : r.active ? "" : ` <small>queued</small>`;
    return `<div class="qrow ${r.active ? "active" : ""}"><span class="qfill" style="width:${pct}%"></span><span class="qart">${art}</span><span>${name}${note}</span><span class="eta">${r.eta} mo</span>`
      + `<button data-ymove="${r.index}" data-d="-1" ${n ? "" : "disabled"} title="Earlier">▲</button><button data-ymove="${r.index}" data-d="1" ${n < rows.length - 1 ? "" : "disabled"} title="Later">▼</button>`
      + `<button data-ycancel="${r.index}" title="Cancel: goods and crew back">✕</button></div>`;
  }).join("") + `</div>`;
}

type Card = { name: string; art: string; cost: Partial<Stock>; months: number; why: string | null; attrs: string; tip: string };
/** Everything this yard can build, in the order you most often want it. */
function cards(k: number): Card[] {
  const e = ui.empire, techs = empireTechs(e), out: Card[] = [];
  const warship = (c: ShipClass): Card => {
    const d = SHIP_CLASSES[c];
    return { name: d.name, art: shipArt(c, c === "frigate" ? 3 : 2), cost: d.cost, months: warshipMonths(e, c), why: checkBuildWarship(e, k, c), attrs: `data-buildwarship="${k}" data-cls="${c}"`,
      tip: d.hold ? `${d.desc}. ${holdOf(e)} seats, no guns, hull ${d.hp}, ${d.perHop} mo a lane. Upkeep ${d.upkeep.alloys}⚙ a month. Troops board from your land (a stack's ⬆ Board)` : `${d.desc}. Hull ${d.hp}, hits ${d.attack}, ${d.perHop} mo a lane. Upkeep ${d.upkeep.alloys}⚙ a month` };
  };
  out.push(...SHIP_CLASS_IDS.map(warship));
  out.push({ name: "Colony ship", art: "🚀", cost: COLONY_SHIP.cost, months: shipMonths(e), why: checkBuildShip(e, k), attrs: `data-buildship="${k}"`,
    tip: "Settles a new world: pick one on the system or galaxy map once it's ready" });
  // only the newest freighter class: it replaces the ones before it (data.ts HULLS)
  const h = newestHull(techs);
  out.push({ name: h.name, art: shipArt(h.id, 2), cost: h.cost, months: h.buildMonths, why: checkBuildFreighter(e, k, h.id), attrs: `data-buildfreighter="${k}" data-hull="${h.id}"`,
    tip: `${h.desc}. Hold ${h.hold} (${h.hold / FREIGHT.container} containers), ${h.perHop} mo a lane, ${h.perHop * TRAVEL.slow} without a gate` });
  out.push({ name: "Survey drone", art: shipArt("probe", 3), cost: surveyCost(e), months: SURVEY_SHIP.prepMonths, why: checkBuildDrone(e, k), attrs: `data-builddrone="${k}"`,
    tip: "A little survey ship: it flies round this world scanning (high orbit the surface, low orbit underground) on its battery, and can fly on to other worlds. To chart a new system, use Survey on the galaxy map" });
  out.push({ name: "Mining ship", art: minerSprite(2), cost: SHIP_CLASSES.miner.cost, months: SHIP_CLASSES.miner.buildMonths, why: checkBuildMiner(e, k), attrs: `data-buildminer="${k}"`,
    tip: "Works an asteroid belt: assign it on the system map" });
  // a jump gate for each lane out of this system that has none yet (Tijmen 2026-12-24: "low-cost jumps from system to system, otherwise they travel very slowly")
  for (const n of laneNeighbours(e.galaxy, sysOf(k))) if (!gated(e.galaxy, sysOf(k), n))
    out.push({ name: `Gate to ${sysName(n)}`, art: gateIcon(), cost: GATE.cost, months: GATE.months, why: checkBuildGate(e, k, n), attrs: `data-buildgate="${k}" data-toward="${n}"`,
      tip: `A jump gate at the jump point toward ${sysName(n)}: ships jump through it in a month, free. Without one the lane takes ${TRAVEL.slow} times as long to fly. One-way, for everyone: the way back needs a gate at the far end` });
  if (techs.includes(RING.tech)) out.push({ name: "Ring habitat", art: "💍", cost: RING.cost, months: RING.buildMonths, why: checkBuildRing(e, k), attrs: `data-buildring="${k}"`,
    tip: `A spinning ring of ${BODIES.ring.size.min} segments round this planet, lived in from the inside. Grow it later two segments at a time` });
  return out;
}

/** The whole yard: slipways and what they're building, then a card for every ship (greyed with the reason when it can't
 *  start now). `onPlanet`: the planet view (a missing yard can be placed right here) or the system map (go there). */
export function yardPanel(k: number, onPlanet: boolean): string {
  const c = colonyOn(ui.empire, k);
  if (!c || !landed(c)) return "";
  const y = shipyardsAt(ui.empire, k), busy = yardCheck(ui.empire, k);
  const shut = ui.folded.has("yard");
  const head = `<div class="outliner">${osec("yard", "Build ships", y.total ? `🛠${y.free}/${y.total}` : "")}</div>`;
  if (shut) return head + slipwayList(k);
  if (!y.total) {
    return head
      + `<button data-placeyard="${k}" class="big" title="${onPlanet ? "" : "Opens the colony, "}then click a free orbit slot">🛠 Place a Space Shipyard</button>`;
  }
  const blocked = busy && /Blockaded/.test(busy) ? `<div class="blockade">⚠ ${busy}</div>` : "";
  // a card for each ship: greyed with a lock when it can't start now, the reason first in its tip
  const grid = cards(k).map((d) => `<button class="shipcard ${d.why ? "" : "ready"}" ${d.attrs} ${d.why ? "disabled" : ""} title="${d.why ? `${d.why}. ` : ""}${d.tip}">`
    + `<span class="art">${d.art}</span><b>${d.why && d.why !== busy ? "🔒 " : ""}${d.name}</b><small>${costText(d.cost)}🛰 · ${d.months} mo</small></button>`).join("");
  return head + blocked + slipwayList(k) + (busy && !blocked ? `<div class="zero hint">${busy}.</div>` : "") + `<div class="shipgrid">${grid}</div>`;
}

/** Every yard of yours in a system, one row each (system map, nothing picked): click one to build there. */
export function systemYards(s: number): string {
  const rows = ui.empire.colonies.filter((c) => landed(c) && sysOf(c.planet) === s).map((c) => {
    const y = shipyardsAt(ui.empire, c.planet);
    if (!y.total) return "";
    const job = ui.empire.yards.find((j) => j.planet === c.planet), name = planetOf(ui.empire.galaxy, c.planet)!.name;
    const now = job ? `${jobInfo(job).name} · ${job.left} mo` : "idle";
    return `<button class="nrow yardrow" data-planet="${idxOf(c.planet)}" data-yardpick><b>🛠 ${name}</b><span class="own ${y.free ? "you" : ""}">${y.free}/${y.total} free</span><small>${now}</small></button>`;
  }).join("");
  return rows ? `<h3>Shipyards</h3>${rows}` : "";
}
