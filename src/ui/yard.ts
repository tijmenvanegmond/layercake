// The shipyard panel: one place to build every ship a colony's orbit can make, and what its slipways are working on.
// The planet view's Yard tab and the system map (pick one of your colonies) show the same panel, and the system map
// lists every yard in the system so a ship is two clicks away from anywhere you can see it.
import { BELT, BODIES, COLONY_SHIP, GROUND, RING, SHIP_CLASS_IDS, SHIP_CLASSES, SURVEY_SHIP } from "../rules/data.ts";
import type { ShipClass } from "../rules/data.ts";
import { checkBuildFreighter, checkBuildMiner, checkBuildRing, checkBuildShip, checkBuildWarship, checkRaiseArmy, colonyOn, empireTechs, HULL_BY_ID, landed, landersOf, shipMonths, shipsLeft, shipyardsAt, stationed, yardQueue, troopShipUnits, warshipMonths, yardCheck } from "../rules/empire.ts";
import type { Yard } from "../rules/empire.ts";
import { idxOf, planetOf, sysOf } from "../rules/galaxy.ts";
import { docked, hullsAt } from "../rules/logistics.ts";
import type { Resource, Stock } from "../rules/types.ts";
import { SHIP_ART, spriteUrl } from "./sprites.ts";
import { ui } from "./state.ts";
import { fmt, RES_SHORT } from "./util.ts";

const YOU = "#ffd36b";
const costText = (c: Partial<Stock>) => (Object.entries(c) as [Resource, number][]).map(([k, v]) => `${v}${RES_SHORT[k]}`).join(" ");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A ship's pixel sprite in your colour, for the build cards and slipway rows. */
const shipArt = (cls: string, scale = 3) => {
  const art = SHIP_ART[cls] ?? SHIP_ART.frigate;
  return `<img class="sprite" alt="" src="${spriteUrl(art, YOU)}" style="width:${art[0].length * scale}px;height:${art.length * scale}px">`;
};

/** What a slipway job is, for its row: art, name, and how many months it takes in all (for the progress bar). */
function jobInfo(y: Yard): { art: string; name: string; months: number } {
  const e = ui.empire;
  switch (y.kind) {
    case "warship": return { art: shipArt(y.cls ?? "frigate", 2), name: SHIP_CLASSES[y.cls ?? "frigate"].name, months: warshipMonths(e, y.cls) };
    case "freighter": { const h = HULL_BY_ID[y.hull ?? "freighter"]; return { art: "🚚", name: h.name, months: h.buildMonths }; }
    case "troops": return { art: shipArt("transport", 2), name: y.target === y.planet ? "Army (troop ship)" : `Troop ship for ${planetOf(e.galaxy, y.target!)?.name ?? "?"}`, months: GROUND.troopShip.buildMonths };
    case "miner": return { art: "⛏", name: "Mining ship", months: BELT.minerMonths };
    case "ring": return { art: "💍", name: "Ring habitat", months: RING.buildMonths };
    case "survey": return { art: "🛰", name: "Survey ship", months: SURVEY_SHIP.prepMonths };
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
      tip: `${d.desc}. Hull ${d.hp}, hits ${d.attack}, ${d.perHop} mo a lane. Upkeep ${d.upkeep.alloys}⚙ a month` };
  };
  out.push(...SHIP_CLASS_IDS.map(warship));
  out.push({ name: "Army", art: shipArt("transport", 3), cost: GROUND.troopShip.cost, months: GROUND.troopShip.buildMonths, why: checkRaiseArmy(e, k), attrs: `data-raisearmy="${k}"`,
    tip: `A troop ship with ${troopShipUnits(e)} infantry (garrison first, then pops) and the specialists here. It waits in high orbit: pick it in the outliner and right-click where it should go` });
  out.push({ name: "Colony ship", art: "🚀", cost: COLONY_SHIP.cost, months: shipMonths(e), why: checkBuildShip(e, k), attrs: `data-buildship="${k}"`,
    tip: "Settles a new world: pick one on the system or galaxy map once it's ready" });
  for (const h of Object.values(HULL_BY_ID)) if (!h.tech || techs.includes(h.tech))
    out.push({ name: h.name, art: "🚚", cost: h.cost, months: h.buildMonths, why: checkBuildFreighter(e, k, h.id), attrs: `data-buildfreighter="${k}" data-hull="${h.id}"`,
      tip: `Carries ${h.hold} goods a trip between depots: freight routes and the system's own hauling use it` });
  out.push({ name: "Mining ship", art: "⛏", cost: BELT.miner, months: BELT.minerMonths, why: checkBuildMiner(e, k), attrs: `data-buildminer="${k}"`,
    tip: "Works an asteroid belt: assign it on the system map" });
  if (techs.includes(RING.tech)) out.push({ name: "Ring habitat", art: "💍", cost: RING.cost, months: RING.buildMonths, why: checkBuildRing(e, k), attrs: `data-buildring="${k}"`,
    tip: `A spinning ring of ${BODIES.ring.size.min} segments round this planet, lived in from the inside. Grow it later two segments at a time` });
  return out;
}

