// Warships in orbit slots (Tijmen 2026-12-11): a fleet in high orbit stacks on one slot; in low orbit every warship
// takes a slot of its own (Warship.slot, the block it sits over), beside the orbitals, and spreads out round the planet. A ship in low
// orbit reaches the blocks near its slot and near the slot's lane partner (mateOf): there it covers drops and meets the
// pods of an enemy. It bombs only the block right under its slot (Tijmen), what its fleet's bombing order allows ("off",
// "military": troops and defence buildings, "all": every building and district level too). Ground guns shoot back up at the slots they reach (skyFire).
import { BERTH } from "./data.ts";
import { BUILDING_BY_ID, buildingsOn, economy, mateOf, orbitals, ringDist } from "./engine.ts";
import type { Empire } from "./factions.ts";
import { atWarWith, factionOf, patchFaction, shipsOf, sideName, sideOf, sides } from "./factions.ts";
import { planetOf } from "./galaxy.ts";
import type { Block, BuildingDef, GameState, Layer, LogEntry } from "./types.ts";
import { flying, layerOf, overPlanet } from "./war.ts";
import type { Unit, Warship } from "./war.ts";

export type Bombard = "off" | "military" | "all";
export const BOMBARDS: Bombard[] = ["off", "military", "all"];

/** Blocks round the planet, from whichever colony is there (ring habitats grow), else the planet's size. */
export function ringSize(e: Empire, planet: number): number {
  for (const id of sides(e)) { const c = sideOf(e, id).find((x) => x.planet === planet); if (c) return c.state.blocks.length; }
  return planetOf(e.galaxy, planet)?.size ?? 0;
}
/** Does a unit in low orbit over block `slot` reach block `i`? Near the slot, or near its lane partner. */
export const reaches = (n: number, slot: number, i: number) => ringDist(n, slot, i) <= BERTH.reach || ringDist(n, mateOf(n, slot), i) <= BERTH.reach;
/** The block a unit sits over in low orbit (ships: their slot; platforms: their block), or undefined. */
export const slotOf = (u: Unit): number | undefined => (u.platform ? u.platform.block : u.slot);
/** Units of `us` in low orbit over `planet` that reach block `i`. */
export const reaching = <U extends Unit>(us: readonly U[], planet: number, n: number, i: number) =>
  us.filter((u) => !flying(u) && overPlanet(u) === planet && layerOf(u) === 0 && slotOf(u) !== undefined && reaches(n, slotOf(u)!, i));

/** Slots in `layer` taken by orbitals over `planet` (any side's colony there). */
function builtSlots(e: Empire, planet: number, layer: Layer): Set<number> {
  const out = new Set<number>();
  for (const id of sides(e)) for (const c of sideOf(e, id)) if (c.planet === planet) for (const o of orbitals(c.state.orbit)) if (o.layer === layer) out.add(o.block);
  return out;
}
type Gun = NonNullable<BuildingDef["skyGuns"]> & { id: string; owner: string };
/** Blocks of `planet` held by sides at war with `by`, and the ground guns on them. */
function enemyGround(e: Empire, by: string, planet: number): { land: Set<number>; guns: Map<number, Gun[]> } {
  const land = new Set<number>(), guns = new Map<number, Gun[]>();
  for (const id of sides(e)) {
    if (id === by || !atWarWith(e, by, id)) continue;
    for (const c of sideOf(e, id)) if (c.planet === planet) {
      const dark = new Set(economy(c.state).power.dark); // a switched-off or browned-out block's guns are silent
      c.state.blocks.forEach((b, i) => {
      if (!b.owned || b.holder) return;
      land.add(i);
      const g = dark.has(i) ? [] : gunsOn(b).map((x) => ({ ...x, owner: id }));
      if (g.length) guns.set(i, g);
      });
    }
  }
  return { land, guns };
}
/** The ground guns on a block (berths.ts skyFire), with the building each one is. */
export const gunsOn = (b: Block) => buildingsOn(b).flatMap((id) => (BUILDING_BY_ID[id]?.skyGuns ? [{ ...BUILDING_BY_ID[id].skyGuns!, id }] : []));
/** One ground gun's shot this month: from block `block` (gun building `gun`, owned by `owner`) at warship `ship` of `at`. */
export interface GunShot { owner: string; block: number; gun: string; attack: number; at: string; ship: number }
/** Which of `by`'s warships over `planet` each enemy ground gun fires at this month: every gun picks the weakest ship
 *  it reaches, counting what the guns before it already hit (skyFire applies these; the planet view draws them). */
