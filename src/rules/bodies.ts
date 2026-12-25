// Bodies that aren't planets: moons (small worlds settled like any planet), asteroid belts (not settled and not
// entered: mining ships work them) and ring habitats (built at a shipyard, lived in from the inside, extended two
// segments at a time). Pure.
//
// Mining ships: ships like the rest (war.ts, SHIP_CLASSES.miner; Tijmen 2026-12-25): built at a shipyard, they hold an
// orbit, fly through gates or slowly without, can be escorted, shot at and lost with their load. What a Miner adds is its
// work: dig at a belt (a belt has a few berths, shared by everyone) or salvage a debris field (debris.ts). A ship works
// its job until its hold is full, flies the load to its depot (the colony you picked, or the nearest one), unloads, and
// flies back. On auto it picks its own job each trip, the best paying one near it (fresh debris first). It gets away from
// enemy guns over it by itself, and won't fly to a body that has them.
import { BELT, DEBRIS, RING, SHIP_CLASSES } from "./data.ts";
import { goodsIn, takeDebris, wreckOf } from "./debris.ts";
import type { Debris } from "./debris.ts";
import { apply, check, hoverOver, newGame, rng, settle } from "./engine.ts";
import { laneNeighbours, planetOf, pid, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { RESOURCES } from "./types.ts";
import type { GameState, Resource, Stock, SystemPlanet } from "./types.ts";
import { fleetTime, jumping, newWarship, overPlanet, stayPut, steerShips } from "./war.ts";
import type { Warship } from "./war.ts";

/** A mining ship's work: dig at a belt, or salvage the debris field over a planet. */
export interface Job { kind: "belt" | "salvage"; at: number }
/** A mining ship's work, by the id of the ship (its side's `warships`): `job`: what it works (none: idle). `auto`: it
 *  picks its own job every trip. `home`: the colony it unloads at (none: the nearest). `hold`: what it carries. */
export interface Miner {
  id: number;
  job?: Job; auto?: boolean; home?: number;
  hold: Partial<Stock>;
}
type Colonyish = { planet: number; state: GameState };
/** `danger`: the bodies where an enemy's guns are and none of its own. */
type Side = { id: string; colonies: Colonyish[]; miners: Miner[]; warships: Warship[]; known?: number[]; avoid?: number[]; danger?: Set<number> };

const landedHere = (side: { colonies: Colonyish[] }) => side.colonies.filter((c) => c.state.phase === "colony");
/** The body a ship is at, or will be at once its trip is over. */
export const headedFor = (w: Warship) => (jumping(w) ? w.dest ?? pid(w.to!, 0) : overPlanet(w));
/** Months a mining ship takes from one body to another. */
export const minerTime = (g: Galaxy, from: number, to: number) => fleetTime(g, sysOf(from), sysOf(to), [{ cls: "miner" }], from, to);
/** What a ship of side `f` leaves when it is destroyed: a wreck, and what a mining ship had in its hold. */
export function wreckage(f: { miners: Miner[] }, id: number, what: string): Partial<Stock> {
  const out = wreckOf(what), m = what === "miner" ? f.miners.find((x) => x.id === id) : undefined;
  for (const [k, v] of Object.entries(m?.hold ?? {}) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}

/** What kind of rock a belt is (by its seed): its extra per ship on top of BELT.yield. */
export const beltKind = (p: SystemPlanet) => BELT.extras[p.seed % BELT.extras.length];
/** What one ship working this belt digs every month. */
export function beltYield(p: SystemPlanet): Partial<Stock> {
  const out: Partial<Stock> = { ...BELT.yield };
  for (const [k, v] of Object.entries(beltKind(p).give) as [Resource, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
}
/** Every side's ships with this belt as their job (working, or on a trip), by side ("player" or a rival id). */
export function minersOn(sides: Side[], belt: number): { by: string; n: number }[] {
  return sides.map((s) => ({ by: s.id, n: s.miners.filter((m) => m.job?.kind === "belt" && m.job.at === belt).length })).filter((x) => x.n > 0);
}
/** Berths left on a belt. */
export const berthsLeft = (g: Galaxy, sides: Side[], belt: number) => (planetOf(g, belt)?.size ?? 0) - minersOn(sides, belt).reduce((t, x) => t + x.n, 0);

/** The colony a ship unloads at: its picked home while that is still a landed colony of its side, else the nearest one
 *  (by flying time from body `from`) that isn't blockaded or under enemy guns, else the nearest at all. */
export function depotOf(g: Galaxy, side: Pick<Side, "colonies" | "danger">, m: Miner, from: number): Colonyish | null {
  const here = landedHere(side);
  const home = m.home !== undefined ? here.find((c) => c.planet === m.home) : undefined;
  if (home) return home;
  let best: Colonyish | null = null, least = Infinity;
  for (const c of here) {
    const t = minerTime(g, from, c.planet) + (c.state.blockaded || side.danger?.has(c.planet) ? 1000 : 0);
    if (t < least) { best = c; least = t; }
  }
  return best;
}

/** Why `side` can't give a mining ship this job, or null. `me`: the ship (its own berth doesn't count against it). */
export function checkJob(g: Galaxy, sides: Side[], side: Side, known: readonly number[], debris: readonly Debris[], job: Job, me?: Miner): string | null {
  const p = planetOf(g, job.at);
  if (!p) return "Nothing there";
  if (!known.includes(sysOf(job.at))) return "Survey this system first";
  if (side.avoid?.includes(sysOf(job.at))) return "An enemy fleet holds that system";
  if (!landedHere(side).length) return "Needs a colony to unload at";
  if (job.kind === "belt") {
    if (p.kind !== "belt") return "Not an asteroid belt";
    const mine = me?.job?.kind === "belt" && me.job.at === job.at ? 1 : 0;
    if (berthsLeft(g, sides, job.at) + mine <= 0) return "No berths left on this belt";
  } else if (!debris.some((d) => d.planet === job.at)) return "No debris there";
  return null;
}
/** A ship with nothing to do (no job, not on auto), if it has one. */
export function idleMiner(side: Side): Miner | undefined { return side.miners.find((m) => !m.job && !m.auto); }

/** Set course for body `to`, from orbit or from where it is under way. */
const flyTo = (g: Galaxy, w: Warship, to: number, month: number): Warship => (headedFor(w) === to ? w : steerShips(g, [w], new Set([w.id]), sysOf(to), month, to)[0]);

/** Change one ship's orders: `job` (null: stop, it waits where it is, still taking home what it carries), `auto` (it picks
 *  its own job every trip), `home` (the colony it unloads at; null: the nearest), `unload` (take its load home now, then
 *  back to work). It sets off at once, also from where it is under way. */
export function orderMiner(g: Galaxy, side: Side, id: number, month: number, o: { job?: Job | null; auto?: boolean; home?: number | null; unload?: boolean }): { miners: Miner[]; warships: Warship[] } {
  let warships = side.warships;
  const miners = side.miners.map((m) => {
    if (m.id !== id) return m;
    const x: Miner = { ...m };
    if (o.job !== undefined) { if (o.job) x.job = o.job; else delete x.job; }
    if (o.auto !== undefined) { if (o.auto) x.auto = true; else delete x.auto; }
    if (o.home !== undefined) { if (o.home === null) delete x.home; else x.home = o.home; }
    const w = side.warships.find((y) => y.id === id);
    if (!w) return x;
    const depot = depotOf(g, side, x, headedFor(w));
    const go = (goodsIn(x.hold) >= BELT.hold - 0.5 || ((!x.job || o.unload) && goodsIn(x.hold) > 0)) && depot ? depot.planet : x.job?.at;
    const next = go === undefined ? stayPut(w) : flyTo(g, w, go, month);
    if (next !== w) warships = warships.map((y) => (y === w ? next : y));
    return x;
  });
  return { miners, warships };
}

/** A ship's month in orbit: unload at its depot, work its job (filling its hold), and set off where it goes next. */
function minerStep(g: Galaxy, sides: Side[], side: Side, colonies: Colonyish[], debris: Debris[], m: Miner, w: Warship, month: number):
  { m: Miner; w: Warship; colonies: Colonyish[]; debris: Debris[] } {
  if (jumping(w)) return { m, w, colonies, debris };
  const at = overPlanet(w), me = { ...side, colonies }, danger = (p: number) => !!side.danger?.has(p);
  if (danger(at)) {
    // enemy guns right here: off to its job if it is quiet there, else to the nearest colony that is
    const quiet = landedHere(me).map((c) => c.planet).filter((p) => !danger(p)).sort((a, b) => minerTime(g, at, a) - minerTime(g, at, b));
    const to = m.job && m.job.at !== at && !danger(m.job.at) && goodsIn(m.hold) < BELT.hold - 0.5 ? m.job.at : quiet[0];
    return { m, w: to === undefined ? w : flyTo(g, w, to, month), colonies, debris };
  }
  let hold: Partial<Stock> = { ...m.hold };
  // unload
  const depot = goodsIn(hold) > 0 ? depotOf(g, me, m, at) : null;
  if (depot && depot.planet === at && !depot.state.blockaded) {
    const stock = { ...depot.state.stock }, orbitStock = { ...depot.state.orbitStock };
    for (const [k, v] of Object.entries(hold) as [Resource, number][]) (k === "research" ? stock : orbitStock)[k] += v;
    colonies = colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, stock, orbitStock } } : c));
    hold = {};
  }
  // an auto ship picks its job when empty (between loads), but clears a field it started; a job that ran out ends
  let job = m.job;
  const live = (j?: Job) => !!j && (j.kind === "belt" ? planetOf(g, j.at)?.kind === "belt" : debris.some((d) => d.planet === j.at));
  if (job && !live(job)) job = undefined;
  if (m.auto && goodsIn(hold) === 0 && job?.kind !== "salvage") job = bestJob(g, sides, side, { ...m, job }, at, debris, colonies) ?? job;
  // work
  const room = BELT.hold - goodsIn(hold);
  if (job && at === job.at && room > 0.5) {
    let got: Partial<Stock> = {};
    if (job.kind === "belt") {
      const y = beltYield(planetOf(g, job.at)!), k = Math.min(1, room / goodsIn(y));
      for (const [r, v] of Object.entries(y) as [Resource, number][]) got[r] = Math.round(v * k * 10) / 10;
    } else ({ got, fields: debris } = takeDebris(debris, job.at, Math.min(DEBRIS.rate, room)));
    for (const [r, v] of Object.entries(got) as [Resource, number][]) hold[r] = Math.round(((hold[r] ?? 0) + v) * 10) / 10;
    if (job.kind === "salvage" && !debris.some((d) => d.planet === job!.at)) job = undefined;
  }
  // set off: a full hold (or a load with no job left) goes home, else out to the job
  const x: Miner = { ...m, hold };
  if (job) x.job = job; else delete x.job;
  const full = goodsIn(hold) >= BELT.hold - 0.5 || (goodsIn(hold) > 0 && !job);
  const go = full ? depotOf(g, { ...side, colonies }, x, at)?.planet : job?.at;
  return { m: x, w: go === undefined || danger(go) ? w : flyTo(g, w, go, month), colonies, debris };
}

