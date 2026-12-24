// The context build menu: click a block or an orbit slot and see only what can go there.
// It opens on a picture as wide as the menu (Tijmen 2026-12-24): the block with its district and every building slot side by
// side (pixel.ts tileScene), or the two orbit slots over the skyline. Hovering a part lights it and tells its numbers;
// clicking one goes to what you can do with it. Under it a card per choice: picture, name, price and one line on what it is
// for (data.ts BUILD_ROLE), or the one reason it can't be built. All the numbers are in the card's tooltip.
// Options that almost fit (short of goods, a missing tech, a busy builder) are greyed with the reason; the rest are hidden.
import { blockClimate, sealLine, sealName, sealOf } from "../rules/climate.ts";
import { BUILD_ROLE, BUILDINGS, CITY_FOCI, DISTRICTS, LANDER, LEVELS, ORBITALS, TERRAIN_ACTIONS, DAMAGE } from "../rules/data.ts";
import { buildingsOn, districtName, isLandingSite, nextLevel, SLOTS, fitsLayer, actionName, apply, buildTime, check, checkPower, costOf, defenceOf, economy, focusMult, heightBonus, picksSpec, unlocksOf, hasDeposit, creditsOf, levelOf, levelPerk, maxLevelOf, ruinFind, slotsOf, BUILDING_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, FOCUS_BY_ID, launchCapacity, mateOf, ORBITAL_BY_ID, upgradeOf, TECH_BY_ID, preview, buildEtas, queueEta, queuedOn, TERRAIN_BY_ID, damageOf, damageStage } from "../rules/engine.ts";
import { OUTPUTS, RESOURCES } from "../rules/types.ts";
import type { Action, Block, Effect, GameState, Layer, Resource, Stock, Yield } from "../rules/types.ts";
import { ui } from "./state.ts";
import type { Target } from "./state.ts";
import { $, fmt, layerDesc, layerName, RES_SHORT } from "./util.ts";
import { groundPic, skyline, structurePic, tileScene } from "./pixel.ts";
import type { Pic } from "./pixel.ts";
import { ORBITAL_ART, spriteUrl } from "./sprites.ts";
import { px } from "./icons.ts";
import { tipProvider } from "./tip.ts";
import { blockLinkLines, linkChangeHtml, linkCount, linkLine, skyLinkLines, slotLinkLines } from "./links.ts";

export const menuEl = $("menu");
let items: Action[] = [];
let lastMenu = "";

export function openMenu(t: Target, x: number, y: number) { ui.menu = { target: t, x, y }; ui.pinned = t; }
export function closeMenu() { ui.menu = null; ui.preview = null; menuEl.style.display = "none"; lastMenu = ""; }
export const menuAction = (k: number) => items[k] ?? null;

const lots = Object.fromEntries(RESOURCES.map((k) => [k, 1e9])) as Stock;
const rich = (s: GameState): GameState => ({ ...s, stock: lots, orbitStock: lots, queue: [] });
/** Shown greyed when the only problem is something you can fix: goods, tech, pops, a busy builder. */
const fixable = (why: string) => /^Too damaged|^Needs |Under construction|queue full|Already building|building slot below free|^Deep-survey|^Grow the city/.test(why);

/** A built structure's slot: its next level (if any), then scrapping it. */
const upgradeAndScrap = (id: string, block: number, layer: Layer): Action[] => {
  const up = upgradeOf(id);
  return [...(up ? [{ kind: "orbital", id: up.id, block, layer } as Action] : []), { kind: "deorbit", block, layer }];
};
/** The groups of choices for a target: heading, key (menuClick goes to it) and choices. */
function candidates(s: GameState, t: Target): [string, string, Action[]][] {
  const block = t.block;
  if (t.level !== undefined) {
    // only the clicked slot: what fits there, or its upgrade and scrapping
    const layer = t.level as Layer, here = s.orbit[block][layer];
    return [[layerName(layer), "orbit", here ? upgradeAndScrap(here, block, layer)
      : ORBITALS.filter((o) => !o.from && !o.retired && fitsLayer(s, o, layer)).map((o) => ({ kind: "orbital", id: o.id, block, layer }) as Action)]];
  }
  const b = s.blocks[block];
  return [
    // level 3 of a city is the choice itself: a card per specialization (Tijmen 2026-12-24)
    picksSpec(b) ? [`Level ${LEVELS.focus}: pick a specialization`, "level", CITY_FOCI.map((f) => ({ kind: "upgrade", block, focus: f.id }) as Action)]
      : ["Level", "level", b.district ? [{ kind: "upgrade", block }] : []],
    ["City", "districts", [{ kind: "district", id: "city", block }]],
    [b.focus ? "Change specialization" : "Pick a specialization", "focus", b.district === "city" && levelOf(b) >= LEVELS.focus ? CITY_FOCI.map((f) => ({ kind: "focus", id: f.id, block }) as Action) : []],
    ["Districts", "districts", DISTRICTS.filter((d) => d.id !== "city").map((d) => ({ kind: "district", id: d.id, block }))],
    ["Buildings", "buildings", b.district ? BUILDINGS.filter((x) => hasDeposit(x, b)).map((x) => ({ kind: "building", id: x.id, block })) : []],
    ["Shape the land", "land", [...TERRAIN_ACTIONS.map((x) => ({ kind: "terrain", id: x.id, block }) as Action), { kind: "dig", block }]],
    ["Remove", "remove", [{ kind: "demolish", block }]],
  ];
}

