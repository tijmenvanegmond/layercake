// Raids on freighters (Tijmen 2026-12-25: freighters by the same rules as every ship). A freighter flying is as safe as any
// ship under way; where it loads and where it unloads it is in orbit, and enemy warships over that planet go for it. Each
// catches one a month, the fullest first, unless a warship or a defence platform of the freighter's side there keeps it
// busy: so a fleet over a depot is its escort. A raided freighter drops its cargo as debris, limps home and is out for
// repairs (RAID.repair); it is never lost. Armoured classes shrug raiders off. A blockaded depot sends nothing at all
// (logistics.ts), so raids are what a few ships do to trade, and to what was already on its way when a fleet turns up.
import { RAID } from "./data.ts";
import { addDebris } from "./debris.ts";
import { factionOf, patchFaction, sides } from "./factions.ts";
import type { Empire, Flight } from "./factions.ts";
import { planetOf, sysOf, travelTime } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { hullDef } from "./logistics.ts";
import { enemiesOf } from "./ties.ts";
import { PLAYER } from "./trade.ts";
import type { LogEntry, Resource } from "./types.ts";
import { armed, fleetTime, flying, jumping, overPlanet, platformsOf } from "./war.ts";
import type { Warship } from "./war.ts";

/** The planet a loaded freighter is in orbit of as this month begins: where it loaded last month (or charges a jump),
 *  or where it is about to unload; null while it flies. */
export function berthOf(f: Flight, month: number): number | null {
  if (!f.cargo) return null;
  if (f.arrive <= month) return f.to;
  return f.depart === month - 1 || (f.jump && f.depart < month) ? f.from : null;
}
const count = (ps: number[]) => { const n = new Map<number, number>(); for (const p of ps) n.set(p, (n.get(p) ?? 0) + 1); return n; };
const gunsOver = (ws: readonly Warship[]) => count(ws.filter((w) => armed(w) && !flying(w)).map(overPlanet));

/** The month's raids on every side's freighters, before the ones arriving unload. `raids` keeps them for the maps. */
export function raidMonth(e: Empire, news: LogEntry[]): Empire {
  const { raids: _old, ...rest } = e;
  let next: Empire = rest;
  const raids: NonNullable<Empire["raids"]> = [], name = (p: number) => planetOf(e.galaxy, p)?.name ?? "?";
  for (const id of sides(e)) {
    const foes = enemiesOf(e, id), side = factionOf(e, id)!;
    if (!foes.length || !side.fleet.length) continue;
    const theirs = foes.map((x) => ({ x, n: gunsOver(factionOf(e, x)!.warships) })).filter(({ n }) => n.size);
    if (!theirs.length) continue;
    const guard = gunsOver(side.warships), posts = count(platformsOf(side.colonies).map(overPlanet)), hulls = new Map(side.hulls.map((h) => [h.id, h]));
    const prey = new Map<number, Flight[]>();
    for (const f of side.fleet) {
      const p = berthOf(f, e.month), h = f.hull === undefined ? undefined : hulls.get(f.hull);
      if (p !== null && !(h && hullDef(h).armoured)) prey.set(p, [...(prey.get(p) ?? []), f]);
    }
    const hit = new Map<Flight, number>();
    for (const [p, fs] of prey) {
      const free = theirs.reduce((t, { n }) => t + (n.get(p) ?? 0), 0) - (guard.get(p) ?? 0) - (posts.get(p) ?? 0);
      if (free <= 0) continue;
      const caught = [...fs].sort((a, b) => b.cargo!.amount - a.cargo!.amount).slice(0, free), goods: Partial<Record<Resource, number>> = {};
      for (const f of caught) { hit.set(f, p); goods[f.cargo!.resource] = (goods[f.cargo!.resource] ?? 0) + f.cargo!.amount; }
      next = { ...next, debris: addDebris(next.debris ?? [], p, goods, e.month) };
      const by = theirs.find(({ n }) => n.get(p))!.x, lost = Object.entries(goods).map(([k, v]) => `${Math.round(v)} ${k}`).join(", ");
      raids.push({ planet: p, by, on: id, n: caught.length, goods });
      const ships = caught.length > 1 ? `${caught.length} ` : "";
      if (id === PLAYER) news.push({ tick: e.month, text: `Enemy warships raided ${ships || "a "}freighter${ships ? "s" : ""} of yours over ${name(p)}: ${lost} adrift there`, kind: "bad" });
      else if (by === PLAYER) news.push({ tick: e.month, text: `Your warships raided ${ships || "an enemy "}${ships && "enemy "}freighter${ships ? "s" : ""} over ${name(p)}: ${lost} adrift there`, kind: "good" });
    }
    if (!hit.size) continue;
    const home = new Map([...hit].filter(([f]) => f.hull !== undefined).map(([f, p]) => [f.hull!, p]));
    next = patchFaction(next, id, (s) => ({ fleet: s.fleet.filter((f) => !hit.has(f)), hulls: s.hulls.map((h) => {
      const p = home.get(h.id);
      if (p === undefined) return h;
      const back = p === h.home ? 0 : travelTime(e.galaxy, p, h.home, [], hullDef(h).perHop);
      return { ...h, busyUntil: e.month + back + RAID.repair, trip: { from: p, to: p, depart: e.month, arrive: e.month, mend: RAID.repair } };
    }) }));
  }
  return raids.length ? { ...next, raids } : next;
}

/** Where a rival's raider goes: the body of the foe `e` within RAID.reach months that has the most to catch (freighters
 *  based there, mining ships at work) and nobody to guard it, or null. */
export function raidTarget(g: Galaxy, e: Empire, w: Warship): number | null {
  const worth = count([...e.hulls.filter((h) => !hullDef(h).armoured).map((h) => h.home), ...e.warships.filter((x) => x.cls === "miner" && !jumping(x)).map(overPlanet)]);
  const guarded = new Set([...e.warships.filter((x) => armed(x) && !flying(x)), ...platformsOf(e.colonies)].map(overPlanet));
  const near = (p: number) => fleetTime(g, w.at, sysOf(p), [w], overPlanet(w), p) <= RAID.reach;
  return [...worth].sort((a, b) => b[1] - a[1] || a[0] - b[0]).find(([p]) => !guarded.has(p) && near(p))?.[0] ?? null;
}
