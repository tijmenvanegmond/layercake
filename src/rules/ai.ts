// A simple greedy planner that plays one planet game with the same check/apply as the player.
// Used by rival factions, and by the smoke test that proves fresh planets are playable.
import { shiftSoon } from "./climate.ts";
import { BUILDINGS, CITY_FOCI, CLIMATE, CORE, DISTRICTS, FLIGHT, FREIGHT, HAPPY, LEVELS, MARKET, ORBITALS, POP, RECRUIT, STRUT, TECHS, TERRAIN_ACTIONS } from "./data.ts";
import { freeSlot, SLOTS, apply, bodyOfClass, builders, BUILDING_BY_ID, DISTRICT_BY_ID, FOCUS_BY_ID, ORBITAL_BY_ID, buildingsOn, check, countOrbital, orbitals, costOf, economy, freeSurface, heatOf, hoverOver, isMilitary, launchCapacity, levelOf, DEPOT_GOODS, linksAt, maxLevelOf, orbitLinkChange, order, picksSpec, planOf, setLift, setPlan, setPower, specialized, unlocksOf, hasBuilding, hasDeposit } from "./engine.ts";
import type { Economy } from "./engine.ts";
import type { Action, Block, GameState, Mult, Output, Resource, TroopId, Yield } from "./types.ts";
import { checkRecruit, demobilise, recruit, recruitSite, standDown, unlockedBy } from "./ground.ts";
import { happiness } from "./pops.ts";
import { sysOf, travelTime } from "./galaxy.ts";
import { addRoute, checkRoute, holdAt, hullsAt } from "./logistics.ts";
import type { Route } from "./logistics.ts";
import { hostOf, market, PLAYER, spare, tariff } from "./trade.ts";
import type { Empire } from "./empire.ts";

/** Scan the ring evenly with the ship's survey satellites, then land where the first city's border reaches the most
 *  land (a rival's ship doesn't fly round first: it is over its site at once). */
export function aiLand(s: GameState): GameState {
  const n = s.blocks.length;
  // survey evenly round the ring, then wherever is still unknown (held or already surveyed blocks are skipped)
  const order = [0, 1, 2].map((k) => Math.floor((k * n) / 3)).concat(s.blocks.map((_, k) => k));
  for (const block of order) {
    if (s.phase !== "orbit" || (s.ship?.battery ?? 0) < FLIGHT.satellite) break;
    if (!check(s, { kind: "scan", block })) s = apply(s, { kind: "scan", block });
  }
  const reach = (k: number) => { const o = hoverOver(s, k); return check(o, { kind: "land", block: k }) ? -1 : apply(o, { kind: "land", block: k }).blocks.filter((b) => b.owned).length; };
  const sites = s.blocks.map((_, k) => reach(k));
  const best = sites.indexOf(Math.max(...sites));
  return best >= 0 && sites[best] >= 0 ? apply(hoverOver(s, best), { kind: "land", block: best }) : s;
}

/** Military districts a rival lays down for them at most. */
const MILITARY_MAX = 3;
/** Defences and barracks a colony at war (or arming for one) puts up, in this order, one at a time. */
const DEFENCES = ["bunker", "artillery_park", "flak_battery", "war_factory", "barracks", "rocket_battery", "shield_dome", "plasma_battery", "commando_school"];

/** What a rival recruits, the cheap support first: it keeps RECRUIT.aiKeep of each per building that unlocks it. */
const RECRUITS: TroopId[] = ["artillery", "engineer", "armor", "commando", "mech"];
const MECH_ROAD = ["war_orbital_defence", "war_ground_forces", "war_mechs"];
/** Rivals recruit like you do (ground.ts recruit), one order at a time; in peace, or with nobody else on the ring, whoever is
 *  trained goes into the garrison, where its transports load from. */
export function aiRecruit(s: GameState, armed = false): GameState {
  if (s.phase !== "colony") return s;
  if (!armed || !s.blocks.some((b) => b.holder)) for (const x of s.stacks ?? []) if (x.to === undefined && isMilitary(s.blocks[x.block])) s = standDown(s, x.id);
  if (s.training?.length) return s;
  const at = recruitSite(s);
  if (at < 0) return s;
  const have = (k: TroopId) => [s, ...(s.stacks ?? [])].reduce((t, x) => t + (x.troops?.[k] ?? 0), 0);
  const homes = (k: TroopId) => { const by = unlockedBy(k)!.id; return s.blocks.filter((b) => b.owned && !b.holder && buildingsOn(b).includes(by)).length; };
  const poor = { ...s, stock: { ...s.stock, minerals: s.stock.minerals - RECRUIT.aiReserve } };
  const next = RECRUITS.filter((k) => have(k) < homes(k) * RECRUIT.aiKeep && !checkRecruit(poor, at, k)).sort((a, b) => have(a) - have(b))[0];
  return next ? recruit(s, at, next) : s;
}

/** One month of decisions (no tick): place what the economy lacks, research, and expand when out of room. With
 *  `armed` (at war or arming), it first fortifies: a defence or barracks building on a free slot, one at a time. */