// ------------------------------------------------------------------ small pieces
const chip = (v: number, unit: string, cls?: string) => `<span class="ch ${cls ?? (v > 0 ? "pos" : v < 0 ? "neg" : "zero")}">${v > 0 ? "+" : ""}${fmt(v)}${unit}</span>`;
const costChips = (c: { surface: Partial<Stock>; orbit: Partial<Stock> }) => [
  ...Object.entries(c.surface).map(([k, v]) => `<span class="ch cost">${v}${RES_SHORT[k as Resource]}</span>`),
  ...Object.entries(c.orbit).map(([k, v]) => `<span class="ch cost">${v}${RES_SHORT[k as Resource]}🛰</span>`),
].join("");
/** Level pips: filled up to `level`, the next one outlined when `next`, the top one red. */
const pips = (level: number, max: number, next = false) => `<span class="lv">${Array.from({ length: max }, (_, k) =>
  `<i class="${k < level ? "on" : k === level && next ? "nx" : ""}${k === max - 1 ? " top" : ""}"></i>`).join("")}</span>`;
const maxOf = maxLevelOf;
/** A yield as stat chips: goods, power (supply or load), and workers (housing or jobs). */
function yieldChips(y: Yield | undefined, credits = 0, staffed = 1): string {
  if (!y) return "";
  const out = OUTPUTS.filter((r) => r !== "energy" && Math.abs(y[r] ?? 0) >= 0.05).map((r) => chip(y[r]!, RES_SHORT[r]));
  if (credits) out.push(chip(credits, "💰"));
  const e = y.energy ?? 0, w = y.workers ?? 0;
  if (Math.abs(e) >= 0.05) out.push(e > 0 ? `<span class="ch pos">⚡${fmt(e)} supply</span>` : `<span class="ch neg">⚡${fmt(-e)} load</span>`);
  if (Math.abs(w) >= 0.05) out.push(w > 0 ? `<span class="ch hs">👥${fmt(w)} housing</span>` : staffed < 0.995 ? `<span class="ch neg" title="Only ${Math.round(staffed * 100)}% of the jobs are filled">👷${fmt(-w)} jobs ${Math.round(staffed * 100)}%</span>` : `<span class="ch jb">👷${fmt(-w)} jobs</span>`);
  return out.join("");
}
/** An effect's own numbers, as tooltip rows: makes, uses, power, people, bonuses. */
function effectRows(e: Effect | undefined, credits = 0): string {
  const y = e?.add ?? {}, rows: string[] = [];
  const makes = OUTPUTS.filter((r) => r !== "energy" && (y[r] ?? 0) > 0), uses = OUTPUTS.filter((r) => r !== "energy" && (y[r] ?? 0) < 0);
  if (makes.length || credits) rows.push(row("Makes", makes.map((r) => chip(y[r]!, RES_SHORT[r])).join("") + (credits ? chip(credits, "💰") : "")));
  if (uses.length) rows.push(row("Uses", uses.map((r) => chip(y[r]!, RES_SHORT[r])).join("")));
  if (y.energy) rows.push(row("Power", y.energy > 0 ? `<span class="ch pos">⚡${fmt(y.energy)} supply</span>` : `<span class="ch neg">⚡${fmt(-y.energy)} load</span>`));
  if (y.workers) rows.push(row(y.workers > 0 ? "Housing" : "Jobs", y.workers > 0 ? `<span class="ch hs">👥${fmt(y.workers)}</span>` : `<span class="ch jb">👷${fmt(-y.workers)}</span>`));
  const m = Object.entries(e?.mult ?? {}).filter(([, v]) => v);
  if (m.length) rows.push(row("Boosts", m.map(([r, v]) => `<span class="ch ${v! > 0 ? "pos" : "neg"}">${v! > 0 ? "+" : ""}${Math.round(v! * 100)}%${RES_SHORT[r as Resource]}</span>`).join("")));
  return rows.join("");
}
const row = (label: string, html: string) => `<div class="tr"><span class="tk">${label}</span><span>${html}</span></div>`;
const defenceText = (d: ReturnType<typeof defenceOf>, fort = 0, garrison = 0) => [
  d.fort + fort ? `+${d.fort + fort} mo to take` : "", d.garrison + garrison ? `+${d.garrison + garrison} infantry` : "",
  d.flak ? `flak ${Math.round(d.flak * 100)}%` : "", d.shield >= 0 ? `dome ${d.shield}` : ""].filter(Boolean).join(" · ");

