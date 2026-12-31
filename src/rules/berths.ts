// Warships in orbit slots (Tijmen 2026-12-11): a fleet in high orbit stacks on one slot; in low orbit every warship
// takes a slot of its own (Warship.slot, the block it sits over) and spreads out round the planet. A ship in low
// orbit covers the blocks near its slot (formations.ts): there it covers drops and meets the
// pods of an enemy. It bombs only the block right under its slot (Tijmen), what its fleet's bombing order allows ("off",
// "military": troops and defence buildings, "all": every building and district level too). Ground guns shoot back up at the slots they reach (skyFire).
import { addDebris, wreckOf } from "./debris.ts";
import { BERTH, GROUND } from "./data.ts";
import { BUILDING_BY_ID, buildingsOn, economy, levelOf, ringDist, bombShare, wound } from "./engine.ts";
import { coverMask, coverRange, covers, highPosts, speedOf, stepToward } from "./formations.ts";
import type { Empire } from "./factions.ts";
import { atWarWith, factionOf, patchFaction, shipsOf, sideName, sideOf, sides } from "./factions.ts";
import { planetOf } from "./galaxy.ts";
import type { Block, BuildingDef, GameState, LogEntry } from "./types.ts";
import { followFlights, scouting } from "./settlers.ts";
import { layerOf, overPlanet } from "./war.ts";
import type { Unit, Warship } from "./war.ts";

export type Bombard = "off" | "military" | "all";
export const BOMBARDS: Bombard[] = ["off", "military", "all"];

/** Blocks round the planet, from whichever colony is there (ring habitats grow), else the planet's size. */
export function ringSize(e: Empire, planet: number): number {
  for (const id of sides(e)) { const c = sideOf(e, id).find((x) => x.planet === planet); if (c) return c.state.blocks.length; }
  return planetOf(e.galaxy, planet)?.size ?? 0;
}
/** The block a unit sits over in low orbit (ships: their slot; platforms: their block), or undefined. */
export const slotOf = (u: Unit): number | undefined => (u.platform ? u.platform.block : u.slot);
/** Units of `us` in low orbit over `planet` whose cover reaches block `i` (formations.ts). */
export const reaching = <U extends Unit>(us: readonly U[], planet: number, n: number, i: number) =>
  us.filter((u) => overPlanet(u) === planet && layerOf(u) === 0 && slotOf(u) !== undefined && covers(n, slotOf(u)!, coverRange(u), i));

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
export const gunsOn = (b: Block): (NonNullable<BuildingDef["skyGuns"]> & { id: string })[] => [
  // every city has its own flak cannon, stronger the bigger the city (Tijmen 2026-12-18)
  ...(b.district === "city" && levelOf(b) > 0 ? [{ attack: GROUND.cityGun.attack * levelOf(b), arc: GROUND.cityGun.arc, id: "city_flak" }] : []),
  ...buildingsOn(b).flatMap((id) => (BUILDING_BY_ID[id]?.skyGuns ? [{ ...BUILDING_BY_ID[id].skyGuns!, id }] : []))];
/** One ground gun's shot this month: from block `block` (gun building `gun`, owned by `owner`) at warship `ship` of `at`. */
export interface GunShot { owner: string; block: number; gun: string; attack: number; at: string; ship: number }
/** Which of `by`'s warships over `planet` each enemy ground gun fires at this month: every gun picks the weakest ship
 *  it reaches, counting what the guns before it already hit (skyFire applies these; the planet view draws them). */
