// UI for the bodies that aren't planets: an asteroid belt's panel and its mining ships on the system map, the
// shipyard's mining ship and ring buttons, and the ring habitat's extend line.
import { BELT, BODIES, RING } from "../rules/data.ts";
import { beltKind, beltYield, minerIncome } from "../rules/bodies.ts";
import { checkAssignMiner, checkBuildMiner, checkBuildRing, minersAt, RIVAL_BY_ID } from "../rules/empire.ts";
import { bodyOfClass, check, extendCost, queueEta } from "../rules/engine.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import type { GameState, Resource, Stock } from "../rules/types.ts";
import { holderColor } from "./war.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

const costText = (c: Partial<Stock>) => (Object.entries(c) as [Resource, number][]).map(([k, v]) => `${v}${RES_SHORT[k]}`).join(" ");
const yieldText = (y: Partial<Stock>) => (Object.entries(y) as [Resource, number][]).filter(([, v]) => v).map(([k, v]) => `+${v}${RES_SHORT[k]}`).join(" ") || "nothing";
const sideName = (by: string) => (by === "player" ? "You" : RIVAL_BY_ID[by]?.name ?? by);

/** The system panel on an asteroid belt: what it gives per ship, who works it, and sending or recalling your ships. */
export function beltPanel(belt: number): string {
  const p = planetOf(ui.empire.galaxy, belt)!, all = minersAt(ui.empire, belt), used = all.reduce((t, x) => t + x.n, 0);
  const mine = (ui.empire.miners ?? []).filter((m) => m.belt === belt), coming = mine.filter((m) => (m.arrive ?? 0) > ui.empire.month).length;
  const idle = (ui.empire.miners ?? []).filter((m) => m.belt === undefined).length;
  let html = `<div style="margin-top:4px">${BODIES.belt.desc}.</div>`;
  html += `<div style="margin-top:4px">${beltKind(p).name[0].toUpperCase() + beltKind(p).name.slice(1)} rock: each ship ships <b>${yieldText(beltYield(p))}</b> a month · ${used}/${p.size} berths taken</div>`;
  html += `<div style="margin-top:4px">⛏ Your ships here: <b>${mine.length}</b>${coming ? ` (${coming} on the way)` : ""}${mine.length - coming ? ` · ${yieldText(minerIncome(ui.empire.galaxy, mine, ui.empire.month))} a month` : ""}</div>`;
  const others = all.filter((x) => x.by !== "player");
  if (others.length) html += `<div style="font-size:12px">${others.map((x) => `<span style="color:${holderColor(x.by)}">⚑ ${sideName(x.by)}: ${x.n} ship${x.n === 1 ? "" : "s"}</span>`).join(" · ")}</div>`;
  const why = checkAssignMiner(ui.empire, belt);
  html += `<button class="big" data-sendminer="${belt}" ${why ? `disabled title="${why}"` : `title="Your nearest idle mining ship flies here and starts work"`}>⛏ Assign a mining ship <small>${idle} idle${why ? ` · ${why}` : ""}</small></button>`;
  if (mine.length) html += ` <button data-recallminer="${belt}" title="One ship stops work and waits here, idle, for a new belt">Recall one</button>`;
  return html;
}

/** Mining ships working a belt on the system map: a little pixel ship per ship, in its side's colour, spread round the band. */
export function beltShips(belt: number, cx: number, cy: number, r: number): string {
  let out = "", k = 0;
  const all = minersAt(ui.empire, belt), total = all.reduce((t, x) => t + x.n, 0);
  for (const x of all) for (let i = 0; i < x.n; i++, k++) {
    const a = -Math.PI / 2 + (2 * Math.PI * k) / Math.max(total, 1) + belt * 0.37, px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
    out += `<g class="miner" transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${((a * 180) / Math.PI + 90).toFixed(0)}) scale(2)"><rect x="-4" y="-3" width="8" height="6" fill="#c8ccd6"/><rect x="-2" y="-6" width="4" height="3" fill="${holderColor(x.by)}"/><rect x="-1" y="3" width="2" height="3" fill="#ffcf5a"/><title>${sideName(x.by)}${x.by === "player" ? "r" : "'s"} mining ship</title></g>`;
  }
  return out;
}

/** The shipyard's mining ship button, with how many of yours are idle. */
export function minerButton(k: number): string {
  const yard = (ui.empire.yards ?? []).find((y) => y.kind === "miner" && y.planet === k);
  if (yard) return `<div class="hulls">⛏ Mining ship on the slipway: ${yard.left} mo</div>`;
  const why = checkBuildMiner(ui.empire, k), idle = (ui.empire.miners ?? []).filter((m) => m.belt === undefined).length;
  if (why && /shipyard/i.test(why) && !(ui.empire.miners ?? []).length) return "";
  return `<div class="hulls">⛏ ${(ui.empire.miners ?? []).length} mining ship${(ui.empire.miners ?? []).length === 1 ? "" : "s"} (${idle} idle) <button data-buildminer="${k}" ${why ? "disabled" : ""} title="${why ?? `A mining ship: assign it to an asteroid belt on the system map. ${costText(BELT.miner)} from orbit, ${BELT.minerMonths} months`}">+ Mining ship <small>${costText(BELT.miner)}🛰</small></button></div>`;
}

/** A ring habitat's line in the side panel: its size, and growing it by two segments. */
export function ringLine(s: GameState): string {
  if (bodyOfClass(s.planetClass) !== "ring" || s.phase !== "colony") return "";
  const k = (s.queue ?? []).findIndex((o) => o.action.kind === "extend"), why = check(s, { kind: "extend" });
  if (k >= 0) return `<div class="ringline">💍 Ring habitat · ${s.blocks.length} segments · growing two more: ${queueEta(s, k)} mo</div>`;
  return `<div class="ringline">💍 Ring habitat · ${s.blocks.length} segments <button data-extend ${why ? `disabled title="${why}"` : `title="Two new segments of bare plains, one each side of the ring"`}>+2 segments <small>${costText(extendCost(s))} · ${RING.extend.months} mo${why ? ` · ${why}` : ""}</small></button></div>`;
}

/** The shipyard's ring button (shown once Habitat Rings is known, or a ring is on the slipway). */
export function ringButton(k: number): string {
  const yard = (ui.empire.yards ?? []).find((y) => y.kind === "ring" && sysOf(y.planet) === sysOf(k));
  if (yard) return yard.planet === k ? `<div class="qrow active"><span class="qfill" style="width:${Math.round(((RING.buildMonths - Math.min(yard.left, RING.buildMonths)) / RING.buildMonths) * 100)}%"></span><span>💍 Ring habitat on the slipway</span><span class="eta">${yard.left} mo</span></div>` : "";
  if (!ui.state.techs.includes(RING.tech) && !ui.empire.colonies.some((c) => c.state.techs.includes(RING.tech))) return "";
  const why = checkBuildRing(ui.empire, k);
  return `<button data-buildring="${k}" ${why ? "disabled" : ""} title="${why ?? `A spinning ring of ${BODIES.ring.size.min} segments round this planet, lived in from the inside. Grow it later two segments at a time`}">💍 Build a ring habitat <small>${costText(RING.cost)}🛰 · ⏱ ${RING.buildMonths} mo${why ? ` · ${why}` : ""}</small></button>`;
}
