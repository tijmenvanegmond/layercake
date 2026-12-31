// Pure game rules. Every function takes a state and returns data or a new state; nothing mutates.
// This file holds a new planet and the monthly tick; the rest lives in ring.ts (lookups and block helpers),
// economy.ts (yields, power, launches, food) and actions.ts (costs, check, order, apply, preview), all re-exported here.
import { build, check, effect } from "./actions.ts";
import { aloft, flightMonth, newShip } from "./flight.ts";
import { climateFor, climateMonth, laySea } from "./climate.ts";
import { coreMonth } from "./core.ts";
import { exposeMonth, mend } from "./damage.ts";
import { BODIES, EVENTS, EVENTS_EVERY, GROUND, POP, START_ORBIT, START_STOCK } from "./data.ts";
import { economy, launchesBlocked, popGrowth, r2, zero } from "./economy.ts";
import { bodyOf, CLASS_BY_ID, emptyOrbit, evenSize, growthNeeded, logged, pickWeighted, popNews, reachOf, rng, scansPending, settle, TERRAIN_BY_ID } from "./ring.ts";
import { RESOURCES } from "./types.ts";
import type { Block, GameState, LogEntry, Resource, TroopId, Vision } from "./types.ts";
export * from "./ring.ts";
export * from "./economy.ts";
export * from "./actions.ts";
export * from "./core.ts";
export * from "./damage.ts";
export * from "./flight.ts";

/** A fresh planet, still unseen: the colony ship is in orbit. Terrain is seeded by class but hidden by fog. */
export function newGame(seed: number, size: number, planetClass: string, sun?: number): GameState {
  const cls = CLASS_BY_ID[planetClass];
  if (!cls) throw new Error(`unknown planet class ${planetClass}`);
  const body = BODIES[cls.body ?? "planet"];
  const n = cls.body ? evenSize(size, body.size.min, body.size.max) : evenSize(size);
  const r = rng(seed);
  const blocks: Block[] = Array.from({ length: n }, () => {
    const t = TERRAIN_BY_ID[pickWeighted(cls.weights, r())];
    const height = body.flat ? (r(), 1) : t.heights[Math.floor(r() * t.heights.length)]; // (the draw keeps the seed's stream the same)
    let deposit = "none", x = r();
    for (const [k, p] of Object.entries(t.deposits)) if ((x -= p) < 0) { deposit = k; break; }
    if (body.noMining) deposit = "none"; // made ground: nothing underneath
    return { terrain: t.id, height, deposit, district: null, building: null, level: 0, border: 0, growth: 0, owned: false, vision: 0 as Vision };
  });
  // every planet gets at least one decent landing site
  if (!blocks.some((b) => b.terrain === "plains" || b.terrain === "fertile")) Object.assign(blocks[Math.floor(r() * n)], { terrain: "plains", height: 1 });
  // the sea goes over the ground (climate.ts): its own stream, so the terrain draws above stay as they were
  const climate = climateFor(seed, planetClass, sun);
  const wet = laySea(blocks, climate, rng((seed ^ 0x51a) >>> 0));
  const orbit = wet.map(emptyOrbit);
  return { seed, planetClass, phase: "orbit", ship: newShip(sun), blocks: wet, orbit, ...(climate ? { climate } : {}), stock: { ...START_STOCK },
    orbitStock: { ...START_ORBIT }, lifts: [], queue: [], techs: [], tick: 0, pops: 0,
    log: [], nextEvent: EVENTS_EVERY.max };
}

/** The colony ship touching down where it flew to land, if it still can (else it holds there, with the reason logged). */
function touchdown(s: GameState, block: number): GameState {
  const why = check(s, { kind: "land", block });
  return why ? logged({ ...s, ship: { ...aloft(s.ship!), to: null, land: false } }, { tick: s.tick, at: { block }, text: `The colony ship can't land on block ${block + 1}: ${why}`, kind: "bad" })
    : effect(s, { kind: "land", block });
}