// ------------------------------------------------------------------ damage
const STAGE = { ok: "", damaged: "Damaged", wrecked: "Badly damaged", ruined: "In ruins" };
/** A block's damage (damage.ts) as tooltip/card lines: how hard it is hit, what it still gives, and how its repair goes.
 *  Empty when it is whole. */
export function damageLine(s: GameState, i: number): string {
  const b = s.blocks[i], d = Math.round(damageOf(b)), st = damageStage(b);
  if (!d) return "";
  if (b.holder) return `<div class="neg">🔥 ${STAGE[st]} ${d}%</div>`;
  const p = economy(s).repair.points[i], wait = DAMAGE.calm - (s.tick - (b.hitAt ?? -1e9));
  const fix = s.noRepair ? "🔧 Auto repair is off (Colony tab)" : p ? `🔧 Repairing ${fmt(p)} a month for ${fmt(p * DAMAGE.minerals)}⛏`
    : wait > 0 ? `🔧 Repairs start ${wait} mo after the damage stops` : "🔧 Repairs wait for ⛏ minerals";
  return `<div class="neg">🔥 ${STAGE[st]} ${d}%: ${st === "ruined" ? "gives nothing" : `works at ${100 - d}%`}${d >= DAMAGE.noBuild ? ", nothing new goes up" : ""}</div><div class="zero">${fix}</div>`;
}

// ------------------------------------------------------------------ the block's picture and its line
/** Rows of sky over the block's ground: enough for what stands there, the same whatever you hover. */
const airOf = (b: Block) => (!b.district ? 14 : b.district !== "city" ? 17 : levelOf(b) >= 4 ? 30 : 22);
/** The level that opens building slot k. */
const opensAt = (b: Block, k: number) => { for (let l = levelOf(b) + 1; l <= maxOf(b); l++) if (slotsOf({ ...b, level: l }) > k) return l; return 0; };
const focusOf = (b: Block) => (b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus] : undefined);
const nameOf = (s: GameState, i: number) => { const b = s.blocks[i]; return focusOf(b)?.name || sealName(sealOf(s.blocks, i, s.climate)) || (isLandingSite(b) ? districtName(b) : b.district === "city" ? "City" : `${DISTRICT_BY_ID[b.district!].name} district`); };

/** The picture's frame, kept while a choice is hovered: the hovered building stands in the picture (renderMenu swaps only
 *  the image), but the parts still answer for what is really there. */
let frame = { block: -1, html: "" };
function sceneHtml(s: GameState, i: number): string {
  if (ui.preview && frame.block === i) return frame.html;
  const sc = tileScene(i, airOf(s.blocks[i]));
  if (!sc) return "";
  frame = { block: i, html: `<div class="scene" style="aspect-ratio:${sc.w}/${sc.h}"><img id="tilepic" alt="">${(s.blocks[i].district ? sc.parts : []).map((q) =>
    `<i class="sp ${q.kind}" data-part="${q.slot}" style="left:${q.x.toFixed(2)}%;top:${q.y.toFixed(2)}%;width:${q.w.toFixed(2)}%;height:${q.h.toFixed(2)}%"></i>`).join("")}</div>` };
  return frame.html;
}
/** The line under the picture: name, level, links, power switch, and the goods it makes. */
function blockLine(s: GameState, i: number, power: string): string {
  const b = s.blocks[i];
  if (!b.district || b.holder) return "";
  const L = levelOf(b), f = focusOf(b), eco = economy(s), be = eco.blocks[i], eff = be?.efficiency ?? 1;
  const links = eco.synergies.filter((x) => x.a === i || x.b === i), bad = links.filter((x) => x.synergy.bad).length;
  const goods = OUTPUTS.filter((r) => Math.abs(be?.yield[r] ?? 0) >= 0.05 && (r !== "energy" || be!.yield[r]! > 0)).map((r) => chip(be!.yield[r]!, RES_SHORT[r])).join("");
  const credits = creditsOf(b) ? chip(creditsOf(b), "💰") : "";
  return `<div class="bline" style="--dc:${f?.color ?? DISTRICT_BY_ID[b.district].color}"><span class="sw"></span><b>${nameOf(s, i)}</b><span title="Level ${L} of ${maxOf(b)}">${pips(L, maxOf(b))}</span>`
    + linkBadge(links.length - bad, bad) + power + `</div>`
    + `<div class="cy">${be?.dark ? `<span class="ch neg">${(s.off ?? []).includes(i) ? "switched off" : "no power"}</span>` : goods + credits + (eff < 0.995 ? `<span class="ch neg">👷${Math.round(eff * 100)}%</span>` : "")}</div>`
    + damageLine(s, i);
}
const linkBadge = (good: number, bad: number) => (good ? `<span class="lb pos">✦${good}</span>` : "") + (bad ? `<span class="lb neg">⚠${bad}</span>` : "");

