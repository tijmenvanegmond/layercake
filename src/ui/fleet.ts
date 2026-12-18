// Ships in flight: where to draw them on the system and galaxy maps, and the lists with their ETAs.
import { eta, progress, RIVAL_BY_ID } from "../rules/empire.ts";
import type { Flight } from "../rules/empire.ts";
import { planetOf, sysOf, idxOf } from "../rules/galaxy.ts";
import { systemXY } from "./galaxy.ts";
import { ui } from "./state.ts";
import { planetPos } from "./system.ts";
import { CX, CY, RES_SHORT } from "./util.ts";

export interface Seen { f: Flight; owner: string; color: string }
const YOU = "#ffd36b";
const ICON: Record<Flight["kind"], string> = { colony: "🚀", survey: "🛰", freight: "📦", troops: "🪖", trade: "💱" };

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
export const civByKey = (key: string | null) => (key === null ? undefined : ui.empire.fleet.find((f) => civKey(f) === key));

const pname = (id: number) => planetOf(ui.empire.galaxy, id)?.name ?? "?";
export function flightText(f: Flight) {
  const where = f.kind === "survey" ? ui.empire.galaxy.systems[sysOf(f.to)].name : pname(f.to);
  const what = f.kind === "colony" ? "Colony ship" : f.kind === "survey" ? "Survey ship"
    : f.kind === "troops" ? `Troop ship (${f.units} units)`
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

const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const shipMark = ([x, y]: [number, number], [tx, ty]: [number, number], color: string, title: string) => {
  const a = (Math.atan2(ty - y, tx - x) * 180) / Math.PI;
  return `<g class="ship" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><path d="M9 0 L-6 -5 L-3 0 L-6 5 Z" fill="${color}"/><title>${title}</title></g>`;
};

/** Ships on the system map: across the system, or flying out to (or in from) the jump point toward the other system. */
export function systemShips(at: number) {
  let out = "";
  for (const { f, color, owner } of flights()) {
    const a = sysOf(f.from), b = sysOf(f.to), t = progress(ui.empire, f);
    const title = `${flightText(f)} · ${eta(ui.empire, f)} months${owner === "you" ? "" : ` · ${owner}`}`;
    if (a === at && b === at) {
      const p = planetPos(idxOf(f.from)), q = planetPos(idxOf(f.to));
      out += `<path class="flight-line" d="M${p[0].toFixed(1)} ${p[1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)}" stroke="${color}"/>` + shipMark(lerp(p, q, t), q, color, title);
      continue;
    }
    if (a !== at && b !== at) continue;
    const [gx0, gy0] = systemXY(a), [gx1, gy1] = systemXY(b);
    const dir = Math.atan2(gy1 - gy0, gx1 - gx0) + (a === at ? 0 : Math.PI);
    const edge: [number, number] = [CX + Math.cos(dir) * 490, CY + Math.sin(dir) * 490];
    if (a === at && t < 0.5) { const p = planetPos(idxOf(f.from)); out += shipMark(lerp(p, edge, t * 2), edge, color, title); }
    if (b === at && t >= 0.5) { const q = planetPos(idxOf(f.to)); out += shipMark(lerp(edge, q, (t - 0.5) * 2), q, color, title); }
  }
  return out;
}

/** Ships on the galaxy map, flying straight between systems. */
export function galaxyShips() {
  let out = "";
  for (const { f, color, owner } of flights()) {
    const a = sysOf(f.from), b = sysOf(f.to);
    if (a === b) continue;
    const p = systemXY(a), q = systemXY(b);
    out += `<path class="flight-line" d="M${p[0].toFixed(1)} ${p[1].toFixed(1)} L${q[0].toFixed(1)} ${q[1].toFixed(1)}" stroke="${color}"/>`
      + shipMark(lerp(p, q, progress(ui.empire, f)), q, color, `${flightText(f)} · ${eta(ui.empire, f)} months${owner === "you" ? "" : ` · ${owner}`}`);
  }
  return out;
}
