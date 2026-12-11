// The empire's and rivals' shapes, and the helpers every part of the empire shares: who owns what, colonies, research shared between them, and keeping shared planets in sync.
import type { Miner } from "./bodies.ts";
import { RIVALS } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { armyStrength, cities } from "./ground.ts";
import type { GroundEvent } from "./ground.ts";
import type { Hull, Route } from "./logistics.ts";
import type { Fleet } from "./navy.ts";
import { knownTechs } from "./research.ts";
import type { Research } from "./research.ts";
import { syncRing } from "./shared.ts";
import type { View } from "./shared.ts";
import { survey } from "./ships.ts";
import { PLAYER } from "./trade.ts";
import type { Deal } from "./trade.ts";
import type { GameState, LogEntry, Resource, Stock, TroopId, Troops } from "./types.ts";
import type { BattleRecord, Warship } from "./war.ts";

export interface Colony {
  /** Galaxy-wide planet id (system * 100 + index, see galaxy.ts). */
  planet: number;
  state: GameState;
}
/** Something in flight. Planet ids are galaxy-wide; a survey flight's `to` is planet 0 of the target system. */
export interface Flight {
  kind: "colony" | "survey" | "freight" | "troops" | "trade";
  from: number;
  to: number;
  depart: number;
  arrive: number;
  cargo?: { resource: Resource; amount: number };
  /** The freighter flying it, and the route it serves (freight only; balancing trips have no route). */
  hull?: number;
  route?: number;
  /** Troop ships: infantry aboard (and the specialists from the colony it left), landing on the enemy colony at `to`. */
  units?: number;
  troops?: Troops;
  /** Systems it passes through, origin to destination: where war will block or intercept it. */
  path?: number[];
  /** A trade trip to a foreign depot (kind "trade"): sell the cargo there, or buy `amount` and bring it home. */
  deal?: { side: "sell" | "buy"; resource: Resource; amount: number };
}
/** A job at a colony's shipyard: a colony ship, a freighter, or a survey ship being readied for `target` (a system).
 *  `waiting` is what still has to arrive at this colony's depot; the job only progresses once it is all here. */
export interface Yard { planet: number; left: number; kind?: "colony" | "freighter" | "survey" | "warship" | "troops" | "ring" | "miner"; target?: number; waiting?: Partial<Stock>;
  /** HULLS id of a freighter job (default: the plain freighter). */
  hull?: string;
  /** Warship class of a warship job (default frigate). */
  cls?: ShipClass }

export interface Empire {
  galaxy: Galaxy;
  /** Systems you have surveyed (your home system is known from the start). */
  known: number[];
  colonies: Colony[];
  /** Colony ships ever owned (each colony used one). */
  ships: number;
  /** Your best so far (for the end screen): most colonies and pops held at once. Missing in older saves. */
  best?: { colonies: number; pops: number };
  /** You won and chose to keep playing: the end screen doesn't come back. */
  playOn?: boolean;
  routes: Route[];
  /** AI factions playing the same rules. */
  rivals: Rival[];
  /** Months since the first landing anywhere. */
  month: number;
  /** Galaxy-level news (contact, pacts, rival expansion). */
  news: LogEntry[];
  /** Ships and cargo in flight. */
  fleet: Flight[];
  /** Colony ships being built. */
  yards: Yard[];
  /** Freighters you own, and the next id for hulls and routes. */
  hulls: Hull[];
  nextId: number;
  /** Your warships (war.ts), and the systems enemy fleets hold against you (civilian flights route around them). */
  warships?: Warship[];
  avoid?: number[];
  /** Your fleets: named groups of warships with standing orders (navy.ts). */
  navy?: Fleet[];
  /** Troop landings this month, for the UI to play out (replaced every month). */
  drops?: Drop[];
  /** Ground fights this month on every shared ring (replaced every month). */
  groundFights?: GroundFight[];
  /** Troop ships waiting in high orbit over enemy planets, one force per planet. */
  landers?: Lander[];
  /** This month's space battles you fought in (war.ts), for the orbit show. */
  battles?: BattleRecord[];
  /** The research queue and progress (techs themselves live on every colony's state). */
  research: Research;
  /** The treasury: credits come from selling to other factions and pay for buying from them. A ledger, not cargo. */
  credits: number;
  /** Recent deals between factions (yours, and rivals' you can see). */
  deals?: Deal[];
  /** Goods you won't sell to visiting freighters. */
  embargo?: Resource[];
  /** Mining ships (bodies.ts): idle, or assigned to an asteroid belt. */
  miners?: Miner[];
}

