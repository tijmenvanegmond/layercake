// The shipyard queue at one colony: jobs the slipways work on (gold) and the ones waiting their turn, each movable and
// cancellable. Self-contained so any panel (planet side panel, system view) can show it.
import { HULL_BY_ID, shipyardsAt, yardQueue } from "../rules/empire.ts";
import type { Yard } from "../rules/empire.ts";
import { planetOf } from "../rules/galaxy.ts";
import { SHIP_CLASSES } from "../rules/data.ts";
import type { Resource } from "../rules/types.ts";
import { ui } from "./state.ts";
import { fmt, RES_SHORT } from "./util.ts";

/** What a shipyard job is building, with its icon. */
export function jobName(y: Yard): string {
  switch (y.kind) {
    case "freighter": return `🚚 ${HULL_BY_ID[y.hull ?? "freighter"].name}`;
    case "warship": return `⚔ ${SHIP_CLASSES[y.cls ?? "frigate"].name}`;
    case "troops": return `🪖 Troop ship${y.target !== undefined && y.target !== y.planet ? ` for ${planetOf(ui.empire.galaxy, y.target)?.name ?? "?"}` : ""}`;
    case "ring": return "💍 Ring habitat";
    case "miner": return "⛏ Mining ship";
    case "survey": return "🛰 Survey ship";
    default: return "🚀 Colony ship";
  }
}

/** Rows for every shipyard job at this colony, or "" with none. */
export function slipwayList(k: number): string {
  const rows = yardQueue(ui.empire, k);
  if (!rows.length) return "";
  const y = shipyardsAt(ui.empire, k);
  return `<div class="slipways"><small class="zero">🛠 ${y.total} slipway${y.total === 1 ? "" : "s"}${y.queued ? ` · ${y.queued} waiting` : ""}</small>`
    + rows.map((r, n) => {
      const wait = Object.entries(r.job.waiting ?? {}).filter(([, v]) => (v ?? 0) > 0);
      const needs = wait.length ? `<small> · needs ${wait.map(([res, v]) => `${fmt(v!)}${RES_SHORT[res as Resource]}`).join(" ")}</small>` : "";
      return `<div class="qrow ${r.active ? "active" : ""}"><span>${wait.length ? "📦 " : r.active ? "" : "⏳ "}${jobName(r.job)}${needs}</span><span class="eta">${r.eta} mo</span>`
        + `<button data-ymove="${r.index}" data-d="-1" ${n ? "" : "disabled"} title="Earlier">▲</button><button data-ymove="${r.index}" data-d="1" ${n < rows.length - 1 ? "" : "disabled"} title="Later">▼</button>`
        + `<button data-ycancel="${r.index}" title="Cancel: goods and crew back">✕</button></div>`;
    }).join("") + `</div>`;
}

/** "on the slipway" or "queued at the shipyard", and when the newest job at this colony is done. */
export function slipNote(k: number): string {
  const last = yardQueue(ui.empire, k).at(-1);
  if (!last) return "on the slipway";
  return `${last.active ? "on the slipway" : "queued at the shipyard"}: ready in ${last.eta} months`;
}
