// The empire's and rivals' shapes, and the helpers every part of the empire shares: who owns what, colonies, research shared between them, and keeping shared planets in sync.
import type { Miner } from "./bodies.ts";
import type { Debris } from "./debris.ts";
import { RIVALS } from "./data.ts";
import type { ShipClass } from "./data.ts";
import { pid, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { cities } from "./ground.ts";
import type { GroundEvent } from "./ground.ts";
import type { Hull, Route } from "./logistics.ts";
import type { Probe } from "./probes.ts";
import type { Fleet } from "./navy.ts";
import { knownTechs } from "./research.ts";
import { followFlight, holdToFly } from "./settlers.ts";
import type { Research } from "./research.ts";
import { syncRing } from "./shared.ts";
import type { View } from "./shared.ts";
import { PLAYER } from "./trade.ts";
import type { Deal } from "./trade.ts";
import type { GameState, LogEntry, Resource, Stock, TroopId, Troops, Vision } from "./types.ts";
import type { BattleRecord, Warship } from "./war.ts";

export interface Colony {
  /** Galaxy-wide planet id (system * 100 + index, see galaxy.ts). */
  planet: number;
  state: GameState;
  /** Not landed yet (phase "orbit"): the colony ship (Warship id) flying round it (settlers.ts). */
  ship?: number;
}
/** Something in flight. Planet ids are galaxy-wide; a survey flight's `to` is planet 0 of the target system. */
export interface Flight {
  kind: "survey" | "freight" | "trade";
  from: number;
  to: number;
  depart: number;
  arrive: number;
  cargo?: { resource: Resource; amount: number };
  /** The freighter flying it, and the route it serves (freight only; balancing trips have no route). */
  hull?: number;
  route?: number;
  /** Systems it passes through, origin to destination: where war will block or intercept it. */
  path?: number[];
  /** It jumps on fuel (jump.ts): it charges over `from`, then is there. */
  jump?: true;
  /** A trade trip to a foreign depot (kind "trade"): sell the cargo there, or buy `amount` and bring it home. */
  deal?: { side: "sell" | "buy"; resource: Resource; amount: number };
}
/** A job at a colony's shipyard: a colony ship, a freighter, or a survey ship being readied for `target` (a system).
 *  `waiting` is what still has to arrive at this colony's depot; the job only progresses once it is all here. */
export interface Yard { planet: number; left: number; kind?: "colony" | "freighter" | "survey" | "warship" | "ring" | "miner" | "gate"; target?: number; waiting?: Partial<Stock>;
  /** HULLS id of a freighter job (default: the plain freighter). */
  hull?: string;
  /** Warship class of a warship job (default frigate). */
  cls?: ShipClass;
  /** Orbital goods taken from the depot so far, and the crew drafted for it (pops): given back on cancel. */
  paid?: Partial<Stock>; pops?: number }

/** What you and every rival have alike, so a rule can treat any side the same (factionOf). */
export interface Faction {
  /** Systems surveyed (the home system is known from the start). */
  known: number[];
  colonies: Colony[];
  /** Lane routes (rivals' include trade routes, trade.ts). */
  routes: Route[];
  /** Ships and cargo in flight. */
  fleet: Flight[];
  /** Ships being built. */
  yards: Yard[];
  /** Freighters, and the next id for hulls, routes, warships and fleets. */
  hulls: Hull[];
  nextId: number;
  /** Warships (war.ts), and the systems enemy fleets hold against this side (civilian flights route around them). */
  warships: Warship[];
  avoid: number[];
  /** Fleets: named groups of warships with standing orders (navy.ts). */
  navy: Fleet[];
  /** The treasury: credits come from selling to other factions and pay for buying from them. A ledger, not cargo. */
  credits: number;
  /** Goods this side won't sell to visiting freighters. */
  embargo: Resource[];
  /** Mining ships (bodies.ts): idle, or working a belt or a debris field, hauling loads home. */
  miners: Miner[];
  /** Survey drones (probes.ts), and per planet what they have seen of worlds this side holds no colony on. */
  probes: Probe[];
  charts: Record<number, Vision[]>;
  /** Freighters that can may jump on fuel when troops would starve before a slow one is there (logistics.ts). */
  jumpFreight: boolean;
}
/** The keys of Faction, for copying one side's holdings between shapes (rivals.ts asEmpire). */
export const FACTION_KEYS = ["known", "colonies", "routes", "fleet", "yards", "hulls", "nextId", "warships", "avoid", "navy", "credits", "embargo", "miners", "probes", "charts", "jumpFreight"] as const satisfies readonly (keyof Faction)[];
/** A side with nothing yet (fill in what it starts with). */
export const newFaction = (): Faction => ({ known: [], colonies: [], routes: [], fleet: [], yards: [], hulls: [], nextId: 1, warships: [], avoid: [], navy: [], credits: 0, embargo: [], miners: [], probes: [], charts: {}, jumpFreight: true });

/** You: your side, plus the galaxy and everything only the player has. */
export interface Empire extends Faction {
  galaxy: Galaxy;
  /** Your best so far (for the end screen): most colonies and pops held at once. Missing in older saves. */
  best?: { colonies: number; pops: number };
  /** You won and chose to keep playing: the end screen doesn't come back. */
  playOn?: boolean;
  /** AI factions playing the same rules. */
  rivals: Rival[];
  /** Months since the first landing anywhere. */
  month: number;
  /** Galaxy-level news (contact, pacts, rival expansion). */
  news: LogEntry[];
  /** Troop landings this month, for the UI to play out (replaced every month). */
  drops?: Drop[];
  /** Ground fights this month on every shared ring (replaced every month). */
  groundFights?: GroundFight[];
  /** Debris fields left by battles (debris.ts), for mining ships to salvage. Missing in older saves. */
  debris?: Debris[];
  /** This month's space battles you fought in (war.ts), for the orbit show. */
  battles?: BattleRecord[];
  /** This month's raids on freighters (raids.ts): over which planet, by whom, on whom, how many, and the cargo they dropped. */
  raids?: { planet: number; by: string; on: string; n: number; goods: Partial<Record<Resource, number>> }[];
  /** The research queue and progress (techs themselves live on every colony's state). */
  research: Research;
  /** Recent deals between factions (yours, and rivals' you can see). */
  deals?: Deal[];
  /** How two rivals stand with each other, by pairKey (ties.ts). Only pairs with something to say: a solo game has none. */
  ties?: Record<string, Tie>;
}
/** How two sides stand with each other (ties.ts). */
export interface Tie {
  met: boolean;
  metAt?: number;
  relation: number;
  pact: boolean;
  /** One person offered the other a pact: who did. */
  offer?: string;
  /** At war since this month, who declared it, and who asks for peace. */
  war: { since: number; by: string; suing?: string } | null;
  /** `by` masses its fleet for war on the other (see Rival.threat). */
  threat?: { by: string; at: number; staging: number; tribute: number };
}
/** The key of a pair of rivals in Empire.ties. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** An AI faction: a side like yours, plus how it stands with you. */
export interface Rival extends Faction {
  id: string;
  /** A person plays this side (playing together): the AI makes no war plans for it, and its feelings don't drift. */
  person?: boolean;
  /** One of you offered the other a pact (between people both have to want it): who did. */
  offer?: string;
  met: boolean;
  relation: number;
  pact: boolean;
  /** At war with you since this month (null: at peace). */
  war: { since: number; suing?: boolean; /** Who asks for peace, if not this side. */ askedBy?: string; /** It declared (not you): it besieges WAR.siege months before troops go in. */ theirs?: boolean } | null;
  /** After a landing that was shot down or wiped out, no new troop ship before this month. */
  invadeAfter?: number;
  /** Its offensive against you (offensives.ts): your colony it goes for, its own where the fleet and the army gather, since
   *  when, and once they set off the month they are there. */
  invasion?: { target: number; base: number; since: number; sent?: number };
  /** The ship it sent raiding (raids.ts; -1: none any more), where, and until when. */
  raid?: { ship: number; target: number; until: number };
  /** The month it met you (missing in old saves: long ago). */
  metAt?: number;
  /** Getting ready for war on you (war.ts rivalWar): its fleet masses at `staging` (a system of its own) and it declares
   *  at month `at` unless you pay `tribute` credits or relations mend. */
  threat?: { at: number; staging: number; tribute: number };
  /** Other rivals it has a trade pact with. */
  partners: string[];
}

/** A side by id ("player" is you), or undefined if it's gone. */
export const factionOf = (e: Empire, id: string): Faction | undefined => (id === PLAYER ? e : e.rivals.find((r) => r.id === id));
/** Change one side's holdings (fn gets the side and returns the fields that change). */
export function patchFaction(e: Empire, id: string, fn: (f: Faction) => Partial<Faction>): Empire {
  if (id === PLAYER) return { ...e, ...fn(e) };
  return { ...e, rivals: e.rivals.map((r) => (r.id === id ? { ...r, ...fn(r) } : r)) };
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

// ------------------------------------------------------------------ sides (for the mining berths, bodies.ts)
export const playerSide = (e: Empire) => ({ id: PLAYER, colonies: e.colonies, miners: e.miners, warships: e.warships, known: e.known, avoid: e.avoid });
export const allSides = (e: Empire) => [playerSide(e), ...e.rivals.map((r) => ({ id: r.id, colonies: r.colonies, miners: r.miners, warships: r.warships, known: r.known, avoid: r.avoid }))];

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
export function withColony(e: Empire, planet: number, state: GameState): Empire {
  const x = holdToFly(e, planet, state);
  return syncPlanets(shareTechs(followFlight({ ...x, colonies: x.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) })), planet);
}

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
export const sideOf = (e: Empire, id: string) => factionOf(e, id)?.colonies ?? [];
export const atWarWith = (e: Empire, a: string, b: string) => (a === b ? false : a === "player" ? !!e.rivals.find((r) => r.id === b)?.war : b === "player" ? !!e.rivals.find((r) => r.id === a)?.war : !!e.ties?.[pairKey(a, b)]?.war);
export const sideName = (id: string) => (id === "player" ? "you" : `the ${RIVAL_BY_ID[id]?.name ?? id}`);
export const sides = (e: Empire) => ["player", ...e.rivals.map((r) => r.id)];
export const techsOf = (e: Empire, id: string) => [...new Set(sideOf(e, id).flatMap((c) => c.state.techs))];

export const setColony = (e: Empire, owner: string, planet: number, state: GameState): Empire =>
  patchFaction(e, owner, (f) => ({ colonies: f.colonies.map((c) => (c.planet === planet ? { ...c, state } : c)) }));
export const addColony = (e: Empire, owner: string, c: Colony): Empire => patchFaction(e, owner, (f) => ({ colonies: [...f.colonies, c] }));
/** A colony is gone: with it its freighters and shipyard jobs (and your routes from or to it). */
export function dropColony(e: Empire, owner: string, planet: number): Empire {
  return patchFaction(e, owner, (f) => ({ colonies: f.colonies.filter((c) => c.planet !== planet), hulls: f.hulls.filter((h) => h.home !== planet),
    yards: f.yards.filter((y) => y.planet !== planet), ...(owner === PLAYER ? { routes: f.routes.filter((r) => r.from !== planet && r.to !== planet) } : {}) }));
}

// ------------------------------------------------------------------ empty colonies, and the end of the game
/** No city and no pops (Tijmen 2026-12-12: such a colony is abandoned, troops or not: they disband). It is
 *  dropped, and its land goes free (on a shared ring the neighbours' borders can grow into it). A colony at 0 pops that
 *  still has a city (or one on order) stays, as an empty outpost: settlers trickle back into free homes (POP.base) once
 *  there is food. An invasion's foothold is exempt: it has no city or pops by nature, and the ground war decides it. */
export function deserted(s: GameState): boolean {
  if (s.phase !== "colony" || s.pops === undefined || s.beachhead) return false;
  const cityOrdered = s.queue.some((o) => o.action.kind === "district" && o.action.id === "city");
  return s.pops < 0.05 && cities(s) === 0 && !cityOrdered;
}
/** A side is gone when it holds no colony (landed, in orbit or a foothold) and has no colony ship left. */
export const gone = (x: Pick<Faction, "colonies" | "warships">) => !x.colonies.length && !x.warships.some((w) => w.cls === "colony");
export interface Outcome { kind: "lost" | "won"; month: number }
/** A troop landing: `units` came down on `block`, `lost` of them were shot down by `owner`'s cities. */
/** A ground fight this month (march() in ground.ts), on which planet: for the news and the ring's effects. */
export type GroundFight = GroundEvent & { planet: number };
export interface Drop {
  planet: number; block: number; by: string; owner: string;
  /** Infantry and specialists that came down, and of those, what flak shot down (`lost` = pods hit in all). */
  units: number; troops: Troops; lost: number; lostInfantry: number; lostTroops: Troops;
}

/** An army in orbit: the troops aboard one side's transports parked over a planet (armies.ts), summed. `drop` is the
 *  block they go down onto next month (-1: wherever suits, for rivals); without it they wait. `ships`: the transports. */
export interface Lander { planet: number; units: number; troops: Troops; drop?: number; ships: number[] }

export const shipsOf = (e: Empire, id: string) => factionOf(e, id)?.warships ?? [];
/** Each side's armies in orbit, one per planet: its loaded transports parked there (Tijmen 2026-12-18: real ships). */
export function landersOf(e: Empire, id = PLAYER): Lander[] {
  const out = new Map<number, Lander>();
  for (const w of shipsOf(e, id)) {
    if (!w.load || w.to !== undefined) continue;
    const planet = w.planet ?? pid(w.at, 0);
    const l = out.get(planet) ?? { planet, units: 0, troops: {}, ships: [] };
    out.set(planet, { ...l, units: r2(l.units + w.load.units), troops: addTroops(l.troops, w.load.troops), drop: l.drop ?? w.drop, ships: [...l.ships, w.id] });
  }
  return [...out.values()].filter((l) => l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0) > 0).sort((a, b) => a.planet - b.planet);
}
export const addTroops = (a: Troops, b: Troops): Troops => {
  const o = { ...a };
  for (const [k, v] of Object.entries(b) as [TroopId, number][]) o[k] = (o[k] ?? 0) + v;
  return o;
};
