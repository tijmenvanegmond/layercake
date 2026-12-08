// War in the UI: warship lines on colony panels, fleets on the galaxy map, and the fleet orders on the galaxy panel.
// The rules live in ../rules/war.ts; this only draws them and offers the buttons (handled in input.ts).
import { GROUND, LAYERS, POP, SHARED, SHIP_CLASSES } from "../rules/data.ts";
import type { ShipClass } from "../rules/data.ts";
import { draftable, flakLosses, flakShare, fronts, garrisonCap, strength } from "../rules/ground.ts";
import { neighbours } from "../rules/engine.ts";
import type { Troops } from "../rules/types.ts";
import { checkRaiseArmy, bombarding, dropOdds, exposedAt, landersOf, checkBuildWarship, warshipMonths, checkInvade, colonyOn, landed, othersOn, over, RIVAL_BY_ID, rivalOn, shipyardsAt, stationed, travelTime } from "../rules/empire.ts";
import type { Rival } from "../rules/empire.ts";
import { idxOf, planetOf, sysOf } from "../rules/galaxy.ts";
import { classOf, layerOf, maxHp, overPlanet } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import type { Resource } from "../rules/types.ts";
import { systemXY } from "./galaxy.ts";
import { planetPos } from "./system.ts";
import { ang, bands, CX, CY, T0, wedge, xy } from "./util.ts";
import { nextTarget } from "../rules/ground.ts";
import type { GameState } from "../rules/types.ts";
import { ui } from "./state.ts";
import { blockadeOrders, layerOrders } from "./navy.ts";
import { RES_SHORT } from "./util.ts";

const YOU = "#ffd36b";
const sname = (s: number) => ui.empire.galaxy.systems[s]?.name ?? "?";
const costOf = (c: ShipClass) => Object.entries(SHIP_CLASSES[c].cost).map(([r, v]) => `${v}${RES_SHORT[r as Resource]}`).join(" ");
const hull = (ws: Warship[]) => `${Math.round((ws.reduce((t, w) => t + w.hp, 0) / ws.reduce((t, w) => t + maxHp(w), 0)) * 100)}%`;
/** "3 frigates, 1 cruiser". */
export const shipMix = (ws: readonly Warship[]) => (["frigate", "cruiser"] as const).map((c) => [c, ws.filter((w) => (w.cls ?? "frigate") === c).length] as const)
  .filter(([, n]) => n).map(([c, n]) => `${n} ${SHIP_CLASSES[c].name.toLowerCase()}${n > 1 ? "s" : ""}`).join(", ");
function buildButton(k: number, c: ShipClass) {
  const d = SHIP_CLASSES[c], why = checkBuildWarship(ui.empire, k, c);
  if (c === "cruiser" && why && /Drydock/.test(why)) return "";
  return ` <button data-buildwarship="${k}" data-cls="${c}" ${why ? "disabled" : ""} title="${why ?? `${d.name}: ${d.desc}. Hull ${d.hp}, hits ${d.attack}, ${d.perHop} mo a lane. ${costOf(c)} from orbit, ${warshipMonths(ui.empire, c)} months. Upkeep ${d.upkeep.alloys}⚙ a month`}">+ ${d.name} <small>${costOf(c)}🛰</small></button>`;
}
/** Enemy (at-war) rivals you can see at a system: you see fleets in systems you know. */
const enemiesAt = (s: number) => (ui.empire.known.includes(s) ? ui.empire.rivals.filter((r) => stationed(r.warships ?? [], s).length) : []);

/** Warships at this colony's system, and a button to build one at its shipyard. */
export function warLine(k: number) {
  const s = sysOf(k), mine = stationed(ui.empire.warships ?? [], s);
  const yards = shipyardsAt(ui.empire, k);
  const yard = (ui.empire.yards ?? []).find((y) => y.planet === k && y.kind === "warship");
  return `<div class="hulls">⚔ ${mine.length ? shipMix(mine) : "no warships"} in ${sname(s)}${mine.length ? ` (hull ${hull(mine)})` : ""}`
    + (yard ? ` · ${SHIP_CLASSES[yard.cls ?? "frigate"].name.toLowerCase()} in ${yard.left} mo` : "") + (yards.free ? buildButton(k, "frigate") + buildButton(k, "cruiser") : "")
    + `</div>${yards.total ? `<div class="zero" style="font-size:12px">🛠 ${yards.total} slipway${yards.total > 1 ? "s" : ""} in orbit, ${yards.free} free${yards.cruisers ? "" : " · upgrade to a Drydock for cruisers"}</div>` : `<div class="zero" style="font-size:12px">🛠 No Space Shipyard yet (mid orbit)</div>`}`
    + `${orbitFleetLine(k)}${groundLine(k)}${blockadeLine(k)}`;
}

