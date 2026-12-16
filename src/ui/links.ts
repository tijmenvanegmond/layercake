// Neighbour links (synergies) on the ring: a glow that rises from the edge two linked blocks share, the words for what a
// link gives, and the links an order would make or break; and the same for orbit links (between neighbouring orbitals),
// drawn as beams along the orbit. The rules (which links fire) are in economy.ts.
import { check, linkChange, onTether, orbitLinkChange, skyLinkChange } from "../rules/engine.ts";
import type { ActiveOrbitSynergy, ActiveSkyLink, ActiveSynergy, OrbitPos } from "../rules/engine.ts";
import { TETHER } from "../rules/data.ts";
import type { Action, Block, Effect, GameState } from "../rules/types.ts";
import { ang, bands, orbitRadius, pt, rad, RES_SHORT, signed } from "./util.ts";

/** What one side of a link gets, in a few chips' worth of text: "+2⚙", "-25%🌾", "+1👥". */
export function effectShort(e: Effect | undefined): string {
  const out: string[] = [];
  for (const [r, v] of Object.entries(e?.add ?? {})) if (v) out.push(r === "workers" ? `${signed(v)}👥` : `${signed(v)}${RES_SHORT[r as keyof typeof RES_SHORT]}`);
  for (const [r, v] of Object.entries(e?.mult ?? {})) if (v) out.push(`${v > 0 ? "+" : ""}${Math.round(v * 100)}%${RES_SHORT[r as keyof typeof RES_SHORT]}`);
  return out.join(" ");
}
/** What a link gives the colony as a whole beyond its blocks (credits, infantry). */
const extras = (s: ActiveSynergy) => [s.synergy.credits ? `+${s.synergy.credits}💰` : "", s.synergy.garrison ? `+${s.synergy.garrison} infantry` : ""].filter(Boolean).join(" ");
/** What block i gets from this link (with the colony-wide extras), or "" if nothing lands on it. */
export function gainAt(s: ActiveSynergy, i: number): string {
  const mine = [s.a === i ? effectShort(s.synergy.onA) : "", s.b === i ? effectShort(s.synergy.onB) : ""].filter(Boolean).join(" ");
  return [mine, extras(s)].filter(Boolean).join(" ");
}
/** The whole link in one line: its name and what lands where. */
export function linkLine(s: ActiveSynergy): string {
  const g = [effectShort(s.synergy.onA) && `${effectShort(s.synergy.onA)} block ${s.a + 1}`, effectShort(s.synergy.onB) && `${effectShort(s.synergy.onB)} block ${s.b + 1}`, extras(s)].filter(Boolean).join(", ");
  return `${s.synergy.bad ? "⚠" : "✦"} ${s.synergy.name}: ${g}`;
}
/** Block i's links as tooltip lines: name, what it gets here, and the block on the other side. */
export function blockLinkLines(links: ActiveSynergy[], i: number): string[] {
  return links.filter((s) => s.a === i || s.b === i).map((s) => {
    const other = s.a === i ? s.b : s.a, g = gainAt(s, i);
    return `<div class="${s.synergy.bad ? "neg" : "pos"}">${s.synergy.bad ? "⚠" : "✦"} ${s.synergy.name}${g ? ` ${g}` : ` (feeds block ${other + 1})`}</div>`;
  });
}

/** The orbit links an orbital order makes and breaks. */
const orbitChange = (s: GameState, a: Action & { kind: "orbital" }) => (check(s, a) ? { made: [], lost: [] } : orbitLinkChange(s.orbit, a.block, a.layer, a.id));
/** Lines and chips for what an orbital order gets from the end of a Space Elevator, and the sky links an order makes or
 *  breaks (an orbital over a district). */