/** Your ships that came out of this yard's system and what's ready to use, in one line. */
function shipsHere(k: number): string {
  const e = ui.empire, s = sysOf(k), ws = stationed(e.warships, s);
  const hs = hullsAt(e, k), home = hs.filter((h) => docked(e, h)).length;
  const idle = e.miners.filter((m) => m.belt === undefined).length, army = landersOf(e).find((l) => l.planet === k), spare = shipsLeft(e);
  const bits = [
    ws.length ? `⚔ ${SHIP_CLASS_IDS.map((c) => [c, ws.filter((w) => (w.cls ?? "frigate") === c).length] as const).filter(([, n]) => n).map(([c, n]) => plural(n, c)).join(", ")} in ${e.galaxy.systems[s].name}` : "",
    hs.length ? `🚚 ${plural(hs.length, "freighter")} (${home} docked)` : "",
    army ? `<button data-armycard="${k}" title="Pick it">🪖 army of ${Math.floor(army.units)} in orbit</button>` : "",
    idle ? `⛏ ${idle} mining ship${idle === 1 ? "" : "s"} idle` : "",
    spare > 0 ? `<b class="pos">🚀 ${plural(spare, "colony ship")} ready</b>` : "",
  ].filter(Boolean);
  return bits.length ? `<div class="yard-ships">${bits.join(" · ")}</div>` : "";
}

/** The whole yard: slipways and what they're building, then a card for every ship (greyed with the reason when it can't
 *  start now). `onPlanet`: the planet view (a missing yard can be placed right here) or the system map (go there). */
export function yardPanel(k: number, onPlanet: boolean): string {
  const c = colonyOn(ui.empire, k);
  if (!c || !landed(c)) return "";
  const y = shipyardsAt(ui.empire, k), busy = yardCheck(ui.empire, k);
  const head = `<h3>Shipyard <span class="sub">${y.total ? `${plural(y.total, "slipway")} · ${y.free} free${y.queued ? ` · ${y.queued} queued` : ""}` : "none yet"}</span></h3>`;
  if (!y.total) {
    return head + `<div class="zero hint">Ships are built at a Space Shipyard in orbit.</div>`
      + `<button data-placeyard="${k}" class="big">🛠 Place a Space Shipyard <small>${onPlanet ? "" : "opens the colony · "}then click a free orbit slot</small></button>` + shipsHere(k);
  }
  const blocked = busy && /Blockaded/.test(busy) ? `<div class="blockade">⚠ ${busy}</div>` : "";
  const grid = cards(k).map((d) => {
    // the yard's own reason (busy, blockaded) is said once above, so the card keeps showing what it costs
    const own = d.why && d.why !== busy ? d.why : null;
    return `<button class="shipcard ${d.why ? "" : "ready"}" ${d.attrs} ${d.why ? "disabled" : ""} title="${d.why ? `${d.why}. ` : ""}${d.tip}">`
      + `<span class="art">${d.art}</span><b>${d.name}</b><small>${costText(d.cost)}🛰 · ${d.months} mo</small>${own ? `<small class="why">${own}</small>` : ""}</button>`;
  }).join("");
  const cruisers = y.size >= 3 ? "" : `<div class="zero hint">${y.size === 2 ? "Upgrade the Drydock to a Fleet Yard for battleships." : "Upgrade the Shipyard to a Drydock for cruisers."}</div>`;
  return head + blocked + slipwayList(k) + (busy && !blocked ? `<div class="zero hint">${busy}.</div>` : "")
    + `<div class="shipgrid">${grid}</div>${cruisers}${shipsHere(k)}`;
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
