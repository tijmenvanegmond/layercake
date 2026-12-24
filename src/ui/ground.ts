// Ground stacks on the ring in view (Tijmen 2026-12-10: pods land on a tile and you move the troops from there).
// Draws every side's stacks as chips over their blocks, your orders as paths along the ring, and the panel rows to
// muster, pick, stop and stand down. The rules are ../rules/ground.ts (march, orderMove, muster, standDown).
import { checkBoard, checkCallTransports, othersOn, colonyOn, RIVAL_BY_ID, seatsLow, shellingOf } from "../rules/empire.ts";
import { armyStrength, climbs, checkMove, checkMuster, fightMods, musterSite, routeOf, splitPart, stackAt, stacksOf, stepCost, strength, walkCost } from "../rules/ground.ts";
import { larder } from "../rules/logistics.ts";
import type { GameState, Stack, Troops } from "../rules/types.ts";
import { unitChips, unitText } from "./units.ts";
import { ui } from "./state.ts";
import { landingBlock } from "./arcade.ts";
import { ang, bands, wedge, xy } from "./util.ts";
import { esc } from "./esc.ts";

const YOU = "#ffd36b";
const colorOf = (by: string) => (by === "player" ? YOU : RIVAL_BY_ID[by]?.color ?? "#e06060");
const nameOf = (by: string) => (by === "player" ? "Your" : `${RIVAL_BY_ID[by]?.name ?? "Enemy"}`);
const heads = (x: { units: number; troops: Troops }) => Math.floor(x.units) + Object.values(x.troops).reduce((t: number, v) => t + (v ?? 0), 0);
/** The ground's top on block i (the pixel ring draws buildings about 40 units above it). */
const top = (s: GameState, i: number) => bands(s.blocks[i].height).terrain[1];

/** Who holds block k in your view: "player", a rival id, or null for free land. */
const holderAt = (s: GameState, k: number) => (s.blocks[k].owned && !s.blocks[k].holder ? "player" : s.blocks[k].holder ?? null);
/** Every side's stacks on this ring (yours first). */
export function allStacks(planet: number, s: GameState): { by: string; x: Stack }[] {
  return [{ by: "player", st: s }, ...othersOn(ui.empire, planet).map((o) => ({ by: o.by, st: o.state }))]
    .flatMap(({ by, st }) => stacksOf(st).filter((x) => (by === "player" || s.blocks[x.block]?.vision >= 1) && x.block !== landingBlock()).map((x) => ({ by, x })));
}
/** Your picked stack on the ring in view, if it still exists. */
export function pickedStack(): Stack | null {
  if (ui.stack === null || ui.foreign || ui.colony === null) return null;
  return stacksOf(ui.state).find((x) => x.id === ui.stack) ?? null;
}

/** What sending the picked stack to block k means: a walk of so many months, or a fight against this much. */
export function moveHint(k: number): { ok: boolean; html: string } {
  const x = pickedStack();
  if (!x || ui.colony === null) return { ok: false, html: "" };
  if (k === x.block) return { ok: true, html: x.to !== undefined ? "Stop here" : "Standing here" };
  const why = checkMove(ui.state, x.id, k);
  if (why) return { ok: false, html: `<div class="neg">${why}</div>` };
  const s = ui.state, path = routeOf(s.blocks, x.block, k)!;
  const eng = (x.troops.engineer ?? 0) > 0, mech = (x.troops.mech ?? 0) > 0;
  const foes = othersOn(ui.empire, ui.colony);
  // the first block on the way where someone stands in the way
  const clash = path.findIndex((j) => { const h = holderAt(s, j); return (h && h !== "player") || foes.some((f) => stacksOf(f.state).some((y) => y.block === j)); });
  const months = path.slice(0, clash < 0 ? path.length : clash).reduce((t, j, i) => t + walkCost(s.blocks, i ? path[i - 1] : x.block, j, climbs(x)), 0);
  if (clash < 0) return { ok: true, html: `<div class="pos">➜ March here: about ${months} month${months === 1 ? "" : "s"}</div>` };
  const j = path[clash], h = holderAt(s, j), f = foes.find((o) => o.by === h) ?? foes.find((o) => stacksOf(o.state).some((y) => y.block === j));
  const def = (f ? stacksOf(f.state).filter((y) => y.block === j).reduce((t, y) => t + strength(y), 0) + (h === f.by ? strength(f.state) : 0) : 0);
  const prev = clash ? path[clash - 1] : x.block, home = !!h && h !== "player";
  const cost = home ? stepCost(s, prev, j, eng, mech) : 1;
  // terrain: forts, domes, cities, height, cliffs, the sea (fightMods)
  const m = fightMods(s, prev, j, home, eng, mech);
  const atk = strength(x) * m.atk, held = def * m.def, odds = atk > held ? "pos" : "neg";
  const mods = m.why.map((w) => `<div class="${(w.side === "atk") === (w.pct > 0) ? "pos" : "neg"}">${w.pct > 0 ? "+" : ""}${Math.round(w.pct * 100)}% ${w.side === "atk" ? "you" : "them"}: ${w.what}</div>`).join("");
  return { ok: true, html: `<div>${months ? `${months} mo to the fight at block ${j + 1}, then ` : ""}<span class="${odds}">⚔ attack: your ${Math.round(atk)} against about ${Math.round(held)}</span>, ${cost} month${cost === 1 ? "" : "s"} of winning to take it</div>${mods}` };
}