/** `plan`: whether it weighs everything it could build this month (aiBuild). Left out, every third month; a rival's turn
 *  passes it for the colonies it has in focus (rivals.ts), true, and false for the rest. */
export function aiMonth(s: GameState, armed = false, plan?: boolean): GameState {
  if (s.phase !== "colony") return aiLand(s);
  s = aiRecruit(s, armed);
  // a levy while at war (or arming) drafts more infantry; in peace, or once it breeds unrest, they go back to work
  const unrest = s.unrest ?? 0;
  if (armed && !s.levy && s.pops !== undefined && unrest < HAPPY.ai.levyOff / 2) s = { ...s, levy: true };
  else if (s.levy && (!armed || (unrest >= HAPPY.ai.levyOff && !s.scars))) s = demobilise(s); // never while fighting at home
  if (armed && !s.queue.some((o) => (o.action.kind === "building" && DEFENCES.includes(o.action.id)) || (o.action.kind === "district" && o.action.id === "military"))) {
    const have = new Set(s.blocks.filter((b) => b.owned && !b.holder).flatMap(buildingsOn));
    const todo = DEFENCES.filter((x) => !have.has(x) && (!BUILDING_BY_ID[x].spec || specialized(s, BUILDING_BY_ID[x].spec!)));
    let placed = false;
    for (const id of todo) {
      const k = s.blocks.findIndex((_, block) => !check(s, { kind: "building", id, block }));
      if (k >= 0) { s = order(s, { kind: "building", id, block: k }); placed = true; break; }
    }
    // defences only go on military districts: when every slot is full, level one up (a slot per level), else lay a
    // new one down (a few at most)
    const bare = s.blocks.some((b) => b.owned && !b.holder && b.district === "military" && freeSlot(b) >= 0);
    if (!placed && todo.length && !bare && !s.queue.some((o) => o.action.kind === "upgrade")) {
      const up = s.blocks.findIndex((b, block) => b.district === "military" && !check(s, { kind: "upgrade", block }));
      if (up >= 0) s = order(s, { kind: "upgrade", block: up });
      else if (s.blocks.filter((b) => b.district === "military").length < MILITARY_MAX) {
        const k = s.blocks.findIndex((_, block) => !check(s, { kind: "district", id: "military", block }));
        if (k >= 0) s = order(s, { kind: "district", id: "military", block: k });
      }
    }
  }
  // an orbital cannon over a military district, once it knows how
  if (armed && !countOrbital(s, "cannon") && !s.queue.some((o) => o.action.kind === "orbital" && o.action.id === "cannon")) {
    const k = s.blocks.findIndex((_, block) => !check(s, { kind: "orbital", id: "cannon", block, layer: 0 }));
    if (k >= 0) s = order(s, { kind: "orbital", id: "cannon", block: k, layer: 0 });
  }
  // unhappy people: a park on a city with a free slot, one at a time (in peace: defences come first)
  if (!armed && happiness(s).value < HAPPY.ai.unhappy && !s.queue.some((o) => o.action.kind === "building" && o.action.id === "park")) {
    const k = s.blocks.findIndex((_, block) => !check(s, { kind: "building", id: "park", block }));
    if (k >= 0 && freeSurface(s, "minerals") - (costOf(s, { kind: "building", id: "park", block: k }).surface.minerals ?? 0) >= 60) s = order(s, { kind: "building", id: "park", block: k });
  }
  // housing, food, power and the goods the economy lacks: the best value for minerals on the whole ring (aiBuild)
  s = aiSwitch(s);
  const e = economy(s);
  if (plan !== false) s = aiBuild(s, e, armed, plan);
  const rich = { ...s, stock: { ...s.stock, minerals: 1e9 } };
  // room: free land for a district it has a use for (a ring full of farm sites is full when food piles up)
  const w = needs(s, e);
  const useful = [w.minerals >= 1.5 && "mine", w.food >= 0.5 && "farm", w.energy >= 1.5 && "energy", w.minerals < 3 && "industry"].filter((x) => x) as string[];
  const room = s.blocks.some((b, k) => !b.district && useful.some((id) => !check(rich, { kind: "district", id, block: k })));
  // a full ring with no alloys: rebuild a surplus generator or farm as industry (the one bit of replanning it does)
  if (e.net.alloys <= 0 && !s.blocks.some((b) => b.district === "industry") && s.stock.minerals >= DISTRICTS.find((d) => d.id === "industry")!.cost
    && !s.blocks.some((_, k) => !check(s, { kind: "district", id: "industry", block: k }))) {
    const spare = (d: string) => (d === "energy" ? e.power.supply - e.power.demand >= 6 : d === "farm" ? e.net.food >= 6 : false);
    const k = s.blocks.findIndex((b, k) => b.district && !b.building && spare(b.district) && s.queue.length < builders(s)
      && !check(s, { kind: "demolish", block: k }) // not one an enemy's troops hold on a shared planet
      && !check(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k }));
    if (k >= 0) s = order(apply(s, { kind: "demolish", block: k }), { kind: "district", id: "industry", block: k });
  }
  // at war with a War Factory up, it saves its research for mechs first
  const goal = armed && s.blocks.some((b) => b.owned && !b.holder && buildingsOn(b).includes("war_factory")) ? MECH_ROAD.find((id) => !s.techs.includes(id)) : undefined;
  for (const t of TECHS) if ((!goal || t.id === goal) && !check(s, { kind: "research", id: t.id })) s = apply(s, { kind: "research", id: t.id });
  // land a risen sea drowned comes back first (climate.ts), one block at a time
  if (!s.queue.some((o) => o.action.kind === "terrain")) {
    const k = s.blocks.findIndex((b, k) => b.drowned && !check(s, { kind: "terrain", id: "reclaim", block: k }));
    if (k >= 0) s = order(s, { kind: "terrain", id: "reclaim", block: k });
  }
  if (room) return s;
  // out of room: clear a held feature (jungle, swamp, ice, ruins) into land districts can use, else reclaim shallow sea
  // (climate.ts), one at a time
  if (!s.queue.some((o) => o.action.kind === "terrain")) {
    for (const t of TERRAIN_ACTIONS.filter((x) => x.clear || x.find || x.id === "reclaim")) {
      const k = s.blocks.findIndex((_, k) => !check(s, { kind: "terrain", id: t.id, block: k }));
      if (k >= 0) { s = order(s, { kind: "terrain", id: t.id, block: k }); break; }
    }
  }
  // out of room for what we want: found a city on land our cities' scans show past the border, else grow one
  if (s.queue.some((o) => o.action.kind === "district" && o.action.id === "city")) return s;
  const owned = s.blocks.filter((b) => b.owned).length;
  const gains = s.blocks.map((_, k) => (check(s, { kind: "district", id: "city", block: k }) ? 0
    : apply(s, { kind: "district", id: "city", block: k }).blocks.filter((b) => b.owned).length - owned));
  const best = Math.max(...gains);
  if (best > 0) return order(s, { kind: "district", id: "city", block: gains.indexOf(best) });
  // a ring habitat with nothing left to build on: add two segments, next to its first city (so its border takes them)
  const grow = { kind: "extend" as const, block: Math.max(0, s.blocks.findIndex((b) => b.owned && !b.holder && b.district === "city")) };
  if (!check(s, grow)) return order(s, grow);
  return s;
}

