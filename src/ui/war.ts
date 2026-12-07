// War in the UI: warship lines on colony panels, fleets on the galaxy map, and the fleet orders on the galaxy panel.
// The rules live in ../rules/war.ts; this only draws them and offers the buttons (handled in input.ts).
import { GROUND, LAYERS, SHARED, WARSHIP } from "../rules/data.ts";
import { fronts, garrisonCap } from "../rules/ground.ts";
import { checkBuildWarship, checkInvade, checkMove, colonyOn, fleetTime, landed, othersOn, over, RIVAL_BY_ID, rivalOn, shipyardsAt, stationed, travelTime } from "../rules/empire.ts";
import type { Rival } from "../rules/empire.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { layerOf, overPlanet } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import type { Layer, Resource } from "../rules/types.ts";
import { systemXY } from "./galaxy.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

const YOU = "#ffd36b";
const sname = (s: number) => ui.empire.galaxy.systems[s]?.name ?? "?";
const cost = Object.entries(WARSHIP.cost).map(([r, v]) => `${v}${RES_SHORT[r as Resource]}`).join(" ");
const hull = (ws: Warship[]) => `${Math.round((ws.reduce((t, w) => t + w.hp, 0) / (ws.length * WARSHIP.hp)) * 100)}%`;
/** Enemy (at-war) rivals you can see at a system: you see fleets in systems you know. */
const enemiesAt = (s: number) => (ui.empire.known.includes(s) ? ui.empire.rivals.filter((r) => stationed(r.warships ?? [], s).length) : []);

/** Warships at this colony's system, and a button to build one at its shipyard. */
export function warLine(k: number) {
  const s = sysOf(k), mine = stationed(ui.empire.warships ?? [], s);
  const yards = shipyardsAt(ui.empire, k);
  const yard = (ui.empire.yards ?? []).find((y) => y.planet === k && y.kind === "warship");
  const why = checkBuildWarship(ui.empire, k);
  return `<div class="hulls">⚔ ${mine.length} warship${mine.length === 1 ? "" : "s"} in ${sname(s)}${mine.length ? ` (hull ${hull(mine)})` : ""}`
    + (yard ? ` · one more in ${yard.left} mo` : ` <button data-buildwarship="${k}" ${why ? "disabled" : ""} title="${why ?? `Build a warship: ${cost} from orbit, ${WARSHIP.buildMonths} months. Upkeep ${WARSHIP.upkeep.energy}⚡ ${WARSHIP.upkeep.alloys}⚙ a month from a depot in its system or one lane away`}">+ Warship <small>${cost}🛰</small></button>`)
    + `</div>${yards.total ? `<div class="zero" style="font-size:12px">🛠 ${yards.total} Space Shipyard${yards.total > 1 ? "s" : ""} in orbit, ${yards.free} free</div>` : `<div class="zero" style="font-size:12px">🛠 No Space Shipyard yet: build one in mid orbit (click a mid-orbit slot) to build ships here.</div>`}`
    + `${orbitFleetLine(k)}${groundLine(k)}${blockadeLine(k)}`;
}

export const holderColor = (id: string) => (id === "player" ? YOU : RIVAL_BY_ID[id]?.color ?? "#e06060");
export const holderName = (id: string) => (id === "player" ? "your troops" : `${RIVAL_BY_ID[id]?.name ?? "enemy"} troops`);
const units = (x: number) => Math.floor(x);

