// Tooltips for the top bar: each resource chip shows its last two years as a pixel graph and where this month's
// change comes from; pops and credits get the same treatment. Numbers first, one line per source.

import { bandAt, nextShift, seaState, shiftSoon, tempAt, warmLoad, worldLoad } from "../rules/climate.ts";
import { CLIMATE } from "../rules/data.ts";
import type { Climate } from "../rules/types.ts";
import { baseYield, districtName, bodyOfClass, CLASS_BY_ID, coreLeft, coreMax, coreRegen, coreRichness, coreStage, fadeOf, BUILDING_BY_ID, economy, heatOf, isTap, ORBITAL_BY_ID, popGrowth, quakeChance, tapFactor, TERRAIN_BY_ID } from "../rules/engine.ts";
import { CORE } from "../rules/data.ts";
import type { Economy } from "../rules/engine.ts";
import type { GameState, Resource } from "../rules/types.ts";
import { HAPPY } from "../rules/data.ts";
import { othersOn, sideName } from "../rules/empire.ts";
import { happiness, unrestLine } from "../rules/pops.ts";
import { historyOf, HISTORY_MONTHS } from "./history.ts";
import { ui } from "./state.ts";
import { tipProvider } from "./tip.ts";
import { planetOf } from "../rules/galaxy.ts";
import { fmt, moodFace, RES_COLOR, RES_NAME, RES_SHORT, signed } from "./util.ts";

const BAR = 4, GAP = 1, H = 28;
/** A pixel bar graph of `vals` (oldest first), with an optional second series drawn as a stepped line on the same scale. */
export function spark(vals: number[], color: string, line?: number[], lineColor = "#9aa3c7"): string {
  if (vals.length < 2) return `<div class="spark-empty">graph fills in as months pass</div>`;
  const max = Math.max(1, ...vals, ...(line ?? []));
  const w = HISTORY_MONTHS + 1, W = w * (BAR + GAP);
  const y = (v: number) => H - Math.max(v > 0 ? 1 : 0, Math.round((Math.max(0, v) / max) * H));
  const x0 = (w - vals.length) * (BAR + GAP);
  let out = "";
  vals.forEach((v, i) => {
    const x = x0 + i * (BAR + GAP), top = y(v);
    out += v <= 0 ? `<rect x="${x}" y="${H - 1}" width="${BAR}" height="1" fill="#ff6b6b"/>` : `<rect x="${x}" y="${top}" width="${BAR}" height="${H - top}" fill="${color}" fill-opacity="${i === vals.length - 1 ? 1 : 0.7}"/>`;
  });
  line?.forEach((v, i) => { out += `<rect x="${x0 + i * (BAR + GAP)}" y="${Math.min(H - 2, y(v))}" width="${BAR + GAP}" height="2" fill="${lineColor}"/>`; });
  return `<div class="spark"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">${out}</svg>`
    + `<span class="ax"><span>${fmt(max)}</span><span>${vals.length - 1} mo</span></span></div>`;
}

/** The colony the bar shows: the viewed one, or your own while you look at a rival's planet. */
function barColony(): { planet: number | null; state: GameState } {
  if (!ui.foreign) return { planet: ui.colony, state: ui.state };
  const c = ui.empire.colonies.find((x) => x.state.phase === "colony");
  return c ? { planet: c.planet, state: c.state } : { planet: ui.colony, state: ui.state };
}

type Row = { name: string; v: number; n: number };
function rows(list: Row[], top = 6): string {
  const shown = list.filter((r) => Math.abs(r.v) >= 0.05).sort((a, b) => b.v - a.v);
  const keep = shown.length > top + 1 ? shown.slice(0, top) : shown;
  const rest = shown.slice(keep.length).reduce((t, r) => t + r.v, 0);
  const all = rest ? [...keep, { name: "Other", v: rest, n: 1 }] : keep;
  return all.map((r) => `<div class="tr"><span>${r.name}${r.n > 1 ? ` <span class="zero">×${r.n}</span>` : ""}</span>${signed(r.v)}</div>`).join("");
}
function add(m: Map<string, Row>, name: string, v: number) {
  if (Math.abs(v) < 0.005) return;
  const r = m.get(name) ?? { name, v: 0, n: 0 };
  r.v += v; r.n += 1; m.set(name, r);
}

