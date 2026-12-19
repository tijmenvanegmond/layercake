// War in the UI: warship lines on colony panels, fleets on the galaxy map, and the fleet orders on the galaxy panel.
// The rules live in ../rules/war.ts; this only draws them and offers the buttons (handled in input.ts).
import { BRIDGEHEAD, BUILDINGS, CAMPAIGN, GROUND, LAYERS, POP, SHARED, SHIP_CLASS_IDS, SHIP_CLASSES } from "../rules/data.ts";
import { armyStrength, dirOf, draftable, fronts, garrisonCap, routeOf } from "../rules/ground.ts";
import type { Troops } from "../rules/types.ts";
import { bridgeheadOf, bridgeheadSite, checkBridgehead, claims, holds, ringSize } from "../rules/empire.ts";
import { atWarWith, bombarding, campaignOn, campaignStatus, checkCampaign, troopSources, dropOdds, exposedAt, landersOf, checkInvade, checkTribute, colonyOn, landed, othersOn, over, RIVAL_BY_ID, rivalOn, stationed, travelTime } from "../rules/empire.ts";
import type { Rival } from "../rules/empire.ts";
import { idxOf, planetOf, sysOf } from "../rules/galaxy.ts";
import { classOf, layerOf, maxHp, overPlanet } from "../rules/war.ts";
import { buildingsOn, CLASS_BY_ID, hasBuilding, ringDist } from "../rules/engine.ts";
import type { Warship } from "../rules/war.ts";
import type { Resource } from "../rules/types.ts";
import { systemXY } from "./galaxy.ts";
import { planetPos } from "./system.ts";
import { ang, bands, CX, CY, layerDesc, layerName, T0, xy } from "./util.ts";
import { groundStrength, musterRow, stacksSvg } from "./ground.ts";
import { landingBlock } from "./arcade.ts";
import type { GameState } from "../rules/types.ts";
import { ui } from "./state.ts";
import { blockadeOrders, layerOrders, rallyOrders } from "./navy.ts";
import { systemSpot } from "./movers.ts";
import { RES_SHORT } from "./util.ts";

const YOU = "#ffd36b";
const hull = (ws: Warship[]) => `${Math.round((ws.reduce((t, w) => t + w.hp, 0) / ws.reduce((t, w) => t + maxHp(w), 0)) * 100)}%`;
/** "3 frigates, 1 cruiser". */
export const shipMix = (ws: readonly Warship[]) => SHIP_CLASS_IDS.map((c) => [c, ws.filter((w) => (w.cls ?? "frigate") === c).length] as const)
  .filter(([, n]) => n).map(([c, n]) => `${n} ${SHIP_CLASSES[c].name.toLowerCase()}${n > 1 ? "s" : ""}`).join(", ");
/** Enemy (at-war) rivals you can see at a system: you see fleets in systems you know. */
const enemiesAt = (s: number) => (ui.empire.known.includes(s) ? ui.empire.rivals.filter((r) => stationed(r.warships, s).length) : []);

export const holderColor = (id: string) => (id === "player" ? YOU : RIVAL_BY_ID[id]?.color ?? "#e06060");
export const holderName = (id: string) => (id === "player" ? "your troops" : `${RIVAL_BY_ID[id]?.name ?? "enemy"} troops`);
const units = (x: number) => Math.floor(x);
const TROOP_ICON: Record<string, string> = { armor: "armor", engineer: "engineer", commando: "commando", artillery: "artillery" };
/** " · 2 armor · 1 engineer" for a specialist mix. */
const mix = (t: Troops | undefined) => Object.entries(t ?? {}).filter(([, v]) => (v ?? 0) > 0).map(([k, v]) => ` · ${v} ${TROOP_ICON[k]}${v! > 1 && k !== "armor" && k !== "artillery" ? "s" : ""}`).join("");

/** Troops standing on the ring for the pixel art: each stack on its block (a few figures per type, so the mix reads at
 *  a glance), and a guard or two from each side's garrison by its cities. */
