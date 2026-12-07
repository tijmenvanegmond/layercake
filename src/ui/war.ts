// War in the UI: warship lines on colony panels, fleets on the galaxy map, and the fleet orders on the galaxy panel.
// The rules live in ../rules/war.ts; this only draws them and offers the buttons (handled in input.ts).
import { WARSHIP } from "../rules/data.ts";
import { checkBuildWarship, checkMove, colonyOn, fleetTime, RIVAL_BY_ID, stationed } from "../rules/empire.ts";
import type { Rival } from "../rules/empire.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import type { Warship } from "../rules/war.ts";
import type { Resource } from "../rules/types.ts";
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
  const yard = (ui.empire.yards ?? []).find((y) => y.planet === k && y.kind === "warship");
  const why = checkBuildWarship(ui.empire, k);
  return `<div class="hulls">⚔ ${mine.length} warship${mine.length === 1 ? "" : "s"} in ${sname(s)}${mine.length ? ` (hull ${hull(mine)})` : ""}`
    + (yard ? ` · one more in ${yard.left} mo` : ` <button data-buildwarship="${k}" ${why ? "disabled" : ""} title="${why ?? `Build a warship: ${cost} from orbit, ${WARSHIP.buildMonths} months. Upkeep ${WARSHIP.upkeep.energy}⚡ ${WARSHIP.upkeep.alloys}⚙ a month from a depot in its system or one lane away`}">+ Warship <small>${cost}🛰</small></button>`)
    + `</div>${blockadeLine(k)}`;
}

/** A red banner when an enemy fleet holds this colony's orbit. */
export function blockadeLine(k: number) {
  const c = colonyOn(ui.empire, k);
  if (!c?.state.blockaded) return "";
  const who = ui.empire.rivals.filter((r) => stationed(r.warships ?? [], sysOf(k)).length).map((r) => RIVAL_BY_ID[r.id].name).join(", ");
  return `<div class="blockade">⛔ Blockaded${who ? ` by the ${who}` : ""}: the surface still works, but launches stop, freighters can't reach this depot, the shipyard waits, and raiders take a tenth of the depot every month. Send warships to break it.</div>`;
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
  if (here.length) html += `<div style="font-size:12px;margin-top:4px;color:${YOU}">⚔ Your fleet: ${here.length} warship${here.length === 1 ? "" : "s"}, hull ${hull(here)}</div>`;
  for (const r of enemiesAt(s)) {
    const l = stationed(r.warships ?? [], s);
    html += `<div style="font-size:12px;margin-top:4px;color:${RIVAL_BY_ID[r.id].color}">⚔ ${r.met ? RIVAL_BY_ID[r.id].name : "Unknown"} fleet: ${l.length} warship${l.length === 1 ? "" : "s"}${r.war ? " · at war with you" : ""}</div>`;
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
  if (r.war) return `<button data-peace="${r.id}" ${whyPeace ? `disabled title="${whyPeace}"` : `title="Offer peace"`}>Offer peace</button>`;
  return `<button data-war="${r.id}" class="danger" ${whyDeclare ? `disabled title="${whyDeclare}"` : `title="Declare war: ends any pact and costs relation"`}>Declare war</button>`;
}
export const atWarSince = (r: Rival) => (r.war ? ` · <span class="neg">at war for ${ui.empire.month - r.war.since} mo</span>` : "");
export { planetOf };