export const holderColor = (id: string) => (id === "player" ? YOU : RIVAL_BY_ID[id]?.color ?? "#e06060");
export const holderName = (id: string) => (id === "player" ? "your troops" : `${RIVAL_BY_ID[id]?.name ?? "enemy"} troops`);
const units = (x: number) => Math.floor(x);
const TROOP_ICON: Record<string, string> = { armor: "armor", engineer: "engineer", commando: "commando" };
/** " · 2 armor · 1 engineer" for a specialist mix. */
const mix = (t: Troops | undefined) => Object.entries(t ?? {}).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => ` · ${v} ${TROOP_ICON[k]}${v! > 1 && k !== "armor" ? "s" : ""}`).join("");

/** Troops standing on the ring for the pixel art: each side on its blocks along the fronts (or by its cities),
 *  a few figures per type so the mix reads at a glance. */
export interface Soldier { block: number; kind: "infantry" | "armor" | "engineer" | "commando"; color: string; slot: number }
export function armyOnRing(planet: number, s: GameState): Soldier[] {
  if (s.phase !== "colony") return [];
  const n = s.blocks.length, out: Soldier[] = [];
  const sides = [{ by: undefined as string | undefined, st: s, color: YOU }, ...othersOn(ui.empire, planet).map((o) => ({ by: o.by, st: o.state, color: holderColor(o.by) }))];
  for (const side of sides) {
    const mine = (i: number) => (side.by ? s.blocks[i].holder === side.by : s.blocks[i].owned && !s.blocks[i].holder);
    const front = s.blocks.map((_, i) => i).filter((i) => mine(i) && neighbours(n, i).some((j) => !mine(j) && (s.blocks[j].holder || (side.by && s.blocks[j].owned))));
    const spots = front.length ? front : s.blocks.map((b, i) => (b.district === "city" && mine(i) ? i : -1)).filter((i) => i >= 0);
    if (!spots.length) continue;
    const t = side.st.troops ?? {};
    const want: [Soldier["kind"], number][] = [["infantry", Math.min(4, Math.ceil((side.st.units ?? 0) / 3))], ["armor", Math.min(2, t.armor ?? 0)], ["engineer", Math.min(2, t.engineer ?? 0)], ["commando", Math.min(2, t.commando ?? 0)]];
    let k = 0;
    for (const [kind, count] of want) for (let c = 0; c < count; c++, k++) out.push({ block: spots[k % spots.length], kind, color: side.color, slot: Math.floor(k / spots.length) });
  }
  return out;
}