export function gunShots(e: Empire, by: string, planet: number): GunShot[] {
  const here = shipsOf(e, by).filter((w) => !flying(w) && w.slot !== undefined && overPlanet(w) === planet);
  if (!here.length) return [];
  const n = ringSize(e, planet), { guns } = enemyGround(e, by, planet), hit = new Map<number, number>(), out: GunShot[] = [];
  for (const [i, gs] of guns) for (const g of gs) {
    const can = here.filter((w) => (layerOf(w) === 0 ? ringDist(n, w.slot!, i) <= (g.arc ?? 0) : !!g.high && w.slot === i))
      .sort((a, b) => a.hp - (hit.get(a.id) ?? 0) - (b.hp - (hit.get(b.id) ?? 0)) || a.id - b.id);
    if (!can[0]) continue;
    hit.set(can[0].id, (hit.get(can[0].id) ?? 0) + g.attack);
    out.push({ owner: g.owner, block: i, gun: g.id, attack: g.attack, at: by, ship: can[0].id });
  }
  return out;
}

/** Give every parked warship a slot, once a month and after every order. In low orbit each ship holds a slot of its
 *  own: it keeps the one it has while that is still free, else takes the free slot nearest the tile its fleet is aimed
 *  at (aimFleet), else a free slot over enemy land if there is one (what it can bomb), the one furthest from its side's other ships there (ties: the lowest block); a ship that finds no free
 *  slot goes up to high orbit. In high orbit a fleet stacks on one slot (no cap): the one it holds, else the first free
 *  one with no enemy plasma right under it. Ships under way hold no slot. */
export function berth(e: Empire): Empire {
  const all = sides(e).flatMap((id) => shipsOf(e, id).map((w) => ({ id, w })));
  const parked = all.filter(({ w }) => !flying(w));
  const planets = [...new Set(parked.map(({ w }) => overPlanet(w)))];
  const placed = new Map<string, Map<number, Warship>>(); // side -> ship id -> ship after
  const put = (id: string, w: Warship) => { if (!placed.has(id)) placed.set(id, new Map()); placed.get(id)!.set(w.id, w); };
  for (const planet of planets) {
    const n = ringSize(e, planet);
    const here = parked.filter(({ w }) => overPlanet(w) === planet);
    // low orbit: one ship a slot
    const taken = builtSlots(e, planet, 0), mine = new Map<string, number[]>(), up: typeof here = [];
    const hold = (id: string, s: number) => { taken.add(s); mine.set(id, [...(mine.get(id) ?? []), s]); };
    const wait: typeof here = [];
    for (const x of here.filter(({ w }) => layerOf(w) === 0)) {
      const s = x.w.slot;
      if (s !== undefined && s >= 0 && s < n && !taken.has(s)) hold(x.id, s);
      else wait.push(x);
    }
    for (const x of wait) {
      const own = mine.get(x.id) ?? [], { land } = enemyGround(e, x.id, planet);
      const aim = factionOf(e, x.id)?.navy.find((f) => f.id === x.w.fleet)?.aim;
      const at = aim && aim.planet === planet && aim.block < n ? aim.block : undefined;
      let best = -1, score = -Infinity;
      for (let i = 0; i < n; i++) {
        if (taken.has(i)) continue;
        // aimed at a tile: the nearest free slot to it; else spread out, over enemy land first
        const sc = at !== undefined ? -ringDist(n, at, i) : (own.length ? Math.min(...own.map((s) => ringDist(n, s, i))) : n) + (land.has(i) ? n : 0);
        if (sc > score) { best = i; score = sc; }
      }
      if (best < 0) { up.push({ id: x.id, w: { ...x.w, layer: 1 } }); continue; }
      hold(x.id, best);
      if (x.w.slot !== best) put(x.id, { ...x.w, slot: best });
    }
    // high orbit: one stack a fleet
    const high = [...here.filter(({ w }) => layerOf(w) === 1), ...up];
    const stacks = new Map<string, typeof here>();
    for (const x of high) { const k = `${x.id}:${x.w.fleet ?? -1 - x.w.id}`; stacks.set(k, [...(stacks.get(k) ?? []), x]); }
    const built = builtSlots(e, planet, 1), used = new Set<number>();
    const pick = new Map<string, number>();
    for (const [k, xs] of stacks) {
      const s = xs.map(({ w }) => w.slot).find((t) => t !== undefined && t >= 0 && t < n && !built.has(t) && !used.has(t));
      if (s !== undefined) { pick.set(k, s); used.add(s); }
    }
    for (const [k, xs] of stacks) {
      if (pick.has(k)) continue;
      const { guns } = enemyGround(e, xs[0].id, planet);
      const free = [...Array(n).keys()].filter((i) => !built.has(i) && !used.has(i));
      const s = free.find((i) => !(guns.get(i) ?? []).some((g) => g.high)) ?? free[0] ?? 0;
      pick.set(k, s); used.add(s);
    }
    for (const [k, xs] of stacks) for (const x of xs) if (x.w.slot !== pick.get(k) || x.w.layer !== 1) put(x.id, { ...x.w, layer: 1, slot: pick.get(k)! });
  }
  // ships under way let go of their slot
  for (const { id, w } of all) if (w.slot !== undefined && flying(w)) { const { slot: _s, ...rest } = w; put(id, rest); }
  let next = e;
  for (const [id, ws] of placed) next = patchFaction(next, id, (f) => ({ warships: f.warships.map((w) => ws.get(w.id) ?? w) }));
  return next;
}