/** What a job brings a month, roughly, for a ship based at `depot` (goods weighed: alloys and research count double):
 *  a load over the months it takes to fill and haul it. */
function jobWorth(g: Galaxy, job: Job, debris: readonly Debris[], from: number, depot: number): number {
  const w = (y: Partial<Stock>) => (Object.entries(y) as [Resource, number][]).reduce((t, [k, v]) => t + v * (k === "alloys" || k === "research" ? 2 : 1), 0);
  const trip = (a: number, b: number) => minerTime(g, a, b);
  let load: number, months: number;
  if (job.kind === "belt") {
    const y = beltYield(planetOf(g, job.at)!);
    load = w(y) * BELT.hold / goodsIn(y); months = BELT.hold / goodsIn(y);
  } else {
    const f = debris.find((d) => d.planet === job.at)!, n = Math.min(BELT.hold, goodsIn(f.goods));
    load = w(f.goods) * n / Math.max(1, goodsIn(f.goods)); months = n / DEBRIS.rate;
  }
  return load / (months + 2 * trip(job.at, depot) + trip(from, job.at));
}
/** The best job for an auto ship at body `from`: fresh debris (worth picking) or a belt with a berth, in the systems where
 *  its side has a colony and the ones next door. */
export function bestJob(g: Galaxy, sides: Side[], side: Side, m: Miner, from: number, debris: readonly Debris[], colonies = side.colonies): Job | null {
  const mine = new Set(landedHere({ colonies }).map((c) => sysOf(c.planet)));
  const near = new Set([...mine, ...[...mine].flatMap((s) => laneNeighbours(g, s))].filter((s) => !(side.avoid ?? []).includes(s) && (!side.known || side.known.includes(s))));
  const jobs: Job[] = debris.filter((d) => near.has(sysOf(d.planet)) && !side.danger?.has(d.planet) && goodsIn(d.goods) >= DEBRIS.worth).map((d) => ({ kind: "salvage", at: d.planet }));
  for (const s of near) g.systems[s].planets.forEach((p, k) => {
    const id = pid(s, k), on = m.job?.kind === "belt" && m.job.at === id ? 1 : 0;
    if (p.kind === "belt" && mine.has(s) && !side.danger?.has(id) && berthsLeft(g, sides, id) + on > 0) jobs.push({ kind: "belt", at: id });
  });
  if (!jobs.length) return null;
  const depot = depotOf(g, { ...side, colonies }, m, from)?.planet ?? from;
  let best = jobs[0], bw = -1;
  for (const j of jobs) { const v = jobWorth(g, j, debris, from, depot); if (v > bw) { best = j; bw = v; } }
  return best;
}