/** Your colony's garrison, who else holds land on this planet, and any ground war here. */
export function groundLine(k: number) {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s || s.phase !== "colony") return "";
  let html = `<div class="hulls" title="Cities raise ${GROUND.raise} units a month per level, up to ${GROUND.cap} per level">🪖 Garrison ${units(s.units ?? 0)}/${garrisonCap(s)}</div>`;
  for (const o of othersOn(ui.empire, k)) {
    const r = ui.empire.rivals.find((x) => x.id === o.by)!, held = s.blocks.filter((b) => b.holder === o.by).length;
    const touching = fronts(s, o.by);
    html += r.war
      ? `<div class="blockade">⚔ Ground war here: the ${holderName(o.by).replace(" troops", "")} hold ${held} block${held === 1 ? "" : "s"} with about ${units(o.state.units ?? 0)} units against your ${units(s.units ?? 0)}. ${touching ? "Whoever has more units takes a block on the border each month (cliffs and cities take longer). A colony with no city and no units left falls." : "Your borders don't touch yet, so nobody fights."}</div>`
      : `<div class="shared" style="border-color:${holderColor(o.by)}">⚑ Shared planet: the ${holderName(o.by).replace(" troops", "")} hold ${held} block${held === 1 ? "" : "s"}${touching ? `. ${r.pact ? `Your pact turns each border edge into +${SHARED.exchange} 🔬 a month for both sides` : `Every border edge without a pact costs ${SHARED.tension} relation a month`}` : ""}.</div>`;
  }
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
  if (!r || !r.war) return "";
  const c = r.colonies.find((x) => x.planet === planet)!, s = c.state;
  const mine = colonyOn(ui.empire, planet)?.state;
  let html = `<h3 style="margin-top:10px">Invasion</h3>`;
  const depth = s.blockaded ? s.siege ?? 0 : null;
  html += `<div style="font-size:12px">${depth === 0 ? `<span class="pos">Your fleet holds its low orbit: troops can land.</span>` : depth !== null ? `<span class="zero">Your fleet holds its ${LAYERS[depth].name.toLowerCase()}. Move it down to low orbit to land troops.</span>` : `<span class="neg">Their orbit is free: clear its defences and put warships in low orbit over it before troops can land.</span>`} Their units: about ${units(s.units ?? 0)}.</div>`;
  if (mine) html += `<div class="hulls">🪖 You hold ${mine.blocks.filter((b) => b.owned && !b.holder).length} of ${mine.blocks.length} blocks here with ${units(mine.units ?? 0)} units.</div>`;
  const coming = (ui.empire.fleet ?? []).filter((f) => f.kind === "troops" && f.to === planet);
  for (const f of coming) html += `<div style="font-size:12px">🪖 Troop ship (${f.units}) lands in ${Math.max(0, f.arrive - ui.empire.month)} mo</div>`;
  const from = ui.empire.colonies.filter(landed).filter((x) => x.planet !== planet).sort((a, b) => travelTime(ui.empire.galaxy, a.planet, planet) - travelTime(ui.empire.galaxy, b.planet, planet));
  if (!from.length) return html;
  const site = from.find((x) => !checkInvade(ui.empire, x.planet, planet)) ?? from[0];
  const why = checkInvade(ui.empire, site.planet, planet);
  const cost = Object.entries(GROUND.troopShip.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
  return html + `<button data-invade="${planet}" data-from="${site.planet}" class="big" ${why ? `disabled title="${why}"` : ""}>🪖 Send ${GROUND.troopShip.units} troops from ${planetOf(ui.empire.galaxy, site.planet)!.name} <small>${cost}🛰 · ${GROUND.troopShip.buildMonths} mo + ${travelTime(ui.empire.galaxy, site.planet, planet)} mo flight${why ? ` · ${why}` : ""}</small></button>`;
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
  const s = sysOf(k), mine = ui.empire.warships ?? [];
  const rows = ([2, 1, 0] as const).map((l) => {
    const yours = over(mine, k, l).length;
    const theirs = ui.empire.rivals.map((r) => [r, over(r.warships ?? [], k, l).length] as const).filter(([, x]) => x);
    const bits = [yours ? `<span style="color:${YOU}">⚔${yours} yours</span>` : "", ...theirs.map(([r, x]) => `<span style="color:${RIVAL_BY_ID[r.id].color}">⚔${x} ${RIVAL_BY_ID[r.id].name}</span>`)].filter(Boolean);
    // your ships parked elsewhere in this system (or in another layer here) can come to this layer at once
    const groups = new Map<string, { planet: number; layer: Layer; n: number }>();
    for (const w of stationed(mine, s)) {
      const p = overPlanet(w), wl = layerOf(w);
      if (p === k && wl === l) continue;
      const key = `${p}-${wl}`;
      groups.set(key, { planet: p, layer: wl, n: (groups.get(key)?.n ?? 0) + 1 });
    }
    const btns = [...groups.values()].map((g) => `<button data-station="${g.planet}" data-slayer="${g.layer}" data-to="${k}" data-tolayer="${l}" title="Move ${g.n} warship${g.n > 1 ? "s" : ""} from ${LAYERS[g.layer].name.toLowerCase()}${g.planet !== k ? ` over ${planetOf(ui.empire.galaxy, g.planet)?.name}` : ""} to ${LAYERS[l].name.toLowerCase()} here (at once)">⇢${g.n}${g.planet !== k ? ` from ${planetOf(ui.empire.galaxy, g.planet)?.name}` : ` from ${LAYERS[g.layer].short}`}</button>`).join("");
    return `<div class="orbit-row" title="${LAYERS[l].desc}"><b>${LAYERS[l].short}</b> ${bits.join(" · ") || `<span class="zero">no warships</span>`} ${btns}</div>`;
  }).join("");
  return `<div class="orbit-fleets"><div class="zero" style="font-size:12px">Fleets in orbit: high screens the layers below in battle and holds the system against enemy freight; low blockades hardest.</div>${rows}</div>`;
}