/** Ground guns shoot up (Tijmen 2026-12-11): every powered Flak, Rocket and Plasma Battery on a side's land fires at the
 *  warships of sides at war with it in the slots it reaches (flak and plasma: right above; rockets: arc slots either
 *  side, low orbit only; plasma: high orbit above too), weakest first. Ships that fall are gone. */
export function skyFire(e: Empire, news: LogEntry[] = []): Empire {
  let next = e;
  for (const by of sides(e)) {
    const ws = shipsOf(e, by).filter((w) => !flying(w) && w.slot !== undefined);
    if (!ws.length) continue;
    const hit = new Map<number, number>();
    for (const planet of new Set(ws.map(overPlanet))) for (const g of gunShots(e, by, planet)) hit.set(g.ship, (hit.get(g.ship) ?? 0) + g.attack);
    if (!hit.size) continue;
    let lost = 0;
    next = patchFaction(next, by, (f) => ({ warships: f.warships.flatMap((w) => {
      const d = hit.get(w.id);
      if (!d) return [w];
      if (w.hp - d <= 0) { lost++; return []; }
      return [{ ...w, hp: w.hp - d }];
    }) }));
    if (lost) news.push({ tick: e.month, text: by === "player" ? `Ground guns shot down ${lost} of your warship${lost > 1 ? "s" : ""}` : `Your ground guns shot down ${lost} ${sideName(by)} warship${lost > 1 ? "s" : ""}`, kind: by === "player" ? "bad" : "good" });
  }
  return next;
}

/** A fleet's bombing order (default: military targets). */
export const bombardOf = (f: { bombard?: Bombard } | undefined): Bombard => f?.bombard ?? "military";

/** Is this building a military target (it defends: flak, fort, shield or garrison)? */
export const military = (id: string) => { const b = BUILDING_BY_ID[id]; return !!b && !!(b.flak || b.fort || b.garrison || b.skyGuns || b.shield !== undefined); };
/** What a bomb on this block can knock down under `mode`: a building (military ones first), else (all) a district
 *  level. Null: nothing to hit. */
export function bombTarget(b: Block, mode: Bombard): { kind: "building"; id: string } | { kind: "level" } | null {
  if (mode === "off" || !b.owned || b.holder) return null;
  const bs = [...(b.building2 ? [b.building2] : []), ...(b.building ? [b.building] : [])];
  const mil = bs.find(military);
  if (mil) return { kind: "building", id: mil };
  if (mode !== "all") return null;
  if (bs.length) return { kind: "building", id: bs[0] };
  return b.district && b.level > 1 ? { kind: "level" } : null;
}
/** Knock down what `bombTarget` names on block i. */
function knock(s: GameState, i: number, t: NonNullable<ReturnType<typeof bombTarget>>): GameState {
  const blocks = s.blocks.map((b, k) => {
    if (k !== i) return b;
    if (t.kind === "level") return { ...b, level: b.level - 1 };
    if (b.building2 === t.id) { const { building2: _b, ...rest } = b; return rest as Block; }
    return { ...b, building: b.building2 ?? null, ...(b.building2 ? { building2: undefined } : {}) };
  });
  return { ...s, blocks };
}

/** One month of bombs on the structures of colony `s` (its owner's view) by `ships` in low orbit over it: each ship
 *  whose fleet allows it hits the block right under its slot, for its attack in wear; a block worn past BERTH.hp
 *  (BERTH.levelHp for a district level) loses that thing. Returns the new state and how many things fell. */
export function bombStructures(s: GameState, ships: readonly { slot: number; attack: number; mode: Bombard }[]): { s: GameState; fell: number } {
  const wear: Record<number, number> = { ...(s.bombed ?? {}) };
  let out = s, fell = 0;
  for (const sh of ships) {
    const i = sh.slot, b = out.blocks[i], t = b && bombTarget(b, sh.mode);
    if (!t) continue;
    wear[i] = (wear[i] ?? 0) + sh.attack * BERTH.wear;
    const hp = t.kind === "level" ? BERTH.levelHp : BERTH.hp;
    if (wear[i] >= hp) { out = knock(out, i, t); wear[i] -= hp; fell++; }
  }
  for (const k of Object.keys(wear)) if (wear[+k] <= 0 || !bombTarget(out.blocks[+k], "all")) delete wear[+k];
  return { s: { ...out, bombed: Object.keys(wear).length ? wear : undefined }, fell };
}
/** The fleet of a warship, for its bombing order. */
export const fleetFor = (e: Empire, by: string, w: Warship) => factionOf(e, by)?.navy.find((f) => f.id === w.fleet);