/** An AI faction: its own known systems, colonies and ships, plus how it feels about you. */
export interface Rival {
  id: string;
  known: number[];
  colonies: Colony[];
  ships: number;
  met: boolean;
  relation: number;
  pact: boolean;
  fleet: Flight[];
  yards: Yard[];
  hulls?: Hull[];
  nextId?: number;
  warships?: Warship[];
  avoid?: number[];
  navy?: Fleet[];
  /** At war with you since this month (null or missing: at peace). */
  war?: { since: number; suing?: boolean } | null;
  /** After a landing that was shot down or wiped out, no new troop ship before this month. */
  invadeAfter?: number;
  landers?: Lander[];
  credits?: number;
  /** Its own lane and trade routes. */
  routes?: Route[];
  /** Other rivals it has a trade pact with. */
  partners?: string[];
  embargo?: Resource[];
  miners?: Miner[];
}

/** The home system is system 0. */
export const HOME = 0;
export const RIVAL_BY_ID = Object.fromEntries(RIVALS.map((r) => [r.id, r]));
/** Who holds this planet, if anyone else: a rival's id. */
export const rivalOn = (e: Empire, planet: number) => e.rivals.find((r) => r.colonies.some((c) => c.planet === planet)) ?? null;
export const systemsOf = (colonies: Colony[]) => new Set(colonies.map((c) => sysOf(c.planet)));
export const landed = (c: Colony) => c.state.phase === "colony";
export const colonyOn = (e: Empire, planet: number) => e.colonies.find((c) => c.planet === planet) ?? null;
/** A ship still in orbit (scanning, not yet landed), if any. */
export const shipInOrbit = (e: Empire) => e.colonies.find((c) => !landed(c)) ?? null;
/** Ships built but not yet sent anywhere. */
export const shipsLeft = (e: Empire) => e.ships - e.colonies.length - (e.fleet ?? []).filter((f) => f.kind === "colony").length;

// ------------------------------------------------------------------ sides (for the mining berths, bodies.ts)
export const playerSide = (e: Empire) => ({ id: PLAYER, colonies: e.colonies, miners: e.miners });
export const allSides = (e: Empire) => [playerSide(e), ...e.rivals.map((r) => ({ id: r.id, colonies: r.colonies, miners: r.miners }))];

// ------------------------------------------------------------------ research, shared by every colony
/** Every tech any colony knows. */
export const empireTechs = knownTechs;

/** Research is shared: a tech learnt anywhere is known everywhere. */
export function shareTechs(e: Empire): Empire {
  const all = empireTechs(e);
  if (e.colonies.every((c) => c.state.techs.length === all.length)) return e;
  return { ...e, colonies: e.colonies.map((c) => (c.state.techs.length === all.length ? c : { ...c, state: { ...c.state, techs: all } })) };
}

/** Replace one colony's planet game (after the player acted there). */
export const withColony = (e: Empire, planet: number, state: GameState): Empire =>
  syncPlanets(shareTechs({ ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) }), planet);

// ------------------------------------------------------------------ shared planets
/** Every other faction's colony on this planet, as views of the ring (from this empire's side: you are e.colonies). */
export function othersOn(e: Empire, planet: number): View[] {
  return e.rivals.flatMap((r) => r.colonies.filter((c) => c.planet === planet).map((c) => ({ by: r.id, state: c.state })));
}
/** Every faction's view of every planet more than one faction holds. */
export function sharedViews(e: Empire, only?: number): Map<number, View[]> {
  const out = new Map<number, View[]>();
  const add = (by: string, cols: Colony[]) => { for (const c of cols) if (only === undefined || c.planet === only) out.set(c.planet, [...(out.get(c.planet) ?? []), { by, state: c.state }]); };
  add("player", e.colonies);
  for (const r of e.rivals) add(r.id, r.colonies);
  for (const [p, v] of out) if (v.length < 2) out.delete(p);
  return out;
}
/** Bring every view of shared rings in line (who holds which block). */
export function syncPlanets(e: Empire, only?: number): Empire {
  if (e.rivals.some((r) => r.id === "player")) return e; // a rival's own view (asEmpire): the real sync runs at the top level
  let next = e;
  for (const [planet, views] of sharedViews(e, only)) {
    const states = syncRing(views);
    states.forEach((st, k) => { if (st !== views[k].state) next = setColony(next, views[k].by, planet, st); });
  }
  return next;
}

// ------------------------------------------------------------------ rivals and stock
export const rivalName = (r: Rival) => RIVAL_BY_ID[r.id]?.name ?? r.id;
export const addStock = (s: GameState, k: Resource, v: number): GameState => ({ ...s, stock: { ...s.stock, [k]: s.stock[k] + v } });

export const r2 = (x: number) => Math.round(x * 100) / 100;