function extrasOf(s: GameState, a: Action): { line: string; chip: string }[] {
  const out: { line: string; chip: string }[] = [];
  if (a.kind === "orbital" && a.id !== "elevator" && !check(s, a) && onTether(s.orbit, a.block, a.layer))
    out.push({ line: `<div class="pos">⛓ Tether end: ${Math.round(TETHER.discount * 100)}% off, goods come up the elevator</div>`, chip: `<span class="ch lk">⛓ Tether -${Math.round(TETHER.discount * 100)}%</span>` });
  const { made, lost } = skyLinkChange(s, a);
  for (const x of made) out.push({ line: `<div class="${x.link.bad ? "neg" : "pos"}">${skyLine(x)}</div>`, chip: `<span class="ch ${x.link.bad ? "neg" : "lk"}">${x.link.bad ? "⚠" : "✦"} ${x.link.name}</span>` });
  for (const x of lost) out.push({ line: `<div class="${x.link.bad ? "pos" : "neg"}">✕ loses ${x.link.name}</div>`, chip: `<span class="ch ${x.link.bad ? "lk" : "neg"} lost">✕ ${x.link.name}</span>` });
  return out;
}
/** A sky link in one line: its name and what the block below gets. */
export const skyLine = (x: ActiveSkyLink) => `${x.link.bad ? "⚠" : "✦"} ${x.link.name}: ${effectShort(x.link.onBlock)} block ${x.block + 1}`;
/** The links an order makes (✦ green, ⚠ red when bad) and breaks (struck out), one line each, for tooltips. */
export function linkChangeHtml(s: GameState, a: Action): string {
  const more = extrasOf(s, a).map((x) => x.line).join("");
  if (a.kind === "orbital") {
    const { made, lost } = orbitChange(s, a);
    return [...made.map((x) => `<div class="${x.synergy.bad ? "neg" : "pos"}">${orbitLinkLine(x)}</div>`),
      ...lost.map((x) => `<div class="${x.synergy.bad ? "pos" : "neg"}">✕ loses ${x.synergy.name}</div>`)].join("") + more;
  }
  const { made, lost } = linkChange(s, a);
  return [...made.map((x) => `<div class="${x.synergy.bad ? "neg" : "pos"}">${linkLine(x)}</div>`),
    ...lost.map((x) => `<div class="${x.synergy.bad ? "pos" : "neg"}">✕ loses ${x.synergy.name}${x.synergy.bad ? "" : `: ${linkLine(x).split(": ").slice(1).join(": ")}`}</div>`)].join("") + more;
}
/** The same as short chips for a build menu row: a name per link made or lost. */
export function linkChips(s: GameState, a: Action): string {
  const { made, lost }: { made: { synergy: { name: string; bad?: boolean } }[]; lost: { synergy: { name: string; bad?: boolean } }[] } = a.kind === "orbital" ? orbitChange(s, a) : linkChange(s, a);
  // one chip a link name (a same-kind orbit pair links both ways round)
  return [...new Set([...made.map((x) => `<span class="ch ${x.synergy.bad ? "neg" : "lk"}">${x.synergy.bad ? "⚠" : "✦"} ${x.synergy.name}</span>`),
    ...lost.map((x) => `<span class="ch ${x.synergy.bad ? "lk" : "neg"} lost">✕ ${x.synergy.name}</span>`), ...extrasOf(s, a).map((x) => x.chip)])].join("");
}
/** The sky links over block i (or from slot i/level), as tooltip lines. */
export function skyLinkLines(links: ActiveSkyLink[], block: number, level?: number): string[] {
  return links.filter((x) => x.block === block && (level === undefined || x.level === level)).map((x) => `<div class="${x.link.bad ? "neg" : "pos"}">${skyLine(x)}</div>`);
}

// ------------------------------------------------------------------ the glow
/** How a seam's glow shows: lit, about to be made by the hovered order, about to be lost, or faded (not the hovered block). */
export type GlowMode = "on" | "new" | "lost" | "dim";
/** One glow per edge between blocks `seam` and `seam + 1`. */
export interface Glow { seam: number; good: number; bad: number; mode: GlowMode; links: ActiveSynergy[] }

/** Group the links into one glow per shared edge. `now` are today's links, `after` those once the hovered order is done
 *  (the same list when nothing is hovered); `focus` fades the glows that don't touch that block. */
export function glowsOf(n: number, now: ActiveSynergy[], after: ActiveSynergy[], focus: number | null, key: (s: ActiveSynergy) => string): Glow[] {
  const nowK = new Set(now.map(key)), afterK = new Set(after.map(key));
  const by = new Map<number, Glow>();
  const rank: Record<GlowMode, number> = { dim: 0, lost: 1, on: 2, new: 3 };
  const put = (s: ActiveSynergy, mode: GlowMode) => {
    const seam = (s.a + 1) % n === s.b ? s.a : s.b;
    const g = by.get(seam) ?? { seam, good: 0, bad: 0, mode: "dim" as GlowMode, links: [] };
    if (s.synergy.bad) g.bad++; else g.good++;
    g.links.push(s);
    if (rank[mode] > rank[g.mode]) g.mode = mode;
    by.set(seam, g);
  };
  for (const s of after) put(s, nowK.has(key(s)) ? "on" : "new");
  for (const s of now) if (!afterK.has(key(s))) put(s, "lost");
  const out = [...by.values()];
  if (focus !== null) for (const g of out) if (g.seam !== focus && (g.seam + 1) % n !== focus && g.mode === "on") g.mode = "dim";
  return out;
}