/** Your colony's garrison, who else holds land on this planet, and any ground war here. */
export function groundLine(k: number) {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s || s.phase !== "colony") return "";
  const spare = draftable(s);
  let html = `<div class="hulls" title="Cities raise ${GROUND.raise} infantry a month per level, up to ${GROUND.cap} per level (Barracks hold more). Every recruit is drafted from your pops: ${POP.infantry} pop per infantry, ${POP.specialist} per specialist, and never below ${POP.reserve} pops. War Factories, Barracks and Commando Schools train the specialists; they ride along on troop ships from here, and troop ships take their infantry from the garrison first.">🪖 Garrison ${units(s.units ?? 0)}/${units(garrisonCap(s))} infantry${mix(s.troops)}${spare < 1 ? ` <span class="neg">· no pops to draft</span>` : ""}</div>`;
  const army = landersOf(ui.empire).find((l) => l.planet === k), raise = checkRaiseArmy(ui.empire, k);
  html += `<div class="row"><button data-raisearmy="${k}" ${raise ? `disabled title="${raise}"` : `title="A troop ship (${GROUND.troopShip.units} infantry from the garrison, then pops, plus the specialists here) that waits in high orbit as an army: pick it in the outliner and right-click where it should go"`}>🪖 Raise an army <small>${Object.entries(GROUND.troopShip.cost).map(([r, v]) => `${v}${RES_SHORT[r as Resource]}`).join(" ")}🛰</small></button>`
    + (army ? `<button data-armycard="${k}" title="Pick it">🪖 ${units(army.units)} waiting in orbit</button>` : "") + `</div>`;
  html += `<button data-levy="${s.levy ? "off" : "on"}" class="${s.levy ? "on" : ""}" title="${s.levy ? `Stand the levy down: infantry over the normal cap go home and work again` : `Levy: cities raise infantry ${POP.levy.raise}x as fast and keep ${POP.levy.cap}x the garrison, drafting more of your pops`}">${s.levy ? "📯 Levy on: stand down" : "📯 Call a levy"}</button>`;
  for (const o of othersOn(ui.empire, k)) {
    const r = ui.empire.rivals.find((x) => x.id === o.by)!, held = s.blocks.filter((b) => b.holder === o.by).length;
    const touching = fronts(s, o.by);
    html += r.war
      ? `<div class="blockade">⚔ Ground war here: the ${holderName(o.by).replace(" troops", "")} hold ${held} block${held === 1 ? "" : "s"} with strength ${units(strength(o.state))}${mix(o.state.troops)} against your ${units(strength(s))}. ${touching ? "Whoever is stronger takes a block on the border each month (cliffs, cities and bunkers take longer; armor doubles progress, engineers ignore cliffs and bunkers). A colony with no city and no troops left falls." : "Your borders don't touch yet, so nobody fights."}</div>`
      : `<div class="shared" style="border-color:${holderColor(o.by)}">⚑ Shared planet: the ${holderName(o.by).replace(" troops", "")} hold ${held} block${held === 1 ? "" : "s"}${touching ? `. ${r.pact ? `Your pact turns each border edge into +${SHARED.exchange} 🔬 a month for both sides` : `Every border edge without a pact costs ${SHARED.tension} relation a month`}` : ""}.</div>`;
  }
  // a ground war here: the invasion panel (troop ships waiting overhead, drops, bombardment, cover)
  if (othersOn(ui.empire, k).some((o) => ui.empire.rivals.find((x) => x.id === o.by)?.war)) html += invadePanel(k);
  return html;
}

/** Who holds land on a planet (system map), with a coloured bar of the ring. */
export function sharedLine(planet: number) {
  const views = othersOn(ui.empire, planet), mine = colonyOn(ui.empire, planet);
  if (!views.length || (!mine && views.length < 1)) return "";
  const n = views[0].state.blocks.length;
  const holderAt = (i: number) => (mine?.state.phase === "colony" && mine.state.blocks[i].owned && !mine.state.blocks[i].holder ? "player" : views.find((v) => v.state.blocks[i].owned && !v.state.blocks[i].holder)?.by ?? null);
  const who = Array.from({ length: n }, (_, i) => holderAt(i));
  const count = (id: string | null) => who.filter((x) => x === id).length;
  const ids = [...new Set(who.filter((x): x is string => !!x))];
  return `<div class="ringbar">${who.map((x) => `<span style="background:${x ? holderColor(x) : "#2a3050"}"></span>`).join("")}</div>`
    + `<div style="font-size:12px">${ids.map((id) => `<span style="color:${holderColor(id)}">${id === "player" ? "You" : RIVAL_BY_ID[id]?.name}: ${count(id)}</span>`).join(" · ")} · free: ${count(null)} of ${n} blocks${!mine && count(null) ? ". You can settle beside them: land on free ground, and borders grow until they meet." : ""}</div>`;
}