/** Out of minerals with nothing coming in (industry eats it all): switch an industrial district off until a mine or two
 *  (or new land) pays for itself, then back on. Without this a colony can sit on 0 minerals a month forever. */
export function aiSwitch(s: GameState): GameState {
  const e = economy(s), off = s.off ?? [];
  if (!needs(s, e).floor && !off.length) return s; // a ring habitat has nothing to dig: its industry runs on what it has
  const lit = s.blocks.findIndex((b, k) => b.owned && !b.holder && b.district === "industry" && !off.includes(k));
  if (e.net.minerals < 1 && freeSurface(s, "minerals") < 100 && lit >= 0) return setPower(s, lit, false);
  const dark = off.find((k) => s.blocks[k]?.district === "industry");
  if (dark !== undefined && (e.net.minerals >= 5 || freeSurface(s, "minerals") >= 300)) return setPower(s, dark, true);
  return s;
}

/** Buildings the AI puts on free slots for its economy (defences go up in aiMonth's armed step). */
const ECONOMY_BUILDINGS = ["foundry", "smelter", "refinery", "oil_rig", "crystal_harvester", "recycler", "hydroponics", "purifier", "power_plant", "wind_turbine", "tidal", "sun_mirrors", "solar_furnace", "cryo_lab", "battery", "lab", "observatory", "arcology", "park", "vertical_farm", "core_tap", "spaceport"];
/** Orbital structures it builds for its economy, in either layer (shipyards, depots and guns have their own rules). */
const ECONOMY_ORBITALS = ORBITALS.filter((o) => ["solar", "habitat", "zero_g", "elevator"].includes(o.kind));
const GOODS: Output[] = ["minerals", "food", "alloys", "research", "energy"];
/** What one more a month of each good (power: spare power; housing: room for pops) is worth to this colony now: what it
 *  lacks counts for more, what piles up for little. */