const COL = { good: ["#5fd38a", "#b6ffd0"], bad: ["#ff6b6b", "#ffc0b0"], lost: ["#8a90a4", "#c8ccd8"] };
/** The glows drawn in SVG: stepped light columns rising from the shared edge (the pixel ring draws its own, in the strip,
 *  and keeps only the hover areas from here). Each glow's top, above the buildings, carries its tooltip. */
export function glowSvg(n: number, blocks: Block[], glows: Glow[], pixel: boolean): string {
  let out = "";
  for (const g of glows) {
    const a = ang(n, g.seam) + Math.PI / n, j = (g.seam + 1) % n;
    const lo = Math.min(bands(blocks[g.seam].height).terrain[1], bands(blocks[j].height).terrain[1]) - 6;
    const hi = Math.max(bands(blocks[g.seam].height).building[1], bands(blocks[j].height).building[1]) + (pixel ? -20 : 14);
    const tip = [`${g.good && g.bad ? "Links" : g.bad ? "⚠ Bad link" : "✦ Link"}${g.links.length > 1 ? "s" : ""} between blocks ${g.seam + 1} and ${j + 1}${g.mode === "new" ? " (this order makes it)" : g.mode === "lost" ? " (this order breaks it)" : ""}`,
      ...g.links.map(linkLine)].join("\n");
    if (!pixel) {
      // stepped columns: bright at the ground, fading in six bands as it rises; a bad link beside a good one on the right
      const parts: [string, number][] = g.good && g.bad ? [[g.mode === "lost" ? "lost" : "good", -1], [g.mode === "lost" ? "lost" : "bad", 1]] : [[g.mode === "lost" ? "lost" : g.bad ? "bad" : "good", 0]];
      const k = g.mode === "dim" ? 0.3 : g.mode === "lost" ? 0.5 : 1, wide = g.links.length > 1 ? 1.4 : 1;
      for (const [tone, side] of parts) for (let s = 0; s < 6; s++) {
        const r0 = lo + ((hi - lo) * s) / 6, r1 = lo + ((hi - lo) * (s + 1)) / 6;
        if (g.mode !== "on" && g.mode !== "dim" && s % 2) continue; // dashed: not built yet, or going
        for (const [w, op, c] of [[9 * wide, 0.22, 0], [3.5 * wide, 0.8, 1]] as const) {
          const hw = (w * (1 - s * 0.1)) / 2, off = side * hw;
          const p = (r: number, d: number) => pt(r, a + (d + off) / rad(r));
          out += `<path class="glow" d="M${p(r0, -hw)} L${p(r1, -hw)} L${p(r1, hw)} L${p(r0, hw)} Z" fill="${COL[tone as keyof typeof COL][c]}" opacity="${(op * k * (1 - s / 6.5)).toFixed(2)}"/>`;
        }
      }
    }
    // the hover area: the top of the column, where it rises clear of the buildings
    const hw = 6, p = (r: number, d: number) => pt(r, a + d / rad(r));
    out += `<path class="glow-hit" d="M${p(hi - 34, -hw)} L${p(hi + 6, -hw)} L${p(hi + 6, hw)} L${p(hi - 34, hw)} Z"><title>${tip}</title></path>`;
  }
  return out;
}

