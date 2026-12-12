// Shipyard job names and the "on the slipway / queued" note for toasts. The queue itself is drawn by yard.ts slipwayList.
import { HULL_BY_ID, yardQueue } from "../rules/empire.ts";
import type { Yard } from "../rules/empire.ts";
import { planetOf } from "../rules/galaxy.ts";
import { SHIP_CLASSES } from "../rules/data.ts";
import { ui } from "./state.ts";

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

/** "on the slipway" or "queued at the shipyard", and when the newest job at this colony is done. */
export function slipNote(k: number): string {
  const last = yardQueue(ui.empire, k).at(-1);
  if (!last) return "on the slipway";
  return `${last.active ? "on the slipway" : "queued at the shipyard"}: ready in ${last.eta} months`;
}