/** A month of mining for one side: every ship in orbit works, hauls and unloads (orders of ships that are gone go too). */
export function mineMonth(g: Galaxy, sides: Side[], side: Side, debris: Debris[], month: number): { colonies: Colonyish[]; miners: Miner[]; warships: Warship[]; debris: Debris[] } {
  let colonies = side.colonies;
  const miners: Miner[] = [], after = new Map<number, Warship>(), at = new Map(side.warships.map((w) => [w.id, w]));
  for (const m0 of side.miners) {
    const w = at.get(m0.id);
    if (!w) continue;
    const r = minerStep(g, sides, side, colonies, debris, m0, w, month);
    miners.push(r.m); colonies = r.colonies; debris = r.debris;
    if (r.w !== w) after.set(w.id, r.w);
  }
  return { colonies, miners, warships: after.size ? side.warships.map((w) => after.get(w.id) ?? w) : side.warships, debris };
}
/** Goods a month a side's ships bring in, roughly: every ship with a job, its job's yield spread over its trips
 *  (on one belt or field, or all). For the panels. */
export function minerIncome(g: Galaxy, miners: Miner[], debris: readonly Debris[], belt?: number): Partial<Stock> {
  const out: Partial<Stock> = {};
  for (const m of miners) {
    if (!m.job || (belt !== undefined && m.job.at !== belt)) continue;
    let y: Partial<Stock>, rate: number;
    if (m.job.kind === "belt") { const p = planetOf(g, m.job.at); if (!p) continue; y = beltYield(p); rate = goodsIn(y); }
    else { const f = debris.find((d) => d.planet === m.job!.at); if (!f) continue; y = f.goods; rate = DEBRIS.rate; }
    const total = goodsIn(y), work = BELT.hold / rate, haul = m.home !== undefined ? minerTime(g, m.job.at, m.home) : 1;
    const k = BELT.hold / (work + 2 * (m.home === m.job.at ? 0 : haul)) / total;
    for (const [r, v] of Object.entries(y) as [Resource, number][]) out[r] = Math.round(((out[r] ?? 0) + v * k) * 10) / 10;
  }
  return out;
}