/** The tooltip of one part of the picture: the district (slot -1) with the whole block's month, or one building slot. */
function partTip(s: GameState, i: number, slot: number): string {
  const b = s.blocks[i];
  if (!b.district) return "";
  const eco = economy(s), be = eco.blocks[i], off = (s.off ?? []).includes(i);
  const state = b.holder ? "" : (be?.dark ? `<div class="neg">🔌 ${off ? "Switched off" : "No power"}</div>` : "") + damageLine(s, i);
  const act = (text: string) => (b.holder ? "" : `<div class="zero">${text}</div>`);
  if (slot < 0) {
    const d = DISTRICT_BY_ID[b.district], f = focusOf(b), L = levelOf(b);
    const def = defenceText(defenceOf(b), d.fort ?? 0, Math.round((d.garrison ?? 0) * (b.district === "city" ? 1 : LEVELS.output[L] ?? 1)));
    let html = `<div class="th"><b>${nameOf(s, i)} <small>L${L}</small></b>${pips(L, maxOf(b))}</div>`;
    if (f) html += `<div class="tl">${f.desc}${focusMult(b) > 1 ? ` <b>×${focusMult(b)}</b>` : ""}</div>`;
    const seal = sealOf(s.blocks, i, s.climate);
    if (seal) html += `<div class="tl">${seal.against === "heat" ? "🔥" : "❄"} ${sealLine(seal)}</div>`;
    if (!b.holder && !be?.dark) html += `<div class="th sub"><b>Whole block, per month</b></div><div class="tc">${yieldChips(be?.yield, creditsOf(b), be?.efficiency ?? 1) || `<span class="zero">nothing</span>`}</div>`;
    const links = blockLinkLines(eco.synergies, i).join("") + skyLinkLines(eco.skyLinks, i).join("");
    if (links) html += `<div class="th sub"><b>Neighbour links</b></div>${links}`;
    if (def) html += `<div class="th sub"><b>Defence</b></div><div>⚔ ${def}</div>`;
    return html + state + act(L < maxOf(b) ? "Click: level it up" : "Click: what you can do here");
  }
  const id = b[SLOTS[slot]];
  if (!id) {
    if (slot >= slotsOf(b)) return `<b>🔒 Building slot</b><div class="zero">Opens at level ${opensAt(b, slot)}</div>`;
    if (slot === 0 && ORBITAL_BY_ID[s.orbit[i][0] ?? ""]?.kind === "elevator") return `<b>Elevator foot</b><div class="zero">The Space Elevator overhead stands in this slot</div>`;
    return `<b class="pos">Free building slot</b>${act("Click: see what fits")}`;
  }
  const x = BUILDING_BY_ID[id], hb = heightBonus(b, id, s.techs, s.climate);
  let html = `<div class="th"><b>${x.name}</b></div><div class="tl">${x.desc}</div><div class="th sub"><b>Its own numbers</b></div>${effectRows(x.effect, x.credits)}`;
  if (hb) html += row(`⛰ Height ${b.height}`, yieldChips(hb) || `<span class="ch">nothing at sea level</span>`);
  if (be && be.efficiency < 0.995 && !be.dark && !b.holder) html += row("Staffing", `<span class="ch neg">👷${Math.round(be.efficiency * 100)}%</span>`);
  const links = eco.synergies.filter((y) => (y.a === i && y.synergy.a.building === id) || (y.b === i && y.synergy.b.building === id));
  if (links.length) html += `<div class="th sub"><b>Neighbour links</b></div>${links.map((y) => `<div class="${y.synergy.bad ? "neg" : "pos"}">${linkLine(y)}</div>`).join("")}`;
  return html + state;
}

// ------------------------------------------------------------------ the orbit slots' picture
const orbImg = (id: string) => `<img src="${spriteUrl(ORBITAL_ART[id] ?? [])}" alt="">`;
function orbitScene(s: GameState, block: number, picked: number): string {
  const slot = (l: Layer) => {
    const id = s.orbit[block][l], o = id ? ORBITAL_BY_ID[id] : null;
    return `<button class="oslot${l === picked ? " on" : ""}" data-slot="${l}"><span class="on1">${layerName(l, true)}</span><span class="opic">${id ? orbImg(id) : `<i class="ofree">+</i>`}</span>`
      + `<span class="on2">${o ? `${o.name}${o.level > 1 ? ` <small>L${o.level}</small>` : ""}` : "free"}</span></button>`;
  };
  return `<div class="scene orb">${slot(1)}${slot(0)}<img class="skyl" src="${skyline(block)}" alt=""></div>`;
}
function slotTip(s: GameState, block: number, level: Layer): string {
  const id = s.orbit[block][level], at = { block, level }, eco = economy(s);
  if (!id) return `<b>${layerName(level)}: free</b><div class="tl">${layerDesc(level)}</div>`;
  const o = ORBITAL_BY_ID[id], oe = eco.orbit[block]?.[level];
  const links = slotLinkLines(eco.orbitSynergies, at).join("") + skyLinkLines(eco.skyLinks, block, level).join("");
  return `<div class="th"><b>${o.name}${o.level > 1 ? ` <small>L${o.level}</small>` : ""}</b></div><div class="tl">${o.desc}</div>`
    + (oe?.dark ? `<div class="neg">🔌 No power</div>` : oe && yieldChips(oe.yield) ? `<div class="th sub"><b>Per month</b></div><div class="tc">${yieldChips(oe.yield)}</div>` : "")
    + (links ? `<div class="th sub"><b>Links</b></div>${links}` : "");
}
tipProvider({
  match: (el) => (ui.menu ? el.closest("#menu [data-part], #menu [data-slot]") : null),
  html: (el) => {
    const t = ui.menu?.target, part = el.getAttribute("data-part");
    if (!t) return "";
    return part !== null ? partTip(ui.state, t.block, Number(part)) : slotTip(ui.state, t.block, Number(el.getAttribute("data-slot")) as Layer);
  },
  delay: 80,
});