/** Where a resource's monthly change comes from: [surface rows, orbit rows]. Launches are what's left over. */
function sources(k: Resource, eco: Economy, s: GameState): [Row[], Row[]] {
  const surf = new Map<string, Row>(), orb = new Map<string, Row>();
  s.blocks.forEach((b, i) => {
    const v = eco.blocks[i]?.yield[k] ?? 0;
    const name = b.district ? districtName(b) : b.building ? BUILDING_BY_ID[b.building].name : TERRAIN_BY_ID[b.terrain].name;
    add(surf, name, v);
  });
  eco.orbit.forEach((stack, block) => stack.forEach((e, level) => {
    const id = s.orbit[block][level];
    if (e && id) add(k === "research" ? surf : orb, ORBITAL_BY_ID[id].name, e.yield[k] ?? 0);
  }));
  add(surf, "Colony", (baseYield(s) as Partial<Record<Resource, number>>)[k] ?? 0);
  if (k === "food") { add(surf, "Pops eat", -eco.upkeep.pops); add(surf, "Troops eat", -eco.upkeep.troops); }
  const sum = (m: Map<string, Row>) => [...m.values()].reduce((t, r) => t + r.v, 0);
  const ls = eco.net[k] - sum(surf), lo = eco.orbitNet[k] - sum(orb);
  if (Math.abs(ls) >= 0.05) surf.set("Launches", { name: ls < 0 ? "Launched up" : "Landed", v: ls, n: 1 });
  if (Math.abs(lo) >= 0.05) orb.set("Launches", { name: lo > 0 ? "Launched up" : "Sent down", v: lo, n: 1 });
  return [[...surf.values()], [...orb.values()]];
}

function resTip(k: Resource): string {
  const { planet, state: s } = barColony(), eco = economy(s), h = historyOf(planet);
  const landed = s.phase === "colony", orbit = landed && k !== "research";
  const head = `<div class="th"><span>${RES_SHORT[k]} ${RES_NAME[k]}</span><span><b>${fmt(s.stock[k])}</b> ${signed(eco.net[k])}/mo</span></div>`;
  const graph = spark(h.map((x) => x.stock[k]), RES_COLOR[k], orbit ? h.map((x) => x.orbit[k]) : undefined);
  const [surf, orb] = sources(k, eco, s);
  const short = eco.shortages.includes(k) ? `<div class="neg">Running out: users work at half</div>` : "";
  const orbitPart = orbit ? `<div class="th sub"><span>🛰 Orbit <span class="sw"></span></span><span><b>${fmt(s.orbitStock[k])}</b> ${signed(eco.orbitNet[k])}/mo</span></div>${rows(orb)}`
    + (eco.orbitShortages.includes(k) ? `<div class="neg">Orbit is short</div>` : "") : "";
  return head + graph + rows(surf) + short + orbitPart;
}

function popsTip(): string {
  const { planet, state: s } = barColony(), eco = economy(s), g = popGrowth(s, eco), h = historyOf(planet);
  return `<div class="th"><span>👥 Pops</span><span><b>${fmt(eco.pops)}</b>${g.change ? ` ${signed(g.change)}/mo` : ""}</span></div>`
    + spark(h.map((x) => x.pops), "#ffd36b")
    + `<div class="tr"><span>Housing</span><span>${eco.housing}</span></div>`
    + `<div class="tr"><span>Jobs</span><span>${fmt(eco.workersDemand)}</span></div>`
    + `<div class="tr"><span>Staffed</span><span class="${eco.staffing < 1 ? "neg" : ""}">${Math.round(eco.staffing * 100)}%</span></div>`
    + `<div class="tr"><span>Eat</span><span>${fmt(eco.upkeep.pops)} 🌾</span></div>`
    + (g.why && g.why !== "growing" ? `<div class="zero">${g.why}</div>` : "");
}

/** Happiness: what adds and takes away, unrest, and how the neighbours on this planet feel (pops drift to the happier). */
function moodTip(): string {
  const { planet, state: s } = barColony(), h = happiness(s), u = s.unrest ?? 0, line = unrestLine(h);
  const why = h.why.map((w) => `<div class="tr"><span>${w.what}</span>${signed(w.pts)}</div>`).join("");
  const others = planet === null ? [] : othersOn(ui.empire, planet).filter((o) => o.state.phase === "colony");
  const near = others.map((o) => { const v = happiness(o.state).value; return `<div class="tr"><span>${sideName(o.by).replace(/^the /, "")}</span><span>${moodFace(v)} ${v}${v > h.value + HAPPY.drift ? ` <span class="neg">pops leave for them</span>` : v < h.value - HAPPY.drift ? ` <span class="pos">their pops come here</span>` : ""}</span></div>`; }).join("");
  return `<div class="th"><span>${moodFace(h.value)} Happiness</span><span><b>${h.value}</b>/100</span></div>`
    + (h.target !== h.value ? `<div class="zero">Heading for ${h.target}, ${HAPPY.ease} a month</div>` : "")
    + `<div class="tr"><span>Base</span><span>${HAPPY.base}</span></div>` + why
    + (h.order ? `<div class="tr"><span>⚔ Troops keep order</span><span>unrest only below ${line}</span></div>` : "")
    + (u > 0 ? `<div class="neg">Unrest ${Math.round(u * 100)}%: jobs ${Math.round(HAPPY.slow * u * 100)}% slower${u >= 1 && others.length ? ", a city may revolt" : ""}</div>`
      : h.value < line ? `<div class="neg">Below ${line}: unrest is building</div>`
      : h.value < HAPPY.unrestBelow ? `<div class="zero">Held down by the troops: more troops a pop, more order</div>` : "")
    + (near ? `<div class="th sub"><span>Neighbours here</span></div>` + near : "");
}