export interface Soldier { block: number; kind: "infantry" | "armor" | "engineer" | "commando" | "artillery"; color: string; slot: number; face: 1 | -1 }
/** Within this many blocks, troops standing still turn to face the nearest enemy. */
const FACE_ENEMY = 4;
export function armyOnRing(planet: number, s: GameState): Soldier[] {
  if (s.phase !== "colony") return [];
  const out: Soldier[] = [], used = new Map<number, number>();
  let face: 1 | -1 = 1;
  const add = (block: number, kind: Soldier["kind"], color: string) => { const k = used.get(block) ?? 0; if (k >= 6) return; used.set(block, k + 1); out.push({ block, kind, color, slot: k, face }); };
  const sides = [{ by: "player", st: s }, ...othersOn(ui.empire, planet).map((o) => ({ by: o.by, st: o.state }))];
  const n = s.blocks.length;
  // which way troops face (Tijmen 2026-12-16): where they march, else the nearest enemy close by, else their last step
  const foeBlocks = (by: string) => {
    const war = sides.filter((o) => o.by !== by && atWarWith(ui.empire, by, o.by));
    const held = s.blocks.map((b, i) => { const h = b.owned && !b.holder ? "player" : b.holder; return h && war.some((o) => o.by === h) ? i : -1; }).filter((i) => i >= 0);
    return [...held, ...war.flatMap((o) => (o.st.stacks ?? []).map((y) => y.block))];
  };
  const toward = (from: number, foes: number[], last: 1 | -1 | undefined): 1 | -1 => {
    const near = [...foes].sort((a, b) => ringDist(n, from, a) - ringDist(n, from, b))[0];
    return near !== undefined && near !== from && ringDist(n, from, near) <= FACE_ENEMY ? dirOf(n, from, near) : last ?? 1;
  };
  for (const { by, st } of sides) {
    const color = holderColor(by), foes = foeBlocks(by);
    for (const x of st.stacks ?? []) {
      if ((by !== "player" && !(s.blocks[x.block]?.vision >= 1)) || x.block === landingBlock()) continue;
      const next = x.to !== undefined ? routeOf(s.blocks, x.block, x.to)?.[0] : undefined;
      face = next !== undefined ? dirOf(n, x.block, next) : toward(x.block, foes, x.face);
      const t = x.troops;
      const want: [Soldier["kind"], number][] = [["armor", Math.min(1, t.armor ?? 0)], ["engineer", Math.min(1, t.engineer ?? 0)], ["commando", Math.min(1, t.commando ?? 0)], ["artillery", Math.min(1, t.artillery ?? 0)], ["infantry", Math.min((t.armor ?? 0) ? 1 : 4, Math.ceil(x.units / 4))]]; // one tank and one soldier beside it, so it reads
      for (const [kind, count] of want) for (let c = 0; c < count; c++) add(x.block, kind, color);
    }
    // the garrison: a guard by each city while it has troops, its tanks by its War Factories (else its cities), its
    // guns by its Artillery Parks
    const theirs = (i: number) => (by === "player" ? s.blocks[i].owned && !s.blocks[i].holder : s.blocks[i].holder === by);
    // where the garrison's tanks and guns park: by the building that trains them, else on open ground of theirs nearest a
    // city (not in front of the city's own towers)
    const cityAt = s.blocks.map((b, i) => (theirs(i) && b.district === "city" ? i : -1)).filter((i) => i >= 0);
    const near = (i: number) => Math.min(n, ...cityAt.map((c) => Math.min((i - c + n) % n, (c - i + n) % n)));
    const open = s.blocks.map((b, i) => (theirs(i) && b.district !== "city" && !buildingsOn(b).length && b.terrain !== "water" ? i : -1)).filter((i) => i >= 0).sort((a, b) => near(a) - near(b) || a - b);
    const homes = (id: string) => { const at = s.blocks.map((b, i) => (theirs(i) && hasBuilding(b, id) ? i : -1)).filter((i) => i >= 0); return [...at, ...open]; };
    if ((st.units ?? 0) >= 1) s.blocks.forEach((b, i) => { if (b.district === "city" && theirs(i)) { face = toward(i, foes, 1); add(i, "infantry", color); } });
    // one each per block, so they don't pile up
    for (const [kind, id] of [["armor", "war_factory"], ["artillery", "artillery_park"]] as const) {
      const at = homes(id).filter((i) => !out.some((u) => u.block === i && u.kind === kind));
      for (let k = 0; k < Math.min(at.length, st.troops?.[kind] ?? 0); k++) { face = toward(at[k], foes, 1); add(at[k], kind, color); }
    }
  }
  // tanks last: drawn over the soldiers round them
  return out.sort((a, b) => +(a.kind === "armor") - +(b.kind === "armor"));
}

