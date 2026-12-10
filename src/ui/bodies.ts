// UI for the bodies that aren't planets: an asteroid belt's rig panel and rig markers, the ring habitat's extend line
// and the shipyard's "build a ring" button.
import { BELT, BODIES, RING } from "../rules/data.ts";
import { beltState, chunkYield, rigIncome } from "../rules/bodies.ts";
import { checkBuildRig, checkBuildRing, rigsAt, RIVAL_BY_ID } from "../rules/empire.ts";
import { bodyOfClass, check, extendCost, TERRAIN_BY_ID, DEPOSIT_BY_ID, queueEta } from "../rules/engine.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import type { GameState, Resource, Stock } from "../rules/types.ts";
import { holderColor } from "./war.ts";
import { ui } from "./state.ts";
import { ang, bands, RES_SHORT, upright, xy } from "./util.ts";

const costText = (c: Partial<Stock>) => (Object.entries(c) as [Resource, number][]).map(([k, v]) => `${v}${RES_SHORT[k]}`).join(" ");
const yieldText = (y: Partial<Stock>) => (Object.entries(y) as [Resource, number][]).filter(([, v]) => v).map(([k, v]) => `+${v}${RES_SHORT[k]}`).join(" ") || "nothing";
const sideName = (by: string) => (by === "player" ? "You" : RIVAL_BY_ID[by]?.name ?? by);

/** The side panel on an asteroid belt: what it is, your rigs and what they ship, and the picked chunk. */
export function beltPanel(belt: number): string {
  const p = planetOf(ui.empire.galaxy, belt)!, rigs = rigsAt(ui.empire, belt), mine = (ui.empire.rigs ?? []).filter((r) => r.belt === belt);
  let html = `<h3>${p.name}</h3><div class="zero">${BODIES.belt.desc}.</div>`;
  html += `<div style="margin-top:6px">⛏ Your rigs: <b>${mine.length}</b>${mine.length ? ` · ${yieldText(rigIncome(ui.empire.galaxy, mine))} a month` : ""}</div>`;
  const others = [...new Set(rigs.filter((r) => r.by !== "player").map((r) => r.by))];
  if (others.length) html += `<div style="font-size:12px">${others.map((by) => `<span style="color:${holderColor(by)}">⚑ ${sideName(by)}: ${rigs.filter((r) => r.by === by).length} rig${rigs.filter((r) => r.by === by).length === 1 ? "" : "s"}</span>`).join(" · ")}</div>`;
  const i = ui.hover?.block ?? ui.pinned?.block;
  if (i === undefined || i === null) return html + `<div class="zero" style="margin-top:6px">Click a chunk to rig it.</div>`;
  const b = beltState(p).blocks[i], on = rigs.find((r) => r.chunk === i);
  html += `<h3 style="margin-top:8px">Chunk ${i + 1}</h3><div>${TERRAIN_BY_ID[b.terrain].name} · ${DEPOSIT_BY_ID[b.deposit].name}</div><div>A rig ships ${yieldText(chunkYield(b))} a month</div>`;
  if (on) return html + (on.by === "player" ? `<button data-unrig="${belt}:${i}" title="Nothing comes back">✕ Scrap your rig</button>` : `<div style="color:${holderColor(on.by)}">⚑ ${sideName(on.by)}'s rig</div>`);
  const why = checkBuildRig(ui.empire, belt, i);
  return html + `<button class="big" data-rig="${belt}:${i}" ${why ? `disabled title="${why}"` : ""}>⛏ Put a mining rig here <small>${costText(BELT.rig)}🛰${why ? ` · ${why}` : ""}</small></button>`;
}

/** Rig markers over the belt: a little derrick in its side's colour above every rigged chunk. */
export function beltRigs(n: number): string {
  if (ui.colony === null) return "";
  let out = "";
  for (const r of rigsAt(ui.empire, ui.colony)) {
    const a = ang(n, r.chunk), [x, y] = xy(bands(ui.state.blocks[r.chunk].height).terrain[1] + 22, a), c = holderColor(r.by);
    // a little derrick standing up off the chunk, with a lamp in its side's colour
    const deg = upright(a);
    out += `<g class="rig" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${deg})"><path d="M-7,9 L0,-10 L7,9 M-4.5,2 L4.5,2 M-2.5,-4 L2.5,-4" stroke="#c8ccd6" stroke-width="2.5" fill="none"/>`
      + `<rect x="-3" y="-15" width="6" height="6" fill="${c}"/><title>${sideName(r.by)}${r.by === "player" ? "r" : "'s"} mining rig</title></g>`;
  }
  return out;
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
