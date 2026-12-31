// Bodies that aren't planets: moons (small worlds settled like any planet), asteroid belts (not settled and not
// entered: mining ships work them) and ring habitats (built at a shipyard, lived in from the inside, extended two
// segments at a time). Pure.
//
// Mining ships: built at a shipyard, then given a job: dig at a belt (a belt has a few berths, shared by everyone) or
// salvage a debris field (debris.ts). A ship works its job until its hold is full, flies the load to its depot (the
// colony you picked, or the nearest one), unloads, and flies back: you can watch every trip. On auto it picks its own
// job each trip, the best paying one near it (fresh debris first). An enemy fleet holding a system catches mining
// ships there like freighters, and they leave a little debris of their own.
import { BELT, DEBRIS, RING } from "./data.ts";
import { addDebris, goodsIn, takeDebris } from "./debris.ts";
import type { Debris } from "./debris.ts";
import { apply, check, hoverOver, newGame, rng, settle } from "./engine.ts";
import { laneNeighbours, pathBetween, planetOf, pid, sysOf, travelTime } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { RESOURCES } from "./types.ts";
import type { GameState, LogEntry, Resource, Stock, SystemPlanet } from "./types.ts";

/** A mining ship's work: dig at a belt, or salvage the debris field over a planet. */
export interface Job { kind: "belt" | "salvage"; at: number }
/** A mining ship. `at`: the body it is at (or left from, while flying to `to`, which it reaches at month `arrive`
 *  through the systems on `path`). `job`: what it works (none: idle). `auto`: it picks its own job every trip.
 *  `home`: the colony it unloads at (none: the nearest). `hold`: what it carries. */
export interface Miner {
  id: number; at: number;
  to?: number; depart?: number; arrive?: number; path?: number[];
  job?: Job; auto?: boolean; home?: number;
  hold: Partial<Stock>;
}
type Colonyish = { planet: number; state: GameState };
type Side = { id: string; colonies: Colonyish[]; miners: Miner[]; known?: number[]; avoid?: number[] };

const landedHere = (side: { colonies: Colonyish[] }) => side.colonies.filter((c) => c.state.phase === "colony");
/** Is it under way (not yet where it is going)? */
export const underWay = (m: Miner, month: number) => m.to !== undefined && (m.arrive ?? 0) > month;
/** The system it is in (or over, along its path, while flying). */
export function minerSystem(m: Miner, month: number): number {
  if (m.to === undefined) return sysOf(m.at);
  const p = m.path?.length ? m.path : [sysOf(m.at), sysOf(m.to)];
  const t = Math.min(1, Math.max(0, (month - (m.depart ?? month)) / Math.max(1, (m.arrive ?? month) - (m.depart ?? month))));
  return p[Math.round(t * (p.length - 1))];
}

/** Months a mining ship takes from one body to another: quick across a system (BELT.perAU, at least one month),
 *  the usual travel time between systems. */