function creditsTip(): string {
  const h = historyOf(barColony().planet), c = ui.empire.credits;
  const d = h.length >= 2 ? h[h.length - 1].credits - h[h.length - 2].credits : 0;
  const markets = ui.empire.colonies.reduce((t, x) => t + (x.state.phase === "colony" ? economy(x.state).credits : 0), 0);
  return `<div class="th"><span>💰 Credits</span><span><b>${fmt(c)}</b>${d ? ` ${signed(d)} last mo` : ""}</span></div>` + spark(h.map((x) => x.credits), "#ffd36b")
    + (markets ? `<div class="pos">Market Cities: +${fmt(markets)} 💰/mo</div>` : "");
}

/** The grid: what makes and draws power, the batteries' last two years, and what went dark. */
function powerTip(): string {
  const { planet, state: s } = barColony(), eco = economy(s), p = eco.power, h = historyOf(planet);
  const list = new Map<string, Row>();
  s.blocks.forEach((b, i) => {
    const v = eco.blocks[i]?.yield.energy ?? 0;
    add(list, b.district ? districtName(b) : b.building ? BUILDING_BY_ID[b.building].name : TERRAIN_BY_ID[b.terrain].name, v);
  });
  eco.orbit.forEach((stack, block) => stack.forEach((e, level) => {
    const id = s.orbit[block][level];
    if (e && id) add(list, ORBITAL_BY_ID[id].name, e.yield.energy ?? 0);
  }));
  const counted = [...list.values()].reduce((t, r) => t + r.v, 0), base = p.supply - p.load - counted;
  if (Math.abs(base) >= 0.05) list.set("Colony", { name: "Colony", v: base, n: 1 });
  if (p.launch) list.set("Launches", { name: "Launches", v: -p.launch, n: 1 });
  return `<div class="th"><span>⚡ Power</span><span><b>${fmt(p.supply)}</b> made · <b>${fmt(p.load + p.launch)}</b> used</span></div>`
    + `<div class="th sub"><span>🔋 Batteries</span><span><b>${fmt(p.charge)}</b>/${p.capacity} ${signed(p.net)}/mo</span></div>`
    + spark(h.map((x) => x.charge), "#ffe066")
    + rows([...list.values()], 7)
    + (p.shed.length ? `<div class="neg">${p.shed.length} block${p.shed.length > 1 ? "s" : ""} dark: not enough power</div>` : "")
    + (p.flare ? `<div class="neg">Solar flare: generators at half</div>` : "")
    + (p.sold ? `<div class="pos">Selling spare power: +${fmt(p.sold)} 💰/mo</div>` : "");
}

/** The middle of the planet: which world this is, then its molten core (if it has one to speak of). */
function middleTip(): string {
  const s = ui.state, cls = CLASS_BY_ID[s.planetClass], ring = bodyOfClass(s.planetClass) === "ring";
  const name = ui.colony !== null ? planetOf(ui.empire.galaxy, ui.colony)?.name ?? cls.name : cls.name;
  const eco = s.phase === "colony" && !ui.foreign ? economy(s) : null;
  return `<div class="th"><span>${name}</span><span>${cls.name}</span></div>`
    + `<div class="tr"><span>${ring ? "Segments" : "Blocks"}</span><span>${s.blocks.length}</span></div>`
    + (s.phase === "orbit" && s.ship && !ui.foreign ? `<div class="tr"><span>Colony ship battery</span><span>${Math.floor(s.ship.battery)}🔋</span></div>` : "")
    + (eco ? `<div class="tr"><span>Synergies active</span><span>${eco.synergies.length + eco.orbitSynergies.length}</span></div>` : "")
    + (s.climate ? `<div class="tsep"></div>${climateTip(s.climate)}` : "")
    + (s.phase === "colony" && !ui.foreign && coreMax(s) ? `<div class="tsep"></div>${coreTip()}` : "");
}

