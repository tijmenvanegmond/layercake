// The top bar on the system map with no planet picked: what this system holds in orbit. Orbital goods belong to the
// whole system (every colony's depot, logistics.ts), so the bar sums the depots, the cargo flying between them and
// their monthly change, and how full each good is against the depots' shares for it. Research is the empire's.

import { depotTarget, economy, LIFTABLE, shownGoods } from "../rules/engine.ts";
import { banked } from "../rules/research.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { colonyView, systemOrbit } from "../rules/logistics.ts";
import type { Empire } from "../rules/empire.ts";
import type { Colony } from "../rules/factions.ts";
import type { Resource } from "../rules/types.ts";
import { historyOf } from "./history.ts";
import { spark } from "./restip.ts";
import { ui } from "./state.ts";
import { tipProvider } from "./tip.ts";
import { fmt, RES_COLOR, RES_NAME, RES_SHORT, signed } from "./util.ts";

/** Your landed colonies in a system. */
const landedIn = (e: Empire, s: number) => e.colonies.filter((c) => c.state.phase === "colony" && sysOf(c.planet) === s);
const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";

/** The system's orbit, summed: per good what is held (plus in flight), its change this month, and whether a depot is short. */
function sysStock(s: number) {
  const o = systemOrbit(ui.empire, s), here = landedIn(ui.empire, s);
  const ecos = here.map((c) => ({ c, eco: economy(colonyView(ui.empire, c)) }));
  const net = (k: Resource) => ecos.reduce((t, x) => t + x.eco.orbitNet[k], 0);
  const short = (k: Resource) => ecos.some((x) => x.eco.orbitShortages.includes(k));
  return { o, ecos, net, short };
}

/** The system's room for a good: each depot's share of its capacity (Freight tab shares), added up. */
const roomFor = (here: Colony[], k: Resource) => here.reduce((t, c) => t + depotTarget(c.state, k), 0);
const pct = (v: number, of: number) => (of > 0 ? Math.round((v / of) * 100) : 0);

/** The bar's chips for system `s`, or "" when you have no depot there (the bar then shows what it always did). */
export function sysBarChips(s: number): string {
  const here = landedIn(ui.empire, s);
  if (!here.length) return "";
  const { o, net, short } = sysStock(s);
  const goods = LIFTABLE.filter((k) => here.some((c) => shownGoods(c.state).includes(k))).map((k) => {
    const n = net(k), v = o.held[k] + o.moving[k], room = roomFor(here, k), f = pct(v, room);
    return `<span class="res ${short(k) ? "short" : ""}" data-tipo="${k}">${RES_SHORT[k]}<span class="v"><span><b>${fmt(v)}</b>`
      + ` <span class="d">${Math.abs(n) >= 0.05 ? signed(n) : ""}</span></span><span class="orb fill ${f > 100 ? "short" : ""}"><span class="fbar"><span style="width:${Math.min(100, f)}%"></span></span>${f}%</span></span></span>`;
  }).join("");
  return goods + researchChip();
}

/** Research is pooled across the empire (research.ts): banked in the colonies' stock, spent on the queue. */
const researchMade = () => ui.empire.colonies.filter((c) => c.state.phase === "colony")
  .map((c) => ({ c, v: Math.max(0, economy(colonyView(ui.empire, c)).net.research) }));
function researchChip(): string {
  const made = researchMade().reduce((t, x) => t + x.v, 0);
  return `<span class="res" data-tipo="research">${RES_SHORT.research}<span class="v"><span><b>${fmt(banked(ui.empire))}</b> <span class="d">${made >= 0.05 ? `+${fmt(made)}` : ""}</span></span><span class="orb">empire</span></span></span>`;
}

// ------------------------------------------------------------------ tooltips

/** The system's orbit stock of one good: two years summed over the depots here, then each depot. */
function goodTip(k: Resource): string {
  const s = ui.at, { o, ecos, net, short } = sysStock(s);
  // each colony keeps its own history; line them up by their latest month and add them
  const hs = ecos.map((x) => historyOf(x.c.planet)), len = Math.max(0, ...hs.map((h) => h.length));
  const sum = Array.from({ length: len }, (_, i) => hs.reduce((t, h) => t + (h[h.length - len + i]?.orbit[k] ?? 0), 0));
  const rows = ecos.map(({ c, eco }) => `<div class="tr"><span>${pname(c.planet)}${eco.orbitShortages.includes(k) ? ` <span class="neg">short</span>` : ""}</span>`
    + `<span style="white-space:nowrap">${fmt(c.state.orbitStock[k])}/${fmt(depotTarget(c.state, k))} ${Math.abs(eco.orbitNet[k]) >= 0.05 ? signed(eco.orbitNet[k]) : ""}</span></div>`).join("");
  const room = roomFor(ecos.map((x) => x.c), k);
  return `<div class="th"><span>🛰 ${RES_SHORT[k]} ${RES_NAME[k]} in orbit</span><span><b>${fmt(o.held[k] + o.moving[k])}</b>/${fmt(room)} ${signed(net(k))}/mo</span></div>`
    + spark(sum, RES_COLOR[k]) + rows
    + (o.moving[k] >= 1 ? `<div class="tr"><span>🚚 In flight between depots</span><span>${fmt(o.moving[k])}</span></div>` : "")
    + (short(k) ? `<div class="neg">A depot here is short</div>` : "")
    + `<div class="zero">Shared by the whole system: freighters bring it where it is used. Room is each depot's share for it (Freight tab)</div>`;
}

function researchTip(): string {
  const list = researchMade(), made = list.reduce((t, x) => t + x.v, 0);
  return `<div class="th"><span>${RES_SHORT.research} Research</span><span><b>${fmt(banked(ui.empire))}</b> banked +${fmt(made)}/mo</span></div>`
    + list.filter((x) => x.v >= 0.05).sort((a, b) => b.v - a.v).map((x) => `<div class="tr"><span>${pname(x.c.planet)}</span><span>+${fmt(x.v)}</span></div>`).join("")
    + `<div class="zero">Pooled by every colony and spent on the research queue</div>`;
}

tipProvider({
  match: (el) => el.closest("[data-tipo]"),
  html: (a) => {
    const k = a.getAttribute("data-tipo")!;
    if (k === "research") return researchTip();
    return (LIFTABLE as readonly string[]).includes(k) ? goodTip(k as Resource) : "";
  },
  delay: 120,
});