// ------------------------------------------------------------------ one choice
/** What the colony's month changes by once the action is done (goods and credits), for a state that can afford it. */
function delta(s: GameState, a: Action, why: string | null): { y: Yield; credits: number } | null {
  const base = why ? rich(s) : s, p = preview(base, a);
  if (!p) return null;
  const credits = a.kind === "focus" || a.kind === "upgrade" || a.kind === "building" ? Math.round((economy(apply(base, a)).credits - economy(base).credits) * 10) / 10 : 0;
  return { y: p as Yield, credits };
}
const specTitle = (id: string) => `<span class="sw" style="background:${FOCUS_BY_ID[id].color}"></span>${FOCUS_BY_ID[id].name}`;
/** The specialization a choice picks, if it does. */
const specOf = (a: Action) => (a.kind === "focus" ? a.id : a.kind === "upgrade" ? a.focus : undefined);
const blockOf = (s: GameState, a: Action) => s.blocks["block" in a ? a.block : 0];
/** How district `id` would be sealed on block i (climate.ts). */
const sealed = (s: GameState, i: number, id: string) => sealOf(s.blocks.map((b, k) => (k === i ? { ...b, district: id, level: 1 } : b)), i, s.climate);
function title(s: GameState, a: Action): string {
  const b = blockOf(s, a);
  switch (a.kind) {
    case "deorbit": return `Scrap ${ORBITAL_BY_ID[s.orbit[a.block][a.layer]!].name} (half back)`;
    case "upgrade": return a.focus ? specTitle(a.focus) : isLandingSite(b) ? `Unpack into a city L${nextLevel(b)}` : b.district === "city" ? `Grow city to L${levelOf(b) + 1}` : `Level up to L${levelOf(b) + 1}`;
    case "demolish": { const top = buildingsOn(b).at(-1); return top ? `Demolish ${BUILDING_BY_ID[top].name}` : "Demolish district"; }
    case "focus": return specTitle(a.id);
    case "district": { const x = sealed(s, a.block, a.id); return x ? (x.kind === "buried" ? `${b.owned ? "" : "Found a "}${sealName(x)}` : `${actionName(a)} <small>${sealName(x)}</small>`) : a.id === "city" && !b.owned ? "Found a new city" : actionName(a); }
    case "orbital": return ORBITAL_BY_ID[a.id].from ? `Upgrade to ${ORBITAL_BY_ID[a.id].name} <small>L${ORBITAL_BY_ID[a.id].level}</small>` : actionName(a);
    default: return actionName(a);
  }
}
/** The choice's picture: the building or station itself, or the ground that shaping the land leaves. */
function picOf(s: GameState, a: Action): Pic | null {
  const b = blockOf(s, a), spec = specOf(a);
  if (spec) return structurePic("city", FOCUS_BY_ID[spec].color);
  switch (a.kind) {
    case "upgrade": return structurePic(focusOf(b) ? "city" : sealOf(s.blocks, a.block, s.climate)?.kind ?? b.district!, focusOf(b)?.color);
    case "district": return structurePic(sealed(s, a.block, a.id)?.kind ?? a.id);
    case "building": return structurePic(a.id);
    case "orbital": return ORBITAL_ART[a.id] ? orbPic(ORBITAL_ART[a.id]) : null;
    case "terrain": { const x = TERRAIN_ACTIONS.find((y) => y.id === a.id)!; return groundPic(x.to, x.height ?? b.height); }
    case "dig": return groundPic("plains", Math.max(0, b.height - 1));
    default: return null;
  }
}
/** An orbital's sprite without the empty space round it (the art sits in a 16x16 square). */
function orbPic(art: string[]): Pic {
  const full = art.filter((r) => /[^.]/.test(r)), l = Math.min(...full.map((r) => r.search(/[^.]/))), e = Math.max(...full.map((r) => r.replace(/\.+$/, "").length));
  const rows = full.map((r) => r.slice(l, e));
  return { url: spriteUrl(rows), w: e - l, h: rows.length };
}
const PIC = { w: 48, h: 40 };
/** At whole pixels, as big as fits the card's picture box. */
const picHtml = (p: Pic) => { const k = Math.max(1, Math.min(4, Math.floor(Math.min(PIC.w / p.w, PIC.h / p.h)))); return `<img src="${p.url}" width="${p.w * k}" height="${p.h * k}" alt="">`; };
/** What it is for, in one line. */
function roleOf(s: GameState, a: Action): string {
  const b = blockOf(s, a), spec = specOf(a);
  if (spec) return `Unlocks ${unlocksOf(spec).map((x) => x.name).join(", ")}`;
  switch (a.kind) {
    case "upgrade": return levelPerk(isLandingSite(b) ? "lander" : b.district!, nextLevel(b)) ?? "";
    case "district": return BUILD_ROLE[sealed(s, a.block, a.id)?.kind ?? a.id] ?? "";
    case "building": return BUILD_ROLE[a.id] ?? BUILDING_BY_ID[a.id].desc;
    case "orbital": { const o = ORBITAL_BY_ID[a.id]; return (o.from ? "" : BUILD_ROLE[o.kind]) || o.desc || ""; }
    case "terrain": return BUILD_ROLE[a.id] ?? TERRAIN_ACTIONS.find((x) => x.id === a.id)!.desc;
    case "dig": return BUILD_ROLE.dig;
    default: return "";
  }
}
function itemHtml(s: GameState, a: Action, k: number, why: string | null) {
  const time = buildTime(s, a), wait = time ? buildEtas(s).next : 0, c = costOf(s, a), pic = picOf(s, a);
  // an orbital's goods come from orbit (the heading says so); only a price paid in both places tells them apart
  const both = Object.values(c.surface).some(Boolean);
  const price = (["surface", "orbit"] as const).flatMap((at) => Object.entries(c[at]).filter(([, v]) => v).map(([r, v]) =>
    `<span class="${(at === "orbit" ? s.orbitStock : s.stock)[r as Resource] < v! ? "neg" : ""}">${v}${RES_SHORT[r as Resource]}${at === "orbit" && both ? "🛰" : ""}</span>`)).join("");
  const n = s.phase === "colony" ? linkCount(why ? rich(s) : s, a) : { good: 0, bad: 0 };
  const role = why ? `<small class="why">${/^Needs \d/.test(why) ? "✗" : "🔒"} ${why}</small>` : `<small>${roleOf(s, a)}</small>`;
  return `<button class="mi${why ? " off" : ""}${a.kind === "upgrade" || specOf(a) ? " lvup" : ""}${pic ? "" : " slim"}" data-mi="${k}">`
    + (pic ? `<span class="bpic">${picHtml(pic)}</span>` : "")
    + `<span class="bx"><span class="mh"><span class="mn">${title(s, a)}${linkBadge(n.good, n.bad)}</span>`
    + `<span class="mc">${price}${time ? `<span class="tm">⏱${time}${wait ? `+${wait}` : ""}</span>` : ""}</span></span>${pic || why ? role : ""}</span></button>`;
}

