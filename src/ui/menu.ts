// The context build menu: click a block or an orbit slot and see only what can go there.
// Options that almost fit (short of goods, a missing tech, a busy builder) are greyed with the reason; the rest are hidden.
// A block with a district opens on its card (level, slots, this month's yield, jobs, power, focus, synergies, defence);
// hovering a choice shows its full stats in the one pixel tooltip (what it makes and uses, what the colony gains, the
// level track for a level-up).
import { blockClimate } from "../rules/climate.ts";
import { BUILDINGS, CITY_FOCI, DISTRICTS, LANDER, LEVELS, ORBITALS, RECRUIT, TERRAIN_ACTIONS, DAMAGE } from "../rules/data.ts";
import { checkRecruit, recruitSize, trainingOn } from "../rules/ground.ts";
import { buildingsOn, districtName, isLandingSite, isMilitary, nextLevel, SLOTS, fitsLayer, actionName, apply, buildTime, check, checkPower, costOf, defenceOf, economy, focusMult, heightBonus, levelOf, levelPerk, maxLevelOf, ruinFind, slotsOf, BUILDING_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, FOCUS_BY_ID, launchCapacity, mateOf, ORBITAL_BY_ID, upgradeOf, preview, buildEtas, queueEta, queuedOn, TERRAIN_BY_ID, damageOf, damageStage } from "../rules/engine.ts";
import { OUTPUTS, RESOURCES } from "../rules/types.ts";
import type { Action, Block, Effect, GameState, Layer, Resource, Stock, Yield } from "../rules/types.ts";
import { ui } from "./state.ts";
import type { Target } from "./state.ts";
import { $, fmt, layerDesc, layerName, RES_SHORT } from "./util.ts";
import { tileArt } from "./pixel.ts";
import { px } from "./icons.ts";
import { tipProvider } from "./tip.ts";
import { gainAt, linkChangeHtml, linkChips } from "./links.ts";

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
function candidates(s: GameState, t: Target): [string, Action[]][] {
  const block = t.block;
  if (t.level !== undefined) {
    // only the clicked slot: what fits there, or its upgrade and scrapping
    const layer = t.level as Layer, here = s.orbit[block][layer];
    return [[layerName(layer), here ? upgradeAndScrap(here, block, layer)
      : ORBITALS.filter((o) => !o.from && fitsLayer(s, o, layer)).map((o) => ({ kind: "orbital", id: o.id, block, layer }) as Action)]];
  }
  const b = s.blocks[block];
  // not fully scanned: a survey satellite over it, a wide survey (high orbit) only over unknown ground, else a narrow deep scan (low)
  const sat = ORBITALS.find((o) => o.scanner)!;
  const sats = ([1, 0] as const).filter((layer) => (layer ? b.vision === 0 : b.vision < 2)).map((layer) => ({ kind: "orbital", id: sat.id, block, layer }) as Action);
  return [
    ["Scan", b.vision < 2 ? sats : []],
    ["Level", b.district ? [{ kind: "upgrade", block }] : []],
    ["City", [{ kind: "district", id: "city", block }]],
    ["Focus", b.district === "city" ? CITY_FOCI.map((f) => ({ kind: "focus", id: f.id, block }) as Action) : []],
    ["Districts", DISTRICTS.filter((d) => d.id !== "city").map((d) => ({ kind: "district", id: d.id, block }))],
    ["Buildings", b.district ? BUILDINGS.map((x) => ({ kind: "building", id: x.id, block })) : []],
    ["Shape the land", [...TERRAIN_ACTIONS.map((x) => ({ kind: "terrain", id: x.id, block }) as Action), { kind: "dig", block }]],
    ["Remove", [{ kind: "demolish", block }]],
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
    : wait > 0 ? `🔧 Repairs start ${wait} mo after the fighting stops` : "🔧 Repairs wait for ⛏ minerals";
  return `<div class="neg">🔥 ${STAGE[st]} ${d}%: ${st === "ruined" ? "gives nothing" : `works at ${100 - d}%`}${d >= DAMAGE.noBuild ? ", nothing new goes up" : ""}</div><div class="zero">${fix}</div>`;
}

// ------------------------------------------------------------------ the block's card
function blockCard(s: GameState, i: number, power: string): string {
  const b = s.blocks[i];
  if (!b.district || b.holder) return "";
  const d = DISTRICT_BY_ID[b.district], L = levelOf(b), f = b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus] : undefined;
  const eco = economy(s), be = eco.blocks[i];
  const name = f ? f.name : isLandingSite(b) ? districtName(b) : b.district === "city" ? "City" : `${d.name} district`;
  // slots: what stands in each, a free deck, or the level that opens it
  const opens = (k: number) => { for (let l = L + 1; l <= maxOf(b); l++) if (slotsOf({ ...b, level: l }) > k) return l; return 0; };
  const most = slotsOf({ ...b, level: maxOf(b) });
  const slot = (id: string | null | undefined, k: number) => k >= slotsOf(b) ? `<span class="sl lock">🔒 L${opens(k)}</span>`
    : id ? `<span class="sl">${BUILDING_BY_ID[id]?.name ?? id}</span>` : `<span class="sl free">free slot</span>`;
  const syn = eco.synergies.filter((x) => x.a === i || x.b === i).map((x) => `${x.synergy.bad ? "⚠" : "✦"} ${x.synergy.name}${gainAt(x, i) ? ` ${gainAt(x, i)}` : ""}`);
  const credits = f?.credits ? f.credits * focusMult(b) : 0;
  const def = defenceText(defenceOf(b), d.fort ?? 0, Math.round((d.garrison ?? 0) * (b.district === "city" ? 1 : LEVELS.output[L] ?? 1)));
  return `<div class="card" style="--dc:${f?.color ?? d.color}">`
    + `<div class="ct"><span class="sw"></span><b>${name}</b><span title="Level ${L} of ${maxOf(b)}">${pips(L, maxOf(b))}</span>${power}</div>`
    + `<div class="cs">${SLOTS.slice(0, Math.max(1, most)).map((k, i) => slot(b[k], i)).join("")}</div>`
    + `<div class="cy">${be?.dark ? `<span class="ch neg">${(s.off ?? []).includes(i) ? "switched off" : "dark: no power"}</span>` : yieldChips(be?.yield, credits, be?.efficiency ?? 1) || `<span class="zero">no yield</span>`}</div>`
    + (damageOf(b) ? `<div class="cf">${damageLine(s, i)}</div>` : "")
    + (f ? `<div class="cf">✦ ${f.desc}${focusMult(b) > 1 ? ` <b>×${focusMult(b)}</b>` : ""}</div>` : "")
    + (syn.length ? `<div class="cf">${syn.join(" · ")}</div>` : "")
    + (def ? `<div class="cf">⚔ ${def}</div>` : "")
    + (isMilitary(b) && b.owned ? recruitLine(s, i) : "")
    + `</div>`;
}

