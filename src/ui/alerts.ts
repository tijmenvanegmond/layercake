// One place for what needs you: shortages, stalled builds, idle research, enemy fleets. Each alert says where to go,
// and clicking it takes you there. Worked out once per empire change (the empire object is replaced on every change).
import { armed, RIVAL_BY_ID } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import { economy, levelOf } from "../rules/engine.ts";
import { LEVELS } from "../rules/data.ts";
import { planetOf, sysOf } from "../rules/galaxy.ts";
import { colonyView, deliveriesTo, larder } from "../rules/logistics.ts";
import { shipsOf } from "../rules/navy.ts";
import type { NewsTopic, Resource } from "../rules/types.ts";
import type { Place } from "./fx.ts";

export type Alert = {
  kind: "bad" | "warn" | "info";
  text: string;
  topic: NewsTopic;
  /** Where clicking takes you. */
  go: Place;
};

let memo: { e: Empire; list: Alert[] } | null = null;

export function alerts(e: Empire): Alert[] {
  if (memo?.e === e) return memo.list;
  const list: Alert[] = [];
  const name = (p: number) => planetOf(e.galaxy, p)?.name ?? "?";
  for (const c of e.colonies) {
    if (c.state.phase !== "colony") continue;
    const s = colonyView(e, c), eco = economy(s), at = name(c.planet);
    if (s.blockaded) list.push({ kind: "bad", text: `${at} is blockaded`, topic: "war", go: { planet: c.planet, tab: "colony" } });
    // troops in the field: warned while there is still time to do something about it
    const l = s.stacks?.length ? larder(e, c.planet) : null, troops = !!l && (l.hungry || l.months < 12);
    if (troops) list.push({ kind: l.hungry || l.months < 6 ? "bad" : "warn", text: `${at}: 🌾 ${l.hungry ? "troops are starving" : `troops' food runs out in ${l.months} mo`}${l.next ? `, more lands in ${l.next} mo` : ""}${l.why ? `. ${l.why}` : ""}`, topic: "war", go: { planet: c.planet, tab: "military" } });
    // (a foothold is its troops: that one line says it)
    const quiet = troops && s.beachhead;
    if (!quiet && eco.shortages.includes("food")) list.push({ kind: "bad", text: `${at} is starving`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    else if (!quiet && eco.net.food < 0 && s.stock.food / -eco.net.food < 12)
      list.push({ kind: "warn", text: `${at}: 🌾 food runs out in ${Math.floor(s.stock.food / -eco.net.food)} mo`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    const p = eco.power;
    if (p.shed.length) list.push({ kind: "bad", text: `${at}: ⚡ power short, ${p.shed.length} dark`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    else if (p.supply < p.load && p.charge / (p.load - p.supply) < 6) list.push({ kind: "warn", text: `${at}: ⚡ batteries run flat in ${Math.floor(p.charge / (p.load - p.supply))} mo`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    for (const r of eco.shortages) if (r !== "food") list.push({ kind: "bad", text: `${at}: out of ${r}`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    const cap = Object.keys(eco.launch.short.capacity);
    if (cap.length) list.push({ kind: "warn", text: `${at}: launches can't keep up`, topic: "ships", go: { planet: c.planet, tab: "logistics" } });
    const coming = deliveriesTo(e, c.planet);
    const stuck = s.queue.find((o) => Object.entries(o.waiting ?? {}).some(([r, v]) => (v ?? 0) > 0 && s.stock[r as Resource] < 1 && !coming.some((f) => f.cargo?.resource === r)));
    if (stuck) list.push({ kind: "warn", text: `${at}: a build waits for goods`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
    // cities from before level 3 was a choice, and ones taken from others
    const pick = s.blocks.findIndex((b, i) => b.owned && !b.holder && b.district === "city" && !b.focus && levelOf(b) >= LEVELS.focus && !s.queue.some((o) => o.action.kind === "focus" && o.action.block === i));
    if (pick >= 0) list.push({ kind: "warn", text: `${at}: a city can pick its specialization (free)`, topic: "worlds", go: { planet: c.planet, block: pick } });
    if (!s.queue.length) list.push({ kind: "info", text: `${at}: builder idle`, topic: "worlds", go: { planet: c.planet, tab: "colony" } });
  }
  if (e.colonies.some((c) => c.state.phase === "colony") && !e.research?.queue.length) list.push({ kind: "warn", text: "🔬 Nothing being researched", topic: "research", go: { research: true } });
  // enemy warships in a system where you have a colony
  const homes = new Set(e.colonies.map((c) => sysOf(c.planet)));
  for (const r of e.rivals) {
    if (!r.war) continue;
    const there = new Set(r.warships.filter((w) => armed(w) && w.to === undefined && homes.has(w.at)).map((w) => w.at));
    for (const sys of there) list.push({ kind: "bad", text: `⚔ ${RIVAL_BY_ID[r.id].name} fleet at ${e.galaxy.systems[sys].name}`, topic: "war", go: { sys } });
  }
  for (const f of e.navy) if (f.repairing && shipsOf(e.warships, f.id).length) list.push({ kind: "info", text: `⚔ ${f.name} is pulling back to repair`, topic: "war", go: { fleet: f.id } });
  const rank = { bad: 0, warn: 1, info: 2 };
  list.sort((a, b) => rank[a.kind] - rank[b.kind]);
  memo = { e, list };
  return list;
}
