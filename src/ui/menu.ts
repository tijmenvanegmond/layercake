// The context build menu: click a block or an orbit slot and see only what can go there.
// Options that almost fit (short of goods, a missing tech, a busy builder) are greyed with the reason; the rest are hidden.
import { BUILDINGS, CITY_FOCI, DISTRICTS, LAYERS, ORBITALS, TERRAIN_ACTIONS } from "../rules/data.ts";
import { bodyOf, fitsLayer, actionName, apply, buildTime, check, checkPower, costOf, economy, ruinFind, BUILDING_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, FOCUS_BY_ID, launchCapacity, mateOf, ORBITAL_BY_ID, upgradeOf, preview, queueEta, queuedOn, TERRAIN_BY_ID } from "../rules/engine.ts";
import { OUTPUTS, RESOURCES } from "../rules/types.ts";
import type { Action, GameState, Layer, Resource, Stock } from "../rules/types.ts";
import { ui } from "./state.ts";
import type { Target } from "./state.ts";
import { $, fmt, RES_SHORT } from "./util.ts";
import { px } from "./icons.ts";

export const menuEl = $("menu");
let items: Action[] = [];
let lastMenu = "";

export function openMenu(t: Target, x: number, y: number) { ui.menu = { target: t, x, y }; ui.pinned = t; }
export function closeMenu() { ui.menu = null; ui.preview = null; menuEl.style.display = "none"; lastMenu = ""; }
export const menuAction = (k: number) => items[k] ?? null;

const lots = Object.fromEntries(RESOURCES.map((k) => [k, 1e9])) as Stock;
/** Shown greyed when the only problem is something you can fix: goods, tech, a busy builder. */
const fixable = (why: string) => /^Needs |Under construction|queue full|Already building|building slot below free|^Deep-survey|^Grow the city/.test(why);

/** A built structure's slot: its next level (if any), then scrapping it. */
const upgradeAndScrap = (id: string, block: number, layer: Layer): Action[] => {
  const up = upgradeOf(id);
  return [...(up ? [{ kind: "orbital", id: up.id, block, layer } as Action] : []), { kind: "deorbit", block, layer }];
};
function candidates(s: GameState, t: Target): [string, Action[]][] {
  const block = t.block;
  if (t.level !== undefined) {
    // only the clicked slot: what fits there, or its upgrade and scrapping
    const layer = t.level as Layer, here = s.orbit[block][layer];
    return [[bodyOf(s).hull ? "Hull" : LAYERS[layer].name, here ? upgradeAndScrap(here, block, layer)
      : ORBITALS.filter((o) => !o.from && fitsLayer(s, o, layer)).map((o) => ({ kind: "orbital", id: o.id, block, layer }) as Action)]];
  }
  const b = s.blocks[block];
  return [
    ["Scan", [{ kind: "survey", block }, { kind: "deep", block }]],
    ["City", [{ kind: "upgrade", block }, { kind: "district", id: "city", block }]],
    ["Focus", b.district === "city" ? CITY_FOCI.map((f) => ({ kind: "focus", id: f.id, block }) as Action) : []],
    ["Upgrade", b.district ? [{ kind: "expand", block }] : []],
    ["Districts", DISTRICTS.filter((d) => d.id !== "city").map((d) => ({ kind: "district", id: d.id, block }))],
    ["Buildings", b.district ? BUILDINGS.map((x) => ({ kind: "building", id: x.id, block })) : []],
    ["Shape the land", [...TERRAIN_ACTIONS.map((x) => ({ kind: "terrain", id: x.id, block }) as Action), { kind: "dig", block }]],
    ["Remove", [{ kind: "demolish", block }]],
  ];
}

const costText = (c: { surface: Partial<Stock>; orbit: Partial<Stock> }) => [
  ...Object.entries(c.surface).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`),
  ...Object.entries(c.orbit).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}🛰`),
].join(" ");