/** Advance one tick: add the net yields to both stockpiles (never below zero), then build and grow. */
export function tick(state: GameState): GameState {
  // nothing happens on the ground until the ship lands: it flies round, scanning (flight.ts)
  if (state.phase !== "colony") return state.ship ? flightMonth(state, touchdown) : state;
  const eco = economy(state), { net, orbitNet } = eco;
  const stock = { ...state.stock }, orbitStock = { ...(state.orbitStock ?? zero()) };
  for (const k of RESOURCES) { stock[k] = Math.max(0, r2(stock[k] + net[k])); orbitStock[k] = Math.max(0, r2(orbitStock[k] + orbitNet[k])); }
  const log: LogEntry[] = [];
  const t = state.tick + 1;
  // pops grow (eating food from the store), starve, or drift away when there is no room
  let pops = state.pops, popsShown = state.popsShown;
  if (pops !== undefined) {
    const g = popGrowth(state, eco);
    stock.food = Math.max(0, r2(stock.food - g.food));
    pops = r2(Math.max(0, pops + g.change));
    const note = popNews(state.popsShown, state.pops!, pops);
    popsShown = note.shown;
    if (note.dir > 0) log.push({ tick: t, text: `Your colony grew to ${Math.floor(pops)} pops`, kind: "good" });
    else if (note.dir < 0 && g.why !== "levy") log.push({ tick: t, text: `Pops: ${g.why} (${Math.floor(pops)} left)`, kind: "bad" });
  }
  // a starving garrison goes home to work the fields: without this, soldiers kept eating a colony with no one left to farm
  let units = state.units;
  if (pops !== undefined && eco.shortages.includes("food") && (units ?? 0) > 0) {
    const home = r2(Math.min(units!, Math.max(POP.desertMin, units! * POP.desert)));
    units = r2(units! - home);
    pops = r2(pops + home * POP.infantry);
    if (Math.floor(units) < Math.floor(state.units!)) log.push({ tick: t, text: `Hungry soldiers went home to farm (${Math.round(home * 10) / 10} infantry)`, kind: "bad" });
  }
  // hungry stacks in the field (no food in the depot or the store) wear down, as far as they go without: no one is at
  // home to send back. (Pops starving beside fed troops cost the troops nothing.)
  let stacks = state.stacks;
  const unfed = eco.upkeep.troops > 0 ? eco.upkeep.unfed / eco.upkeep.troops : 0;
  if (stacks?.length && unfed > 0.01) {
    // infantry go first; a stack of specialists alone loses one a month
    stacks = stacks.map((x) => {
      if (x.units >= 0.5) return { ...x, units: r2(Math.max(0, x.units - Math.max(0.5, x.units * GROUND.hunger) * unfed)) };
      if (unfed < 0.5) return x;
      const k = (Object.keys(x.troops) as TroopId[]).find((id) => (x.troops[id] ?? 0) > 0);
      return k ? { ...x, units: 0, troops: { ...x.troops, [k]: x.troops[k]! - 1 } } : x;
    }).filter((x) => x.units >= 1 || Object.values(x.troops).some((v) => (v ?? 0) > 0));
    if (!stacks.length) stacks = undefined;
    log.push({ tick: t, text: `Your troops in the field are out of food and losing strength: ${launchesBlocked(state) ? "win back low orbit, it cuts them off from the depot" : "supply this colony's depot"}`, kind: "bad" });
  }
  // borders grow outward month by month, up to each city's reach
  let changed = false;
  let blocks = state.blocks.map((b, i) => {
    if (b.district !== "city" || b.border >= reachOf(b)) return b;
    const g = { ...b, growth: b.growth + 1 };
    if (g.growth >= growthNeeded(b)) {
      g.border += 1; g.growth = 0; changed = true;
      log.push({ tick: t, at: { block: i }, text: `The city on block ${i + 1} grew its border to ${g.border}`, kind: "info" });
    }
    return g;
  });
  // auto repair mends what the economy paid for this month (damage.ts)
  blocks = mend(blocks, eco.repair.points);
  // the grid: batteries keep what this month left over; a flare wears off
  let charge = eco.power.charge, flare = Math.max(0, (state.flare ?? 0) - 1);
  let nextEvent = state.nextEvent ?? EVENTS_EVERY.max;
  if (t >= nextEvent) {
    const r = rng(state.seed * 7919 + t);
    const id = pickWeighted(Object.fromEntries(EVENTS.map((x) => [x.id, x.weight])), r());
    const e = EVENTS.find((x) => x.id === id)!;
    nextEvent = t + EVENTS_EVERY.min + Math.floor(r() * (EVENTS_EVERY.max - EVENTS_EVERY.min + 1));
    if (e.stock) for (const [k, v] of Object.entries(e.stock) as [Resource, number][]) stock[k] = Math.max(0, stock[k] + v);
    if (e.flare) { flare = e.flare; charge = 0; }
    if (e.special) {
      const { flat, noMining } = bodyOf(state); // made ground: no tremors lift it, no veins turn up in it
      const pool = blocks.map((b, i) => i).filter((i) => blocks[i].owned
        && (e.special === "new_deposit" ? !noMining && blocks[i].deposit === "none" : !flat && !blocks[i].district && blocks[i].height < 3));
      if (pool.length) {
        const i = pool[Math.floor(r() * pool.length)];
        blocks = blocks.map((b, k) => (k !== i ? b : e.special === "new_deposit" ? { ...b, deposit: "minerals" } : { ...b, height: b.height + 1 }));
        log.push({ tick: t, at: { block: i }, text: `${e.text} (block ${i + 1})`, kind: e.good ? "good" : "bad" });
        changed = true;
      }
    } else log.push({ tick: t, text: e.text, kind: e.good ? "good" : "bad" });
  }
  // one line when the lights go out and one when they come back, not every month
  const browned = eco.power.shed.length > 0;
  if (browned && !state.browned) log.push({ tick: t, text: "Power short: blocks went dark", kind: "bad" });
  if (!browned && state.browned) log.push({ tick: t, text: "Power restored", kind: "good" });
  let next = logged({ ...state, blocks, stock, orbitStock, tick: t, nextEvent, charge, flare: flare || undefined, browned: browned || undefined, ...(pops !== undefined ? { pops, popsShown } : {}), ...(units !== state.units ? { units } : {}), ...(stacks !== state.stacks ? { stacks } : {}) }, ...log);
  if (changed || scansPending(next)) next = settle(next);
  next = coreMonth(next, new Set(eco.power.dark));
  next = climateMonth(next, new Set(eco.power.dark));
  next = exposeMonth(next, new Set(eco.power.dark));
  return build(next);
}