// ------------------------------------------------------------------ a choice's full stats (the tooltip)
function levelTrack(b: Block, s: GameState): string {
  const L = levelOf(b), max = maxOf(b);
  return Array.from({ length: max }, (_, k) => k + 1).map((lv) => {
    // a Landing Site unpacks straight to LANDER.unpackTo (any level between is skipped)
    const text = lv === 1 ? (isLandingSite(b) ? `${LANDER.name}: ${LANDER.desc}` : b.district === "city" ? "A town: 4 housing" : "The district as built")
      : isLandingSite(b) && lv < nextLevel(b) ? "Skipped: the ship unpacks straight past it" : isLandingSite(b) && lv === nextLevel(b) ? LANDER.perk : levelPerk(b.district!, lv);
    const lock = b.district === "city" && lv > L && lv >= LEVELS.techLevel && !s.techs.includes(LEVELS.tech) ? " 🔒" : "";
    return `<div class="tv ${lv <= L ? "done" : lv === nextLevel(b) ? "nx" : ""}"><span class="tl">L${lv}</span><span>${text}${lock}</span></div>`;
  }).join("");
}
function itemTip(s: GameState, a: Action): string {
  const why = check(s, a), b = blockOf(s, a);
  const time = buildTime(s, a), c = costOf(s, a), dl = delta(s, a, why);
  const head = title(s, a);
  let desc = "", own = "";
  switch (a.kind) {
    case "district": { const d = DISTRICT_BY_ID[a.id]; own = effectRows({ add: d.yield }); desc = d.garrison || d.fort ? `Holds ${d.garrison ?? 0} more infantry; ${d.fort ?? 0} month longer to take` : "";
      const x = sealed(s, a.block, a.id); if (x) desc = sealLine(x); break; }
    case "building": {
      const x = BUILDING_BY_ID[a.id], hb = b.district ? heightBonus(b, a.id, s.techs, s.climate) : null;
      desc = x.desc; own = effectRows(x.effect, x.credits);
      // what the height of this very block adds (a Wind Turbine's wind)
      if (hb) own += row(`⛰ Height ${b.height}`, yieldChips(hb) || `<span class="ch">nothing at sea level</span>`);
      break;
    }
    case "orbital": { const o = ORBITAL_BY_ID[a.id]; desc = o.desc ?? ""; own = effectRows(o.effect); break; }
    case "terrain": desc = TERRAIN_ACTIONS.find((x) => x.id === a.id)!.desc; break;
  }
  const spec = specOf(a), f = spec ? FOCUS_BY_ID[spec] : undefined;
  if (f) { const k = focusMult(b); desc = f.desc + (k > 1 ? ` (×${k} at L${LEVELS.perk})` : ""); own = effectRows(f.effect, f.credits ?? 0); }
  let html = `<div class="th"><b>${head}</b></div>`;
  if (desc) html += `<div class="tl">${desc}</div>`;
  // what it unlocks, everywhere in the colony
  if (spec) html += `<div class="th sub"><b>Unlocks in this colony</b></div>${unlocksOf(spec).map((x) => row(x.name, `<span class="zero">${x.tech && !s.techs.includes(x.tech) ? `🔒 ${TECH_BY_ID[x.tech].name}` : x.districts.map((d) => DISTRICT_BY_ID[d].name).join(", ")}</span>`)).join("")}`;
  if (a.kind === "upgrade" && b.district) html += `<div class="th sub"><b>Levels</b>${pips(levelOf(b), maxOf(b), true)}</div>${levelTrack(b, s)}`;
  if (own) html += `<div class="th sub"><b>Its own numbers</b></div>${own}`;
  const links = s.phase === "colony" ? linkChangeHtml(why ? rich(s) : s, a) : "";
  if (links) html += `<div class="th sub"><b>Neighbour links</b></div>${links}`;
  const gain = dl ? yieldChips(dl.y, dl.credits) : "";
  if (gain) html += `<div class="th sub"><b>Colony, per month</b></div><div class="tc">${gain}</div>`;
  const cost = costChips(c);
  html += `<div class="th sub"><b>Cost</b><span>${cost || "free"}${time ? ` <span class="ch tm">⏱ ${time} mo</span>` : ""}</span></div>`;
  if (why) html += `<div class="neg">✗ ${why}</div>`;
  return html;
}
tipProvider({
  match: (el) => (ui.menu ? el.closest("#menu [data-mi]") : null),
  html: (anchor) => { const a = menuAction(Number(anchor.getAttribute("data-mi"))); return a && ui.menu ? itemTip(ui.state, a) : ""; },
  delay: 250,
});