function itemHtml(s: GameState, a: Action, k: number, why: string | null) {
  const time = buildTime(s, a), c = costText(costOf(s, a));
  const wait = time ? queueEta(s, s.queue.length - 1) : 0;
  const p = preview(why ? { ...s, stock: lots, orbitStock: lots, queue: [] } : s, a);
  const moved = p ? OUTPUTS.filter((r) => Math.abs(p[r]) >= 0.05) : [];
  // credits aren't goods: a Market City's earnings show beside them
  const base = why ? { ...s, stock: lots, orbitStock: lots, queue: [] } : s;
  const cr = a.kind === "focus" && p ? Math.round((economy(apply(base, a)).credits - economy(base).credits) * 10) / 10 : 0;
  const delta = [...moved.map((r) => `${p![r] > 0 ? "+" : ""}${fmt(p![r])}${RES_SHORT[r]}`), ...(cr ? [`${cr > 0 ? "+" : ""}${fmt(cr)}💰`] : [])].join(" ");
  const deltaHtml = [...moved.map((r) => `<span class="${p![r] > 0 ? "pos" : "neg"}">${p![r] > 0 ? "+" : ""}${fmt(p![r])}${RES_SHORT[r]}</span>`),
    ...(cr ? [`<span class="${cr > 0 ? "pos" : "neg"}">${cr > 0 ? "+" : ""}${fmt(cr)}💰</span>`] : [])].join(" ");
  const name = a.kind === "deorbit" ? `Scrap ${ORBITAL_BY_ID[s.orbit[a.block][a.layer]!].name} (half back)` : a.kind === "upgrade" ? `Grow city to level ${s.blocks[a.block].level + 1}` : a.kind === "demolish" ? (s.blocks[a.block].building2 ? `Demolish ${BUILDING_BY_ID[s.blocks[a.block].building2!].name}` : s.blocks[a.block].building ? `Demolish ${BUILDING_BY_ID[s.blocks[a.block].building!].name}` : "Demolish district")
    : a.kind === "expand" ? "Second building slot"
    : a.kind === "focus" && s.blocks[a.block].focus ? `Refocus: ${FOCUS_BY_ID[a.id].name}`
    : a.kind === "district" && a.id === "city" && !s.blocks[a.block].owned ? "Found a new city"
    : a.kind === "orbital" && ORBITAL_BY_ID[a.id].from ? `Upgrade to ${ORBITAL_BY_ID[a.id].name} <small>L${ORBITAL_BY_ID[a.id].level}</small>` : actionName(a);
  const timeText = time ? `⏱ ${time} mo${wait ? ` (+${wait} queued)` : ""}` : "instant";
  const desc = a.kind === "orbital" ? ORBITAL_BY_ID[a.id].desc : a.kind === "terrain" ? TERRAIN_ACTIONS.find((x) => x.id === a.id)!.desc
    : a.kind === "focus" ? FOCUS_BY_ID[a.id].desc + (FOCUS_BY_ID[a.id].credits ? " (credits)" : "")
    : a.kind === "expand" ? `Upgrades the district to two buildings${s.blocks[a.block].district === "city" ? "; the city can then take a focus" : ""}` : "";
  const title = [delta && `When done: ${delta} per month`, desc].filter(Boolean).join(". ").replace(/"/g, "&quot;");
  return `<button class="mi ${why ? "off" : ""}" data-mi="${k}" title="${title}"><span class="mn">${name}</span>`
    + `<small>${[c, timeText].filter(Boolean).join(" · ")}</small>${deltaHtml ? `<small class="md">${deltaHtml} /mo</small>` : ""}`
    + `${why ? `<small class="why">✗ ${why}</small>` : ""}</button>`;
}

function headerHtml(s: GameState, t: Target) {
  const n = s.blocks.length, b = s.blocks[t.block];
  if (t.level !== undefined) {
    const o = s.orbit[t.block], cap = launchCapacity(s);
    const slots = ([2, 1, 0] as const).map((l) => `${l === t.level ? "<b>" : ""}${LAYERS[l].short}: ${o[l] ? `${ORBITAL_BY_ID[o[l]!].name}${ORBITAL_BY_ID[o[l]!].level > 1 ? ` L${ORBITAL_BY_ID[o[l]!].level}` : ""}` : "free"}${l === t.level ? "</b>" : ""}`).join(" · ");
    return `<h4>${LAYERS[t.level].name} over block ${t.block + 1} <small>lane with block ${mateOf(n, t.block) + 1}</small></h4>`
      + `<div class="mz">${slots}</div><div class="mz">Paid from orbit 🛰 (launch ⬆${cap.up}/mo) · ${LAYERS[t.level].desc}</div>`;
  }
  const bits = b.vision === 0 ? ["unknown ground"] : [TERRAIN_BY_ID[b.terrain].name + (b.height ? ` h${b.height}` : ""),
    b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "underground unknown", b.district ? (b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus].name : DISTRICT_BY_ID[b.district].name) + (b.district === "city" ? ` L${b.level}` : "") + ((b.slots ?? 1) > 1 ? " ⬆" : "") : "",
    ...[b.building, b.building2].map((x) => (x ? BUILDING_BY_ID[x].name : ""))];
  const tr = TERRAIN_BY_ID[b.terrain];
  const feature = b.vision === 0 ? "" : [tr.blocker ? `${tr.blocker}.` : "", b.terrain === "ruins" && b.vision >= 2 ? `Excavating finds ${ruinFind(s.seed, t.block).text}.` : b.terrain === "ruins" ? "A deep survey shows what excavating would find." : "",
    b.owned && !b.district ? (tr.keep ?? []).filter((k) => !k.tech || s.techs.includes(k.tech)).map((k) => `${k.desc}.`).join(" ") : ""].filter(Boolean).join(" ");
  return `<h4>Block ${t.block + 1} <small>${b.owned ? "yours" : "outside your borders"}</small></h4><div class="mz">${bits.filter(Boolean).join(" · ")}</div>`
    + (feature ? `<div class="mz feat">${feature}</div>` : "");
}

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
  // a block's switch: off keeps the rest of the grid lit (it does nothing meanwhile)
  if (t.level === undefined && !checkPower(s, t.block)) {
    const off = (s.off ?? []).includes(t.block), dark = economy(s).power.shed.includes(t.block);
    html += `<div class="mq">🔌 ${off ? "Switched off" : dark ? "No power: the grid is short" : "Powered"} <button data-power="${t.block}" data-on="${off ? 1 : 0}" title="${off ? "Back on the grid" : "Off: draws no power and does nothing, so the rest stays lit"}">${off ? "Switch on" : "Switch off"}</button></div>`;
  }
  let any = false;
  for (const [group, acts] of candidates(s, t)) {
    const rows = acts.map((a) => {
      const why = check(s, a);
      if (why) { const base = check({ ...s, stock: lots, orbitStock: lots, queue: [] }, a); if (base && !fixable(base)) return ""; if (!fixable(why)) return ""; }
      items.push(a);
      return itemHtml(s, a, items.length - 1, why);
    }).join("");
    if (rows) { any = true; html += `<div class="mg">${group}</div>${rows}`; }
  }
  if (!any && !q) html += `<div class="mz">${t.level === undefined && s.blocks[t.block].vision === 0 ? "Unknown ground: ground-scan it from a block next to it that you hold." : "Nothing can be built here right now."}</div>`;
  if (lastMenu !== html) { lastMenu = html; menuEl.innerHTML = px(html); }
  menuEl.style.display = "block";
  const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
  menuEl.style.left = `${Math.max(8, Math.min(m.x + 14, innerWidth - w - 8))}px`;
  menuEl.style.top = `${Math.max(8, Math.min(m.y - 20, innerHeight - h - 8))}px`;
}

/** Money text for toasts. */
export const short = (c: Partial<Stock>) => Object.entries(c).map(([k, v]) => `${fmt(v)}${RES_SHORT[k as Resource]}`).join(" ");