/** A military district or Military City recruits armies (ground.ts recruit): the button, or the army training here. */
function recruitLine(s: GameState, i: number): string {
  const t = trainingOn(s, i), n = recruitSize(s, s.blocks[i]);
  if (t) return `<div class="cf">🪖 Army of ${n} training: ready in ${t.left} mo</div>`;
  const why = checkRecruit(s, i), cost = Object.entries(RECRUIT.cost).map(([k, v]) => `${v}${RES_SHORT[k as Resource]}`).join(" ");
  return `<div class="cf"><button data-recruit="${ui.colony}:${i}" ${why ? `disabled title="${why}"` : `title="${n} infantry (drafted from your pops when ready) and the colony's specialists form up here as troops: march them, or board them onto transports"`}>🪖 Recruit an army <small>${n} · ${cost} · ${RECRUIT.months} mo</small></button></div>`;
}

// ------------------------------------------------------------------ one choice
/** What the colony's month changes by once the action is done (goods and credits), for a state that can afford it. */
function delta(s: GameState, a: Action, why: string | null): { y: Yield; credits: number } | null {
  const base = why ? rich(s) : s, p = preview(base, a);
  if (!p) return null;
  const credits = a.kind === "focus" || a.kind === "upgrade" ? Math.round((economy(apply(base, a)).credits - economy(base).credits) * 10) / 10 : 0;
  return { y: p as Yield, credits };
}
const blockOf = (s: GameState, a: Action) => s.blocks["block" in a ? a.block : 0];
function title(s: GameState, a: Action): string {
  const b = blockOf(s, a);
  switch (a.kind) {
    case "deorbit": return `Scrap ${ORBITAL_BY_ID[s.orbit[a.block][a.layer]!].name} (half back)`;
    case "upgrade": return isLandingSite(b) ? `Unpack into a city L${nextLevel(b)}` : b.district === "city" ? `Grow city to L${levelOf(b) + 1}` : `Level up to L${levelOf(b) + 1}`;
    case "demolish": { const top = buildingsOn(b).at(-1); return top ? `Demolish ${BUILDING_BY_ID[top].name}` : "Demolish district"; }
    case "focus": return b.focus ? `Refocus: ${FOCUS_BY_ID[a.id].name}` : FOCUS_BY_ID[a.id].name;
    case "district": return a.id === "city" && !b.owned ? "Found a new city" : actionName(a);
    case "orbital": return ORBITAL_BY_ID[a.id].from ? `Upgrade to ${ORBITAL_BY_ID[a.id].name} <small>L${ORBITAL_BY_ID[a.id].level}</small>` : actionName(a);
    default: return actionName(a);
  }
}
function itemHtml(s: GameState, a: Action, k: number, why: string | null) {
  const time = buildTime(s, a), wait = time ? buildEtas(s).next : 0;
  const dl = delta(s, a, why);
  const chips = dl ? yieldChips(Object.fromEntries(OUTPUTS.map((r) => [r, dl.y[r as keyof Yield] ?? 0])) as Yield, dl.credits) : "";
  const timeText = time ? `⏱${time}${wait ? `+${wait}` : ""}` : "";
  const b = blockOf(s, a);
  const links = s.phase === "colony" ? linkChips(why ? rich(s) : s, a) : "";
  const perk = a.kind === "upgrade" && b.district ? `<small class="mp">${pips(levelOf(b), maxOf(b), true)} ${levelPerk(isLandingSite(b) ? "lander" : b.district, nextLevel(b))}</small>` : "";
  return `<button class="mi ${why ? "off" : ""}${a.kind === "upgrade" ? " lvup" : ""}" data-mi="${k}">`
    + `<span class="mh"><span class="mn">${title(s, a)}</span><span class="mc">${costChips(costOf(s, a))}${timeText ? `<span class="ch tm">${timeText}</span>` : ""}</span></span>`
    + perk + (chips ? `<small class="md">${chips}</small>` : "") + (links ? `<small class="md">${links}</small>` : "")
    + `${why ? `<small class="why">✗ ${why}</small>` : ""}</button>`;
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
  let head = title(s, a), desc = "", own = "";
  switch (a.kind) {
    case "district": { const d = DISTRICT_BY_ID[a.id]; own = effectRows({ add: d.yield }); desc = d.garrison || d.fort ? `Holds ${d.garrison ?? 0} more infantry; ${d.fort ?? 0} month longer to take` : ""; break; }
    case "building": {
      const x = BUILDING_BY_ID[a.id], hb = b.district ? heightBonus(b, a.id, s.techs, s.climate) : null;
      desc = x.desc; own = effectRows(x.effect);
      // what the height of this very block adds (a Wind Turbine's wind)
      if (hb) own += row(`⛰ Height ${b.height}`, yieldChips(hb) || `<span class="ch">nothing at sea level</span>`);
      break;
    }
    case "focus": { const f = FOCUS_BY_ID[a.id], k = focusMult(b); desc = f.desc + (k > 1 ? ` (×${k} at L${LEVELS.perk})` : ""); own = effectRows(f.effect, (f.credits ?? 0)); break; }
    case "orbital": { const o = ORBITAL_BY_ID[a.id]; desc = o.desc ?? ""; own = effectRows(o.effect); break; }
    case "terrain": desc = TERRAIN_ACTIONS.find((x) => x.id === a.id)!.desc; break;
    case "upgrade": head = `${title(s, a)}`; break;
  }
  let html = `<div class="th"><b>${head}</b></div>`;
  if (desc) html += `<div class="tl">${desc}</div>`;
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
    const o = s.orbit[t.block], cap = launchCapacity(s);
    const slots = ([1, 0] as const).map((l) => `${l === t.level ? "<b>" : ""}${layerName(l, true)}: ${o[l] ? `${ORBITAL_BY_ID[o[l]!].name}${ORBITAL_BY_ID[o[l]!].level > 1 ? ` L${ORBITAL_BY_ID[o[l]!].level}` : ""}` : "free"}${l === t.level ? "</b>" : ""}`).join(" · ");
    const here = o[t.level] ? economy(s).orbit[t.block]?.[t.level] : null;
    return `<h4>${layerName(t.level)} over block ${t.block + 1} <small>lane with block ${mateOf(n, t.block) + 1}</small></h4>`
      + `<div class="mz">${slots}</div>${here ? `<div class="cy">${yieldChips(here.yield)}</div>` : ""}<div class="mz">Paid from orbit 🛰 (launch ⬆${cap.up}/mo) · ${layerDesc(t.level)}</div>`;
  }
  const bits = b.vision === 0 ? ["unknown ground: survey it from high orbit (your cities also see 1 block past their reach)"] : [TERRAIN_BY_ID[b.terrain].name + (b.height ? ` h${b.height}` : ""),
    ...(blockClimate(s, b) ? [blockClimate(s, b)] : []), b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "underground unknown"];
  const tr = TERRAIN_BY_ID[b.terrain];
  const feature = b.vision === 0 ? "" : [tr.blocker ? `${tr.blocker}.` : "", b.terrain === "ruins" && b.vision >= 2 ? `Excavating finds ${ruinFind(s.seed, t.block).text}.` : b.terrain === "ruins" ? "A deep scan shows what excavating would find." : "",
    b.owned && !b.district ? (tr.keep ?? []).filter((k) => !k.tech || s.techs.includes(k.tech)).map((k) => `${k.desc}.`).join(" ") : ""].filter(Boolean).join(" ");
  const art = tileArt(t.block), pw = powerSwitch(s, t.block), card = blockCard(s, t.block, pw.button);
  return `<div class="mhead">${art ? `<img class="tileart" src="${art}" alt="">` : ""}<div><h4>Block ${t.block + 1} <small>${b.owned ? "yours" : "outside your borders"}</small></h4><div class="mz">${bits.join(" · ")}</div>`
    + (feature ? `<div class="mz feat">${feature}</div>` : "") + card + (card ? "" : damageLine(s, t.block)) + `</div></div>` + (card ? "" : pw.row);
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
  let any = false;
  for (const [group, acts] of candidates(s, t)) {
    const rows = acts.map((a) => {
      const why = check(s, a);
      if (why) { const base = check(rich(s), a); if (base && !fixable(base)) return ""; if (!fixable(why)) return ""; }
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