export function needs(s: GameState, e: Economy): Record<Output | "housing" | "floor", number> {
  const spare = e.power.supply - e.power.demand;
  const hungry = (e.net.food < 1 + POP.food * Math.max(0, e.housing - e.pops) && s.stock.food < 300) || e.shortages.includes("food");
  return {
    food: hungry ? 3 : s.stock.food > 150 ? 0.05 : 0.5,
    energy: spare < 1 ? 3 : spare < 3 ? 1.5 : spare < 8 ? 0.3 : 0.05,
    minerals: e.net.minerals < 4 ? 3 : e.net.minerals < 8 ? 1.5 : 1,
    alloys: e.net.alloys + e.orbitNet.alloys <= 0 ? 4.5 : e.net.alloys + e.orbitNet.alloys < 5 ? 3 : 2,
    research: 1.2,
    fuel: 0, // (only a side at odds with somebody makes it, aiMonth)
    // pops fill new homes only while there are jobs for them (or about to be)
    housing: e.housing - e.workersDemand < 2 ? 1.2 : 0.1,
    // the minerals a month it keeps for building on (a ring habitat has no ground to mine: there it lives on what it has)
    floor: bodyOfClass(s.planetClass) === "ring" ? 0 : 3,
  };
}
/** The goods' worth of doing `a` on this colony a month from now (staffing, synergies, hubs and power all counted). */
function gain(s: GameState, a: Action, w: Record<Output | "housing" | "floor", number>): number {
  const was = economy(s), now = economy(apply(s, a));
  // never trade the colony into a deficit of minerals, food or power (it could not build its way back out)
  const spare = (x: Economy) => x.power.supply - x.power.demand;
  if ((now.net.minerals < w.floor && now.net.minerals < was.net.minerals) || (now.net.food < 0.5 && now.net.food < was.net.food)
    || (spare(now) < 0 && spare(now) < spare(was))) return 0;
  let v = (now.housing - was.housing) * w.housing + (now.credits - was.credits) * 0.8;
  for (const k of GOODS) v += ((k === "energy" ? now.power.supply - now.power.demand - (was.power.supply - was.power.demand) : now.net[k] - was.net[k]) + (k === "energy" ? 0 : now.orbitNet[k] - was.orbitNet[k])) * w[k];
  return v;
}
/** What it costs, in minerals (alloys count double). */
const price = (s: GameState, a: Action) => {
  const c = costOf(s, a), t = (k: Resource) => (c.surface[k] ?? 0) + (c.orbit[k] ?? 0);
  return Math.max(10, t("minerals") + 2 * t("alloys") + 0.5 * t("food"));
};
/** Months until this colony could pay for `a` at its current income (Infinity if never). */
function wait(s: GameState, e: Economy, a: Action): number {
  const c = costOf(s, a);
  let m = 0;
  for (const k of ["minerals", "alloys", "food"] as Resource[]) {
    const need = (c.surface[k] ?? 0) + (c.orbit[k] ?? 0) - freeSurface(s, k) - Math.max(s.orbitStock[k], s.nearby?.[k] ?? 0);
    if (need > 0) m = Math.max(m, need / Math.max(0, e.net[k] + e.orbitNet[k]));
  }
  return m;
}
/** The colony with goods to spare on the surface: what it could build once it has saved up (orbit stays as it is, so
 *  the month's launches don't swing the sums). */
const richOf = (s: GameState): GameState => ({ ...s, stock: { minerals: 1e9, food: 1e9, alloys: 1e9, research: s.stock.research, fuel: 0 } });
/** Neighbour links block k would gain if it became `as` (good ones count 1, bad ones -1). */
function linkGain(blocks: Block[], k: number, as: Block, techs: readonly string[]): number {
  const sum = (bs: Block[]) => linksAt(bs, k, techs).reduce((t, x) => t + (x.synergy.bad ? -1 : 1), 0);
  return sum(blocks.map((b, i) => (i === k ? as : b))) - sum(blocks);
}
/** Everything it could build on this colony with enough goods: districts on free land, levels, buildings in free
 *  slots, a specialization for a grown city, and economy structures in both orbit layers. Cheap filters first, then the rules.
 *  `sites` per kind (the first ones round the ring), only the kinds in `keys` if given. */
/** Good orbit links less bad ones that an orbital in this slot would add. */
function orbitLinkGain(orbit: (string | null)[][], block: number, layer: number, id: string): number {
  const n = orbit.length, near = [-2, -1, 0, 1, 2].some((d) => orbit[(block + d + n) % n].some((x, l) => x && !(d === 0 && l === layer)));
  if (!near) return 0; // nothing within two slots: no link to make (keeps the planner cheap)
  const { made, lost } = orbitLinkChange(orbit, block, layer, id), v = (l: typeof made) => l.reduce((t, x) => t + (x.synergy.bad ? -1 : 1), 0);
  return v(made) - v(lost);
}
/** The specializations worth weighing for a city here, best first: what each makes itself plus what its buildings would
 *  add on the districts this colony has, in goods it needs (`needs`). One it already has a city of counts for little. At
 *  war (or arming) a Citadel comes first: the heavy defences and tanks are behind it. */