export function minerTime(g: Galaxy, from: number, to: number, avoid: readonly number[] = []): number {
  if (from === to) return 0;
  if (sysOf(from) !== sysOf(to)) return travelTime(g, from, to, avoid);
  return Math.max(1, Math.round(BELT.perAU * Math.abs(planetOf(g, from)!.orbit - planetOf(g, to)!.orbit)));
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
 *  (by flying time from `from`) that isn't blockaded, else the nearest at all. */
export function depotOf(g: Galaxy, side: { colonies: Colonyish[]; avoid?: number[] }, m: Miner, from = m.to ?? m.at): Colonyish | null {
  const here = landedHere(side);
  const home = m.home !== undefined ? here.find((c) => c.planet === m.home) : undefined;
  if (home) return home;
  if (!here.length) return null;
  const time = (c: Colonyish) => minerTime(g, from, c.planet, side.avoid) + (c.state.blockaded ? 1000 : 0);
  return here.reduce((a, b) => (time(b) < time(a) ? b : a));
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

/** Start a flight to `to` (nothing if it is there already). */
function flyTo(g: Galaxy, m: Miner, to: number, month: number, avoid: readonly number[] = []): Miner {
  if (to === m.at && m.to === undefined) return m;
  const path = sysOf(m.at) === sysOf(to) ? [sysOf(to)] : pathBetween(g, sysOf(m.at), sysOf(to), avoid);
  if (!path.length) return m;
  return { ...strip(m), to, depart: month, arrive: month + minerTime(g, m.at, to, avoid), path };
}
const strip = (m: Miner): Miner => { const { to: _t, depart: _d, arrive: _a, path: _p, ...rest } = m; return rest; };

/** Change one ship's orders: `job` (null: stop, it waits where it is, still taking home what it carries), `auto` (it picks
 *  its own job every trip), `home` (the colony it unloads at; null: the nearest), `unload` (take its load home now, then
 *  back to work). A ship at rest sets off at once; one under way finishes its trip first. */
export function orderMiner(g: Galaxy, side: Side, id: number, month: number, o: { job?: Job | null; auto?: boolean; home?: number | null; unload?: boolean }): Miner[] {
  return side.miners.map((m) => {
    if (m.id !== id) return m;
    let x: Miner = { ...m };
    if (o.job !== undefined) { if (o.job) x.job = o.job; else delete x.job; }
    if (o.auto !== undefined) { if (o.auto) x.auto = true; else delete x.auto; }
    if (o.home !== undefined) { if (o.home === null) delete x.home; else x.home = o.home; }
    if (underWay(x, month)) return x;
    if (x.to !== undefined) x = { ...strip(x), at: x.to };
    const depot = depotOf(g, side, x);
    const go = (goodsIn(x.hold) >= BELT.hold - 0.5 || ((!x.job || o.unload) && goodsIn(x.hold) > 0)) && depot ? depot.planet : x.job?.at;
    return go === undefined ? x : flyTo(g, x, go, month, side.avoid);
  });
}

/** A ship's month: arrive, unload at its depot, work its job (filling its hold), and set off where it goes next. */
function minerStep(g: Galaxy, sides: Side[], side: Side, colonies: Colonyish[], debris: Debris[], m: Miner, month: number):
  { m: Miner; colonies: Colonyish[]; debris: Debris[] } {
  if (underWay(m, month)) return { m, colonies, debris };
  if (m.to !== undefined) m = { ...strip(m), at: m.to };
  let hold: Partial<Stock> = { ...m.hold };
  const me = { ...side, colonies };
  // unload
  const depot = depotOf(g, me, m);
  if (goodsIn(hold) > 0 && depot && depot.planet === m.at && !depot.state.blockaded) {
    const stock = { ...depot.state.stock }, orbitStock = { ...depot.state.orbitStock };
    for (const [k, v] of Object.entries(hold) as [Resource, number][]) (k === "research" ? stock : orbitStock)[k] += v;
    colonies = colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, stock, orbitStock } } : c));
    hold = {};
  }
  // an auto ship picks its job when empty (between loads), but clears a field it started; a job that ran out ends
  let job = m.job;
  const live = (j?: Job) => !!j && (j.kind === "belt" ? planetOf(g, j.at)?.kind === "belt" : debris.some((d) => d.planet === j.at));
  if (job && !live(job)) job = undefined;
  if (m.auto && goodsIn(hold) === 0 && job?.kind !== "salvage") job = bestJob(g, sides, side, { ...m, job }, debris, colonies) ?? job;
  // work
  const room = BELT.hold - goodsIn(hold);
  if (job && m.at === job.at && room > 0.5) {
    let got: Partial<Stock> = {};
    if (job.kind === "belt") {
      const y = beltYield(planetOf(g, job.at)!), k = Math.min(1, room / goodsIn(y));
      for (const [r, v] of Object.entries(y) as [Resource, number][]) got[r] = Math.round(v * k * 10) / 10;
    } else ({ got, fields: debris } = takeDebris(debris, job.at, Math.min(DEBRIS.rate, room)));
    for (const [r, v] of Object.entries(got) as [Resource, number][]) hold[r] = Math.round(((hold[r] ?? 0) + v) * 10) / 10;
    if (job.kind === "salvage" && !debris.some((d) => d.planet === job!.at)) job = undefined;
  }
  // set off: a full hold (or a load with no job left) goes home, else out to the job
  let x: Miner = { ...m, hold };
  if (job) x.job = job; else delete x.job;
  const home = depotOf(g, { ...side, colonies }, x);
  const full = goodsIn(hold) >= BELT.hold - 0.5 || (goodsIn(hold) > 0 && !job);
  const go = full ? home?.planet : job?.at;
  if (go !== undefined && go !== x.at) x = flyTo(g, x, go, month, side.avoid);
  return { m: x, colonies, debris };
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
/** The best job for an auto ship: fresh debris (worth picking) or a belt with a berth, in the systems where its side has
 *  a colony and the ones next door. */