/** The world's climate: warmth, air and sea, and what each height is like (climate.ts). */
function climateTip(c: Climate): string {
  const sea = seaState(c);
  const heights = [0, 1, 2, 3].filter((h) => h >= c.sea || h === 3).map((h) => {
    const band = bandAt(c, h);
    return `<div class="tr"><span>Height ${h}</span><span class="${band === "mild" ? "pos" : band === "scorched" || band === "frozen" ? "neg" : ""}">${CLIMATE.bandName[band]} ${Math.round(tempAt(c, h))}°</span></div>`;
  }).join("");
  const s = ui.state, mine = warmLoad(s), all = worldLoad(s), soon = shiftSoon(s), shift = nextShift(c);
  const warming = (c.warm ?? 0) >= 0.05 || all > 0
    ? `<div class="tr"><span>Warmed</span><span class="${(c.warm ?? 0) >= 0.05 ? "neg" : ""}">+${fmt(c.warm ?? 0)}° (settles at +${fmt(all / CLIMATE.cool)}°)</span></div>`
      + `<div class="tr"><span>Your industry, plants, taps</span><span>+${fmt(mine * 100)}°/100 mo</span></div>`
      + (all - mine > 0.00005 ? `<div class="tr"><span>Others on this world</span><span class="neg">+${fmt((all - mine) * 100)}°/100 mo</span></div>` : "")
      + (shift ? `<div class="${soon ? "neg" : "mz"}">At +${fmt(shift.at)}° ${shift.what}${soon ? `: in about ${soon.months} months` : ""}</div>` : "")
    : "";
  return `<div class="th"><span>Climate</span><span><b>${Math.round(c.temp + (c.warm ?? 0))}°</b> · ${CLIMATE.atmo[c.atmo].name.toLowerCase()}</span></div>`
    + `<div class="tr"><span>Sea</span><span>${sea === "steam" ? "boiled off: salt flats" : sea === "ice" ? `frozen into an ice shelf, level ${c.sea}` : `level ${c.sea}: lower ground is sea`}</span></div>`
    + heights + warming
    + `<div class="mz">Scorched ground takes buried cities, frozen ground greenhouses: both need power. Each level up is ${CLIMATE.lapse}° colder.</div>`;
}

/** The molten core (the middle of the planet): heat left, who draws on it, how long it lasts, and what cooling does. */
function coreTip(): string {
  const s = ui.state, max = coreMax(s), left = coreLeft(s), heat = heatOf(s), stage = coreStage(heat);
  const dark = new Set(economy(s).power.dark);
  const mine = s.blocks.filter((b, i) => isTap(b) && !b.holder && !dark.has(i)).length;
  const theirs = s.blocks.filter((b) => isTap(b) && b.holder).length;
  const draw = (mine + theirs) * CORE.tapDrain - coreRegen(s);
  const months = draw > 0 && left > 0 ? Math.ceil(left / draw) : 0;
  const q = quakeChance(mine + theirs, heat);
  return `<div class="th"><span>🌋 Molten core</span><span><b>${Math.round(left)}</b>/${max} heat</span></div>`
    + `<div class="tr"><span>Your Core Taps</span><span>${mine ? `${mine} · −${fmt(mine * CORE.tapDrain)}/mo` : "none"}</span></div>`
    + (theirs ? `<div class="tr"><span>Others' taps on this planet</span><span class="neg">${theirs} · −${fmt(theirs * CORE.tapDrain)}/mo</span></div>` : "")
    + (coreRegen(s) ? `<div class="tr"><span>Tidal heating</span><span class="pos">+${fmt(coreRegen(s))}/mo</span></div>` : "")
    + (months ? `<div class="tr"><span>Cold in</span><span>${months} mo</span></div>` : "")
    + (heat > 0 && heat >= fadeOf(s.techs) ? `<div class="pos">Hot: taps at ${Math.round(tapFactor(heat, s.techs, coreRichness(s)) * 100)}%, easing off until ${Math.round(fadeOf(s.techs) * 100)}%${q ? `; ${Math.round(q * 100)}% a month of a quake near a tap` : ""}</div>`
      : stage !== "cold" ? `<div class="neg">Cooling: taps at ${Math.round(tapFactor(heat, s.techs, coreRichness(s)) * 100)}%${q ? `, ${Math.round(q * 100)}% a month of a quake near a tap` : ""}</div>`
      : `<div class="neg">Cold: taps give nothing; volcanoes and vents are dead</div>`);
}

tipProvider({
  match: (el) => el.closest("[data-tipk]"),
  html: (a) => {
    const k = a.getAttribute("data-tipk")!;
    if (k === "pops") return barColony().state.phase === "colony" ? popsTip() : "";
    if (k === "mood") return barColony().state.phase === "colony" ? moodTip() : "";
    if (k === "power") return barColony().state.phase === "colony" ? powerTip() : "";
    if (k === "credits") return creditsTip();
    if (k === "core") return middleTip();
    return k in RES_NAME ? resTip(k as Resource) : "";
  },
  delay: 120,
});