/** On an enemy colony (system map): the ground war there, and sending troops when you hold its orbit. */
export function invadePanel(planet: number) {
  const r = rivalOn(ui.empire, planet);
  if (!r) return "";
  if (!r.war) return `<div class="zero" style="font-size:12px;margin-top:8px">At peace with the ${RIVAL_BY_ID[r.id].name}: declare war on the galaxy map's Factions tab to invade.</div>`;
  const c = r.colonies.find((x) => x.planet === planet)!, s = c.state;
  const mine = colonyOn(ui.empire, planet)?.state;
  let html = `<h3 style="margin-top:10px">Invasion</h3>`;
  // the three layers, top down: where your troop ships wait, who bombards, who covers the pods
  const odds = dropOdds(ui.empire, planet), myShips = ui.empire.warships ?? [];
  const midAttack = over(myShips, planet, 1).reduce((t, w) => t + classOf(w).attack, 0);
  html += `<div class="inv-layers">`
    + `<div><b>High</b> ${exposedAt(ui.empire, planet) ? `<span class="neg">enemy guns here: waiting troop ships get hit</span>` : `<span class="pos">safe to wait</span>`}</div>`
    + `<div><b>Mid</b> ${bombarding(ui.empire, planet) ? `<span class="pos">bombarding: their troops lose ${(midAttack * GROUND.bombard).toFixed(1)} a month</span>` : over(myShips, planet, 1).length ? `<span class="zero">enemy in mid orbit: no bombardment</span>` : `<span class="zero">warships here bombard their troops</span>`}</div>`
    + `<div><b>Low</b> ${odds.cover ? `<span class="pos">your warships cover the pods: ${Math.round(odds.cover * 100)}% fewer shot down</span>` : `<span class="zero">warships here cover the drop</span>`}</div></div>`;
  html += `<div style="font-size:12px">Their troops: about ${units(strength(s))}${mix(s.troops)}. Pods shot down: about ${Math.round(odds.share * 100)}% (flak ${Math.round(odds.flak * 100)}%${odds.passing ? `, ${odds.passing} enemy ship${odds.passing > 1 ? "s" : ""} or platform${odds.passing > 1 ? "s" : ""} below high orbit` : ""}).</div>`;
  if (mine) html += `<div class="hulls">🪖 You hold ${mine.blocks.filter((b) => b.owned && !b.holder).length} of ${mine.blocks.length} blocks here with strength ${units(strength(mine))}${mix(mine.troops)}.</div>`;
  const l = landersOf(ui.empire).find((x) => x.planet === planet);
  if (l) {
    const pods = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
    html += `<div class="hulls">🪖 Waiting in high orbit: ${units(l.units)} infantry${mix(l.troops)}${l.drop !== undefined ? ` · <b>dropping on block ${l.drop + 1}</b> next month` : ""}</div>`;
    html += l.drop !== undefined
      ? `<button data-dropcancel="${planet}">Call off the drop</button>`
      : `<button data-droppick="${planet}" class="big ${ui.drop === planet ? "on" : ""}">${ui.drop === planet ? "Click a block on the ring (Esc to stop)" : `⬇ Pick where to drop <small>${Math.round(pods)} pods · about ${Math.round(pods * odds.share)} shot down</small>`}</button>`;
  }
  const coming = (ui.empire.fleet ?? []).filter((f) => f.kind === "troops" && f.to === planet);
  for (const f of coming) html += `<div style="font-size:12px">🪖 Troop ship (${f.units}) reaches high orbit in ${Math.max(0, f.arrive - ui.empire.month)} mo</div>`;
  const from = ui.empire.colonies.filter(landed).filter((x) => x.planet !== planet).sort((a, b) => travelTime(ui.empire.galaxy, a.planet, planet) - travelTime(ui.empire.galaxy, b.planet, planet));
  html += blockadeOrders(planet);
  if (!from.length) return html;
  const site = from.find((x) => !checkInvade(ui.empire, x.planet, planet)) ?? from[0];
  const why = checkInvade(ui.empire, site.planet, planet);
  const cost = Object.entries(GROUND.troopShip.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
  return html + `<button data-invade="${planet}" data-from="${site.planet}" ${why ? `disabled title="${why}"` : `title="It waits in high orbit until you pick a block; more ships join the same force"`}>🪖 ${l ? "Another" : "Send a"} troop ship (${GROUND.troopShip.units}) from ${planetOf(ui.empire.galaxy, site.planet)!.name} <small>${cost}🛰 · ${GROUND.troopShip.buildMonths} mo + ${travelTime(ui.empire.galaxy, site.planet, planet)} mo flight${why ? ` · ${why}` : ""}</small></button>`;
}

/** The side panel on a rival's planet (looking only): who holds it, its orbit and the fleets over it, and with a war
 *  on, the invasion controls. */
export function foreignPanel(planet: number) {
  const r = rivalOn(ui.empire, planet);
  if (!r) return "";
  const s = r.colonies.find((c) => c.planet === planet)!.state, def = RIVAL_BY_ID[r.id];
  const held = s.blocks.filter((b) => b.owned).length, built = s.orbit.flat().filter(Boolean).length;
  let html = `<h3 style="color:${def.color}">${planetOf(ui.empire.galaxy, planet)!.name}</h3>`
    + `<div style="font-size:12px">${def.name} colony${r.war ? ` <span class="neg">(at war)</span>` : ""} · holds ${held} of ${s.blocks.length} blocks · ${built} orbital${built === 1 ? "" : "s"}${s.blockaded ? ` · <span class="pos">blockaded from ${LAYERS[s.siege ?? 0].name.toLowerCase()}</span>` : ""}</div>`;
  html += orbitFleetLine(planet);
  return html + invadePanel(planet);
}

/** A red banner when an enemy fleet holds this colony's orbit, saying how deep. */
export function blockadeLine(k: number) {
  const c = colonyOn(ui.empire, k);
  if (!c?.state.blockaded) return "";
  const who = ui.empire.rivals.filter((r) => over(r.warships ?? [], k).length).map((r) => RIVAL_BY_ID[r.id].name).join(", ");
  const d = c.state.siege ?? 0;
  const what = d === 0 ? "launches stop, freighters can't reach this depot, the shipyards wait, and raiders take a tenth of the depot every month"
    : d === 1 ? "freighters can't reach this depot and the shipyards wait; launches still run" : "freighters can't reach this depot; launches and shipyards still run";
  return `<div class="blockade">⛔ Blockaded from ${LAYERS[d].name.toLowerCase()}${who ? ` by the ${who}` : ""}: the surface still works, but ${what}. Send warships, or build defence platforms, to break it.</div>`;
}

/** The orbit over this colony's planet: who has warships in which layer, and buttons to move yours in the system here. */
export function orbitFleetLine(k: number) {
  const mine = ui.empire.warships ?? [];
  const rows = ([2, 1, 0] as const).map((l) => {
    const yours = over(mine, k, l).length;
    const theirs = ui.empire.rivals.map((r) => [r, over(r.warships ?? [], k, l).length] as const).filter(([, x]) => x);
    const bits = [yours ? `<span style="color:${YOU}">⚔${yours} yours</span>` : "", ...theirs.map(([r, x]) => `<span style="color:${RIVAL_BY_ID[r.id].color}">⚔${x} ${RIVAL_BY_ID[r.id].name}</span>`)].filter(Boolean);
    return `<div class="orbit-row" title="${LAYERS[l].desc}"><b>${LAYERS[l].short}</b> ${bits.join(" · ") || `<span class="zero">no warships</span>`}</div>`;
  }).join("");
  return `<div class="orbit-fleets">${rows}${layerOrders(k)}</div>`;
}

// ------------------------------------------------------------------ graphics
/** A warship silhouette pointing right (+x), about 20 units long. */
const SHIP = "M11 0 L-4 -6 L-2 -2 L-9 -2.6 L-9 2.6 L-2 2 L-4 6 Z";
/** A fleet: up to three silhouettes in a V, turned toward `deg`, with a count badge for bigger fleets. */
export function fleetGlyph(x: number, y: number, deg: number, n: number, color: string, title: string, scale = 1, attrs = "") {
  const slots = [[0, 0], [-11, -9], [-11, 9]].slice(0, Math.min(3, n));
  const ships = slots.map(([dx, dy]) => `<g transform="translate(${dx} ${dy})"><circle class="engine" cx="-10" r="2.4" fill="${color}"/><path d="${SHIP}" fill="${color}" stroke="#070a14" stroke-width="1.2"/></g>`).join("");
  return `<g class="fleet${attrs ? " enemy" : ""}" ${attrs}><title>${title}</title><g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg.toFixed(0)}) scale(${scale})">${ships}</g>`
    + (n > 1 ? `<text class="fleet-n" x="${(x + 15 * scale).toFixed(1)}" y="${(y - 13 * scale).toFixed(1)}" fill="${color}">${n}</text>` : "") + `</g>`;
}
/** A rival's fleet glyph can be right-clicked to attack it: which side and fleet it is. */
const target = (sd: { id: string }, list: Warship[]) => {
  if (sd.id === "player") return "";
  const f = list.find((w) => w.fleet !== undefined)?.fleet;
  return f === undefined ? "" : `data-efleet="${sd.id}:${f}"`;
};
const hunt = (sd: { id: string }) => (sd.id !== "player" && ui.fleet !== null && ui.empire.rivals.find((r) => r.id === sd.id)?.war ? " · right-click to attack" : "");
/** " (1st Fleet, Home Guard)": the names of your fleets among these ships. */
const names = (sd: { id: string }, list: Warship[]) => {
  if (sd.id !== "player") return "";
  const ids = new Set(list.map((w) => w.fleet));
  const n = (ui.empire.navy ?? []).filter((f) => ids.has(f.id)).map((f) => f.name);
  return n.length ? ` (${n.join(", ")})` : "";
};
const toward = (p: [number, number], q: [number, number]) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
type Side = { id: string; color: string; name: string; ws: Warship[] };
const sidesSeen = (): Side[] => [{ id: "player", color: YOU, name: "You", ws: ui.empire.warships ?? [] },
  ...ui.empire.rivals.map((r) => ({ id: r.id, color: RIVAL_BY_ID[r.id].color, name: RIVAL_BY_ID[r.id].name, ws: r.warships ?? [] }))];
const canSee = (sd: Side, s: number) => sd.id === "player" || ui.empire.known.includes(s);
/** Colonies (any side) blockaded in a system, with who holds their orbit. */
function blockadesIn(s: number) {
  const out: { planet: number; color: string }[] = [];
  for (const c of ui.empire.colonies) if (sysOf(c.planet) === s && c.state.blockaded) {
    const by = ui.empire.rivals.find((r) => over(r.warships ?? [], c.planet).length);
    out.push({ planet: c.planet, color: by ? RIVAL_BY_ID[by.id].color : "#ff6b6b" });
  }
  for (const r of ui.empire.rivals) for (const c of r.colonies) if (sysOf(c.planet) === s && c.state.blockaded) out.push({ planet: c.planet, color: YOU });
  return out;
}

/** Fleets on the galaxy map: stacks parked at systems and in flight, and pulsing rings where an orbit is held. */
export function galaxyFleets() {
  let out = "";
  const sides = sidesSeen();
  ui.empire.galaxy.systems.forEach((_, s) => {
    if (!ui.empire.known.includes(s)) return;
    const b = blockadesIn(s);
    if (!b.length) return;
    const [x, y] = systemXY(s);
    out += `<circle class="blockade-ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="34" stroke="${b[0].color}"><title>An orbit here is blockaded</title></circle>`;
  });
  sides.forEach((sd, k) => {
    const at = new Map<number, Warship[]>();
    for (const w of sd.ws) if (w.to === undefined) at.set(w.at, [...(at.get(w.at) ?? []), w]);
    for (const [s, list] of at) {
      if (!canSee(sd, s)) continue;
      const [x, y] = systemXY(s), a = -2.3 + k * 1.6;
      out += fleetGlyph(x + Math.cos(a) * 30, y + Math.sin(a) * 30, -90, list.length, sd.color, `${sd.name}${names(sd, list)}: ${list.length} warship${list.length === 1 ? "" : "s"} at ${sname(s)}, hull ${hull(list)}${hunt(sd)}`, 0.8, target(sd, list));
    }
    const flying = new Map<string, Warship[]>();
    for (const w of sd.ws) if (w.to !== undefined) { const key = `${w.at}-${w.to}-${w.arrive}`; flying.set(key, [...(flying.get(key) ?? []), w]); }
    for (const list of flying.values()) {
      const w = list[0];
      if (!canSee(sd, w.at) && !canSee(sd, w.to!)) continue;
      const p = systemXY(w.at), q = systemXY(w.to!);
      const t = Math.min(1, Math.max(0, (ui.empire.month - w.depart!) / Math.max(1, w.arrive! - w.depart!)));
      out += `<path class="flight-line war" d="M${p[0].toFixed(1)} ${p[1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)}" stroke="${sd.color}"/>`
        + fleetGlyph(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, toward(p, q), list.length, sd.color, `${sd.name}${names(sd, list)}: ${list.length} warship${list.length === 1 ? "" : "s"} → ${sname(w.to!)}, ${Math.max(0, w.arrive! - ui.empire.month)} months${hunt(sd)}`, 0.8, target(sd, list));
    }
  });
  return out;
}

/** Where a side's parked fleet sits on a system map: over the enemy colony it blockades, else over its own colony, else near the edge. */
export function fleetAnchor(sideId: string, s: number, k: number): [number, number] {
  const held = blockadesIn(s).filter((b) => (sideId === "player") === (b.color === YOU));
  const own = (sideId === "player" ? ui.empire.colonies : ui.empire.rivals.find((r) => r.id === sideId)?.colonies ?? []).find((c) => sysOf(c.planet) === s);
  const p = held[0]?.planet ?? own?.planet;
  if (p !== undefined) { const [x, y] = planetPos(idxOf(p)); return [x + (k ? 30 : -30), y - 34]; }
  const a = -2.4 + k * 1.2;
  return [CX + Math.cos(a) * 440, CY + Math.sin(a) * 440];
}
/** Fleets and blockade rings on a system map. */
export function systemFleets(s: number) {
  let out = "";
  for (const b of blockadesIn(s)) {
    const [x, y] = planetPos(idxOf(b.planet));
    out += `<circle class="blockade-ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="30" stroke="${b.color}"><title>Blockaded: no launches, no freight, depot raided</title></circle>`;
  }
  sidesSeen().forEach((sd, k) => {
    const here = stationed(sd.ws, s);
    if (!here.length || !canSee(sd, s)) return;
    const [x, y] = fleetAnchor(sd.id, s, k);
    out += `<g class="hover-bob">${fleetGlyph(x, y, k ? 200 : -20, here.length, sd.color, `${sd.name}: ${here.length} warship${here.length === 1 ? "" : "s"}, hull ${hull(here)}${hunt(sd)}`, 1.1, target(sd, here))}</g>`;
  });
  return out;
}

/** The ground war on the viewed ring: animated front lines on borders at war, the block each side is taking, and unit pips by the cities. */
export function groundSvg(planet: number, s: GameState) {
  if (s.phase !== "colony") return "";
  const n = s.blocks.length, others = othersOn(ui.empire, planet);
  let out = "";
  const top = (i: number) => bands(s.blocks[i].height).building[1];
  const own = (i: number) => s.blocks[i].owned && !s.blocks[i].holder;
  const fill = (i: number, frac: number, color: string, title: string) => {
    const bb = bands(s.blocks[i].height), r0 = bb.district[0], r1 = r0 + (bb.building[1] - r0) * Math.min(1, frac);
    return `<path class="taking" d="${wedge(n, i, [r0, r1])}" fill="${color}"><title>${title}</title></path>`;
  };
  for (const o of others) {
    const r = ui.empire.rivals.find((x) => x.id === o.by);
    if (!r?.war) continue;
    const color = holderColor(o.by);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const edge = (own(i) && s.blocks[j].holder === o.by) || (own(j) && s.blocks[i].holder === o.by);
      if (!edge) continue;
      const a = ang(n, i) + Math.PI / n, r1 = Math.max(top(i), top(j)) + 6;
      // a jagged line from the ground up, marching, with gunfire flickering along it
      const zig = [T0, (T0 + r1) / 2 - 20, (T0 + r1) / 2 + 10, r1].map((rr, k) => { const [x, y] = xy(rr, a + (k % 2 ? 0.025 : -0.025)); return `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join(" ");
      out += `<path class="front-line" d="${zig}" stroke="${color}"/><path class="front-line mine" d="${zig}" stroke="${YOU}"/>`;
      for (let k = 0; k < 3; k++) { const [x, y] = xy(T0 + 30 + k * ((r1 - T0 - 40) / 2), a); out += `<circle class="muzzle" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" style="animation-delay:${((i * 7 + k * 3) % 10) / 10}s"/>`; }
    }
    // the block each side is working on, filled up to how far along it is
    const mine = nextTarget(s, o.by), theirs = nextTarget(o.state, "player");
    if (mine && (s.push?.[o.by] ?? 0) > 0) out += fill(mine.block, (s.push![o.by]) / mine.cost, YOU, `Your troops are taking this block: ${s.push![o.by]} of ${mine.cost} months`);
    if (theirs && (o.state.push?.player ?? 0) > 0) out += fill(theirs.block, (o.state.push!.player) / theirs.cost, color, `Enemy troops are taking this block: ${o.state.push!.player} of ${theirs.cost} months`);
  }
  // unit pips by each city: yours from your garrison, theirs from their colony's
  const pips = (units: number, holder: string | undefined, color: string) => {
    const cs = s.blocks.map((b, i) => (b.district === "city" && b.holder === holder && (holder || b.owned) ? i : -1)).filter((i) => i >= 0);
    const levels = cs.reduce((t, i) => t + s.blocks[i].level, 0);
    for (const i of cs) {
      const k = Math.min(8, Math.round((units * s.blocks[i].level) / Math.max(1, levels)));
      for (let p = 0; p < k; p++) {
        const a = ang(n, i) + (p - (k - 1) / 2) * Math.min(0.05, (1.6 * Math.PI) / n / Math.max(4, k)), [x, y] = xy(top(i) + 13, a);
        out += `<path class="unit-pip" d="M${(x - 3.5).toFixed(1)} ${(y + 2).toFixed(1)} L${x.toFixed(1)} ${(y - 3).toFixed(1)} L${(x + 3.5).toFixed(1)} ${(y + 2).toFixed(1)}" stroke="${color}"/>`;
      }
    }
  };
  if (!ui.art.pixel) { // the pixel ring draws the troops themselves (armyOnRing)
    pips(s.units ?? 0, undefined, YOU);
    for (const o of others) pips(o.state.units ?? 0, o.by, holderColor(o.by));
  }
  return out;
}

/** On a picked system: who has warships there, and buttons to send your parked stacks. */
export function systemWarPanel(s: number) {
  const ws = ui.empire.warships ?? [];
  let html = "";
  const here = stationed(ws, s);
  /** "2 over Kalo (high), 1 over Mer (low)" */
  const where = (l: Warship[]) => {
    const m = new Map<string, number>();
    for (const w of l) { const key = `${planetOf(ui.empire.galaxy, overPlanet(w))?.name ?? "?"} (${LAYERS[layerOf(w)].short.toLowerCase()})`; m.set(key, (m.get(key) ?? 0) + 1); }
    return [...m].map(([k, n]) => `${n} over ${k}`).join(", ");
  };
  if (here.length) html += `<div style="font-size:12px;margin-top:4px;color:${YOU}">⚔ Your fleet: ${here.length} warship${here.length === 1 ? "" : "s"}, hull ${hull(here)} · ${where(here)}</div>`;
  for (const r of enemiesAt(s)) {
    const l = stationed(r.warships ?? [], s);
    html += `<div style="font-size:12px;margin-top:4px;color:${RIVAL_BY_ID[r.id].color}">⚔ ${r.met ? RIVAL_BY_ID[r.id].name : "Unknown"} fleet: ${l.length} warship${l.length === 1 ? "" : "s"} · ${where(l)}${r.war ? " · at war with you" : ""}</div>`;
  }
  return html;
}

/** War and peace buttons for a faction row. */
export function warButtons(r: Rival, whyDeclare: string | null, whyPeace: string | null) {
  if (r.war) return `<button data-peace="${r.id}" ${whyPeace ? `disabled title="${whyPeace}"` : `title="${r.war.suing ? "They are asking for peace" : "Offer peace"}"`}>${r.war.suing ? "Accept peace" : "Offer peace"}</button>`;
  return `<button data-war="${r.id}" class="danger" ${whyDeclare ? `disabled title="${whyDeclare}"` : `title="Declare war: ends any pact and costs relation"`}>Declare war</button>`;
}
export const atWarSince = (r: Rival) => (r.war ? ` · <span class="neg">at war for ${ui.empire.month - r.war.since} mo</span>` : "");
export { planetOf };