/** The chips, paths and progress for every stack on the ring in view, and the picked stack's preview path. */
export function stacksSvg(planet: number, s: GameState): string {
  if (s.phase !== "colony") return "";
  const n = s.blocks.length, list = allStacks(planet, s);
  let out = "";
  // order paths along the ring, just above the buildings
  const path = (from: number, route: number[], color: string, cls: string) => {
    if (!route.length) return "";
    const pts = [from, ...route].map((i) => { const [x, y] = xy(top(s, i) + 44, ang(n, i)); return `${x.toFixed(1)} ${y.toFixed(1)}`; });
    const end = route[route.length - 1], a = ang(n, end), r = top(s, end) + 44, [ex, ey] = xy(r, a);
    const [lx, ly] = xy(r + 9, a - 0.03), [rx, ry] = xy(r + 9, a + 0.03);
    return `<polyline class="gpath ${cls}" points="${pts.join(" ")}" stroke="${color}"/><path class="gpath-head ${cls}" d="M${ex.toFixed(1)} ${ey.toFixed(1)} L${lx.toFixed(1)} ${ly.toFixed(1)} L${rx.toFixed(1)} ${ry.toFixed(1)} Z" fill="${color}"/>`;
  };
  for (const { by, x } of list) {
    if (x.to === undefined) continue;
    const route = routeOf(s.blocks, x.block, x.to);
    if (!route) continue;
    // theirs: only the next step shows (you see where they are going, not their plan)
    out += path(x.block, by === "player" ? route : route.slice(0, 1), colorOf(by), by === "player" ? (x.id === ui.stack ? "sel" : "") : "foe");
    if ((x.push ?? 0) > 0 && route.length) {
      const j = route[0], h = holderAt(s, j), eng = (x.troops.engineer ?? 0) > 0;
      const cost = h && h !== by ? stepCost(s, x.block, j, eng, (x.troops.mech ?? 0) > 0) : walkCost(s.blocks, x.block, j, climbs(x));
      const r0 = top(s, j), r1 = r0 + 38 * Math.min(1, x.push! / cost);
      out += `<path class="taking" d="${wedge(n, j, [r0, r1])}" fill="${colorOf(by)}"><title>${nameOf(by)} troops: ${x.push} of ${cost} months to get onto block ${j + 1}</title></path>`;
    }
  }
  // the picked stack: where it would go from here (the hovered block)
  const picked = pickedStack();
  if (picked && ui.hover && ui.hover.level === undefined && ui.hover.block !== picked.block && !checkMove(s, picked.id, ui.hover.block))
    out += path(picked.block, routeOf(s.blocks, picked.block, ui.hover.block)!, YOU, "preview");
  // the soldiers themselves (drawn by the pixel ring) take clicks too: a band just above the ground on each block where
  // a stack of yours stands (it keeps data-i, so hover and right-clicks still mean the block)
  for (const b of new Set(list.filter((y) => y.by === "player").map((y) => y.x.block))) {
    const here = list.filter((y) => y.by === "player" && y.x.block === b), sel = here.some((y) => y.x.id === ui.stack);
    const pick = sel && here.length > 1 ? here[(here.findIndex((y) => y.x.id === ui.stack) + 1) % here.length] : here[0];
    out += `<path class="ghit${sel ? " sel" : ""}" data-i="${b}" data-stack="${pick.x.id}" d="${wedge(n, b, [top(s, b) - 4, top(s, b) + 34])}"><title>${esc(`Your troops on block ${b + 1}: ${here.map((y) => unitText(y.x)).join("; ")}. ${sel ? "Right-click a block to send them, orbit to call transports" : "Click to pick"}`)}</title></path>`;
  }
  // chips: one per stack, stacked outward when several stand on a block
  const seen = new Map<number, number>(); // (higher over a mech: it stands taller)
  for (const { by, x } of list) {
    const k = seen.get(x.block) ?? 0; seen.set(x.block, k + 1);
    const a = ang(n, x.block), r = top(s, x.block) + ((x.troops.mech ?? 0) > 0 ? 80 : 66) + k * 20, [cx, cy] = xy(r, a);
    const mine = by === "player", sel = mine && x.id === ui.stack, color = colorOf(by), count = heads(x);
    const w = 18 + String(count).length * 7;
    const tip = `${nameOf(by)} troops on block ${x.block + 1}: ${unitText(x)} (strength ${Math.round(strength(x))})${x.to !== undefined ? `, headed for block ${x.to + 1}` : ""}${mine ? (sel ? ". Right-click a block to send them, orbit to call transports" : ". Click to pick") : ""}`;
    out += `<g class="gstack${mine ? " mine" : " foe"}${sel ? " sel" : ""}" ${mine ? `data-stack="${x.id}"` : ""} transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)})"><title>${esc(tip)}</title>`
      + `<rect x="${-w / 2}" y="-8" width="${w}" height="16" rx="2" stroke="${color}"/>`
      // a pixel helmet
      + `<path d="M${-w / 2 + 4} 3 h10 v-2 h-1 v-3 h-1 v-1 h-6 v1 h-1 v3 h-1 z" fill="${color}"/>`
      + `<text x="${-w / 2 + 16}" y="4" fill="${color}">${count}</text></g>`;
  }
  return out;
}