// ------------------------------------------------------------------ header
/** A block's power switch: an icon button on its card (or a row of its own when there is no card). */
function powerSwitch(s: GameState, i: number): { button: string; row: string } {
  if (checkPower(s, i)) return { button: "", row: "" };
  const off = (s.off ?? []).includes(i), dark = economy(s).power.shed.includes(i);
  const tip = off ? "Switched off: click to put it back on the grid" : dark ? "No power: the grid is short. Click to switch it off so the rest stays lit" : "Powered: click to switch it off (draws no power and does nothing, so the rest stays lit)";
  const button = `<button class="pw ${off ? "off" : dark ? "dark" : "on"}" data-power="${i}" data-on="${off ? 1 : 0}" title="${tip}">🔌${off ? " off" : ""}</button>`;
  return { button, row: `<div class="mq">🔌 ${off ? "Switched off" : dark ? "No power: the grid is short" : "Powered"} <button data-power="${i}" data-on="${off ? 1 : 0}" title="${tip}">${off ? "Switch on" : "Switch off"}</button></div>` };
}

function headerHtml(s: GameState, t: Target) {
  const n = s.blocks.length, b = s.blocks[t.block];
  if (t.level !== undefined) {
    return `<h4>Orbit over block ${t.block + 1} <small title="Block ${t.block + 1} and block ${mateOf(n, t.block) + 1} share this lane. Orbitals are paid from the goods in orbit; launches lift ${launchCapacity(s).up} a month">lane ${mateOf(n, t.block) + 1} · paid from orbit 🛰</small></h4>`
      + orbitScene(s, t.block, t.level);
  }
  const bits = b.vision === 0 ? ["unknown ground: survey it from high orbit (your cities also see 1 block past their reach)"] : [TERRAIN_BY_ID[b.terrain].name + (b.height ? ` h${b.height}` : ""),
    ...(blockClimate(s, b) ? [blockClimate(s, b)] : []), b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "underground unknown"];
  const tr = TERRAIN_BY_ID[b.terrain];
  const feature = b.vision === 0 ? "" : [tr.blocker ? `${tr.blocker}.` : "", b.terrain === "ruins" && b.vision >= 2 ? `Excavating finds ${ruinFind(s.seed, t.block).text}.` : b.terrain === "ruins" ? "A deep scan shows what excavating would find." : "",
    b.owned && !b.district ? (tr.keep ?? []).filter((k) => !k.tech || s.techs.includes(k.tech)).map((k) => `${k.desc}.`).join(" ") : ""].filter(Boolean).join(" ");
  const pw = powerSwitch(s, t.block), line = blockLine(s, t.block, pw.button);
  return `<h4>Block ${t.block + 1} <small>${bits.join(" · ")}${b.owned ? "" : " · outside your borders"}</small></h4>` + sceneHtml(s, t.block)
    + (line || damageLine(s, t.block) + pw.row) + (feature ? `<div class="mz feat">${feature}</div>` : "");
}
/** A click on the menu's own parts (not on a choice): a part of the picture goes to what you can do with it, the other orbit
 *  slot opens, a folded group opens or shuts. True when it was one. */