export function specPicks(s: GameState, armed = false, w = needs(s, economy(s))): string[] {
  const mine = s.blocks.filter((b) => b.owned && !b.holder && b.district);
  const worth = (x: { add?: Yield; mult?: Mult }) => Object.entries(x.add ?? {}).reduce((t, [k, v]) => t + (k === "workers" ? 0 : v! * (w[k as Output] ?? 0)), 0)
    + Object.entries(x.mult ?? {}).reduce((t, [k, v]) => t + 4 * v! * (w[k as Output] ?? 0), 0);
  const v = (f: (typeof CITY_FOCI)[number]) => {
    if (f.military) return armed && !specialized(s, f.id) ? Infinity : -Infinity;
    if (specialized(s, f.id)) return 0.3 * worth(f.effect);
    return worth(f.effect) + (f.credits ?? 0) * 0.8 + (f.happy ? 0.5 : 0) + BUILDINGS.filter((x) => x.spec === f.id && !x.core && (!x.tech || s.techs.includes(x.tech)))
      .reduce((t, x) => t + Math.max(0, worth(x.effect) + (x.credits ?? 0) * 0.8) * mine.filter((b) => x.districts.includes(b.district!) && hasDeposit(x, b)).length, 0);
  };
  return CITY_FOCI.map((f) => ({ id: f.id, v: v(f) })).filter((x) => x.v > -Infinity).sort((a, b) => b.v - a.v).map((x) => x.id);
}
/** Specializations it weighs properly (specPicks finds them). */
const SPEC_TRIES = 2;
function options(s: GameState, armed: boolean, sites = 1, keys?: Set<string>, only?: number): { a: Action; key: string }[] {
  const rich = richOf(s), out: { a: Action; key: string }[] = [], seen = new Map<string, number>();
  const add = (a: Action, key: string) => {
    if ((keys && !keys.has(key)) || (seen.get(key) ?? 0) >= sites || check(rich, a)) return;
    seen.set(key, (seen.get(key) ?? 0) + 1); out.push({ a, key });
  };
  // the sites a kind is tried on: the ones where it would make the most neighbour links (good ones less bad ones) first,
  // then round the ring
  const ground: { a: Action; key: string; v: number }[] = [];
  // (a wind turbine also leans to the highest ground: up to +0.9, so a link still wins)
  const site = (a: Action, key: string, k: number, as: Block) => {
    if (!keys || keys.has(key)) ground.push({ a, key, v: linkGain(s.blocks, k, as, s.techs) + (key === "wind_turbine" ? 0.3 * as.height : 0) });
  };
  // a sea about to rise (climate.ts): no new Core Taps to hurry it, and nothing new on the ground it will take
  const shift = shiftSoon(s), wary = !!shift && shift.months < CLIMATE.aiWary;
  const doomed = (b: Block) => wary && /rises/.test(shift!.what) && b.terrain !== "water" && b.height === s.climate!.sea;
  let tries: string[] | undefined;
  const specs = () => (tries ??= specPicks(s, armed).slice(0, SPEC_TRIES));
  s.blocks.forEach((b, k) => {
    if (!b.owned || b.holder || (only !== undefined && k !== only)) return;
    if (!b.district && doomed(b)) return;
    if (!b.district) { for (const id of ["farm", "energy", "mine", "industry", "city"]) site({ kind: "district", id, block: k }, id, k, { ...b, district: id, level: 1 }); return; }
    if (only === undefined && b.district !== "military" && levelOf(b) < maxLevelOf(b)) {
      if (picksSpec(b)) for (const f of specs()) ground.push({ a: { kind: "upgrade", block: k, focus: f }, key: `spec ${f}`, v: 0 });
      else ground.push({ a: { kind: "upgrade", block: k }, key: `up ${b.district}`, v: 0 });
    }
    const free = freeSlot(b);
    // no new Core Taps once the core has cooled this far (the ones standing keep drawing it down)
    if (free >= 0) for (const id of ECONOMY_BUILDINGS) if (BUILDING_BY_ID[id].districts.includes(b.district) && (id !== "core_tap" || (heatOf(s) >= CORE.aiStop && !wary)))
      site({ kind: "building", id, block: k }, id, k, { ...b, [SLOTS[free]]: id });
    // a level 3 city without one (from an old save, or taken): its pick is free
    if (b.district === "city" && levelOf(b) >= LEVELS.focus && !b.focus) for (const f of specs()) site({ kind: "focus", id: f, block: k }, `spec ${f}`, k, { ...b, focus: f });
  });
  for (const g of ground.sort((x, y) => y.v - x.v)) add(g.a, g.key);
  // orbitals too: the slots where they would make the most orbit links first
  const sky: { a: Action; key: string; v: number }[] = [];
  if (only === undefined) s.orbit.forEach((slot, k) => ([0, 1] as const).forEach((layer) => {
    const here = slot[layer];
    for (const o of ECONOMY_ORBITALS) if (o.layers.includes(layer) && (o.from ? here === o.from : !here) && (!keys || keys.has(o.id)))
      sky.push({ a: { kind: "orbital", id: o.id, block: k, layer }, key: o.id, v: orbitLinkGain(s.orbit, k, layer, o.id) });
  }));
  for (const g of sky.sort((x, y) => y.v - x.v)) add(g.a, g.key);
  return out;
}
/** Its options, best worth for the price first: one site of each kind first, then a few more sites of the three best
 *  kinds (synergies make some spots better). A level that opens the second building slot is worth most of the best thing
 *  it could then put there, and a specialization part of what its buildings would add across the colony. */