// ------------------------------------------------------------------ orbit links
const slotName = (p: OrbitPos) => `${p.level ? "high" : "low"} ${p.block + 1}`;
/** An orbit link in one line: its name and what lands where. */
export function orbitLinkLine(s: ActiveOrbitSynergy): string {
  const g = [effectShort(s.synergy.onA) && `${effectShort(s.synergy.onA)} ${slotName(s.a)}`, effectShort(s.synergy.onB) && `${effectShort(s.synergy.onB)} ${slotName(s.b)}`].filter(Boolean).join(", ");
  return `${s.synergy.bad ? "⚠" : "✦"} ${s.synergy.name}: ${g}`;
}
/** The orbit links touching slot p, for its tooltip: name and what it gets here. */
export function slotLinkLines(links: ActiveOrbitSynergy[], p: OrbitPos): string[] {
  const at = (q: OrbitPos) => q.block === p.block && q.level === p.level;
  const here = links.filter((s) => at(s.a) || at(s.b)), gets = (s: ActiveOrbitSynergy) => [at(s.a) ? effectShort(s.synergy.onA) : "", at(s.b) ? effectShort(s.synergy.onB) : ""].filter(Boolean).join(" ");
  const other = (s: ActiveOrbitSynergy) => (at(s.a) ? s.b : s.a);
  // a same-kind pair fires both ways round: say what it gives here once, not also that it feeds the other side
  return here.filter((s) => gets(s) || !here.some((x) => x !== s && x.synergy.id === s.synergy.id && gets(x) && other(x).block === other(s).block && other(x).level === other(s).level)).map((s) => {
    const mine = gets(s);
    return `<div class="${s.synergy.bad ? "neg" : "pos"}">${s.synergy.bad ? "⚠" : "✦"} ${s.synergy.name}${mine ? ` ${mine}` : ` (feeds ${slotName(other(s))})`}</div>`;
  });
}
/** Orbit links drawn on the orbits: a beam along the orbit between two slots side by side, or straight up between
 *  low and high over one block. `now` are today's links, `after` once the hovered order is done (made ones dashed,
 *  lost ones grey). Each beam carries its tooltip. */
export function orbitGlowSvg(n: number, now: ActiveOrbitSynergy[], after: ActiveOrbitSynergy[], focus: number | null): string {
  const pair = (s: ActiveOrbitSynergy) => [s.a, s.b].map((p) => `${p.block}-${p.level}`).sort().join("|");
  const nowK = new Set(now.map(pair)), afterK = new Set(after.map(pair));
  const by = new Map<string, { p: OrbitPos; q: OrbitPos; links: ActiveOrbitSynergy[]; mode: GlowMode }>();
  const put = (s: ActiveOrbitSynergy, mode: GlowMode) => {
    const k = pair(s), g = by.get(k) ?? { p: s.a, q: s.b, links: [], mode };
    if (!g.links.some((x) => x.synergy.id === s.synergy.id && x.a === s.a)) g.links.push(s);
    by.set(k, g);
  };
  for (const s of after) put(s, nowK.has(pair(s)) ? "on" : "new");
  for (const s of now) if (!afterK.has(pair(s))) put(s, "lost");
  let out = "";
  for (const g of by.values()) {
    const bad = g.links.every((s) => s.synergy.bad), mixed = !bad && g.links.some((s) => s.synergy.bad);
    let d: string;
    if (g.p.block === g.q.block) d = `M${pt(orbitRadius(0), ang(n, g.p.block))} L${pt(orbitRadius(1), ang(n, g.p.block))}`;
    else {
      // from the slot before the seam to the one after it, clockwise
      const p = (g.p.block + 1) % n === g.q.block ? g.p : g.q, R = orbitRadius(p.level), a0 = ang(n, p.block);
      d = `M${pt(R, a0)} A${rad(R).toFixed(1)},${rad(R).toFixed(1)} 0 0 1 ${pt(R, a0 + (2 * Math.PI) / n)}`;
    }
    const tip = [`${bad ? "⚠ Bad orbit link" : "✦ Orbit link"}${g.links.length > 1 ? "s" : ""} between ${slotName(g.p)} and ${slotName(g.q)}${g.mode === "new" ? " (this order makes it)" : g.mode === "lost" ? " (this order breaks it)" : ""}`,
      ...g.links.map(orbitLinkLine)].join("\n");
    // quiet unless it touches the focused block (Tijmen 2026-12-16: the lines were a bit much)
    const near = focus !== null && (g.p.block === focus || g.q.block === focus);
    const cls = `olink ${g.mode} ${bad ? "bad" : mixed ? "mixed" : "good"}${near ? " near" : ""}`;
    out += `<g class="${cls}"><path class="olink-glow" d="${d}"/><path class="olink-core" d="${d}"/><path class="olink-hit" d="${d}"><title>${tip}</title></path></g>`;
  }
  return out;
}