/** Ground strength here (yours, and each enemy's in a war on this ring). */
export function groundStrength(k: number): string {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s || s.phase !== "colony") return "";
  const foes = othersOn(ui.empire, k).filter((o) => ui.empire.rivals.find((r) => r.id === o.by)?.war);
  return `strength ${Math.round(armyStrength(s))}${foes.length ? ` · theirs ${foes.map((f) => Math.round(armyStrength(f.state))).join(", ")}` : ""}`;
}
/** In a ground war: buttons forming stacks from the garrison (the garrison defends, stacks attack), and where the
 *  garrison's guns fire. */
export function musterRow(k: number): string {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s || s.phase !== "colony") return "";
  const foes = othersOn(ui.empire, k).filter((o) => ui.empire.rivals.find((r) => r.id === o.by)?.war);
  let html = "";
  const g = Math.floor(s.units ?? 0), site = musterSite(s);
  if (g >= 1 && foes.length) {
    const half = Math.max(1, Math.floor(g / 2));
    const btn = (u: number, label: string) => { const why = checkMuster(s, u); return `<button data-muster="${u}" data-gp="${k}" ${why ? `disabled title="${why}"` : `title="Form ${u} infantry${u === g ? " and the specialists" : ""} from the garrison into a stack on block ${site + 1}: the garrison defends, stacks attack"`}>${label}</button>`; };
    html += `<div class="row fverbs">${btn(half, `🪖 Muster ${half}`)}${half !== g ? btn(g, `All ${g}`) : ""}</div>`;
  }
  const mine = stacksOf(s), shells = shellingOf(ui.empire, k).filter((sh) => sh.by === "player");
  const home = shells.find((sh) => !mine.some((x) => (x.troops.artillery ?? 0) > 0 && x.block === sh.from));
  if (home) html += `<div class="zero hint" title="The garrison's guns shell the troops on block ${home.block + 1}">💥 ${home.block + 1}</div>`;
  return html;
}
/** What a ground stack is doing, in a few words (its block, its march, what its guns shell). */
export function stackDoing(k: number, x: Stack): string {
  const fire = shellingOf(ui.empire, k).find((sh) => sh.by === "player" && sh.from === x.block && (x.troops.artillery ?? 0) > 0);
  return (x.to === undefined ? `holding block ${x.block + 1}` : `block ${x.block + 1} ➜ ${x.to + 1}`) + (fire ? ` · shelling ${fire.block + 1}` : "");
}
/** How long the troops on colony `k` can eat: months of food left (✓ while it lasts), why and what fixes it in the tip. */
export function larderChip(k: number): string {
  const l = larder(ui.empire, k);
  if (!l) return "";
  const bad = l.hungry || l.months < 3, low = l.months < 12;
  const tip = `${l.hungry ? "Out of food: these troops lose strength every month" : l.months === Infinity ? "Fed: the food lasts" : `Food for ${l.months} more months`}. They eat ${l.eat} a month; ${Math.floor(l.held)} in reach${l.coming ? `, ${Math.floor(l.coming)} on its way, the next lands in ${l.next} mo` : ""}.${l.why ? ` ${l.why}.` : ""}`;
  return `<span class="st ${bad ? "bad" : low ? "warn" : "dim"}" title="${tip}">🌾${l.hungry ? "0 mo" : l.months === Infinity ? "✓" : `${l.months} mo`}</span>`;
}
/** A picked ground stack's orders, opened under its row: stop, back into the garrison, split, merge. */
export function stackBody(k: number, x: Stack): string {
  const s = colonyOn(ui.empire, k)?.state;
  if (!s) return "";
  const home = s.blocks[x.block].owned && !s.blocks[x.block].holder;
  return `<div class="fmix">${unitChips(x)}<span title="Strength${x.wear ? `: ${Math.round(x.wear)} down from damage, mended month by month` : ""}">◆${Math.round(strength(x))}</span> ${stackDoing(k, x)}</div><div class="row fverbs">`
    + (x.to !== undefined ? `<button data-stackstop="${x.id}" data-gp="${k}" title="Stop where it stands">■</button>` : "")
    + (home ? `<button data-standdown="${x.id}" data-gp="${k}" title="Stand down: back into the garrison (defends every block you hold, never attacks)">⌂</button>` : "")
    + (!s.blocks[x.block].holder ? (() => { const why = checkCallTransports(ui.empire, k, x.id), now = !checkBoard(ui.empire, k, x.id); return `<button data-board="${x.id}" data-gp="${k}" ${why ? `disabled title="${why}"` : `title="${now ? `Board the transports in low orbit over them (${seatsLow(ui.empire, k, x.block)} seats free)` : "Call transports down to low orbit over them: they board when they get here"}. Or right-click orbit with the army picked"`}>⬆</button>`; })() : "")
    + (splitPart(x, "half") ? `<button data-split="half" data-sid="${x.id}" data-gp="${k}" title="Split in two: half of every kind of troop forms a stack of its own here">½ Split</button>` : "")
    + (splitPart(x, "guns") ? `<button data-split="guns" data-sid="${x.id}" data-gp="${k}" title="Detach the guns with a quarter of the infantry as escort">✂ Guns</button>` : "")
    + (splitPart(x, "mechs") ? `<button data-split="mechs" data-sid="${x.id}" data-gp="${k}" title="Send the mechs on alone: without the infantry they walk straight over cliffs">✂ Mechs</button>` : "")
    + (stackAt(s, x.block).length > 1 && stackAt(s, x.block)[0].id === x.id ? `<button data-merge="${x.block}" data-gp="${k}" title="Merge your stacks on block ${x.block + 1} into one">⇉</button>` : "")
    + `</div>`;
}