export function bestJob(g: Galaxy, sides: Side[], side: Side, m: Miner, debris: readonly Debris[], colonies = side.colonies): Job | null {
  const mine = new Set(landedHere({ colonies }).map((c) => sysOf(c.planet)));
  const near = new Set([...mine, ...[...mine].flatMap((s) => laneNeighbours(g, s))].filter((s) => !(side.avoid ?? []).includes(s) && (!side.known || side.known.includes(s))));
  const jobs: Job[] = debris.filter((d) => near.has(sysOf(d.planet)) && goodsIn(d.goods) >= DEBRIS.worth).map((d) => ({ kind: "salvage", at: d.planet }));
  for (const s of near) g.systems[s].planets.forEach((p, k) => {
    const id = pid(s, k), on = m.job?.kind === "belt" && m.job.at === id ? 1 : 0;
    if (p.kind === "belt" && mine.has(s) && berthsLeft(g, sides, id) + on > 0) jobs.push({ kind: "belt", at: id });
  });
  if (!jobs.length) return null;
  const from = m.to ?? m.at, depot = depotOf(g, { ...side, colonies }, m, from)?.planet ?? from;
  let best = jobs[0], bw = -1;
  for (const j of jobs) { const v = jobWorth(g, j, debris, from, depot); if (v > bw) { best = j; bw = v; } }
  return best;
}

/** A month of mining for one side: ships caught by an enemy fleet holding their system are lost (leaving debris),
 *  the rest work, haul and unload. */
export function mineMonth(g: Galaxy, sides: Side[], side: Side, debris: Debris[], month: number, you: boolean, news: LogEntry[]):
  { colonies: Colonyish[]; miners: Miner[]; debris: Debris[] } {
  let colonies = side.colonies;
  const miners: Miner[] = [];
  let caught = 0, lostAt: number | undefined;
  for (const m0 of side.miners) {
    if (side.avoid?.includes(minerSystem(m0, month))) {
      const where = m0.to !== undefined && sysOf(m0.to) === minerSystem(m0, month) ? m0.to : sysOf(m0.at) === minerSystem(m0, month) ? m0.at : null;
      if (where !== null) {
        const wreck: Partial<Stock> = { ...m0.hold };
        for (const [k, v] of Object.entries(BELT.miner) as [Resource, number][]) wreck[k] = Math.round((wreck[k] ?? 0) + v * DEBRIS.minerShare);
        debris = addDebris(debris, where, wreck, month);
      }
      caught++; lostAt ??= minerSystem(m0, month);
      continue;
    }
    const r = minerStep(g, sides, side, colonies, debris, m0, month);
    miners.push(r.m); colonies = r.colonies; debris = r.debris;
  }
  if (caught && you) news.push({ tick: month, topic: "ships", at: { sys: lostAt }, text: `${caught} mining ship${caught > 1 ? "s" : ""} caught by an enemy fleet and destroyed`, kind: "bad" });
  return { colonies, miners, debris };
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
export function aiMiners(g: Galaxy, sides: Side[], side: Side, known: number[], month: number, turn: number, nextId: number): { colonies: Colonyish[]; miners: Miner[] } | null {
  if ((month + turn) % BELT.aiEvery) return null;
  const systems = new Set(landedHere(side).map((c) => sysOf(c.planet)));
  for (const s of systems) {
    const sys = g.systems[s];
    for (let k = 0; k < sys.planets.length; k++) {
      const p = sys.planets[k], belt = pid(s, k);
      if (p.kind !== "belt" || !known.includes(s) || side.miners.filter((m) => m.job?.kind === "belt" && m.job.at === belt).length >= BELT.aiMiners || berthsLeft(g, sides, belt) <= 0) continue;
      const here = landedHere(side).filter((c) => sysOf(c.planet) === s);
      const depot = here.find((c) => (Object.entries(BELT.miner) as [Resource, number][]).every(([r, v]) => c.state.orbitStock[r] >= v));
      if (!depot) continue;
      const orbitStock = { ...depot.state.orbitStock };
      for (const [r, v] of Object.entries(BELT.miner) as [Resource, number][]) orbitStock[r] -= v;
      const m = flyTo(g, { id: nextId, at: depot.planet, job: { kind: "belt", at: belt }, auto: true, hold: {} }, belt, month);
      return { colonies: side.colonies.map((c) => (c === depot ? { ...c, state: { ...c.state, orbitStock } } : c)), miners: [...side.miners, m] };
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