/** A rival's mining: every BELT.aiEvery months it buys a ship (from its depot there) for a belt in a system it holds,
 *  up to BELT.aiMiners per belt. Its ships run on auto (so they go for fresh debris too). */
export function aiMiners(g: Galaxy, sides: Side[], side: Side, known: number[], month: number, turn: number, nextId: number): { colonies: Colonyish[]; miners: Miner[]; warships: Warship[] } | null {
  if ((month + turn) % BELT.aiEvery) return null;
  const systems = new Set(landedHere(side).map((c) => sysOf(c.planet)));
  for (const s of systems) {
    const sys = g.systems[s];
    for (let k = 0; k < sys.planets.length; k++) {
      const p = sys.planets[k], belt = pid(s, k);
      if (p.kind !== "belt" || !known.includes(s) || side.miners.filter((m) => m.job?.kind === "belt" && m.job.at === belt).length >= BELT.aiMiners || berthsLeft(g, sides, belt) <= 0) continue;
      const here = landedHere(side).filter((c) => sysOf(c.planet) === s);
      const depot = here.find((c) => (Object.entries(SHIP_CLASSES.miner.cost) as [Resource, number][]).every(([r, v]) => c.state.orbitStock[r] >= v));
      if (!depot) continue;
      const orbitStock = { ...depot.state.orbitStock };
      for (const [r, v] of Object.entries(SHIP_CLASSES.miner.cost) as [Resource, number][]) orbitStock[r] -= v;
      const w = flyTo(g, newWarship(nextId, s, depot.planet, 1, "miner"), belt, month);
      return { colonies: side.colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, orbitStock } } : c)),
        miners: [...side.miners, { id: nextId, job: { kind: "belt", at: belt }, auto: true, hold: {} }], warships: [...side.warships, w] };
    }
  }
  return null;
}
/** Goods in a hold, as a list for the panels. */
export const holdOf = (m: Miner) => RESOURCES.filter((k) => (m.hold[k] ?? 0) > 0).map((k) => [k, m.hold[k]!] as const);

