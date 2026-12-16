// UI for the bodies that aren't planets: an asteroid belt's panel and its mining ships on the system map, and the
// ring habitat's extend line. (Mining ships and rings are built from the shipyard panel, yard.ts.)
import { BELT, BODIES, RING } from "../rules/data.ts";
import { beltKind, beltYield, minerIncome, underWay } from "../rules/bodies.ts";
import type { Miner } from "../rules/bodies.ts";
import { goodsIn } from "../rules/debris.ts";
import { minerArt, minerName, minerStatus } from "./mining.ts";
import { checkMinerJob, minersAt, RIVAL_BY_ID } from "../rules/empire.ts";
import { bodyOfClass, check, extendCost, queueEta } from "../rules/engine.ts";
import { planetOf } from "../rules/galaxy.ts";
import type { GameState, Resource, Stock } from "../rules/types.ts";
import { holderColor } from "./war.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

const costText = (c: Partial<Stock>) => (Object.entries(c) as [Resource, number][]).map(([k, v]) => `${v}${RES_SHORT[k]}`).join(" ");
const yieldText = (y: Partial<Stock>) => (Object.entries(y) as [Resource, number][]).filter(([, v]) => v).map(([k, v]) => `+${v}${RES_SHORT[k]}`).join(" ") || "nothing";
const sideName = (by: string) => (by === "player" ? "You" : RIVAL_BY_ID[by]?.name ?? by);

/** The system panel on an asteroid belt: what a ship digs here, who works it, your ships on it, and sending one. */
export function beltPanel(belt: number): string {
  const e = ui.empire, p = planetOf(e.galaxy, belt)!, all = minersAt(e, belt), used = all.reduce((t, x) => t + x.n, 0);
  const mine = e.miners.filter((m) => m.job?.kind === "belt" && m.job.at === belt);
  const idle = e.miners.filter((m) => !m.job && !m.auto).length;
  let html = `<div style="margin-top:4px">${BODIES.belt.desc}.</div>`;
  html += `<div style="margin-top:4px">${beltKind(p).name[0].toUpperCase() + beltKind(p).name.slice(1)} rock: a ship digs <b>${yieldText(beltYield(p))}</b> a month into its hold (${BELT.hold}), then hauls it home · ${used}/${p.size} berths taken</div>`;
  html += `<div style="margin-top:4px">⛏ Your ships on it: <b>${mine.length}</b>${mine.length ? ` · about ${yieldText(minerIncome(e.galaxy, mine, e.debris ?? []))} a month` : ""}</div>`;
  if (mine.length) html += `<div class="minejobs">${mine.map((m) => { const st = minerStatus(m); return `<button data-minercard="${m.id}" class="${ui.miner === m.id ? "on" : ""}" title="Pick it">${minerName(m)} <small><span class="st ${st.cls}">${st.label}</span> ${st.where}</small></button>`; }).join("")}</div>`;
  const others = all.filter((x) => x.by !== "player");
  if (others.length) html += `<div style="font-size:12px">${others.map((x) => `<span style="color:${holderColor(x.by)}">⚑ ${sideName(x.by)}: ${x.n} ship${x.n === 1 ? "" : "s"}</span>`).join(" · ")}</div>`;
  const job = { kind: "belt" as const, at: belt }, why = checkMinerJob(e, job);
  html += `<button class="big" data-sendminer="${belt}" ${why ? `disabled title="${why}"` : `title="Your nearest idle mining ship flies here and starts digging"`}>⛏ Send a mining ship <small>${idle} idle${why ? ` · ${why}` : ""}</small></button>`;
  if (mine.length) html += ` <button data-recallminer="${belt}" title="The last ship sent here stops and waits for a new job">Recall one</button>`;
  return html;
}

/** Mining ships at work on a belt on the system map: a little pixel ship each, in its side's colour, spread round
 *  the band. (Ships flying to and from it are drawn by movers.ts.) */
export function beltShips(belt: number, cx: number, cy: number, r: number): string {
  const e = ui.empire, here: { by: string; m: Miner }[] = [];
  for (const [by, ms] of [["player", e.miners], ...e.rivals.map((x) => [x.id, x.miners] as const)] as [string, Miner[]][])
    for (const m of ms) if (!underWay(m, e.month) && (m.to ?? m.at) === belt) here.push({ by, m });
  return here.map(({ by, m }, k) => {
    const a = -Math.PI / 2 + (2 * Math.PI * k) / Math.max(here.length, 1) + belt * 0.37, px = cx + r * Math.cos(a), py = cy + r * Math.sin(a);
    const mine = by === "player";
    return `<g transform="translate(${px.toFixed(1)} ${py.toFixed(1)})">${minerArt(holderColor(by), (a * 180) / Math.PI + 180, goodsIn(m.hold) > 0, mine && ui.miner === m.id, mine ? `data-miner="${m.id}"` : "",
      `${sideName(by)}${mine ? `r ${minerName(m)}: digging, hold ${Math.round(goodsIn(m.hold))}/${BELT.hold}. Click to pick` : "'s mining ship"}`)}</g>`;
  }).join("");
}

/** A ring habitat's line in the side panel: its size, and growing it by two segments. */
export function ringLine(s: GameState): string {
  if (bodyOfClass(s.planetClass) !== "ring" || s.phase !== "colony") return "";
  const k = (s.queue ?? []).findIndex((o) => o.action.kind === "extend"), why = check(s, { kind: "extend", block: 0 });
  if (k >= 0) return `<div class="ringline">💍 Ring habitat · ${s.blocks.length} segments · growing two more: ${queueEta(s, k)} mo</div>`;
  return `<div class="ringline">💍 Ring habitat · ${s.blocks.length} segments <button data-extend ${why ? `disabled title="${why}"` : `title="Two new segments of bare plains: pick a block on the ring, they go in after it and after its partner across the ring"`}>+2 segments <small>${costText(extendCost(s))} · ${RING.extend.months} mo${why ? ` · ${why}` : ""}</small></button></div>`;
}
