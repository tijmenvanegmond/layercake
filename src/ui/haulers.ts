// Haulers as ships (Tijmen 2026-12-19 "same for haulers onto depots"): every freighter is docked at its
// depot or on its way (logistics.ts hullWhere). The maps draw the docked ones beside their planet (the galaxy map a count per
// system) and the rest where they fly, the planet view at the depot they dock at.
import { RIVAL_BY_ID } from "../rules/empire.ts";
import type { Empire, Flight } from "../rules/empire.ts";
import { pathBetween, planetOf, sysOf } from "../rules/galaxy.ts";
import { dockOf, hullDef, hullWhere, routeStatus } from "../rules/logistics.ts";
import type { Hull, HullSpot } from "../rules/logistics.ts";
import { freighterRows } from "./sprites.ts";
import type { GameState, Resource } from "../rules/types.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

/** `cargo`: the goods aboard now. */
export interface Hauler { side: string; color: string; h: Hull; at: HullSpot; cargo: { resource: Resource; amount: number } | null }
/** What a freighter has aboard this month (its flight under way, out or home). */
function aboard(fleet: readonly Flight[], h: Hull, month: number): Hauler["cargo"] {
  return fleet.find((f) => f.hull === h.id && f.depart <= month && f.arrive > month)?.cargo ?? null;
}
/** A freighter's sprite, its containers in the colour of its goods. */
export const haulerArt = (x: Hauler) => freighterRows(hullDef(x.h).id, x.cargo?.resource, x.cargo?.amount);

const YOU = "#ffd36b";
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";

/** Every side's freighters with where they are now: yours always, rivals' only in systems you know. */
export function haulers(e: Empire = ui.empire): Hauler[] {
  const out: Hauler[] = e.hulls.map((h) => ({ side: "player", color: YOU, h, at: hullWhere(h, e.month), cargo: aboard(e.fleet, h, e.month) }));
  for (const r of e.rivals) for (const h of r.hulls) {
    const at = hullWhere(h, e.month);
    if (e.known.includes(sysOf(at.planet))) out.push({ side: r.id, color: RIVAL_BY_ID[r.id].color, h, at, cargo: aboard(r.fleet, h, e.month) });
  }
  return out;
}

/** Loaded ones first, then the heaviest class: the ship that stands for a group, and the order they are drawn in. */
export const heavyFirst = (list: readonly Hauler[]) => [...list].sort((a, b) => Number(!!b.cargo) - Number(!!a.cargo) || hullDef(b.h).hold - hullDef(a.h).hold);
/** What a group of freighters is called: by its class, or just freighters when they differ. */
export function haulerName(hs: readonly Hull[]): string {
  const names = new Set(hs.map((h) => hullDef(h).name));
  return `${names.size === 1 ? [...names][0] : "Freighter"}${hs.length === 1 ? "" : "s"}`;
}

/** Is it over its planet: docked, or charging a jump there? */
export const inOrbit = (x: Hauler) => x.at.to === undefined || !!x.at.jump;
/** The systems a hauler's leg goes through (its own system only when it stays in it). */
export const legPath = (x: Hauler) => (x.at.to === undefined || sysOf(x.at.to) === sysOf(x.at.planet) ? [sysOf(x.at.planet)] : pathBetween(ui.empire.galaxy, sysOf(x.at.planet), sysOf(x.at.to), [], hullDef(x.h).perHop));

/** One line on what a hauler is doing: docked, or on its way with or without cargo, and why a docked one waits. */
export function haulerLine(x: Hauler): string {
  const e = ui.empire, mine = x.side === "player";
  if (x.at.to === undefined) {
    if (x.at.left) return `raided, in repairs at ${pname(x.at.planet)} for ${x.at.left} mo`;
    const stuck = mine ? e.routes.filter((r) => r.from === x.h.home).map((r) => ({ r, st: routeStatus(e, r) })).find((y) => y.st.stalled) : undefined;
    return `docked at ${pname(x.at.planet)}${stuck ? `, its route to ${pname(stuck.r.to)} waits: ${stuck.st.text}` : ", ready"}`;
  }
  const f = mine ? e.fleet.find((y) => y.hull === x.h.id && y.arrive > e.month) : undefined;
  const cargo = x.at.loaded && f?.cargo ? `${f.cargo.amount} ${RES_SHORT[f.cargo.resource]} ` : x.at.loaded ? "cargo " : "";
  return `${x.at.loaded ? `with ${cargo}` : "empty "}from ${pname(x.at.planet)}, ${x.at.jump ? "jumps to" : "at"} ${pname(x.at.to)} in ${x.at.left} mo`;
}

/** A group's tooltip: who, how many, and what each one does (the first few). */
export function haulerTitle(list: readonly Hauler[]): string {
  const x = list[0], who = x.side === "player" ? "Your" : `${RIVAL_BY_ID[x.side]?.name ?? "Rival"}:`;
  const lines = list.slice(0, 4).map(haulerLine), more = list.length > 4 ? ` · and ${list.length - 4} more` : "";
  return `${who} ${list.length === 1 ? "" : `${list.length} `}${haulerName(list.map((y) => y.h))}: ${lines.join(" · ")}${more}`;
}

/** Where haulers over this colony dock: its first depot's slot, else the top of high orbit. */
export const dockSlot = (s: GameState) => dockOf(s) ?? { slot: Math.floor((3 * s.blocks.length) / 4) % s.blocks.length, layer: 1 as const };