// ------------------------------------------------------------------ ring habitats
/** A new ring habitat's body, in orbit round planet `at` (its moons' neighbour). */
export function ringBody(g: Galaxy, at: number, seed: number): SystemPlanet {
  const host = planetOf(g, at)!, sys = g.systems[sysOf(at)];
  const k = sys.planets.filter((p) => p.kind === "ring" && p.parent === at % 100).length;
  return { name: `${host.name} Ring${k ? ` ${k + 1}` : ""}`, orbit: host.orbit, zone: host.zone, kind: "ring", planetClass: "ring_habitat", size: 6, seed, parent: at % 100 };
}
/** The ring's colony, ready to live in: fully charted (you built it) and settled on its best ground with RING.pops. */
export function ringColony(p: SystemPlanet, techs: string[]): GameState {
  const g = newGame(p.seed, p.size, p.planetClass, p.sun);
  let s: GameState = { ...g, techs, blocks: g.blocks.map((b) => ({ ...b, vision: 2 as const })) };
  const r = rng(p.seed);
  const sites = s.blocks.map((_, i) => i).filter((i) => !check(hoverOver(s, i), { kind: "land", block: i }));
  const at = sites.length ? sites[Math.floor(r() * sites.length)] : 0;
  if (!sites.length) s = { ...s, blocks: s.blocks.map((b, i) => (i === at ? { ...b, terrain: "plains", height: 1 } : b)) };
  s = apply(hoverOver(s, at), { kind: "land", block: at });
  return settle({ ...s, pops: RING.pops, log: [] });
}