// ------------------------------------------------------------------ sides at war, and whose colony is whose
/** Every side's colonies, labelled with who holds them ("player" or a rival id). */
export const sideOf = (e: Empire, id: string) => (id === "player" ? e.colonies : e.rivals.find((r) => r.id === id)?.colonies ?? []);
export const atWarWith = (e: Empire, a: string, b: string) => (a === b ? false : a === "player" ? !!e.rivals.find((r) => r.id === b)?.war : b === "player" ? !!e.rivals.find((r) => r.id === a)?.war : false);
export const sideName = (id: string) => (id === "player" ? "you" : `the ${RIVAL_BY_ID[id]?.name ?? id}`);
export const sides = (e: Empire) => ["player", ...e.rivals.map((r) => r.id)];
export const techsOf = (e: Empire, id: string) => [...new Set(sideOf(e, id).flatMap((c) => c.state.techs))];

export function setColony(e: Empire, owner: string, planet: number, state: GameState): Empire {
  if (owner === "player") return { ...e, colonies: e.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? { ...r, colonies: r.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) } : r)) };
}
export function addColony(e: Empire, owner: string, c: Colony): Empire {
  if (owner === "player") return { ...e, colonies: [...e.colonies, c] };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? { ...r, colonies: [...r.colonies, c] } : r)) };
}
/** A colony is gone: with it its freighters, shipyard jobs and routes. */
export function dropColony(e: Empire, owner: string, planet: number): Empire {
  const drop = <T extends { colonies: Colony[]; hulls?: Hull[]; yards?: Yard[] }>(x: T): T => ({ ...x, colonies: x.colonies.filter((c) => c.planet !== planet),
    hulls: (x.hulls ?? []).filter((h) => h.home !== planet), yards: (x.yards ?? []).filter((y) => y.planet !== planet) });
  if (owner === "player") return { ...drop(e), routes: e.routes.filter((r) => r.from !== planet && r.to !== planet) };
  return { ...e, rivals: e.rivals.map((r) => (r.id === owner ? drop(r) : r)) };
}

// ------------------------------------------------------------------ empty colonies, and the end of the game
/** Nobody is left: no pops, no troops, no city to grow new ones in (and none on order). Such a colony is abandoned:
 *  it is dropped, and its land goes free (on a shared ring the neighbours' borders can grow into it). A colony at 0 pops
 *  that still has a city stays, as an empty outpost: settlers trickle back into free homes (POP.base) once there is food. */
export function deserted(s: GameState): boolean {
  if (s.phase !== "colony" || s.pops === undefined) return false;
  const cityOrdered = (s.queue ?? []).some((o) => o.action.kind === "district" && o.action.id === "city");
  return s.pops < 0.05 && armyStrength(s) < 1 && cities(s) === 0 && !cityOrdered;
}
/** A side is gone when it holds no colony (landed, in orbit or a foothold) and has no colony ship in flight. */
export const gone = (x: { colonies: Colony[]; fleet?: Flight[] }) => !x.colonies.length && !(x.fleet ?? []).some((f) => f.kind === "colony");
export interface Outcome { kind: "lost" | "won"; month: number }
/** A troop landing: `units` came down on `block`, `lost` of them were shot down by `owner`'s cities. */
/** A ground fight this month (march() in ground.ts), on which planet: for the news and the ring's effects. */
export type GroundFight = GroundEvent & { planet: number };
export interface Drop {
  planet: number; block: number; by: string; owner: string;
  /** Infantry and specialists that came down, and of those, what flak shot down (`lost` = pods hit in all). */
  units: number; troops: Troops; lost: number; lostInfantry: number; lostTroops: Troops;
}

/** Troop ships waiting in high orbit over a planet (one force per side per planet, built up ship by ship). `drop` is
 *  the block they go down onto next month (-1: wherever suits, for rivals); without it they wait. */
export interface Lander { planet: number; units: number; troops: Troops; drop?: number }

export const shipsOf = (e: Empire, id: string) => (id === "player" ? e.warships ?? [] : e.rivals.find((r) => r.id === id)?.warships ?? []);
export const landersOf = (e: Empire, id = "player") => (id === "player" ? e.landers ?? [] : e.rivals.find((r) => r.id === id)?.landers ?? []);
export function setLanders(e: Empire, id: string, ls: Lander[]): Empire {
  const v = ls.length ? ls : undefined;
  return id === "player" ? { ...e, landers: v } : { ...e, rivals: e.rivals.map((r) => (r.id === id ? { ...r, landers: v } : r)) };
}
export const addTroops = (a: Troops, b: Troops): Troops => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b) as [TroopId, number][]) o[k] = (o[k] ?? 0) + v;
  return o;
};
