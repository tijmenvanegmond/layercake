// Zones of control (Tijmen 2026-12-18: "ships should occupy the orbitals next to them"). Pure, like the rest of the
// rules. Bridgeheads were cut again the same day (Tijmen: "bridge heads were a mistake, remove em").
//
// - Zone: every warship parked over a planet with a slot and every armed platform holds its own orbit
//   slot and ZONE.reach slots either side, in its own layer. A slot is held by a side when it is in that side's zone and
//   in no zone of a side at war with it (both: contested).
// - Occupation: an orbital in a slot an enemy holds (its own side doesn't reach it) is switched off (GameState.occupied,
//   economy.ts darkens it). An armed platform holds its own slot, so it has to be shot down first.
// - Capture (Tijmen 2026-12-19 "ships capture orbitals under it"): an occupied orbital with an enemy warship right in
//   its slot for ZONE.capture months changes hands, into that side's colony on the ring (a side with no colony there
//   has nowhere to run it: it stays switched off until troops land).
import { ZONE } from "./data.ts";
import { ORBITAL_BY_ID, orbitals } from "./engine.ts";
import type { Empire } from "./factions.ts";
import { atWarWith, factionOf, setColony, sideOf, sides } from "./factions.ts";
import { planetOf } from "./galaxy.ts";
import type { Layer, LogEntry } from "./types.ts";
import { armed, layerOf, overPlanet, platformsOf } from "./war.ts";
import type { Unit } from "./war.ts";
import { ringSize, slotOf } from "./berths.ts";

const key = (layer: number, slot: number) => `${layer}:${slot}`;
/** Who reaches each orbit slot over `planet` ("layer:slot" -> the sides whose zone covers it). */
export function claims(e: Empire, planet: number): Map<string, Set<string>> {
  const n = ringSize(e, planet), out = new Map<string, Set<string>>();
  if (!n) return out;
  for (const id of sides(e)) {
    const f = factionOf(e, id);
    if (!f) continue;
    const us: Unit[] = [...f.warships.filter((w) => armed(w) && w.slot !== undefined), ...platformsOf(f.colonies)];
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

/** The month for zones (after the fleets have berthed): every colony's orbitals in an enemy's zone are switched off
 *  (and back on once it is gone). */
export function zonesMonth(e: Empire, news: LogEntry[] = []): Empire {
  let next = e;
  const name = (p: number) => planetOf(e.galaxy, p)?.name ?? "?";
  const planets = new Set<number>();
  for (const id of sides(e)) {
    const f = factionOf(e, id)!;
    for (const w of f.warships) if (w.slot !== undefined) planets.add(overPlanet(w));
  }
  // armed platforms hold zones too: over a planet shared with another side
  const onRing = new Map<number, number>();
  for (const id of sides(e)) for (const c of sideOf(e, id)) onRing.set(c.planet, (onRing.get(c.planet) ?? 0) + 1);
  for (const [p, k] of onRing) if (k > 1) planets.add(p);
  const cls = new Map<number, Map<string, Set<string>>>();
  const clOf = (p: number) => { if (!cls.has(p)) cls.set(p, claims(next, p)); return cls.get(p)!; };
  // occupation: every colony's orbitals in an enemy's zone go dark
  for (const id of sides(next)) {
    for (const c of sideOf(next, id)) {
      const occ = planets.has(c.planet) ? occupiedOf(next, id, c.planet, clOf(c.planet)) : [];
      const had = c.state.occupied ?? [];
      if (occ.join() === had.join()) continue;
      const gained = occ.filter((k) => !had.includes(k)).length;
      next = setColony(next, id, c.planet, occ.length ? { ...c.state, occupied: occ } : (({ occupied: _o, ...rest }) => rest)(c.state));
      if (gained && id === "player") news.push({ tick: e.month, topic: "war", at: { planet: c.planet }, text: `Enemy warships occupy ${gained} of your orbital${gained > 1 ? "s" : ""} over ${name(c.planet)}: switched off until they go`, kind: "bad" });
      else if (gained && atWarWith(next, "player", id)) news.push({ tick: e.month, topic: "war", at: { planet: c.planet }, text: `Your warships occupy ${gained} enemy orbital${gained > 1 ? "s" : ""} over ${name(c.planet)}`, kind: "good" });
    }
  }
  return capture(next, planets, news);
}

/** Occupied orbitals with an armed enemy ship right in their slot: the clock runs (GameState.seized), and at
 *  ZONE.capture months the orbital moves to that side's colony on the ring, when it has one with the slot free. */
function capture(e: Empire, planets: Set<number>, news: LogEntry[]): Empire {
  let next = e;
  const name = (p: number) => planetOf(e.galaxy, p)?.name ?? "?";
  for (const id of sides(e)) for (const c0 of sideOf(e, id)) {
    if (!planets.has(c0.planet) && !c0.state.seized) continue;
    const c = sideOf(next, id).find((x) => x.planet === c0.planet)!;
    const was = c.state.seized ?? {}, seized: Record<string, number> = {};
    let state = c.state;
    for (const k of state.occupied ?? []) {
      const [block, layer] = k.split("-").map(Number);
      const by = sides(next).find((o) => o !== id && atWarWith(next, id, o)
        && factionOf(next, o)!.warships.some((w) => armed(w) && overPlanet(w) === c.planet && layerOf(w) === layer && w.slot === block));
      if (!by) continue;
      const since = was[k] ?? e.month;
      const home = sideOf(next, by).find((x) => x.planet === c.planet && x.state.phase === "colony");
      const what = state.orbit[block]?.[layer];
      if (e.month - since < ZONE.capture || !home || !what || home.state.orbit[block]?.[layer]) { seized[k] = since; continue; }
      // it changes hands: gone from this colony, up and running in the captor's
      const orbit = state.orbit.map((o) => [...o]);
      orbit[block][layer] = null;
      const { [k]: _d, ...orbitDamage } = state.orbitDamage ?? {};
      state = { ...state, orbit, orbitDamage, occupied: (state.occupied ?? []).filter((x) => x !== k) };
      const theirs = home.state.orbit.map((o) => [...o]);
      theirs[block][layer] = what;
      next = setColony(next, by, c.planet, { ...home.state, orbit: theirs });
      const label = ORBITAL_BY_ID[what]?.name ?? "orbital";
      if (id === "player") news.push({ tick: e.month, topic: "war", at: { planet: c.planet, block }, text: `Enemy warships captured your ${label} over ${name(c.planet)}`, kind: "bad" });
      else if (by === "player") news.push({ tick: e.month, topic: "war", at: { planet: c.planet, block }, text: `Your warships captured an enemy ${label} over ${name(c.planet)}`, kind: "good" });
    }
    const same = Object.keys(seized).join() === Object.keys(was).join() && state === c.state;
    if (same) continue;
    const { seized: _s, ...rest } = state;
    next = setColony(next, id, c.planet, Object.keys(seized).length ? { ...rest, seized } : rest);
  }
  return next;
}
