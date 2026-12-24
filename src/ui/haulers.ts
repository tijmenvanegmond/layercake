// Haulers as ships (Tijmen 2026-12-19 "same for haulers onto depots"): every freighter is over a planet, docked at its
// depot or spooling up there for its next jump (logistics.ts hullWhere). The system map draws them beside their planet
// with a dotted line where they jump next, the galaxy map a count per system, the planet view at the depot they dock at.
import { RIVAL_BY_ID } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import { pathBetween, planetOf, sysOf } from "../rules/galaxy.ts";
import { dockOf, hullDef, hullWhere, routeStatus } from "../rules/logistics.ts";
import type { Hull, HullSpot } from "../rules/logistics.ts";
import type { GameState } from "../rules/types.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

export interface Hauler { side: string; color: string; h: Hull; at: HullSpot }

const YOU = "#ffd36b";
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";

/** Every side's freighters with where they are now: yours always, rivals' only in systems you know. */
export function haulers(e: Empire = ui.empire): Hauler[] {
  const out: Hauler[] = e.hulls.map((h) => ({ side: "player", color: YOU, h, at: hullWhere(h, e.month) }));
  for (const r of e.rivals) for (const h of r.hulls) {
    const at = hullWhere(h, e.month);
    if (e.known.includes(sysOf(at.planet))) out.push({ side: r.id, color: RIVAL_BY_ID[r.id].color, h, at });
  }
  return out;
}

/** The heaviest class first: the ship that stands for a group, and the order they are drawn in. */
export const heavyFirst = (list: readonly Hauler[]) => [...list].sort((a, b) => b.h.hold - a.h.hold || hullDef(a.h).perHop - hullDef(b.h).perHop);
/** What a group of freighters is called: by its class, or just freighters when they differ. */
export function haulerName(hs: readonly Hull[]): string {
  const names = new Set(hs.map((h) => hullDef(h).name));
  return `${names.size === 1 ? [...names][0] : "Freighter"}${hs.length === 1 ? "" : "s"}`;
}

/** The systems a hauler's next jump goes through (its own system only when it stays in it). */
export const jumpPath = (x: Hauler) => (x.at.to === undefined || sysOf(x.at.to) === sysOf(x.at.planet) ? [sysOf(x.at.planet)] : pathBetween(ui.empire.galaxy, sysOf(x.at.planet), sysOf(x.at.to)));

/** One line on what a hauler is doing: docked, or spooling up with or without cargo, and why a docked one waits. */
export function haulerLine(x: Hauler): string {
  const e = ui.empire, mine = x.side === "player";
  if (!x.at.jumping) {
    const stuck = mine ? e.routes.filter((r) => r.from === x.h.home).map((r) => ({ r, st: routeStatus(e, r) })).find((y) => y.st.stalled) : undefined;
    return `docked at ${pname(x.at.planet)}${stuck ? `, its route to ${pname(stuck.r.to)} waits: ${stuck.st.text}` : ", ready"}`;
  }
  const f = mine ? e.fleet.find((y) => y.hull === x.h.id && y.arrive > e.month) : undefined;
  const cargo = x.at.loaded && f?.cargo ? `${f.cargo.amount} ${RES_SHORT[f.cargo.resource]} ` : x.at.loaded ? "cargo " : "";
  return `${x.at.loaded ? `loaded ${cargo}at` : "empty at"} ${pname(x.at.planet)}, jumps to ${pname(x.at.to!)} in ${x.at.left} mo`;
}

/** A group's tooltip: who, how many, and what each one does (the first few). */
export function haulerTitle(list: readonly Hauler[]): string {
  const x = list[0], who = x.side === "player" ? "Your" : `${RIVAL_BY_ID[x.side]?.name ?? "Rival"}:`;
  const lines = list.slice(0, 4).map(haulerLine), more = list.length > 4 ? ` · and ${list.length - 4} more` : "";
  return `${who} ${list.length === 1 ? "" : `${list.length} `}${haulerName(list.map((y) => y.h))}: ${lines.join(" · ")}${more}`;
}

/** Where haulers over this colony dock: its first depot's slot, else the top of high orbit. */
export const dockSlot = (s: GameState) => dockOf(s) ?? { slot: Math.floor((3 * s.blocks.length) / 4) % s.blocks.length, layer: 1 as const };