/** Fleets on the galaxy map: stacks parked at systems (yours gold, theirs in their colour), and stacks in flight. */
export function galaxyFleets() {
  let out = "";
  const stacks = (ws: Warship[], color: string, side: number, who: string) => {
    const at = new Map<number, Warship[]>();
    for (const w of ws) if (w.to === undefined) at.set(w.at, [...(at.get(w.at) ?? []), w]);
    for (const [s, list] of at) {
      if (who !== "you" && !ui.empire.known.includes(s)) continue;
      const [x, y] = systemXY(s);
      out += `<g class="wfleet"><text x="${(x + side * 22).toFixed(1)}" y="${(y - 16).toFixed(1)}" fill="${color}">⚔${list.length}</text><title>${who}: ${list.length} warship${list.length === 1 ? "" : "s"} at ${sname(s)}, hull ${hull(list)}</title></g>`;
    }
    const flying = new Map<string, Warship[]>();
    for (const w of ws) if (w.to !== undefined) { const key = `${w.at}-${w.to}-${w.arrive}`; flying.set(key, [...(flying.get(key) ?? []), w]); }
    for (const list of flying.values()) {
      const w = list[0];
      if (who !== "you" && !ui.empire.known.includes(w.at) && !ui.empire.known.includes(w.to!)) continue;
      const p = systemXY(w.at), q = systemXY(w.to!);
      const t = Math.min(1, Math.max(0, (ui.empire.month - w.depart!) / Math.max(1, w.arrive! - w.depart!)));
      const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
      out += `<path class="flight-line war" d="M${p[0].toFixed(1)} ${p[1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)}" stroke="${color}"/>`
        + `<g class="wfleet"><text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${color}">⚔${list.length}</text><title>${who}: ${list.length} warship${list.length === 1 ? "" : "s"} → ${sname(w.to!)}, ${Math.max(0, w.arrive! - ui.empire.month)} months</title></g>`;
    }
  };
  stacks(ui.empire.warships ?? [], YOU, -1, "you");
  ui.empire.rivals.forEach((r) => stacks(r.warships ?? [], RIVAL_BY_ID[r.id].color, 1, RIVAL_BY_ID[r.id].name));
  return out;
}

/** The galaxy panel's fleet section: your stacks with where they are and their hull. */
export function fleetsOverview() {
  const ws = ui.empire.warships ?? [];
  const parked = [...new Set(ws.filter((w) => w.to === undefined).map((w) => w.at))];
  const away = ws.filter((w) => w.to !== undefined);
  let html = `<h3 style="margin-top:10px">Warships</h3>`;
  if (!ws.length) return html + `<div class="zero" style="font-size:12px">No warships. Build them at a colony's shipyard (${cost} from orbit). Pick a system on the map to send a fleet there.</div>`;
  html += parked.map((s) => { const l = stationed(ws, s); return `<div style="font-size:12px">⚔ ${l.length} at ${sname(s)} · hull ${hull(l)}</div>`; }).join("");
  html += [...new Set(away.map((w) => w.to!))].map((s) => { const l = away.filter((w) => w.to === s); return `<div style="font-size:12px">⚔ ${l.length} flying to ${sname(s)} · ${Math.max(0, Math.min(...l.map((w) => w.arrive!)) - ui.empire.month)} mo</div>`; }).join("");
  return html;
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
  const from = [...new Set(ws.filter((w) => w.to === undefined && w.at !== s).map((w) => w.at))];
  for (const a of from) {
    const why = checkMove(ui.empire, a, s), n = stationed(ws, a).length;
    html += `<button data-movefleet="${a}" data-to="${s}" ${why ? `disabled title="${why}"` : ""}>⚔ Send ${n} from ${sname(a)} <small>${fleetTime(ui.empire.galaxy, a, s)} mo</small></button>`;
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
