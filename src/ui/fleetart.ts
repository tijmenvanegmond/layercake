// Fleet markers on the maps: pixel ships in the side's colour (heaviest first, up to three in a V) with a chip that
// says how many ships and how strong. Drawn around (0, 0): the caller places the marker with a translate.
import { fleetPower } from "../rules/navy.ts";
import { classOf, isColonyShip } from "../rules/war.ts";
import type { Warship } from "../rules/war.ts";
import { SHIP_ART, spriteUrl } from "./sprites.ts";
import { esc } from "./esc.ts";

const f1 = (v: number) => v.toFixed(1);

export interface MarkerOpts {
  ships: readonly Warship[];
  color: string;
  /** Which way the ships point, in degrees (0 = right). */
  heading?: number;
  /** Size of one art pixel. */
  scale?: number;
  title: string;
  /** Extra attributes on the marker (data-efleet for enemy fleets). */
  attrs?: string;
  /** Holds the picked fleet. */
  sel?: boolean;
  /** A side you are at war with; `threat` when it sits beside one of your colonies. */
  hostile?: boolean;
  threat?: boolean;
  /** A name over the ships (your fleets on the system map). */
  label?: string;
  /** "full": ships with the chip under them; "badge": one small ship beside the chip (galaxy map). */
  style?: "full" | "badge";
}

const heavyFirst = (ws: readonly Warship[]) => [...ws].sort((a, b) => classOf(b).hp - classOf(a).hp);
const art = (w: Warship) => SHIP_ART[(w.cls ?? "frigate") in SHIP_ART ? (w.cls ?? "frigate") : "frigate"];
function sprite(w: Warship, color: string, s: number, dx = 0, dy = 0) {
  const rows = art(w), wd = rows[0].length * s, ht = rows.length * s;
  return `<image class="px-ship" href="${spriteUrl(rows, color)}" x="${f1(dx - wd / 2)}" y="${f1(dy - ht / 2)}" width="${f1(wd)}" height="${f1(ht)}" preserveAspectRatio="none"/>`;
}
/** The chip: "3 ◆42", framed in the side's colour (red and blinking for a threat). */
function chip(n: number, power: number, color: string, x: number, y: number, o: MarkerOpts) {
  const text = `${o.threat ? "! " : ""}${n} ◆${power}`, w = 8 + text.length * 6.4;
  return `<g class="fchip"><rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="13" stroke="${o.hostile ? "#ff5b5b" : color}"/>`
    + `<text x="${f1(x + 4)}" y="${f1(y + 10)}" fill="${o.hostile ? "#ffb0a8" : color}">${text}</text></g>`;
}

/** How many ships and how strong, short; colony ships on their own have no guns to count. */
export const forceText = (ws: readonly Warship[]) => (ws.every(isColonyShip) ? `🚀${ws.length}` : `⚔${ws.length} ◆${fleetPower(ws)}`);

export function fleetMarker(o: MarkerOpts) {
  const s = o.scale ?? 2, heading = o.heading ?? 0, ships = heavyFirst(o.ships), n = ships.length, power = fleetPower(ships);
  const bare = n === 1 && isColonyShip(ships[0]); // the rocket says it all
  const cls = ["fmark", o.attrs?.startsWith("data-efleet") ? "enemy" : "", o.sel ? "sel" : "", o.hostile ? "hostile" : "", o.threat ? "threat" : ""].filter(Boolean).join(" ");
  let out = `<g class="${cls}" ${o.attrs ?? ""}><title>${esc(o.title)}</title>`;
  if (o.style === "badge") {
    const r = 9;
    if (o.sel) out += `<circle class="fsel" cx="0" cy="0" r="${r + 4}"/>`;
    out += `<circle class="fdisc" cx="0" cy="0" r="${r}" stroke="${o.hostile ? "#ff5b5b" : o.color}"/>`
      + `<g transform="rotate(${heading.toFixed(0)})">${sprite(ships[0], o.color, 1.2)}</g>` + (bare ? "" : chip(n, power, o.color, r + 2, -6.5, o));
    return out + `</g>`;
  }
  const slots: [number, number][] = [[5, 0], [-6, -8], [-6, 8]];
  const body = ships.slice(0, 3).map((w, i) => sprite(w, o.color, s, slots[i][0] * s, slots[i][1] * s)).reverse().join("");
  const r = 14 * s;
  if (o.sel) out += `<circle class="fsel" cx="0" cy="0" r="${f1(r)}"/>`;
  out += `<circle class="fhit" cx="0" cy="0" r="${f1(r * 0.8)}"/><g class="fbody" transform="rotate(${heading.toFixed(0)})">${body}</g>`;
  const cw = 8 + `${o.threat ? "! " : ""}${n} ◆${power}`.length * 6.4;
  if (!bare) out += chip(n, power, o.color, -cw / 2, r * 0.95, o);
  if (o.label) out += `<text class="fname-tag" x="0" y="${f1(-r * 0.8)}" fill="${o.color}">${esc(o.label)}</text>`;
  return out + `</g>`;
}

/** The sprite each kind of civilian ship flies as, in every view (Tijmen 2026-12-18: one look for ships on the
 *  galaxy, system and planet views). */
export const CIV_ART: Record<string, string> = { survey: "survey", freight: "freighter", trade: "freighter", troops: "transport", probe: "probe" };
/** One ship as a pixel sprite pointing along `heading` (degrees, 0 = right), centred on (0, 0). */
export function shipIcon(kind: string | string[], color: string, heading: number, scale = 1.4, flip = false): string {
  const rows = typeof kind === "string" ? SHIP_ART[CIV_ART[kind] ?? kind] ?? SHIP_ART.frigate : kind, w = rows[0].length * scale, h = rows.length * scale;
  return `<g transform="rotate(${heading.toFixed(0)})"><image class="px-ship" href="${spriteUrl(rows, color, flip)}" x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${f1(h)}" preserveAspectRatio="none"/></g>`;
}

/** A ship charging its jump drive (Tijmen 2026-12-22 "a subtle jump charge animation"): a faint dotted ring in its
 *  side's colour that turns and pulses, brighter as the jump nears (`left` months to go). */
export function chargeGlow(x: number, y: number, r: number, color: string, left: number): string {
  const lvl = left <= 1 ? 1 : left === 2 ? 0.65 : 0.4;
  return `<circle class="charge" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" stroke="${color}" style="opacity:${lvl}"/>`;
}

