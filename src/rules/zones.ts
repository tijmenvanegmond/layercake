// Zones of control and bridgeheads (Tijmen 2026-12-18: "ships should occupy the orbitals next to them, and you should
// be able to build inside that area too, to establish army bridgeheads"). Pure, like the rest of the rules.
//
// - Zone: every warship parked over a planet with a slot, every armed platform and every bridgehead holds its own orbit
//   slot and ZONE.reach slots either side, in its own layer. A slot is held by a side when it is in that side's zone and
//   in no zone of a side at war with it (both: contested).
// - Occupation: an orbital in a slot an enemy holds (its own side doesn't reach it) is switched off (GameState.occupied,
//   economy.ts darkens it). An armed platform holds its own slot, so it has to be shot down first.
// - Bridgeheads: in a low-orbit slot you hold over an enemy colony you may build one (BRIDGEHEAD), paid from one of
//   your depots. It builds only while you hold its slot, fights like a platform, holds its zone, and once built gives
//   your troops a safe way down: troop ships over that planet dock at it, and drops onto the blocks it covers lose
//   nothing and may come down under Shield Domes (invasions.ts). Rivals build them over the worlds they invade.
import { BRIDGEHEAD, ZONE } from "./data.ts";
import { orbitals, ringDist } from "./engine.ts";
import type { Bridgehead, Empire, Faction } from "./factions.ts";
import { atWarWith, factionOf, landersOf, patchFaction, setColony, sideName, sideOf, sides } from "./factions.ts";
import { planetOf, sysOf } from "./galaxy.ts";
import type { Layer, LogEntry, Resource, Stock } from "./types.ts";
import { armed, flying, layerOf, overPlanet, platformsOf } from "./war.ts";
import type { Unit } from "./war.ts";
import { ringSize, slotOf } from "./berths.ts";
import { bestDrop, enemyOn, hostile } from "./invasions.ts";

/** A side's bridgeheads as units (platform-like, ids below -5e6), for battles and zones. */
export const bridgeUnits = (f: Pick<Faction, "bridgeheads">): Unit[] => f.bridgeheads.map((b) => ({
  id: -(5_000_000 + b.id), at: sysOf(b.planet), planet: b.planet, layer: 0, hp: b.hp, slot: b.slot, platform: { colony: -1, block: b.slot, id: "bridgehead" } }));
/** Is this unit a bridgehead (bridgeUnits)? */
export const isBridge = (u: Unit) => u.platform?.id === "bridgehead";
/** The bridgehead a unit from bridgeUnits stands for. */
export const bridgeId = (u: Unit) => -u.id - 5_000_000;

const key = (layer: number, slot: number) => `${layer}:${slot}`;
/** Who reaches each orbit slot over `planet` ("layer:slot" -> the sides whose zone covers it). */
export function claims(e: Empire, planet: number): Map<string, Set<string>> {
  const n = ringSize(e, planet), out = new Map<string, Set<string>>();
  if (!n) return out;
  for (const id of sides(e)) {
    const f = factionOf(e, id);
    if (!f) continue;
    // a bridgehead still building holds nothing yet: the ships beside it have to
    const us: Unit[] = [...f.warships.filter((w) => armed(w) && !flying(w) && w.slot !== undefined), ...platformsOf(f.colonies), ...bridgeUnits({ bridgeheads: f.bridgeheads.filter((b) => b.left <= 0) })];
    for (const u of us) {
      if (overPlanet(u) !== planet) continue;
      const s = slotOf(u);
      if (s === undefined || s < 0 || s >= n) continue;
      for (let d = -ZONE.reach; d <= ZONE.reach; d++) {
        const k = key(layerOf(u), (((s + d) % n) + n) % n);
        if (!out.has(k)) out.set(k, new Set());
        out.get(k)!.add(id);
      }
    }
  }
  return out;
}
/** Does `by` hold this slot: in its zone, and in no zone of a side at war with it? */
export const holds = (e: Empire, cl: Map<string, Set<string>>, by: string, layer: Layer, slot: number) => {
  const who = cl.get(key(layer, slot));
  return !!who?.has(by) && ![...who].some((x) => atWarWith(e, by, x));
};
/** The low-orbit slots over `planet` that `by` holds. */
export function heldSlots(e: Empire, by: string, planet: number, layer: Layer = 0, cl = claims(e, planet)): number[] {
  const n = ringSize(e, planet);
  return [...Array(n).keys()].filter((i) => holds(e, cl, by, layer, i));
}
/** The orbitals of `side`'s colony over `planet` that an enemy occupies ("block-layer"), sorted. */
export function occupiedOf(e: Empire, side: string, planet: number, cl = claims(e, planet)): string[] {
  const c = sideOf(e, side).find((x) => x.planet === planet);
  if (!c) return [];
  return orbitals(c.state.orbit).filter((o) => {
    const who = cl.get(key(o.layer, o.block));
    return !!who && !who.has(side) && [...who].some((x) => atWarWith(e, side, x));
  }).map((o) => `${o.block}-${o.layer}`).sort();
}