export function menuClick(el: Element): boolean {
  const m = ui.menu, slot = el.closest("[data-slot]"), part = el.closest("[data-part]"), fold = el.closest("[data-fold]");
  if (!m) return false;
  if (slot) { m.target = { block: m.target.block, level: Number(slot.getAttribute("data-slot")) as Layer }; ui.pinned = m.target; return true; }
  if (fold) { folded = !folded; return true; }
  if (!part) return false;
  const k = Number(part.getAttribute("data-part")), b = ui.state.blocks[m.target.block];
  const group = k < 0 ? "level" : b[SLOTS[k]] ? "remove" : k < slotsOf(b) ? "buildings" : "level";
  const to = menuEl.querySelector(`[data-g="${group}"]`) ?? menuEl.querySelector("[data-g]");
  to?.scrollIntoView({ block: "start", behavior: "smooth" });
  to?.classList.remove("flash"); void (to as HTMLElement | null)?.offsetWidth; to?.classList.add("flash");
  return true;
}
/** Changing a specialization is rare: its cards stay folded until asked for. */
let folded = true;

export function renderMenu() {
  const m = ui.menu;
  if (!m || ui.view !== "planet" || ui.state.phase !== "colony") { if (menuEl.style.display !== "none") closeMenu(); return; }
  const s = ui.state, t = m.target;
  items = [];
  let html = headerHtml(s, t) + `<button class="mclose" data-mclose title="Close (Esc)">✕</button>`;
  const q = queuedOn(s, t.block, t.level);
  if (q) {
    const k = s.queue.indexOf(q);
    html += `<div class="mq">⚒ ${actionName(q.action)}: done in ${queueEta(s, k)} mo <button data-cancel="${k}">Cancel (refund)</button></div>`;
  }
  let any = false;
  for (const [group, key, acts] of candidates(s, t)) {
    // a specialized city's other choices are folded away
    const fold = key === "focus" && !!s.blocks[t.block].focus, shut = fold && folded;
    const cards: { off: boolean; html: string }[] = [];
    let some = false;
    for (const a of acts) {
      const why = check(s, a);
      if (why) { const base = check(rich(s), a); if ((base && !fixable(base)) || !fixable(why)) continue; }
      some = true;
      if (shut) continue;
      items.push(a);
      cards.push({ off: !!why, html: itemHtml(s, a, items.length - 1, why) });
    }
    if (!some) continue;
    any = true;
    // what you can order now comes first
    html += (fold ? `<button class="mg fold" data-fold data-g="${key}">${shut ? "▸" : "▾"} ${group}</button>` : `<div class="mg" data-g="${key}">${group}</div>`)
      + [...cards.filter((x) => !x.off), ...cards.filter((x) => x.off)].map((x) => x.html).join("");
  }
  if (!any && !q) html += `<div class="mz">${t.level === undefined && s.blocks[t.block].vision === 0 ? "Unknown ground: ground-scan it from a block next to it that you hold." : "Nothing can be built here right now."}</div>`;
  if (lastMenu !== html) { lastMenu = html; menuEl.innerHTML = px(html); }
  const pic = t.level === undefined ? menuEl.querySelector<HTMLImageElement>("#tilepic") : null, url = pic && tileScene(t.block, airOf(s.blocks[t.block]))?.url;
  if (pic && url && pic.src !== url) pic.src = url;
  menuEl.style.display = "block";
  const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
  menuEl.style.left = `${Math.max(8, Math.min(m.x + 14, innerWidth - w - 8))}px`;
  menuEl.style.top = `${Math.max(8, Math.min(m.y - 20, innerHeight - h - 8))}px`;
}

/** Money text for toasts. */
export const short = (c: Partial<Stock>) => Object.entries(c).map(([k, v]) => `${fmt(v)}${RES_SHORT[k as Resource]}`).join(" ");