export function gunShots(e: Empire, by: string, planet: number): GunShot[] {
  const here = shipsOf(e, by).filter((w) => w.slot !== undefined && overPlanet(w) === planet);
  if (!here.length) return [];
  const n = ringSize(e, planet), { guns } = enemyGround(e, by, planet), hit = new Map<number, number>(), out: GunShot[] = [];
  for (const [i, gs] of guns) for (const g of gs) {
    const can = here.filter((w) => ringDist(n, w.slot!, i) <= g.arc && (layerOf(w) === 0 || !!g.high))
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
 *  slot goes up to high orbit. In high orbit a fleet new there stacks on one slot (no cap): where it came in (war.ts
 *  seats arrivals), else the first free one out of reach of enemy plasma; `monthly` (the month's tick), every ship in high
 *  orbit then takes a step toward its post (formations.ts: pincer, intercept or spread out). Orbitals don't take a slot from ships (Tijmen 2026-12-12): a ship parks
 *  in front of an orbital in the same slot, so only other ships count. A ship setting off keeps its slot until it is gone. */
export function berth(e0: Empire, monthly = false): Empire {
  // a colony ship scouting a world is where its flight has it (settlers.ts): it neither takes a berth nor needs one
  const e = followFlights(e0);
  const all = sides(e).flatMap((id) => { const f = factionOf(e, id)!, busy = scouting(f); return f.warships.filter((w) => !busy(w) && !w.flying).map((w) => ({ id, w })); });
  const parked = all;
  const planets = [...new Set(parked.map(({ w }) => overPlanet(w)))];
  const placed = new Map<string, Map<number, Warship>>(); // side -> ship id -> ship after
  const put = (id: string, w: Warship) => { if (!placed.has(id)) placed.set(id, new Map()); placed.get(id)!.set(w.id, w); };
  for (const planet of planets) {
    const n = ringSize(e, planet);
    const here = parked.filter(({ w }) => overPlanet(w) === planet);
    // low orbit: one ship a slot
    const taken = new Set<number>(), mine = new Map<string, number[]>(), up: typeof here = [];
    const hold = (id: string, s: number) => { taken.add(s); mine.set(id, [...(mine.get(id) ?? []), s]); };
    const wait: typeof here = [];
    for (const x of here.filter(({ w }) => layerOf(w) === 0)) {
      // a ship walking along the orbit keeps the slot it heads for; -1 (just came down or in, or re-aimed): pick anew
      const s = goalOf(x.w);
      if (s !== undefined && s >= 0 && s < n && !taken.has(s)) hold(x.id, s);
      else wait.push(x);
    }
    // what each side's low-orbit ships already cover (enemy land still open is what a new ship should take)
    const lowCover = new Map<string, boolean[]>();
    const coverFor = (id: string) => lowCover.get(id) ?? coverMask(here.filter((x) => x.id === id && layerOf(x.w) === 0 && goalOf(x.w) !== undefined && !wait.includes(x)).map((x) => ({ ...x.w, slot: goalOf(x.w) })), n);
    // ships not aimed at a tile seal enemy land first: walk round the ring from the best start, each ship over the
    // first open block plus its cover (so its cover begins there), as long as there is open land
    const plan = new Map<Warship, number>();
    for (const id of new Set(wait.map((x) => x.id))) {
      const ws = wait.filter((x) => x.id === id && !lowAim(e, id, x.w)).map((x) => x.w);
      const { land } = enemyGround(e, id, planet);
      if (!ws.length || !land.size) continue;
      let best: Map<Warship, number> = new Map(), most = -1;
      for (let start = 0; start < n; start++) {
        const cov = [...coverFor(id)], used = new Set(taken), got = new Map<Warship, number>();
        for (const w of ws) {
          let b = -1;
          for (let k = 0; k < n; k++) { const i = (start + k) % n; if (land.has(i) && !cov[i]) { b = i; break; } }
          if (b < 0) break;
          const r = coverRange(w);
          // the slot r past it (its cover starts there), else the nearest one that still covers it; over their land if
          // it can be (where it can bomb)
          const fits = [...Array(n).keys()].map((d) => (b + r - (d % 2 ? -1 : 1) * Math.ceil(d / 2) + n) % n).filter((t) => !used.has(t) && covers(n, t, r, b));
          const s = fits.find((t) => land.has(t)) ?? fits[0];
          if (s === undefined) break;
          used.add(s); got.set(w, s);
          for (let k = 0; k < n; k++) if (covers(n, s, r, k)) cov[k] = true;
        }
        const sealed = [...land].filter((i) => cov[i]).length;
        if (sealed > most) { most = sealed; best = got; }
      }
      for (const [w, sl] of best) plan.set(w, sl);
    }
    for (const x of wait) {
      const own = mine.get(x.id) ?? [], { land } = enemyGround(e, x.id, planet);
      const aim = lowAim(e, x.id, x.w);
      const at = aim && aim.planet === planet && aim.block < n ? aim.block : undefined;
      const cov = coverFor(x.id), r = coverRange(x.w);
      const planned = plan.get(x.w);
      let best = planned !== undefined && !taken.has(planned) ? planned : -1, score = -Infinity;
      if (best < 0) for (let i = 0; i < n; i++) {
        if (taken.has(i)) continue;
        // aimed at a tile: the nearest free slot to it; else cover the most enemy land still open, then spread out,
        // over enemy land first
        let gain = 0;
        if (at === undefined) for (const k of land) if (!cov[k] && covers(n, i, r, k)) gain++;
        const sc = at !== undefined ? -ringDist(n, at, i) : gain * 4 * n + (own.length ? Math.min(...own.map((s) => ringDist(n, s, i))) : n) + (land.has(i) ? n : 0);
        if (sc > score) { best = i; score = sc; }
      }
      if (best < 0) { up.push({ id: x.id, w: headFor({ ...x.w, layer: 1 }, undefined) }); continue; }
      hold(x.id, best);
      for (let k = 0; k < n; k++) if (covers(n, best, r, k)) cov[k] = true;
      lowCover.set(x.id, cov);
      // a ship already over the planet walks there along the orbit (monthly, speedOf); one without a slot comes down on it
      const from = x.w.slot !== undefined && x.w.slot >= 0 && x.w.slot < n ? x.w.slot : best;
      const w2 = headFor({ ...x.w, slot: from }, best);
      if (w2.slot !== x.w.slot || w2.goal !== x.w.goal) put(x.id, w2);
    }
    // high orbit: a fleet new here (or a ship without a slot) takes one slot as a stack: the one it holds, else the
    // first free one out of reach of enemy plasma; then every fleet moves toward its post (formations.ts)
    const high = [...here.filter(({ w }) => layerOf(w) === 1), ...up];
    const stacks = new Map<string, typeof here>();
    const unseated = (x: (typeof here)[number]) => x.w.slot === undefined || x.w.slot < 0 || x.w.slot >= n || up.includes(x);
    for (const x of high) if (unseated(x)) { const k = `${x.id}:${x.w.fleet ?? -1 - x.w.id}`; stacks.set(k, [...(stacks.get(k) ?? []), x]); }
    const used = new Set(high.filter((x) => !unseated(x)).map(({ w }) => w.slot!));
    const seated = new Map<string, Map<number, Warship>>();
    for (const [, xs] of stacks) {
      const { guns } = enemyGround(e, xs[0].id, planet);
      const mates = high.find((x) => x.id === xs[0].id && x.w.fleet !== undefined && x.w.fleet === xs[0].w.fleet && !unseated(x));
      const free = [...Array(n).keys()].filter((i) => !used.has(i));
      const s = mates?.w.slot ?? free.find((i) => ![...guns].some(([k, gs]) => gs.some((g) => g.high && ringDist(n, k, i) <= g.arc))) ?? free[0] ?? 0;
      used.add(s);
      for (const x of xs) { if (!seated.has(x.id)) seated.set(x.id, new Map()); seated.get(x.id)!.set(x.w.id, { ...x.w, layer: 1, slot: s }); }
    }
    for (const [id, m] of seated) for (const w of m.values()) put(id, w);
  }
  // then, once a month, each high-orbit ship takes a step toward its post (a ship that came in this month holds where it came in)
  const mid = applyPlaced(e, placed);
  if (!monthly) return mid;
  const moved = new Map<string, Map<number, Warship>>();
  const move = (side: string, w: Warship) => { if (!moved.has(side)) moved.set(side, new Map()); moved.get(side)!.set(w.id, w); };
  // ships in low orbit walk a step toward the slot they head for (Tijmen 2026-12-18 "move through orbits")
  for (const id of sides(mid)) for (const w of shipsOf(mid, id)) {
    if (layerOf(w) !== 0 || w.goal === undefined || w.goal < 0 || w.slot === undefined) continue;
    const n = ringSize(mid, overPlanet(w));
    if (n) move(id, headFor({ ...w, slot: stepToward(n, w.slot, w.goal, speedOf(n)) }, w.goal));
  }
  for (const planet of planets) {
    const n = ringSize(mid, planet);
    for (const p of highPosts(mid, planet)) {
      const w = shipsOf(mid, p.side).find((x) => x.id === p.id);
      if (!w || w.came !== undefined || p.to === p.from) continue;
      // closing on an enemy stack that closes on it too: half the gap a month at most, so the two meet, not cross
      const step = p.role === "engage" ? Math.min(speedOf(n), Math.max(1, Math.ceil(ringDist(n, p.from, p.to) / 2))) : speedOf(n);
      move(p.side, { ...w, slot: stepToward(n, p.from, p.to, step) });
    }
  }
  let next = applyPlaced(mid, moved);
  // ships that came in this month have been seated: forget where they came from
  for (const id of sides(next)) if (shipsOf(next, id).some((w) => w.came !== undefined)) next = patchFaction(next, id, (f) => ({ warships: f.warships.map((w) => (w.came === undefined ? w : (({ came: _c, ...rest }) => rest)(w))) }));
  return next;
}
/** The tile a ship's fleet is aimed at in low orbit (aimFleet), if any. */
const lowAim = (e: Empire, side: string, w: Warship) => { const a = factionOf(e, side)?.navy.find((f) => f.id === w.fleet)?.aim; return a && !a.high ? a : undefined; };
/** Where a low-orbit ship is heading: its goal, else the slot it holds. */
const goalOf = (w: Warship) => (w.goal !== undefined ? w.goal : w.slot);
/** The ship with `goal` set (none once it is there, or with no goal). */
const headFor = (w: Warship, goal: number | undefined): Warship => {
  const { goal: _g, ...rest } = w;
  return goal === undefined || goal === w.slot ? rest : { ...rest, goal };
};
const applyPlaced = (e: Empire, placed: Map<string, Map<number, Warship>>) => {
  let next = e;
  for (const [id, ws] of placed) next = patchFaction(next, id, (f) => ({ warships: f.warships.map((w) => ws.get(w.id) ?? w) }));
  return next;
};

/** Ground guns shoot up (Tijmen 2026-12-11): every powered Flak, Rocket and Plasma Battery on a side's land fires at the
 *  warships of sides at war with it in the slots it reaches (each gun its arc of slots either side: flak 2, rockets 4,
 *  low orbit only; plasma 2, low and high orbit; Tijmen 2026-12-12 gave every defence +2), weakest first. Ships that fall are gone. */
export function skyFire(e: Empire, news: LogEntry[] = []): Empire {
  let next = e;
  for (const by of sides(e)) {
    const ws = shipsOf(e, by).filter((w) => w.slot !== undefined);
    if (!ws.length) continue;
    const hit = new Map<number, number>();
    let yours = by === "player"; // your ships or your guns: else it is no news to you
    for (const planet of new Set(ws.map(overPlanet))) for (const g of gunShots(e, by, planet)) { hit.set(g.ship, (hit.get(g.ship) ?? 0) + g.attack); if (g.owner === "player") yours = true; }
    if (!hit.size) continue;
    let lost = 0, lostAt: number | undefined, debris = next.debris ?? [];
    next = patchFaction(next, by, (f) => ({ warships: f.warships.flatMap((w) => {
      const d = hit.get(w.id);
      if (!d) return [w];
      if (w.hp - d <= 0) { lost++; lostAt ??= overPlanet(w); debris = addDebris(debris, overPlanet(w), wreckOf(w.cls ?? "frigate"), e.month); return []; }
      return [{ ...w, hp: w.hp - d }];
    }) }));
    if (lost) next = { ...next, debris };
    if (lost && yours) news.push({ tick: e.month, topic: "war", at: { planet: lostAt }, text: by === "player" ? `Ground guns shot down ${lost} of your warship${lost > 1 ? "s" : ""}` : `Your ground guns shot down ${lost} ${sideName(by)} warship${lost > 1 ? "s" : ""}`, kind: by === "player" ? "bad" : "good" });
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
  const bs = [...buildingsOn(b)].reverse();
  const mil = bs.find(military);
  if (mil) return { kind: "building", id: mil };
  if (mode !== "all") return null;
  if (bs.length) return { kind: "building", id: bs[0] };
  return b.district && b.level > 1 ? { kind: "level" } : null;
}
/** Does a bomb under `mode` fall on this block at all: military mode only on a block with a military building, all on
 *  any block of the colony's with a district or building (a level-1 district can't fall, but it can be ruined). */
export const bombable = (b: Block | undefined, mode: Bombard) =>
  !!b && mode !== "off" && b.owned && !b.holder && (mode === "all" ? !!b.district || buildingsOn(b).length > 0 : !!bombTarget(b, mode));

/** One month of bombs on the structures of colony `s` (its owner's view) by `ships` in low orbit over it: each ship
 *  whose fleet allows it hits the block right under its slot for its attack x BERTH.wear in damage (damage.ts); damage
 *  that tops out knocks down what `bombTarget` names. Returns the new state and how many things fell. */
export function bombStructures(s: GameState, ships: readonly { slot: number; attack: number; mode: Bombard }[]): { s: GameState; fell: number } {
  let out = s, fell = 0;
  for (const sh of ships) {
    if (!bombable(out.blocks[sh.slot], sh.mode)) continue;
    const r = wound(out, sh.slot, sh.attack * BERTH.wear * bombShare(out, sh.slot), (b) => bombTarget(b, sh.mode));
    out = r.s; fell += r.fell.length;
  }
  return { s: out, fell };
}
/** The fleet of a warship, for its bombing order. */
export const fleetFor = (e: Empire, by: string, w: Warship) => factionOf(e, by)?.navy.find((f) => f.id === w.fleet);