/** A colony's garrison, opened under its row in the Forces tab: what it holds (how it is raised in the tip), the levy
 *  and raising an army, mustering in a ground war, a chip per other side holding land here, and with a war on the
 *  ring, the invasion panel. */
export function garrisonBody(k: number) {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s || s.phase !== "colony") return "";
  const spare = draftable(s);
  const tip = `${units(s.units ?? 0)}/${units(garrisonCap(s))} infantry${mix(s.troops)}, ${groundStrength(k)}. Cities raise ${GROUND.raise} infantry a month per level, up to ${GROUND.cap} per level (Barracks hold more). Every recruit is drafted from your pops: ${POP.infantry} pop per infantry, ${POP.specialist} per specialist, and never below ${POP.reserve} pops. War Factories, Barracks and Commando Schools train the specialists`;
  let html = `<div class="fstats" title="${tip}"><span>🪖${units(s.units ?? 0)}/${units(garrisonCap(s))}${mix(s.troops)}</span><span>◆${Math.round(armyStrength(s))}</span>${spare < 1 ? `<span class="neg">no pops to draft</span>` : ""}</div>`;
  html += `<div class="row fverbs"><button data-levy="${s.levy ? "off" : "on"}" data-levyat="${k}" class="${s.levy ? "on" : ""}" title="${s.levy ? `Levy on. Click to stand it down: infantry over the normal cap go home and work again` : `Call a levy: cities raise infantry ${POP.levy.raise}x as fast and keep ${POP.levy.cap}x the garrison, drafting more of your pops`}">📯 Levy</button>`
    + `<button data-goyard title="Armies are troop ships: raise one at the shipyard">＋🪖 Army ›</button></div>`;
  html += musterRow(k);
  const chips = othersOn(ui.empire, k).map((o) => {
    const r = ui.empire.rivals.find((x) => x.id === o.by)!, held = s.blocks.filter((b) => b.holder === o.by).length, who = holderName(o.by).replace(" troops", "");
    const touching = fronts(s, o.by);
    const tip = r.war ? `Ground war: the ${who} hold ${held} block${held === 1 ? "" : "s"}${touching ? "" : " (your borders don't touch)"}`
      : `Shared planet: the ${who} hold ${held} block${held === 1 ? "" : "s"}${touching ? `. ${r.pact ? `Your pact turns each border edge into +${SHARED.exchange} 🔬 a month for both sides` : `Every border edge without a pact costs ${SHARED.tension} relation a month`}` : ""}`;
    return `<span class="chip ${r.war ? "bad" : ""}" style="border-color:${holderColor(o.by)}" title="${tip}">${r.war ? "⚔" : "⚑"} ${who} ${held}</span>`;
  }).join("");
  if (chips) html += `<div class="row chips">${chips}</div>`;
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

/** On an enemy colony (system map): the ground war there, and sending troops when you hold its orbit. One chip per
 *  fact (the sentence in its tip), then the buttons. */