/** `by`'s bridgehead over `planet` (built or building), if any. */
export const bridgeheadOf = (e: Empire, by: string, planet: number): Bridgehead | undefined => factionOf(e, by)?.bridgeheads.find((b) => b.planet === planet);
/** `by`'s finished bridgehead over `planet`, if any. */
export const bridgeheadAt = (e: Empire, by: string, planet: number): Bridgehead | undefined => { const b = bridgeheadOf(e, by, planet); return b && b.left <= 0 ? b : undefined; };
/** Does `by`'s finished bridgehead over `planet` cover block `i`? */
export const underBridgehead = (e: Empire, by: string, planet: number, i: number) => {
  const b = bridgeheadAt(e, by, planet);
  return !!b && ringDist(ringSize(e, planet), b.slot, i) <= BRIDGEHEAD.cover;
};

/** The colony of `by` whose depot can pay for a bridgehead (the one with the most alloys), if any. */
export function payerOf(e: Empire, by: string): number | undefined {
  const cost = Object.entries(BRIDGEHEAD.cost) as [Resource, number][];
  return sideOf(e, by).filter((c) => c.state.phase === "colony" && cost.every(([k, v]) => (c.state.orbitStock?.[k] ?? 0) >= v))
    .sort((a, b) => b.state.orbitStock.alloys - a.state.orbitStock.alloys || a.planet - b.planet)[0]?.planet;
}
const costText = () => (Object.entries(BRIDGEHEAD.cost) as [Resource, number][]).map(([k, v]) => `${v} ${k}`).join(" and ");
export function checkBridgehead(e: Empire, by: string, planet: number, slot: number): string | null {
  if (!enemyOn(e, by, planet)) return "Only over an enemy colony you are at war with";
  const n = ringSize(e, planet);
  if (!Number.isInteger(slot) || slot < 0 || slot >= n) return "No such slot";
  if (bridgeheadOf(e, by, planet)) return "You already have a bridgehead here";
  if (!holds(e, claims(e, planet), by, 0, slot)) return "Hold that low-orbit slot first: a warship of yours in low orbit beside it, and no enemy reaching it";
  if (payerOf(e, by) === undefined) return `Needs ${costText()} in one of your depots`;
  return null;
}
/** Start a bridgehead in the low-orbit slot over block `slot` of `planet`, paid from the richest depot of `by`'s. */
export function orderBridgehead(e: Empire, by: string, planet: number, slot: number): Empire {
  const why = checkBridgehead(e, by, planet, slot);
  if (why) throw new Error(why);
  const payer = sideOf(e, by).find((c) => c.planet === payerOf(e, by))!;
  const orbitStock = { ...payer.state.orbitStock } as Stock;
  for (const [k, v] of Object.entries(BRIDGEHEAD.cost) as [Resource, number][]) orbitStock[k] = Math.round((orbitStock[k] - v) * 100) / 100;
  const next = setColony(e, by, payer.planet, { ...payer.state, orbitStock });
  return patchFaction(next, by, (f) => ({ nextId: f.nextId + 1, bridgeheads: [...f.bridgeheads, { id: f.nextId, planet, slot, hp: BRIDGEHEAD.hp, left: BRIDGEHEAD.months }] }));
}
/** Pack up `by`'s bridgehead over `planet` (nothing back). */
export const scrapBridgehead = (e: Empire, by: string, planet: number): Empire => patchFaction(e, by, (f) => ({ bridgeheads: f.bridgeheads.filter((b) => b.planet !== planet) }));

/** Where a side does best to put a bridgehead over `planet`: the held low slot nearest its best drop (else the first). */
export function bridgeheadSite(e: Empire, by: string, planet: number): number {
  const held = heldSlots(e, by, planet);
  if (!held.length) return -1;
  const at = bestDrop(e, planet, by), n = ringSize(e, planet);
  return at < 0 ? held[0] : [...held].sort((a, b) => ringDist(n, a, at) - ringDist(n, b, at) || a - b)[0];
}