export function aiRank(s: GameState, e: Economy = economy(s), armed = false) {
  const w = needs(s, e), rich = richOf(s);
  // launches are few: what lives in orbit on goods lifted from the ground must leave room for the shipyards' cargo
  const room = e.launch.capUp - e.launch.usedUp, tight = room < 4 || Object.keys(e.launch.short.capacity).length > 0;
  const eats = (a: Action) => {
    if (a.kind !== "orbital") return 0;
    const o = ORBITAL_BY_ID[a.id], was = o.from ? ORBITAL_BY_ID[o.from] : undefined, use = (x?: typeof o) => -((x?.effect.add?.minerals ?? 0) + (x?.effect.add?.food ?? 0));
    return use(o) - use(was);
  };
  // skip what only makes goods it has plenty of (the sums below are the month's dearest part)
  const makes = (a: Action): number => {
    const y = (x?: { add?: Yield; mult?: Mult }) => Math.max(0, ...Object.entries({ ...x?.add, ...x?.mult }).map(([k, v]) => (v! > 0 ? (k === "workers" ? w.housing : w[k as Output] ?? 1) : 0)));
    if (a.kind === "district") return a.id === "city" ? Math.max(w.housing, 0.5) : y({ add: DISTRICT_BY_ID[a.id].yield });
    if (a.kind === "building") return BUILDING_BY_ID[a.id].battery ? w.energy : y(BUILDING_BY_ID[a.id].effect);
    if (a.kind === "orbital") return y(ORBITAL_BY_ID[a.id].effect) + (ORBITAL_BY_ID[a.id].lift ? 1 : 0);
    return 1;
  };
  /** What the buildings a new specialization unlocks would add on the colony's other blocks. */
  const opens = (up: GameState, f: string, at: number) => {
    const ids = unlocksOf(f).map((x) => x.id);
    if (FOCUS_BY_ID[f].military) return armed ? 6 : 0;
    return options(up, armed, 3, new Set(ids)).reduce((t, b) => t + ("block" in b.a && b.a.block !== at ? Math.max(0, gain(up, b.a, w)) : 0), 0);
  };
  const score = (list: { a: Action; key: string }[]) => list.filter(({ a }) => (eats(a) <= 0 || eats(a) + 4 <= room) && makes(a) >= 0.1).map(({ a, key }) => {
    let v = gain(rich, a, w);
    if (a.kind === "orbital" && ORBITAL_BY_ID[a.id].lift && tight) v += 3; // an elevator when launches run short
    if (a.kind === "upgrade" && levelOf(s.blocks[a.block]) < LEVELS.slot2) {
      // a level toward the second slot: worth most of the best it could then hold (a step short of it, half that), so
      // cities don't sit at level 1 once every level-up on its own pays too little (seen once cities scan their own land)
      let up = apply(rich, a);
      const steps = LEVELS.slot2 - levelOf(up.blocks[a.block]);
      for (let k = 0; k < steps && !check(up, a); k++) up = apply(up, a);
      const at = up.blocks[a.block];
      if (picksSpec(at)) { const f = specPicks(up, armed, w)[0], pick = { ...a, focus: f }; if (!check(up, pick)) { up = apply(up, pick); if (!specialized(s, f)) v += 0.2 * opens(up, f, a.block); } }
      else if (a.focus && !specialized(s, a.focus)) v += 0.5 * opens(up, a.focus, a.block);
      if (levelOf(up.blocks[a.block]) >= LEVELS.slot2)
        v += (steps ? 0.35 : 0.7) * Math.max(0, ...options(up, armed, 1, undefined, a.block).map((b) => gain(up, b.a, w)));
    }
    return { a, key, v, score: v / price(s, a) };
  }).filter((x) => x.v > 0.3);
  const first = score(options(s, armed)).sort((x, y) => y.score - x.score);
  const top = new Set(first.slice(0, 3).map((x) => x.key)), had = new Set(first.map((x) => JSON.stringify(x.a)));
  const more = score(options(s, armed, 4, top).filter((x) => !had.has(JSON.stringify(x.a))));
  return [...first, ...more].sort((x, y) => y.score - x.score);
}
/** Colonies a rival weighs its options on in a month (aiFocus). */
const AI_FOCUS = 1;
/** Longest a colony saving up for something goes without weighing its options again (months). */
const AI_REST = 6;
/** Every third month, while its builders aren't all busy: of everything it could build, the best worth for its price (up
 *  to one order more than it has builders, on different blocks). If the best is out of reach today but within three years at its income, it saves up for it
 *  instead of buying something worse. */