export function invadePanel(planet: number) {
  const r = rivalOn(ui.empire, planet);
  if (!r) return "";
  if (!r.war) return `<div class="zero hint" title="Declare war on the galaxy map's Factions tab to invade">☮ At peace with the ${RIVAL_BY_ID[r.id].name}</div>`;
  const c = r.colonies.find((x) => x.planet === planet)!, s = c.state;
  const mine = colonyOn(ui.empire, planet)?.state;
  let html = `<h3 style="margin-top:10px">Invasion</h3>` + campaignRow(planet) + bridgeRow(planet);
  // the two layers, top down: where your troop ships wait; who covers the pods and bombards
  const odds = dropOdds(ui.empire, planet), myShips = ui.empire.warships;
  const domes = s.blocks.some((b) => b.owned && !b.holder && b.building && BUILDINGS.find((d) => d.id === b.building)?.shield !== undefined);
  const lowAttack = over(myShips, planet, 0).reduce((t, w) => t + classOf(w).attack, 0);
  const exposed = exposedAt(ui.empire, planet), bombs = bombarding(ui.empire, planet);
  const chip = (cls: string, text: string, tip: string) => `<span class="chip ${cls}" title="${tip}">${text}</span>`;
  html += `<div class="row chips">`
    + chip(exposed ? "bad" : "good", `High ${exposed ? "⚠" : "✓"}`, exposed ? "Enemy guns in high orbit: waiting troop ships get hit" : "High orbit: safe for troop ships to wait")
    + chip(odds.cover ? "good" : "", `Low ${odds.cover ? `🛡${Math.round(odds.cover * 100)}%` : "–"}${bombs ? " 💣" : ""}`, odds.cover
      ? `Your warships in low orbit cover the pods: ${Math.round(odds.cover * 100)}% fewer shot down${bombs ? `. Bombarding: their troops lose ${(lowAttack * GROUND.bombard).toFixed(1)} a month${domes ? ", shield domes down" : ""}` : ". An enemy is there too: no bombardment, domes still up"}`
      : `Warships in low orbit cover the drop, bombard their troops${domes ? " and hold the shield domes down" : ""}`)
    + chip("", `Theirs ◆${units(armyStrength(s))}`, "Their troops' strength on the ring")
    + chip(odds.share > 0.3 ? "bad" : "", `Pods −${Math.round(odds.share * 100)}%`, `Pods shot down: about ${Math.round(odds.share * 100)}% (flak ${Math.round(odds.flak * 100)}%${odds.passing ? `, ${odds.passing} enemy ship${odds.passing > 1 ? "s" : ""} or platform${odds.passing > 1 ? "s" : ""} in low orbit` : ""})`)
    + (mine ? chip("good", `Yours ${mine.blocks.filter((b) => b.owned && !b.holder).length}/${mine.blocks.length} ◆${units(armyStrength(mine))}`, "The blocks you hold here, and your troops' strength") : "");
  const l = landersOf(ui.empire).find((x) => x.planet === planet);
  if (l) html += chip(l.drop !== undefined ? "bad" : "", `🪖${units(l.units)}${l.drop !== undefined ? ` ⬇${l.drop + 1}` : ""}`, `Waiting in high orbit: ${units(l.units)} infantry${mix(l.troops)}${l.drop !== undefined ? `, dropping on block ${l.drop + 1} next month` : ""}`);
  for (const f of ui.empire.fleet.filter((x) => x.kind === "troops" && x.to === planet)) html += chip("", `🪖${f.units} ➤${Math.max(0, f.arrive - ui.empire.month)} mo`, "A troop ship on its way to high orbit here");
  html += `</div>`;
  if (l) {
    const pods = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
    html += l.drop !== undefined
      ? `<button data-dropcancel="${planet}">Call off the drop</button>`
      : `<button data-droppick="${planet}" class="big ${ui.drop === planet ? "on" : ""}" title="${Math.round(pods)} pods, about ${Math.round(pods * odds.share)} shot down">${ui.drop === planet ? "Click a block on the ring (Esc to stop)" : "⬇ Pick where to drop"}</button>`;
  }
  const from = ui.empire.colonies.filter(landed).filter((x) => x.planet !== planet).sort((a, b) => travelTime(ui.empire.galaxy, a.planet, planet) - travelTime(ui.empire.galaxy, b.planet, planet));
  html += blockadeOrders(planet);
  if (!from.length) return html;
  const site = from.find((x) => !checkInvade(ui.empire, x.planet, planet)) ?? from[0];
  const why = checkInvade(ui.empire, site.planet, planet);
  const cost = Object.entries(GROUND.troopShip.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
  const tip = `A troop ship (${GROUND.troopShip.units}) from ${planetOf(ui.empire.galaxy, site.planet)!.name}: ${cost}🛰, ${GROUND.troopShip.buildMonths} mo + ${travelTime(ui.empire.galaxy, site.planet, planet)} mo flight. It waits in high orbit until you pick a block; more ships join the same force`;
  return html + `<button data-invade="${planet}" data-from="${site.planet}" ${why ? `disabled title="${why}"` : `title="${tip}"`}>＋🪖 Troop ship <small>${cost}🛰</small></button>`;
}

/** Your bridgehead over an enemy world (zones.ts): build one in a low-orbit slot your warships hold, see it build, pack it up. */
function bridgeRow(planet: number) {
  const b = bridgeheadOf(ui.empire, "player", planet), n = ringSize(ui.empire, planet);
  if (b) {
    const held = holds(ui.empire, claims(ui.empire, planet), "player", 0, b.slot);
    const span = `blocks ${((b.slot - BRIDGEHEAD.cover + n) % n) + 1}-${((b.slot + BRIDGEHEAD.cover) % n) + 1}`;
    const what = b.left > 0
      ? `building, ${b.left} mo left${held ? "" : ` <span class="neg">(waiting: your warships lost its slot)</span>`}`
      : `hull ${b.hp}/${BRIDGEHEAD.hp}: <span class="pos">troop ships dock here; drops on ${span} lose nothing, domes or not</span>`;
    return `<div class="row chips"><span class="chip ${b.left > 0 ? "" : "good"}" title="Bridgehead over block ${b.slot + 1}: ${what.replace(/<[^>]+>/g, "")}">⚑ ${b.slot + 1} ${b.left > 0 ? `⏳${b.left} mo${held ? "" : " ⚠"}` : `✚${b.hp}`}</span><button data-bridgescrap="${planet}" class="ib" title="Pack up the bridgehead: nothing comes back">✕</button></div>`;
  }
  const site = bridgeheadSite(ui.empire, "player", planet);
  const why = site < 0 ? "Hold a low-orbit slot first: a warship of yours in low orbit, no enemy reaching it" : checkBridgehead(ui.empire, "player", planet, site);
  const cost = Object.entries(BRIDGEHEAD.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
  return `<button data-bridge="${planet}:${site}" ${why ? `disabled title="${why}"` : `title="A forward station in the low-orbit slot your warships hold nearest the best drop. It builds while you hold the slot; then troop ships wait there safe and drops on the ${2 * BRIDGEHEAD.cover + 1} blocks under it lose nothing, Shield Domes or not."`}>⚑ Bridgehead${site >= 0 ? ` ${site + 1}` : ""} <small>${cost}🛰 · ${BRIDGEHEAD.months} mo</small></button>`;
}

/** The invasion order (campaigns.ts): give it, or see where it stands, drop where the best block is suggested, hand
 *  the drop or the stacks over to it, call it off. */
function campaignRow(planet: number) {
  const c = campaignOn(ui.empire, planet);
  if (!c) {
    const why = checkCampaign(ui.empire, planet), from = troopSources(ui.empire, planet)[0];
    return `<button data-campaign="${planet}" class="big" ${why ? `disabled title="${why}"` : `title="Troop ships are built at your nearest colony that can (${from !== undefined ? planetOf(ui.empire.galaxy, from)!.name : "none can right now"}) until the force outweighs their troops, and keep coming as reinforcements until the planet is yours. Armies idling in orbit join it. You pick where it lands and where the stacks go, or hand those over too."`}>⚔ Invade</button>`;
  }
  const st = campaignStatus(ui.empire, planet), l = landersOf(ui.empire).find((x) => x.planet === planet);
  const doing = st.blocked ? `<span class="neg">Waiting: ${st.blocked}</span>`
    : l?.drop !== undefined ? `<span class="pos">Dropping on block ${l.drop + 1} next month</span>`
    : st.ready ? `<span class="pos">Ready to drop${c.drop ? " (next month, on its own)" : ""}</span>`
    : st.foothold ? `<span class="pos">Fighting on the ground</span>` : `Gathering troops`;
  const pipe = [st.building ? `${st.building} on the slipway` : "", st.flying ? `${st.flying} on the way` : ""].filter(Boolean).join(", ");
  const go = st.ready && !st.blocked && l && l.drop === undefined && !c.drop
    ? `<button data-dropat="${planet}:${st.block}" class="big" title="The block the invasion rates best: the front of your foothold, else their land farthest from their cities">⬇ Drop on ${st.block + 1}</button>` : "";
  const toggle = (what: "drop" | "march", on: boolean, label: string, tip: string) =>
    `<button data-campauto="${planet}:${what}" class="${on ? "on" : ""}" title="${tip}">${on ? "✓ " : ""}${label}</button>`;
  return `<div class="hulls" title="Strength counts your troops on the ring, waiting overhead, in flight and on the slipway, less the pods expected shot down. It gathers ${CAMPAIGN.odds}x their troops before the first drop.${pipe ? ` ${pipe}.` : ""}">⚔ ◆${units(st.have)} vs ◆${units(st.want / CAMPAIGN.odds)} · ${doing}</div>` + go
    + `<div class="row fbtns">${toggle("drop", !!c.drop, "Auto ⬇", "Hand the drop over: the force goes down on the suggested block as soon as it is ready")}`
    + toggle("march", !!c.march, "Auto ➜", "Hand the stacks over: they march on the cities on their own, attacking where they have the edge")
    + `<button data-campstop="${planet}" title="Call it off: nothing more is built; what is under way stays where it is, yours to move">✕</button></div>`;
}

/** The side panel on a rival's planet (looking only): who holds it, its orbit and the fleets over it, and with a war
 *  on, the invasion controls. */
export function foreignPanel(planet: number) {
  const r = ui.foreign === "wild" ? undefined : rivalOn(ui.empire, planet);
  if (!r) {
    // a world nobody you know of holds: what it is, and how to learn more
    const p = planetOf(ui.empire.galaxy, planet)!, kind = p.kind === "moon" ? "Moon" : p.kind === "ring" ? "Ring habitat" : "World";
    const cls = CLASS_BY_ID[p.planetClass], coming = ui.empire.fleet.some((f) => f.to === planet);
    return `<h3>${p.name}</h3><div style="font-size:12px">${kind} · ${cls?.name ?? p.planetClass} · ${ui.state.blocks.length} blocks</div>`
      + `<div class="hint" style="margin-top:6px">${coming ? "🚀 Your colony ship is on its way: it scans the ground before it lands." : "Unscanned: send a colony ship here to scan and settle it."}</div>`
      + orbitFleetLine(planet);
  }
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
  const who = ui.empire.rivals.filter((r) => over(r.warships, k).length).map((r) => RIVAL_BY_ID[r.id].name).join(", ");
  const d = c.state.siege ?? 0;
  const what = d === 0 ? "launches stop, freighters can't reach this depot, the shipyards wait, and raiders take a tenth of the depot every month"
    : "freighters can't reach this depot; launches and shipyards still run";
  const rally = rallyOrders(k);
  return `<div class="blockade">⛔ Blockaded from ${layerName(d).toLowerCase()}${who ? ` by the ${who}` : ""}: the surface still works, but ${what}. Fight back: send warships, or put an Orbital Cannon on a military district (paid from the ground).${rally ? `<div class="row" style="margin-top:6px">${rally}</div>` : ""}</div>`;
}

/** The orbit over this colony's planet: who has warships in which layer, and buttons to move yours in the system here. */
export function orbitFleetLine(k: number) {
  const mine = ui.empire.warships;
  const rows = ([1, 0] as const).map((l) => {
    const yours = over(mine, k, l).length;
    const theirs = ui.empire.rivals.map((r) => [r, over(r.warships, k, l).length] as const).filter(([, x]) => x);
    const bits = [yours ? `<span style="color:${YOU}">⚔${yours} yours</span>` : "", ...theirs.map(([r, x]) => `<span style="color:${RIVAL_BY_ID[r.id].color}">⚔${x} ${RIVAL_BY_ID[r.id].name}</span>`)].filter(Boolean);
    return `<div class="orbit-row" title="${layerDesc(l)}"><b>${layerName(l, true)}</b> ${bits.join(" · ") || `<span class="zero">no warships</span>`}</div>`;
  }).join("");
  return `<div class="orbit-fleets">${rows}${layerOrders(k)}</div>`;
}

// ------------------------------------------------------------------ graphics
type Side = { id: string; color: string; name: string; ws: Warship[] };
const sidesSeen = (): Side[] => [{ id: "player", color: YOU, name: "You", ws: ui.empire.warships },
  ...ui.empire.rivals.map((r) => ({ id: r.id, color: RIVAL_BY_ID[r.id].color, name: RIVAL_BY_ID[r.id].name, ws: r.warships }))];
/** Colonies (any side) blockaded in a system, with who holds their orbit. */
function blockadesIn(s: number) {
  const out: { planet: number; color: string }[] = [];
  for (const c of ui.empire.colonies) if (sysOf(c.planet) === s && c.state.blockaded) {
    const by = ui.empire.rivals.find((r) => over(r.warships, c.planet).length);
    out.push({ planet: c.planet, color: by ? RIVAL_BY_ID[by.id].color : "#ff6b6b" });
  }
  for (const r of ui.empire.rivals) for (const c of r.colonies) if (sysOf(c.planet) === s && c.state.blockaded) out.push({ planet: c.planet, color: YOU });
  return out;
}

/** Pulsing rings on the galaxy map where an orbit is held (the fleets themselves: movers.ts). */
export function galaxyFleets() {
  let out = "";
  ui.empire.galaxy.systems.forEach((_, s) => {
    if (!ui.empire.known.includes(s)) return;
    const b = blockadesIn(s);
    if (!b.length) return;
    const [x, y] = systemXY(s);
    out += `<circle class="blockade-ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="34" stroke="${b[0].color}"><title>An orbit here is blockaded</title></circle>`;
  });
  return out;
}

/** Where a side's parked fleet sits on a system map: over the enemy colony it blockades, else over its own colony, else its first ship. */
export function fleetAnchor(sideId: string, s: number, k: number): [number, number] {
  const held = blockadesIn(s).filter((b) => (sideId === "player") === (b.color === YOU));
  const sd = sidesSeen().find((x) => x.id === sideId);
  const ship = stationed(sd?.ws ?? [], s)[0];
  const p = held[0]?.planet ?? (ship ? overPlanet(ship) : undefined);
  if (p !== undefined) return systemSpot(p, k);
  const a = -2.4 + k * 1.2;
  return [CX + Math.cos(a) * 440, CY + Math.sin(a) * 440];
}
/** Blockade rings on a system map (the fleets themselves: movers.ts). */
export function systemFleets(s: number) {
  let out = "";
  for (const b of blockadesIn(s)) {
    const [x, y] = planetPos(idxOf(b.planet));
    out += `<circle class="blockade-ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="30" stroke="${b.color}"><title>Blockaded: no launches, no freight, depot raided</title></circle>`;
  }
  return out;
}

/** The ground war on the viewed ring: animated front lines on borders at war, the block each side is taking, and unit pips by the cities. */
export function groundSvg(planet: number, s: GameState) {
  if (s.phase !== "colony") return "";
  const n = s.blocks.length, others = othersOn(ui.empire, planet);
  let out = "";
  const top = (i: number) => bands(s.blocks[i].height).building[1];
  // this month's fights: a jagged line between the blocks, marching, with gunfire flickering along it
  for (const f of (ui.empire.groundFights ?? []).filter((x) => x.planet === planet)) {
    const i = f.block === (f.from + 1) % n ? f.from : f.block, j = (i + 1) % n;
    if (!(s.blocks[i].vision >= 1)) continue;
    const a = ang(n, i) + Math.PI / n, r1 = Math.max(top(i), top(j)) + 6;
    const zig = [T0, (T0 + r1) / 2 - 20, (T0 + r1) / 2 + 10, r1].map((rr, k) => { const [x, y] = xy(rr, a + (k % 2 ? 0.025 : -0.025)); return `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join(" ");
    out += `<path class="front-line" d="${zig}" stroke="${holderColor(f.foe)}"/><path class="front-line mine" d="${zig}" stroke="${holderColor(f.by)}"/>`;
    for (let k = 0; k < 3; k++) { const [x, y] = xy(T0 + 30 + k * ((r1 - T0 - 40) / 2), a); out += `<circle class="muzzle" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" style="animation-delay:${((i * 7 + k * 3) % 10) / 10}s"/>`; }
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
  return out + stacksSvg(planet, s);
}

/** On a picked system: who has warships there, and buttons to send your parked stacks. */
export function systemWarPanel(s: number) {
  const ws = ui.empire.warships;
  let html = "";
  const here = stationed(ws, s);
  /** "2 over Kalo (high), 1 over Mer (low)" */
  const where = (l: Warship[]) => {
    const m = new Map<string, number>();
    for (const w of l) { const key = `${planetOf(ui.empire.galaxy, overPlanet(w))?.name ?? "?"} (${LAYERS[layerOf(w)].short.toLowerCase()})`; m.set(key, (m.get(key) ?? 0) + 1); }
    return [...m].map(([k, n]) => `${n} over ${k}`).join(", ");
  };
  if (here.length) html += `<span class="chip" style="color:${YOU}" title="Your warships here: ${where(here)}">⚔${here.length} ✚${hull(here)}</span>`;
  for (const r of enemiesAt(s)) {
    const l = stationed(r.warships, s), name = r.met ? RIVAL_BY_ID[r.id].name : "Unknown";
    html += `<span class="chip ${r.war || r.threat ? "bad" : ""}" style="color:${RIVAL_BY_ID[r.id].color}" title="${name} warships: ${where(l)}${r.war ? ", at war with you" : r.threat ? ", massing for war on you" : ""}">⚑⚔${l.length}${r.war ? " !" : ""}</span>`;
  }
  html = html ? `<div class="row chips">${html}</div>` : "";
  return html;
}

/** War and peace buttons for a faction row. */
export function warButtons(r: Rival, whyDeclare: string | null, whyPeace: string | null) {
  if (r.war) return `<button data-peace="${r.id}" ${whyPeace ? `disabled title="${whyPeace}"` : `title="${r.war.suing ? "They are asking for peace" : "Offer peace"}"`}>${r.war.suing ? "Accept peace" : "Offer peace"}</button>`;
  const why = checkTribute(ui.empire, r.id);
  const pay = r.threat ? `<button data-tribute="${r.id}" ${why ? `disabled title="${why}"` : `title="Pay what they demand: they stand down and relations ease"`}>Pay ¢${r.threat.tribute}</button> ` : "";
  return pay + `<button data-war="${r.id}" class="danger" ${whyDeclare ? `disabled title="${whyDeclare}"` : `title="Declare war: ends any pact and costs relation"`}>Declare war</button>`;
}
export const atWarSince = (r: Rival) => (r.war ? ` · <span class="neg" title="At war for ${ui.empire.month - r.war.since} months">⚔ ${ui.empire.month - r.war.since} mo</span>`
  : r.threat ? ` · <span class="neg" title="Massing for war on you. Their fleet gathers ${ui.empire.known.includes(r.threat.staging) ? `in ${ui.empire.galaxy.systems[r.threat.staging].name}` : "beyond your charts"}. Pay what they ask, or mend relations above hostile, and they stand down">⚔ in ${Math.max(0, r.threat.at - ui.empire.month)} mo</span>` : "");
export { planetOf };
