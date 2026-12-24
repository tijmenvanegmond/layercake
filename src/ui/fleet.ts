// Ships in flight: the lists with their ETAs (movers.ts draws them on the maps).
import { eta, isColonyShip, progress, RIVAL_BY_ID, scoutAt } from "../rules/empire.ts";
import type { Flight } from "../rules/empire.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

export interface Seen { f: Flight; owner: string; color: string }
const YOU = "#ffd36b";
const ICON: Record<Flight["kind"], string> = { survey: "🛰", freight: "📦", trade: "💱" };

/** Your flights, plus rival flights touching a system you know. */
export function flights(): Seen[] {
  const mine = ui.empire.fleet.map((f) => ({ f, owner: "you", color: YOU }));
  const known = new Set(ui.empire.known);
  const theirs = ui.empire.rivals.flatMap((r) => r.fleet.filter((f) => known.has(sysOf(f.from)) || known.has(sysOf(f.to)))
    .map((f) => ({ f, owner: r.met ? RIVAL_BY_ID[r.id].name : "Unknown faction", color: RIVAL_BY_ID[r.id].color })));
  return [...mine, ...theirs];
}

/** A stable name for one of your flights (flights have no id): what it is, from, to and when it left. */
export const civKey = (f: Flight) => `${f.kind}:${f.from}:${f.to}:${f.depart}:${f.hull ?? ""}`;
/** The survey drone picked (ui.civ "probe:id"), if any. */
export const pickedProbe = () => (ui.civ?.startsWith("probe:") ? ui.empire.probes.find((d) => d.id === Number(ui.civ!.slice(6))) : undefined);
export const civByKey = (key: string | null) => (key === null ? undefined : ui.empire.fleet.find((f) => civKey(f) === key));

/** The planet whose scouting colony ship is picked (its fleet, settlers.ts), if any. */
export const pickedScout = () => (ui.fleet === null ? undefined : ui.empire.colonies.find((c) => c.state.phase === "orbit" && scoutAt(ui.empire, c.planet)?.fleet === ui.fleet)?.planet);
/** Your colony ship on its way to a planet (any, if none is given), if any. */
export const shipTo = (planet?: number) => ui.empire.warships.find((w) => isColonyShip(w) && w.dest !== undefined && (planet === undefined || w.dest === planet));

const pname = (id: number) => planetOf(ui.empire.galaxy, id)?.name ?? "?";
export function flightText(f: Flight) {
  const where = f.kind === "survey" ? ui.empire.galaxy.systems[sysOf(f.to)].name : pname(f.to);
  const what = f.kind === "survey" ? "Survey ship"
    : f.kind === "trade" ? `Trader to ${f.deal!.side} ${f.cargo ? `${f.cargo.amount} ` : ""}${RES_SHORT[f.deal!.resource]}`
    : f.cargo ? `${f.cargo.amount} ${RES_SHORT[f.cargo.resource]} ${f.route === undefined && sysOf(f.from) !== sysOf(f.to) ? "convoy" : "freight"}` : "Freighter (empty)";
  return `${ICON[f.kind]} ${what} → ${where}`;
}

/** A list of flights with ETAs (or a quiet line when there are none). */
export function fleetList(which: Seen[], empty = "") {
  if (!which.length) return empty ? `<div class="zero" style="font-size:12px">${empty}</div>` : "";
  return which.sort((a, b) => a.f.arrive - b.f.arrive).map(({ f, owner, color }) =>
    `<div class="flight"><span class="dot" style="background:${color}"></span>${flightText(f)}${owner === "you" ? "" : ` <small style="color:${color}">${owner}</small>`}`
    + `<span class="eta">${eta(ui.empire, f)} mo</span><span class="bar"><span style="width:${Math.round(progress(ui.empire, f) * 100)}%"></span></span></div>`).join("");
}