export function aiBuild(s: GameState, e: Economy = economy(s), armed = false, focus = false): GameState {
  if (!(focus || (s.tick + s.seed) % 3 === 0) || !wantsToPlan(s, e)) return s;
  const enough = builders(s) + 1;
  const busy = new Set<number>();
  for (const { a } of aiRank(s, e, armed)) {
    const at = "block" in a ? a.block : -1;
    if (busy.has(at)) continue;
    if (!check(s, a)) {
      s = order(s, a); busy.add(at);
      if (s.queue.length >= enough) return s;
    } else if (wait(s, e, a) <= 36) {
      return busy.size ? s : rest(s, wait(s, e, a), e); // save up for it
    }
  }
  return busy.size ? s : rest(s, AI_REST, e); // nothing worth building (a grown colony, mostly)
}
/** Whether weighing its options could buy anything: a free builder, not resting (unless it ran short since), and goods
 *  to pay with (nothing on the list costs less than that). */
export function wantsToPlan(s: GameState, e: Economy = economy(s)): boolean {
  return s.phase === "colony" && s.queue.length < builders(s) + 1 && !(s.tick < (s.aiRest ?? 0) && !(pinched(e) && !s.aiRestPinched))
    && !(freeSurface(s, "minerals") < 100 && freeSurface(s, "alloys") + s.orbitStock.alloys < 30);
}
/** The colonies a rival weighs its options on this month, like a player looking at a few worlds at a time: the ones short
 *  of power or a good first, then the rest by turns (so the month's cost no longer grows with its colony count). */
export function aiFocus(states: GameState[], month: number, budget = AI_FOCUS): Set<number> {
  const n = states.length, want = states.map((s, i) => ({ i, e: s.phase === "colony" ? economy(s) : null })).filter((x) => x.e && wantsToPlan(states[x.i], x.e));
  const turn = (i: number) => (i - month % Math.max(1, n) + n) % Math.max(1, n);
  want.sort((a, b) => Number(pinched(b.e!)) - Number(pinched(a.e!)) || turn(a.i) - turn(b.i));
  return new Set(want.slice(0, budget).map((x) => x.i));
}
/** Short of power or a good: a resting colony looks again at once. */
const pinched = (e: Economy) => e.power.load < e.power.demand - 0.01 || (e.power.charge <= 0 && e.power.net < 0) || e.shortages.length > 0;
/** Weighing every option is most of a late game's month, and a colony that found nothing to buy (or is saving up for its
 *  best) finds the same next time: it rests until it could pay, half a year at most. Its orders and the rest of aiMonth go on.
 *  Running short breaks the rest, unless it was short already when it found nothing (late, many colonies sit short of
 *  power for years and weighed everything every third month for nothing). */
const rest = (s: GameState, months: number, e: Economy): GameState =>
  ({ ...s, aiRest: s.tick + Math.min(AI_REST, Math.floor(months)), aiRestPinched: pinched(e) || undefined });
/** No shipyard yet (built or queued): order one in low orbit (else high) over the first block that takes it. Goods missing in
 *  orbit are waited for, so this also tells the lifts what to bring up. */
export function aiShipyard(s: GameState): GameState {
  if (s.phase === "colony" && s.queue.length < builders(s) && s.orbitStock.alloys >= 250) {
    // well stocked: make the shipyard a Drydock (cruisers), and later a Fleet Yard (battleships)
    for (const [from, to, need] of [["shipyard", "shipyard2", 250], ["shipyard2", "shipyard3", 400]] as const) {
      const at = orbitals(s.orbit).find((o) => o.id === from);
      const up = at && s.orbitStock.alloys >= need && { kind: "orbital", id: to, block: at.block, layer: at.layer } as const;
      if (up && !check(s, up)) return order(s, up);
    }
  }
  if (s.phase !== "colony" || countOrbital(s, "shipyard") || s.queue.some((o) => o.action.kind === "orbital" && o.action.id === "shipyard")) return s;
  const lots = { ...s, orbitStock: { minerals: 1e9, energy: 1e9, food: 1e9, alloys: 1e9, research: 0, fuel: 0 } };
  // low orbit first (cheaper, and out of the line of fire), else high
  const slot = ([0, 1] as const).flatMap((layer) => s.blocks.map((_, block) => ({ block, layer })))
    .find((x) => !check(lots, { kind: "orbital", id: "shipyard", ...x }));
  if (!slot) return s;
  // order it with what is in orbit now; the rest is waited for (launches lift it by themselves)
  const a = { kind: "orbital", id: "shipyard", ...slot } as const;
  if (check(s, a) && !/^Needs /.test(check(s, a)!)) return s;
  return { ...order({ ...s, nearby: lots.orbitStock }, a), nearby: s.nearby };
}

/** A Fuel Refinery (jump.ts), beside an Oil Rig if it has one: a rival at odds with somebody wants one (rivals.ts). */
export function aiRefinery(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  const spots = s.blocks.map((_, block) => block).filter((block) => !check(s, { kind: "building", id: "fuel_refinery", block }));
  const oil = (k: number) => [k - 1, k + 1].filter((j) => { const b = s.blocks[(j + s.blocks.length) % s.blocks.length]; return !b.holder && hasBuilding(b, "oil_rig"); }).length;
  const block = spots.sort((a, b) => oil(b) - oil(a))[0];
  return block === undefined ? s : order(s, { kind: "building", id: "fuel_refinery", block });
}