/** The month for zones (after the fleets have berthed): bridgeheads build (only while their slot is held), mend out of
 *  battle and pack up when the war there is over; rivals at war put one over the worlds they invade; then every
 *  colony's orbitals in an enemy's zone are switched off (and back on once it is gone). */
export function zonesMonth(e: Empire, news: LogEntry[] = []): Empire {
  let next = e;
  const name = (p: number) => planetOf(e.galaxy, p)?.name ?? "?";
  const planets = new Set<number>();
  for (const id of sides(e)) {
    const f = factionOf(e, id)!;
    for (const w of f.warships) if (!flying(w) && w.slot !== undefined) planets.add(overPlanet(w));
    for (const b of f.bridgeheads) planets.add(b.planet);
  }
  // armed platforms hold zones too: over a planet shared with another side
  const onRing = new Map<number, number>();
  for (const id of sides(e)) for (const c of sideOf(e, id)) onRing.set(c.planet, (onRing.get(c.planet) ?? 0) + 1);
  for (const [p, k] of onRing) if (k > 1) planets.add(p);
  const cls = new Map<number, Map<string, Set<string>>>();
  const clOf = (p: number) => { if (!cls.has(p)) cls.set(p, claims(next, p)); return cls.get(p)!; };
  // bridgeheads
  for (const id of sides(e)) {
    const f = factionOf(next, id)!;
    if (!f.bridgeheads.length) continue;
    const mine = id === "player", keep: Bridgehead[] = [];
    for (const b of f.bridgeheads) {
      if (!enemyOn(next, id, b.planet)) { if (mine) news.push({ tick: e.month, text: `Your bridgehead over ${name(b.planet)} packed up: no enemy colony left there`, kind: "info" }); continue; }
      if (b.left > 0) {
        if (!holds(next, clOf(b.planet), id, 0, b.slot)) { keep.push(b); continue; } // waits while the slot is lost
        const left = b.left - 1;
        if (!left) news.push({ tick: e.month, text: mine ? `Bridgehead over ${name(b.planet)} ready: your troops can come down under it` : `${sideName(id)} built a bridgehead over ${name(b.planet)}`, kind: mine ? "good" : "bad" });
        keep.push({ ...b, left });
        continue;
      }
      keep.push(b.hp < BRIDGEHEAD.hp && !hostile(next, id, b.planet, [0, 1]).length ? { ...b, hp: Math.min(BRIDGEHEAD.hp, b.hp + BRIDGEHEAD.repair) } : b);
    }
    next = patchFaction(next, id, () => ({ bridgeheads: keep }));
  }
  // rivals at war put a bridgehead over the world they have ships or troops over
  for (const r of next.rivals) {
    if (!r.war) continue;
    const targets = new Set([...landersOf(next, r.id).map((l) => l.planet), ...r.warships.filter((w) => armed(w) && !flying(w) && layerOf(w) === 0).map(overPlanet)]);
    for (const p of [...targets].sort((a, b) => a - b)) {
      if (bridgeheadOf(next, r.id, p) || !enemyOn(next, r.id, p)) continue;
      const s = bridgeheadSite(next, r.id, p);
      if (s < 0 || checkBridgehead(next, r.id, p, s)) continue;
      next = orderBridgehead(next, r.id, p, s);
      if (next.known.includes(sysOf(p))) news.push({ tick: e.month, text: `The ${sideName(r.id).replace(/^the /, "")} began a bridgehead over ${name(p)}`, kind: "bad" });
      break; // one a month
    }
  }
  // occupation: every colony's orbitals in an enemy's zone go dark
  for (const id of sides(next)) {
    for (const c of sideOf(next, id)) {
      const occ = planets.has(c.planet) ? occupiedOf(next, id, c.planet, clOf(c.planet)) : [];
      const had = c.state.occupied ?? [];
      if (occ.join() === had.join()) continue;
      const gained = occ.filter((k) => !had.includes(k)).length;
      next = setColony(next, id, c.planet, occ.length ? { ...c.state, occupied: occ } : (({ occupied: _o, ...rest }) => rest)(c.state));
      if (gained && id === "player") news.push({ tick: e.month, text: `Enemy warships occupy ${gained} of your orbital${gained > 1 ? "s" : ""} over ${name(c.planet)}: switched off until they go`, kind: "bad" });
      else if (gained && atWarWith(next, "player", id)) news.push({ tick: e.month, text: `Your warships occupy ${gained} enemy orbital${gained > 1 ? "s" : ""} over ${name(c.planet)}`, kind: "good" });
    }
  }
  return next;
}