/** The next Jump Strut on a ring habitat (jump.ts), one at a time up to STRUT.ai: a rival at odds with somebody wants them. */
export function aiStruts(s: GameState): GameState {
  if (s.phase !== "colony" || bodyOfClass(s.planetClass) !== "ring" || countOrbital(s, "strut") >= STRUT.ai) return s;
  if (s.queue.some((o) => o.action.kind === "orbital" && o.action.id === "strut")) return s;
  const block = s.blocks.findIndex((_, i) => !check(s, { kind: "orbital", id: "strut", block: i, layer: 0 }));
  return block < 0 ? s : order(s, { kind: "orbital", id: "strut", block, layer: 0 });
}

// ------------------------------------------------------------------ trade
/** A world that eats more food than it grows drains its depot's food share (freighters and convoys bring it from
 *  feeding worlds); once it grows a surplus again, it feeds. */
export function aiFood(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  const eco = economy(s), use = eco.surfaceUse.food ?? 0, hungry = eco.net.food < 0 && s.stock.food < 12 * use;
  const plan = planOf(s, "food");
  if (hungry && plan === "feed") return setPlan(s, "food", "drain");
  if (!hungry && plan === "drain" && eco.net.food > 0 && s.stock.food >= 12 * use) return setPlan(s, "food", "feed");
  return s;
}

/** Lift what piles up on the surface into orbit, where freighters can sell it; stop once the pile is gone.
 *  Uses only launch capacity that other orders leave free. */
export function aiExport(s: GameState): GameState {
  if (s.phase !== "colony") return s;
  let free = launchCapacity(s).up - (s.lifts ?? []).filter((l) => l.up).reduce((t, l) => t + l.amount, 0);
  for (const k of [...DEPOT_GOODS].sort((a, b) => s.stock[b] - s.stock[a])) {
    const cur = (s.lifts ?? []).find((l) => l.up && l.resource === k)?.amount ?? 0;
    const stocked = s.orbitStock[k] >= 8 * FREIGHT.container; // enough up there to sell for a while: let another pile have the launches
    if (cur === 0 && free >= 1 && s.stock[k] >= MARKET.aiExport && !stocked) {
      const n = Math.min(free, 10);
      s = setLift(s, { resource: k, amount: n, up: true }); free -= n;
    } else if (cur > 0 && (s.stock[k] < MARKET.aiExport / 2 || stocked)) { s = setLift(s, { resource: k, amount: 0, up: true }); free += cur; }
  }
  return s;
}

/** An AI faction's look at its trade routes: drop the ones that no longer pay, open the most profitable new one.
 *  Sells what it has spare where it fetches more than at home; buys what it lacks where it costs less than at home. */
export function aiTrade(x: Empire): Empire {
  const own = market(x.colonies, true);
  const gain = (r: Route) => {
    const h = hostOf(x, r.to);
    if (!h || !h.pact) return 0;
    const p = market(h.colonies, h.id !== PLAYER)[r.resource].price, t = tariff(h.relation), home = own[r.resource].price;
    return r.trade!.side === "sell" ? (p * (1 - t)) / home : home / (p * (1 + t));
  };
  let routes = x.routes.filter((r) => !r.trade || gain(r) >= 1);
  x = { ...x, routes };
  if (routes.filter((r) => r.trade).length >= MARKET.aiRoutes) return x;
  const homes = x.colonies.filter((c) => c.state.phase === "colony" && hullsAt(x, c.planet).length);
  let best: { r: Omit<Route, "id" | "priority">; score: number } | null = null;
  for (const h of x.rivals) {
    if (!h.pact || !h.met) continue;
    for (const hc of h.colonies) {
      if (hc.state.phase !== "colony" || !x.known.includes(sysOf(hc.planet))) continue;
      // it buys from your depots, but never sells into them unasked (that would spend your credits, or another player's)
      for (const c of homes) for (const k of DEPOT_GOODS) for (const side of (h.id === PLAYER || h.person ? ["buy"] : ["sell", "buy"]) as ("sell" | "buy")[]) {
        // the biggest load its freighters there can carry and the seller can spare, at least a container
        const can = Math.min(holdAt(x, c.planet), side === "sell" ? spare(c.state, k, true) : h.embargo.includes(k) ? 0 : spare(hc.state, k, h.id !== PLAYER));
        if (can < FREIGHT.container) continue;
        const r = { from: c.planet, to: hc.planet, resource: k, rule: { kind: "fixed" as const, amount: Math.max(...FREIGHT.amounts.filter((n) => n <= can)) }, trade: { side } };
        const score = gain({ ...r, id: -1, priority: 0 }) / (1 + travelTime(x.galaxy, c.planet, hc.planet) / 24);
        if (score > (best?.score ?? 0) && gain({ ...r, id: -1, priority: 0 }) >= MARKET.aiMargin && !checkRoute(x, r)) best = { r, score };
      }
    }
  }
  return best ? addRoute(x, best.r) : x;
}
