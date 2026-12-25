// UI state: one mutable store shared by every UI module, plus versioned saves.
// The rules in ../rules stay pure; everything here is what the browser remembers between clicks.
import { charted, colonyOn, gameOver, newEmpire, newFaction, rivalOn, spawnRivals, withColony } from "../rules/empire.ts";
import type { Outcome } from "../rules/empire.ts";
import { colonyView } from "../rules/logistics.ts";
import { keptClimate, withSun } from "../rules/climate.ts";
import { musterSite } from "../rules/ground.ts";
import { groupLoose } from "../rules/navy.ts";
import { jumping } from "../rules/war.ts";
import type { Empire } from "../rules/empire.ts";
import { generateGalaxy, idxOf, pathBetween, planetOf, sysOf } from "../rules/galaxy.ts";
import { batteryCapacity, CLASS_BY_ID, economy, goalReached, layerStacks, newGame, newShip, ORBITAL_BY_ID, orbitalSpent, refund } from "../rules/engine.ts";
import { FLIGHT, FREIGHT, FREIGHTER, MARKET, SHIP_CLASSES, START_ORBIT } from "../rules/data.ts";
import type { Action, GameState, Layer, StarSystem, SystemPlanet } from "../rules/types.ts";

export type BlockTool = "demolish" | "dig" | "scan" | "land" | "fly" | "upgrade" | "extend";
export type Tool =
  | { kind: "district" | "building" | "terrain" | "orbital"; id: string }
  | { kind: BlockTool }
  | null;
/** A block, or an orbit slot over a block (`level`: its layer, 0 low, 1 high). */
export type Target = { block: number; level?: number };

// ------------------------------------------------------------------ saves
/** Bump SAVE_VERSION when the saved shape changes, and add a step to MIGRATIONS that upgrades the previous version. */
export const SAVE_VERSION = 44;
const MAIN_KEY = "radial-planets-save";
/** Preview builds (VITE_SAVE_KEY=...) save under their own key, so they never overwrite the main game's save; they start from a copy of it. */
export const SAVE_KEY: string = (import.meta as { env?: Record<string, string> }).env?.VITE_SAVE_KEY || MAIN_KEY;
const LEGACY_KEY = "radial-planets-save-v9";
export type Save = { version: number; empire: Empire; colony: number | null };
// eslint-style any: migrations deal with old, untyped shapes
const MIGRATIONS: Record<number, (s: any) => any> = {
  // v1 {sys, colony, state}: one planet game -> v2 {empire, colony}
  1: (s) => ({ version: 2, empire: { sys: s.sys, colonies: s.colony === null ? [] : [{ planet: s.colony, state: s.state }] }, colony: s.colony }),
  // v2 -> v3: colony ships are built now, and freight routes exist
  2: (s) => ({ ...s, version: 3, empire: { ...s.empire, ships: Math.max(1, s.empire.colonies.length), routes: [] } }),
  // v3 -> v4: the old single system becomes system 0 (home) of a new galaxy; planet ids stay the same there
  3: (s) => {
    const galaxy = generateGalaxy(s.empire.sys.seed);
    galaxy.systems[0] = s.empire.sys;
    const { sys: _old, ...rest } = s.empire;
    return { ...s, version: 4, empire: { ...rest, galaxy, known: [0] } };
  },
  // v4 -> v5: rival factions, a galaxy month counter and galaxy news
  4: (s) => ({ ...s, version: 5, empire: { ...s.empire, rivals: spawnRivals(s.empire.galaxy),
    month: Math.max(0, ...s.empire.colonies.map((c: any) => c.state.tick)), news: [] } }),
  // v5 -> v6: logistics. Old stock stays on the surface; every colony gets the starting orbital cargo, no launch orders, an empty build queue
  5: (s) => {
    const colony = (c: any) => ({ ...c, state: { ...c.state, orbitStock: { ...START_ORBIT }, lifts: [], queue: [] } });
    return { ...s, version: 6, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v6 -> v7: travel. Nothing in flight yet, empty shipyards; freight routes now carry a cargo per trip (at least the smallest hold)
  6: (s) => ({ ...s, version: 7, empire: { ...s.empire, fleet: [], yards: [],
    routes: s.empire.routes.map((r: any) => ({ ...r, amount: Math.max(FREIGHT.amounts[0], r.amount), ready: 0 })),
    rivals: s.empire.rivals.map((r: any) => ({ ...r, fleet: [], yards: [] })) } }),
  // v7 -> v8: the logistics foundation. Freighters become hulls: one per landed colony plus one per old route (at its source).
  // Old routes become fixed-cargo routes; nobody shares with the system yet.
  7: (s) => {
    let id = 1;
    const hulls: any[] = [];
    for (const c of s.empire.colonies) if (c.state.phase === "colony") hulls.push({ id: id++, home: c.planet, hold: FREIGHTER.hold, busyUntil: 0 });
    const snap = (n: number) => FREIGHT.amounts.reduce((best, a) => (Math.abs(a - n) < Math.abs(best - n) ? a : best), FREIGHT.amounts[0]);
    const routes = s.empire.routes.map((r: any) => {
      hulls.push({ id: id++, home: r.from, hold: FREIGHTER.hold, busyUntil: 0 });
      return { id: id++, from: r.from, to: r.to, resource: r.resource, rule: { kind: "fixed", amount: snap(r.amount) }, priority: 0 };
    });
    return { ...s, version: 8, empire: { ...s.empire, routes, hulls, nextId: id, shares: [],
      rivals: s.empire.rivals.map((r: any) => ({ ...r, hulls: [], nextId: 1 })) } };
  },
  // v8 -> v9: system depots. Each colony's orbital stock is now its starter depot; goods inside a system move by
  // freighter on their own, so in-system routes and the share toggle go away (lane routes stay)
  8: (s) => {
    const { shares: _gone, ...empire } = s.empire;
    return { ...s, version: 9, empire: { ...empire, routes: empire.routes.filter((r: any) => Math.floor(r.from / 100) !== Math.floor(r.to / 100)) } };
  },
  // v9 -> v10: war. Nobody has warships yet, nobody is at war, and no orbit is blockaded
  9: (s) => ({ ...s, version: 10, empire: { ...s.empire, warships: [], avoid: [],
    rivals: s.empire.rivals.map((r: any) => ({ ...r, warships: [], avoid: [], war: null })) } }),
  // v10 -> v11: three orbit layers. Each block's stack fits into low/mid/high (see layerStacks); anything that
  // doesn't fit is scrapped with its base orbital cost refunded to the depot. Ships are built at Space Shipyards in
  // orbit now: every landed colony that could build ships before gets one in mid orbit (over its first city if free).
  // Warships take their place over a planet next month.
  10: (s) => {
    const colony = (c: any) => {
      if (!c.state?.orbit) return c;
      // layerStacks fits today's two layers; spread them back out to the three layers (low, mid, high) of v11-v20
      const fit = layerStacks(c.state.orbit), dropped = fit.dropped;
      const orbit = fit.orbit.map((o) => [o[0], null, o[1]]);
      const orbitStock = { ...c.state.orbitStock };
      for (const id of dropped) for (const [k, v] of Object.entries(ORBITAL_BY_ID[id]?.cost ?? {})) orbitStock[k] = (orbitStock[k] ?? 0) + (v as number);
      let state = { ...c.state, orbit, orbitStock };
      // queued orbitals take the first free slot that fits over their block; with none left, they are refunded
      const taken = new Set<string>();
      const queue: any[] = [];
      for (const o of state.queue ?? []) {
        if (o.action.kind !== "orbital" || o.action.layer !== undefined) { queue.push(o); continue; }
        const layer = (ORBITAL_BY_ID[o.action.id]?.layers ?? []).find((l) => !orbit[o.action.block][l === 1 ? 2 : 0] && !taken.has(`${o.action.block}-${l}`));
        if (layer === undefined) { state = refund(state, o); continue; }
        taken.add(`${o.action.block}-${layer}`);
        queue.push({ ...o, action: { ...o.action, layer: layer === 1 ? 2 : 0 } });
      }
      state = { ...state, queue };
      if (state.phase === "colony") {
        const city = state.blocks.findIndex((b: any) => b.district === "city" && !b.holder);
        const free = [city, ...state.blocks.map((_: any, i: number) => i)].find((i) => i >= 0 && state.blocks[i].owned && !orbit[i][1]);
        if (free !== undefined && !orbit.some((o) => o.includes("shipyard"))) {
          state = { ...state, orbit: orbit.map((o, i) => (i === free ? [o[0], "shipyard", o[2]] : o)) };
        }
      }
      return { ...c, state };
    };
    return { ...s, version: 11, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v11 -> v12: the research tree. Techs already known stay known (they live on the colonies), even where the new tree
  // puts a requirement before them; research banked in the colonies is spent once something is queued
  11: (s) => ({ ...s, version: 12, empire: { ...s.empire, research: { queue: [], progress: {} } } }),
  // v12 -> v13: trade. Every faction gets a treasury of credits; rivals get routes and trade partners of their own,
  // and a rival without any freighter gets one at its first colony (like yours, its first colony now comes with one)
  12: (s) => ({ ...s, version: 13, empire: { ...s.empire, credits: MARKET.startCredits, deals: [], embargo: [],
    rivals: s.empire.rivals.map((r: any) => {
      const first = r.colonies.find((c: any) => c.state.phase === "colony");
      const id = r.nextId ?? 1, give = (r.hulls ?? []).length === 0 && first;
      return { ...r, credits: MARKET.startCredits, routes: [], partners: [],
        hulls: give ? [{ id, home: first.planet, hold: FREIGHTER.hold, busyUntil: 0 }] : r.hulls ?? [], nextId: give ? id + 1 : id };
    }) } }),
  // v13 -> v14: features. Planets already generated keep their terrain (new features only appear on planets generated
  // from now on, e.g. unvisited ones). Preview saves from the small-structure days lose them (Tijmen dropped them).
  13: (s) => {
    const colony = (c: any) => (c.state?.blocks ? { ...c, state: { ...c.state, blocks: c.state.blocks.map(({ small: _, ...b }: any) => b) } } : c);
    return { ...s, version: 14, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v14 -> v15: pops. Every landed colony starts with as many pops as it has housing (so nothing runs short on load);
  // colonies still in orbit get 0 (landing sets down the colonists)
  14: (s) => {
    const colony = (c: any) => (c.state?.blocks ? { ...c, state: { ...c.state, pops: c.state.phase === "colony" ? economy(c.state).housing : 0 } } : c);
    return { ...s, version: 15, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v15 -> v16: fleets. Warships are grouped into fleets by where they are (yours hold, rivals' follow their war plans)
  15: (s) => ({ ...s, version: 16, empire: { ...groupLoose(s.empire.galaxy, s.empire, false),
    rivals: s.empire.rivals.map((r: any) => groupLoose(s.empire.galaxy, r, true)) } }),
  // v16 -> v17: orbitals level up (new ids for levels 2-3; existing ones are level 1) and warships have classes (existing
  // ones are frigates). Survey satellites deorbit once their survey is done: those still up come down (half refunded).
  16: (s) => {
    const colony = (c: any) => {
      if (!c.state?.orbit) return c;
      const orbitStock = { ...c.state.orbitStock };
      const orbit = c.state.orbit.map((st: (string | null)[]) => st.map((id) => {
        if (id !== "satellite") return id;
        orbitStock.minerals = (orbitStock.minerals ?? 0) + 50;
        return null;
      }));
      return { ...c, state: { ...c.state, orbit, orbitStock } };
    };
    return { ...s, version: 17, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v17 -> v18: power grid. Energy is no longer a good: stored energy charges the batteries (up to what they hold), and
  // every other trace of it goes (stock keys, lifts, routes, waiting goods, cargo, deals)
  17: (s) => ({ ...s, version: 18, empire: noEnergy(s.empire) }),
  // v18 -> v19: fleet stances are aggressive / evasive / passive ("hold" was aggressive, "withdraw" evasive)
  18: (s) => {
    const navy = (n: any[] | undefined) => n?.map((f: any) => ({ ...f, stance: f.stance === "hold" ? "aggressive" : f.stance === "withdraw" ? "evasive" : f.stance ?? "evasive" }));
    return { ...s, version: 19, empire: { ...s.empire, navy: navy(s.empire.navy), rivals: s.empire.rivals.map((r: any) => ({ ...r, navy: navy(r.navy) })) } };
  },
  // v19 -> v20: districts can be upgraded to two building slots, and upgraded cities take a focus. Every district in an
  // old save has one slot and no focus (cleared, in case a dev build left any on a block without a district).
  19: (s) => {
    const block = (b: any) => {
      const { slots, building2, focus, ...rest } = b;
      return rest.district ? { ...rest, ...(slots === 2 ? { slots, building2: building2 ?? null } : {}), ...(slots === 2 && focus && rest.district === "city" ? { focus } : {}) } : rest;
    };
    const colony = (c: any) => (c.state?.blocks ? { ...c, state: { ...c.state, blocks: c.state.blocks.map(block) } } : c);
    return { ...s, version: 20, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v20 -> v21: mid orbit is gone (Tijmen 2026-12-10), orbit is low (0) and high (1). See noMidOrbit.
  20: (s) => ({ ...s, version: 21, empire: noMidOrbit(s.empire) }),
  // v21 -> v22: ground stacks (Tijmen 2026-12-10: pods land on a tile, you move the troops; no automatic front). A
  // garrison never attacks now, so a foothold's troops (it has no city to defend) step out onto its land as a stack.
  21: (s) => ({ ...s, version: 22, empire: footholdStacks(s.empire) }),
  // v22 -> v23: you and the rivals share one Faction shape, every field present (before, many were optional and the
  // rules read them with ?? fallbacks). Missing ones get what the fallbacks gave.
  22: (s) => ({ ...s, version: 23, empire: allFields(s.empire) }),
  // v23 -> v24: district levels (Tijmen 2026-12-11) replace the two-slot upgrade. Every district has a level (1 at least);
  // one upgraded to two slots becomes level 3 (where the second slot now comes), a city keeping its higher level. A
  // queued slot upgrade becomes a level-up order.
  23: (s) => {
    const block = (b: any) => {
      const { slots, ...rest } = b;
      return rest.district ? { ...rest, level: Math.max(rest.level ?? 0, 1, slots === 2 ? 3 : 0) } : rest;
    };
    const order = (o: any) => (o?.action?.kind === "expand" ? { ...o, action: { kind: "upgrade", block: o.action.block } } : o);
    const colony = (c: any) => (c.state?.blocks ? { ...c, state: { ...c.state, blocks: c.state.blocks.map(block), ...(c.state.queue ? { queue: c.state.queue.map(order) } : {}) } } : c);
    return { ...s, version: 24, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v24 -> v25: pop happiness (pops.ts). Every landed colony starts calm: no unrest, no war scars.
  24: (s) => {
    const colony = (c: any) => (c.state?.phase === "colony" ? { ...c, state: { ...c.state, unrest: c.state.unrest ?? 0, scars: c.state.scars ?? 0 } } : c);
    return { ...s, version: 25, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v25 -> v26: the conquered-city malus fades (HAPPY.occupiedFade). Cities already taken start fading now.
  25: (s) => {
    const colony = (c: any) => (c.state?.blocks ? { ...c, state: { ...c.state, blocks: c.state.blocks.map((b: any) => (b.taken ? { ...b, takenAt: b.takenAt ?? c.state.tick ?? 0 } : b)) } } : c);
    return { ...s, version: 26, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v26 -> v27: depots are split into a share per good that the planet feeds or drains (Tijmen 2026-12-12). An
  // importer drains its good, an exporter (now the default) feeds it; set targets give way to the default shares.
  26: (s) => {
    const colony = (c: any) => {
      if (!c.state) return c;
      const { targets, plan, ...st } = c.state;
      const drains = Object.fromEntries(Object.entries(plan ?? {}).filter(([, p]) => p === "import" || p === "drain").map(([k]) => [k, "drain"]));
      return { ...c, state: { ...st, ...(Object.keys(drains).length ? { plan: drains } : {}) } };
    };
    return { ...s, version: 27, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v27 -> v28: mining ships fill a hold and haul it home (bodies.ts). A ship on a belt keeps it as its job (rivals' go
  // on auto); one still on its way keeps flying there. No debris fields yet.
  27: (s) => ({ ...s, version: 28, empire: { ...minersV28(s.empire, false, s.empire.month ?? 0),
    rivals: s.empire.rivals.map((r: any) => minersV28(r, true, s.empire.month ?? 0)), debris: [] } }),
  // v28 -> v29: you pick where a ring habitat grows (extend orders name a block), and rings are flat for good. A queued
  // extension keeps growing where it always did (after block n/2 - 1, so one segment lands mid-list and one at the end);
  // ground a tremor lifted on a ring settles back to height 1.
  28: (s) => {
    const colony = (c: any) => {
      if (!c.state?.blocks || CLASS_BY_ID[c.state.planetClass]?.body !== "ring") return c;
      const half = c.state.blocks.length / 2;
      return { ...c, state: { ...c.state, blocks: c.state.blocks.map((b: any) => ({ ...b, height: 1 })),
        queue: (c.state.queue ?? []).map((o: any) => (o.action?.kind === "extend" ? { ...o, action: { kind: "extend", block: half - 1 } } : o)) } };
    };
    return { ...s, version: 29, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v29 -> v30: devastation (damage.ts). Bomb wear on a block (it knocked a building down at 60) becomes its damage on
  // the new 0..100 scale (a structure falls at 100), so a block half-way to losing something stays half-way.
  29: (s) => {
    const colony = (c: any) => {
      if (!c.state?.blocks) return c;
      const { bombed, ...st } = c.state;
      if (!bombed) return c;
      return { ...c, state: { ...st, blocks: st.blocks.map((b: any, i: number) =>
        (bombed[i] > 0 ? { ...b, damage: Math.min(99, Math.round((bombed[i] * 100) / 60)), hitAt: st.tick ?? 0 } : b)) } };
    };
    return { ...s, version: 30, empire: { ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v30 -> v31: invasion campaigns (campaigns.ts): every side starts with none.
  30: (s) => ({ ...s, version: 31, empire: allFields(s.empire) }),
  // v31 -> v32: climate (climate.ts). Every body learns its sunlight; every colony gets its world's air and warmth, but
  // keeps its sea where it was (level 1) and liquid, so no land that was dry floods and no sea freezes or boils away.
  31: (s) => {
    const galaxy = { ...s.empire.galaxy, systems: s.empire.galaxy.systems.map(withSun) };
    const colony = (c: any) => {
      if (!c.state?.blocks || c.state.climate) return c;
      const p = planetOf(galaxy, c.planet);
      const climate = keptClimate(c.state.seed, c.state.planetClass, p?.sun);
      return climate ? { ...c, state: { ...c.state, climate } } : c;
    };
    return { ...s, version: 32, empire: { ...s.empire, galaxy, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) } };
  },
  // v32 -> v33: bridgeheads (zones.ts): every side starts with none. Warships keep their slots; the occupied orbitals
  // are worked out the next month.
  32: (s) => ({ ...s, version: 33, empire: allFields(s.empire) }),
  // v33 -> v34: the colony ship flies round its world before landing (flight.ts). A ship in orbit becomes one over
  // block 0 with its battery full (a satellite left is worth one satellite's charge more, so none are lost); the old
  // satellite count goes everywhere. Every side gets survey drones and charts (probes.ts): none yet (v35 fills them in too).
  33: (s) => {
    const colony = (c: any) => {
      if (!c.state?.blocks) return c;
      const { scansLeft, ...st } = c.state;
      if (st.phase !== "orbit") return { ...c, state: st };
      const ship = newShip(planetOf(s.empire.galaxy, c.planet)?.sun);
      return { ...c, state: { ...st, ship: { ...ship, battery: Math.max(ship.battery, (scansLeft ?? 0) * FLIGHT.satellite) } } };
    };
    return { ...s, version: 34, empire: allFields({ ...s.empire, colonies: s.empire.colonies.map(colony),
      rivals: s.empire.rivals.map((r: any) => ({ ...r, colonies: r.colonies.map(colony) })) }) };
  },
  // v34 -> v35: survey drones and charts (probes.ts) came after the flying colony ship, so a v34 save may have none
  34: (s) => ({ ...s, version: 35, empire: allFields(s.empire) }),
  // v35 -> v36: troop ships are real ships (armies.ts): armies waiting in orbit, troop ships in flight and armies aboard
  // fleets become loaded transports; troop ships on a slipway become transport jobs and their crew goes home.
  // Bridgeheads are gone again (Tijmen 2026-12-18): dropped, nothing back.
  35: (s) => ({ ...s, version: 36, empire: transportsV36(s.empire) }),
  // v36 -> v37: the one-click Invade order is gone again (Tijmen 2026-12-19 "auto invasion was a mistake"): every
  // side's campaigns are dropped; troops already recruited, aboard or on the ground stay where they are.
  36: (s) => ({ ...s, version: 37, empire: { ...withoutCampaigns(s.empire), rivals: (s.empire.rivals ?? []).map(withoutCampaigns) } }),
  // v37 -> v38: ships always hold an orbit (Tijmen 2026-12-19): a warship in flight is back over the planet it left, in
  // high orbit, spooling up for the same jump (it arrives when it would have)
  37: (s) => ({ ...s, version: 38, empire: jumpsV38(s.empire) }),
  // v38 -> v39: jump gates (Tijmen 2026-12-19): lanes can only be flown through a gate; every lane a side already uses
  // gets one, so nothing gets stuck
  38: (s) => ({ ...s, version: 39, empire: gatesV39(s.empire) }),
  // v39 -> v40: recruiting orders say which unit they train (Tijmen 2026-12-24): what was in training is infantry
  39: (s) => ({ ...s, version: 40, empire: { ...trainingV40(s.empire), rivals: (s.empire.rivals ?? []).map(trainingV40) } }),
  // v40 -> v41: city foci became specializations (Tijmen 2026-12-24). A city keeps its own under the new name, and every
  // building that stands stays. One of level 3 or more without any picks free (the "focus" order).
  40: (s) => ({ ...s, version: 41, empire: { ...specsV41(s.empire), rivals: (s.empire.rivals ?? []).map(specsV41) } }),
  // v41 -> v42: colony ships are real ships (Tijmen 2026-12-24, settlers.ts): the ones waiting, in flight or in orbit
  // over a world become ships there; those in flight arrive when they would have
  41: (s) => ({ ...s, version: 42, empire: settlersV42(s.empire) }),
  // v42 -> v43: jump fuel (Tijmen 2026-12-24, jump.ts): every depot and pile has some, none so far. Ships and freighters
  // under way keep their months; a freighter that waited for a gate to come home flies back slowly
  42: (s) => ({ ...s, version: 43, empire: allFields({ ...fuelV43(s.empire, s.empire.month), rivals: (s.empire.rivals ?? []).map((r: any) => fuelV43(r, s.empire.month)) }) }),
  // v43 -> v44: mining ships and survey drones are real ships (Tijmen 2026-12-25, bodies.ts and probes.ts): each gets a
  // warship of its own id where it was, and those under way arrive when they would have
  43: (s) => ({ ...s, version: 44, empire: { ...workersV44(s.empire, s.empire.month ?? 0), rivals: (s.empire.rivals ?? []).map((r: any) => workersV44(r, s.empire.month ?? 0)) } }),
};
/** v43 -> v44: a side's mining ships and drones kept their own place and trip; both move to a ship in `warships`. */
export function workersV44(f: any, month: number): any {
  const warships = [...(f.warships ?? [])], taken = new Set(warships.map((w: any) => w.id));
  let next = f.nextId ?? 1;
  const add = (old: number, cls: "miner" | "probe", at: number, trip: any, berth: any): number => {
    let id = old;
    while (taken.has(id)) id = next++;
    taken.add(id);
    const ship = { id, hp: SHIP_CLASSES[cls].hp, cls };
    if (!trip || trip.arrive <= month) { const p = trip?.to ?? at; warships.push({ ...ship, at: sysOf(p), planet: p, ...berth }); return id; }
    const path = trip.path?.length ? trip.path : [...new Set([sysOf(at), sysOf(trip.to)])], depart = trip.depart ?? month;
    warships.push({ ...ship, at: sysOf(at), to: sysOf(trip.to), depart, arrive: trip.arrive, path, dest: trip.to, destLayer: 1,
      ...(depart < month ? { from: at, flying: true } : { planet: at, ...berth }) });
    return id;
  };
  const miners = (f.miners ?? []).map(({ at, to, depart, arrive, path, ...rest }: any) =>
    ({ ...rest, id: add(rest.id, "miner", at, to === undefined ? null : { to, depart, arrive: arrive ?? 0, path }, { layer: 1 }) }));
  const probes = (f.probes ?? []).map(({ trip, ...rest }: any) =>
    ({ ...rest, id: add(rest.id, "probe", rest.planet, trip, { layer: rest.ship?.low ? 0 : 1, slot: rest.ship?.at ?? 0 }) }));
  return { ...f, miners, probes, warships, nextId: next };
}
const fuelV43 = (f: any, month: number) => ({ ...f,
  colonies: (f.colonies ?? []).map((c: any) => (c.state?.stock ? { ...c, state: { ...c.state, stock: { ...c.state.stock, fuel: 0 }, orbitStock: { ...c.state.orbitStock, fuel: 0 } } } : c)),
  hulls: (f.hulls ?? []).map((h: any) => {
    if (h.trip?.base === undefined) return h;
    const { base: _b, ...trip } = h.trip;
    return { ...h, trip, busyUntil: Number.isFinite(h.busyUntil) ? h.busyUntil : month };
  }) });
/** v41 -> v42: a side's colony ships were a count (`ships`: ever owned, each colony used one up), flights and colonies in
 *  their orbit phase. Now each is a warship of class "colony"; one in flight spools up over the world it left. */
export function settlersV42(empire: any): any {
  const side = (f: any, you: boolean) => {
    const { ships: owned, ...rest } = f, flying = (f.fleet ?? []).filter((x: any) => x.kind === "colony");
    let id = f.nextId ?? 1;
    const warships = [...(f.warships ?? [])], landed = (f.colonies ?? []).filter((c: any) => c.state?.phase === "colony");
    const add = (planet: number, extra: any = {}) => { warships.push({ id, at: sysOf(planet), hp: SHIP_CLASSES.colony.hp, planet, layer: 1, cls: "colony", ...extra }); return id++; };
    for (const x of flying) add(x.from, { to: sysOf(x.to), depart: x.depart, arrive: x.arrive, path: x.path?.length ? x.path : [...new Set([sysOf(x.from), sysOf(x.to)])], dest: x.to, destLayer: 1 });
    const colonies = (f.colonies ?? []).map((c: any) => (c.state?.phase === "orbit" && c.state.ship && c.ship === undefined
      ? { ...c, ship: add(c.planet, { layer: c.state.ship.low ? 0 : 1, slot: c.state.ship.at, launched: true }) } : c));
    const spare = Math.max(0, (owned ?? 0) - colonies.length - flying.length), home = landed[0]?.planet ?? (f.known?.[0] ?? 0) * 100;
    for (let k = 0; k < spare; k++) add(home);
    const out = { ...rest, colonies, warships, nextId: id, fleet: (f.fleet ?? []).filter((x: any) => x.kind !== "colony") };
    return you && warships.length > (f.warships ?? []).length ? groupLoose(empire.galaxy, { ...out, navy: out.navy ?? [] }, false) : out;
  };
  return { ...side(empire, true), rivals: (empire.rivals ?? []).map((r: any) => side(r, false)) };
}
/** Forge and Academy City are Foundry and Science City now; the Military City is the Citadel (same id). */
const SPEC_V41: Record<string, string> = { forge: "foundry", academy: "science" };
const specsV41 = (f: any) => ({ ...f, colonies: (f.colonies ?? []).map((c: any) => (c.state?.blocks ? { ...c, state: { ...c.state,
  blocks: c.state.blocks.map((b: any) => (SPEC_V41[b.focus] ? { ...b, focus: SPEC_V41[b.focus] } : b)),
  ...(c.state.queue ? { queue: c.state.queue.map((o: any) => (o.action.kind === "focus" && SPEC_V41[o.action.id] ? { ...o, action: { ...o.action, id: SPEC_V41[o.action.id] } } : o)) } : {}) } } : c)) });
const trainingV40 = (f: any) => ({ ...f, colonies: (f.colonies ?? []).map((c: any) => (c.state?.training
  ? { ...c, state: { ...c.state, training: c.state.training.map((t: any) => ({ ...t, unit: t.unit ?? "infantry" })) } } : c)) });
/** v38 -> v39: a gate at both ends, built by that side, of every lane a side uses: on the way of anything in flight (ships,
 *  freight, drones, jumps), between its colony systems, and from where its warships are to its nearest colony system. */
export function gatesV39(empire: any): any {
  const g0 = empire.galaxy, open = { ...g0, gates: g0.lanes.flatMap(([a, b]: [number, number]) => [{ sys: a, toward: b, by: "" }, { sys: b, toward: a, by: "" }]) };
  const gates: { sys: number; toward: number; by: string }[] = [];
  const has = (a: number, b: number) => gates.some((x) => x.sys === a && x.toward === b);
  // gates are one-way: a lane in use gets one at each end, so the way back is open too
  const along = (path: number[] | undefined, by: string) => {
    for (let i = 0; i + 1 < (path?.length ?? 0); i++) for (const [a, b] of [[path![i], path![i + 1]], [path![i + 1], path![i]]]) if (!has(a, b)) gates.push({ sys: a, toward: b, by });
  };
  const sides = [{ ...empire, id: "player" }, ...(empire.rivals ?? [])];
  for (const f of sides) {
    for (const x of f.fleet ?? []) along(x.path, f.id);
    for (const w of f.warships ?? []) along(w.path, f.id);
    for (const d of f.probes ?? []) along(d.trip?.path, f.id);
    const home = [...new Set<number>((f.colonies ?? []).map((c: any) => Math.floor(c.planet / 100)))];
    for (let i = 0; i < home.length; i++) for (let j = i + 1; j < home.length; j++) along(pathBetween(open, home[i], home[j]), f.id);
    for (const w of f.warships ?? []) {
      if (!home.length || home.includes(w.at)) continue;
      const ways = home.map((h) => pathBetween(open, w.at, h)).filter((p) => p.length).sort((a, b) => a.length - b.length);
      along(ways[0], f.id);
    }
  }
  return { ...empire, galaxy: { ...g0, gates } };
}
const withoutCampaigns = ({ campaigns: _c, ...f }: any) => f;
/** v37 -> v38: every side's warships in flight sit over the planet they left (`from`), high orbit, still bound for the
 *  same place and month. */
export function jumpsV38(empire: any): any {
  const fix = (w: any) => {
    if (w.to === undefined) return w;
    const { from, ...rest } = w;
    return { ...rest, planet: from ?? w.at * 100, layer: 1 };
  };
  const side = (f: any) => ({ ...f, warships: (f.warships ?? []).map(fix) });
  return { ...side(empire), rivals: (empire.rivals ?? []).map(side) };
}
/** v35 -> v36: every side's armies in orbit (landers), troop flights and fleet armies become transports with the troops
 *  aboard (10 seats each), parked over where they waited (a flight: over the planet it left; a fleet's army:
 *  with the fleet); troop ship jobs become transport jobs, their drafted crew back in the colony. Bridgeheads go. */
export function transportsV36(empire: any): any {
  const g = empire.galaxy, hold = 10;
  const side = (f: any, you: boolean) => {
    let id = f.nextId ?? 1;
    const ships: any[] = [];
    const carry = (planet: number, units: number, troops: any, extra: any = {}) => {
      const at = Math.floor(planet / 100), layer = planetOf(g, planet)?.kind === "ring" ? 0 : 1;
      let left = units, spec: Record<string, number> = { ...(troops ?? {}) };
      do {
        const load: any = { units: Math.min(hold, left), troops: {} };
        left = Math.max(0, left - hold);
        let room = hold - load.units;
        for (const k of Object.keys(spec)) { const n = Math.min(spec[k] ?? 0, room); if (n > 0) { load.troops[k] = n; spec[k] -= n; room -= n; } if (!spec[k]) delete spec[k]; }
        ships.push({ id: id++, at, hp: 40, planet, layer, cls: "transport", load, ...extra });
      } while (left > 0.001 || Object.keys(spec).length);
    };
    for (const l of f.landers ?? []) carry(l.planet, l.units ?? 0, l.troops, l.drop !== undefined ? { drop: l.drop } : {});
    for (const x of (f.fleet ?? []).filter((x: any) => x.kind === "troops")) carry(x.from, x.units ?? 0, x.troops);
    const navy = (f.navy ?? []).map((n: any) => {
      if (!n.army) return n;
      const lead = (f.warships ?? []).find((w: any) => w.fleet === n.id);
      const planet = lead ? (lead.to !== undefined ? lead.dest ?? lead.to * 100 : lead.planet ?? lead.at * 100) : n.army.to;
      carry(planet, n.army.units ?? 0, n.army.troops, you ? { fleet: n.id } : {});
      const { army: _a, ...rest } = n;
      return rest;
    });
    const colonies = (f.colonies ?? []).map((c: any) => {
      const jobs = (f.yards ?? []).filter((y: any) => y.kind === "troops" && y.planet === c.planet);
      if (!jobs.length || !c.state) return c;
      const units = jobs.reduce((t: number, y: any) => t + (y.units ?? 0), 0), pops = jobs.reduce((t: number, y: any) => t + (y.pops ?? 0), 0);
      return { ...c, state: { ...c.state, units: Math.round(((c.state.units ?? 0) + units) * 100) / 100, ...(c.state.pops !== undefined ? { pops: Math.round((c.state.pops + pops) * 100) / 100 } : {}) } };
    });
    const yards = (f.yards ?? []).map((y: any) => {
      if (y.kind !== "troops") return y;
      const { target: _t, units: _u, pops: _p, ...rest } = y;
      return { ...rest, kind: "warship", cls: "transport", left: Math.min(y.left, 2) };
    });
    const { landers: _l, bridgeheads: _b, ...rest } = f;
    return { ...rest, colonies, yards, navy, nextId: id, warships: [...(f.warships ?? []), ...ships], fleet: (f.fleet ?? []).filter((x: any) => x.kind !== "troops") };
  };
  return { ...side(empire, true), rivals: (empire.rivals ?? []).map((r: any) => side(r, false)) };
}
function minersV28(f: any, auto: boolean, month: number): any {
  return { ...f, miners: (f.miners ?? []).map((m: any) => {
    const out: any = { id: m.id, at: m.at, hold: {} };
    if (m.belt !== undefined) {
      out.job = { kind: "belt", at: m.belt };
      if ((m.arrive ?? 0) > month && m.at !== m.belt) Object.assign(out, { to: m.belt, depart: month, arrive: m.arrive, path: [Math.floor(m.belt / 100)] });
      else out.at = m.belt;
    }
    if (auto) out.auto = true;
    return out;
  }) };
}

/** v22 -> v23: fill in every Faction field (and a rival's war and partners) the save left out. */
export function allFields(empire: any): any {
  const fill = (f: any) => { const out = { ...f }; for (const [k, v] of Object.entries(newFaction())) if (out[k] === undefined) out[k] = v; return out; };
  return { ...fill(empire), rivals: (empire.rivals ?? []).map((r: any) => ({ ...fill(r), war: r.war ?? null, partners: r.partners ?? [] })) };
}

/** v20 -> v21: old layer 2 (high) becomes 1; a warship in mid orbit drops to low (where bombardment now is); a
 *  structure in mid orbit moves to the free slot over its block that fits it, low first, else high, else it is
 *  scrapped with everything paid for it refunded to the depot. Queued mid-orbit orders do the same, refunded if no
 *  slot is left. A siege from mid orbit becomes a low one (it stopped the shipyards, which low does now). */
export function footholdStacks(empire: any): any {
  const fix = (cols: any[]) => cols.map((c: any) => {
    const st = c.state;
    if (!st?.beachhead || st.phase !== "colony" || !(st.units >= 1)) return c;
    const block = musterSite(st);
    return block < 0 ? c : { ...c, state: { ...st, units: 0, troops: {}, push: undefined, stacks: [{ id: 1, block, units: st.units, troops: st.troops ?? {} }] } };
  });
  return { ...empire, colonies: fix(empire.colonies ?? []), rivals: (empire.rivals ?? []).map((r: any) => ({ ...r, colonies: fix(r.colonies ?? []) })) };
}
export function noMidOrbit(empire: any): any {
  const down = (l: any) => (l === 2 ? 1 : l === 1 ? 0 : l);
  const ship = (w: any) => ({ ...w, ...(w.layer !== undefined ? { layer: down(w.layer) } : {}), ...(w.destLayer !== undefined ? { destLayer: down(w.destLayer) } : {}) });
  const fleet = (f: any) => (f.route ? { ...f, route: f.route.map((st: any) => (st.layer !== undefined ? { ...st, layer: down(st.layer) } : st)) } : f);
  const colony = (c: any) => {
    const st = c.state;
    if (!st?.orbit) return c;
    const orbitStock = { ...st.orbitStock }, damage: Record<string, number> = {}, midAt = new Map<number, number>();
    const fits = (id: string, o: (string | null)[], taken = (_l: number) => false) => (ORBITAL_BY_ID[id]?.layers ?? []).find((l) => !o[l] && !taken(l));
    const orbit = st.orbit.map((old: (string | null)[], block: number) => {
      if (old.length < 3) return old; // already two layers (a hand-made or dev save)
      const o: (string | null)[] = [old[0] ?? null, old[2] ?? null];
      for (const [from, to] of [[0, 0], [2, 1]]) if (st.orbitDamage?.[`${block}-${from}`]) damage[`${block}-${to}`] = st.orbitDamage[`${block}-${from}`];
      const mid = old[1];
      if (!mid) return o;
      const at = fits(mid, o);
      if (at !== undefined) {
        o[at] = mid; midAt.set(block, at);
        if (st.orbitDamage?.[`${block}-1`]) damage[`${block}-${at}`] = st.orbitDamage[`${block}-1`];
        // what mid orbit cost: x1.25 (the old ORBIT_COST_STEP 0.25), which is half today's high-orbit step
      } else for (const [k, v] of Object.entries(orbitalSpent(st, mid, block, 0.5))) orbitStock[k] = (orbitStock[k] ?? 0) + (v as number);
      return o;
    });
    let state = { ...st, orbit, orbitStock, orbitDamage: damage };
    if (!Object.keys(damage).length) delete state.orbitDamage;
    // slots already promised to queued low and high orders
    const taken = new Set<string>((st.queue ?? []).filter((o: any) => o.action.kind === "orbital" && (o.action.layer === 0 || o.action.layer === 2))
      .map((o: any) => `${o.action.block}-${down(o.action.layer)}`));
    const queue: any[] = [];
    for (const o of st.queue ?? []) {
      const a = o.action;
      if ((a.kind !== "orbital" && a.kind !== "deorbit") || a.layer !== 1) { queue.push(a.layer === undefined || (a.kind !== "orbital" && a.kind !== "deorbit") ? o : { ...o, action: { ...a, layer: down(a.layer) } }); continue; }
      // an order on a mid slot: a deorbit or upgrade follows the structure to where it moved; a new one looks for room
      const onBuilt = a.kind === "deorbit" || !!ORBITAL_BY_ID[a.id]?.from;
      const layer = onBuilt ? midAt.get(a.block) : fits(a.id, orbit[a.block], (l) => taken.has(`${a.block}-${l}`));
      if (layer === undefined) { state = refund(state, o); continue; }
      taken.add(`${a.block}-${layer}`);
      queue.push({ ...o, action: { ...a, layer } });
    }
    state = { ...state, queue };
    if (state.siege !== undefined) state.siege = down(state.siege);
    return { ...c, state };
  };
  const side = (x: any) => ({ ...x, colonies: (x.colonies ?? []).map(colony), ...(x.warships ? { warships: x.warships.map(ship) } : {}), ...(x.navy ? { navy: x.navy.map(fleet) } : {}) });
  const battles = (empire.battles ?? []).map((b: any) => ({ ...b, mine: b.mine.map(ship), theirs: b.theirs.map(ship) }));
  return { ...side(empire), ...(empire.battles ? { battles } : {}), rivals: (empire.rivals ?? []).map(side) };
}

/** v17 -> v18: charge each colony's batteries from its old energy stock, then strip energy from everything. */
function noEnergy(empire: any): any {
  const charge = (c: any) => (c?.state?.stock && typeof c.state.stock.energy === "number"
    ? { ...c, state: { ...c.state, charge: Math.min(batteryCapacity(c.state), Math.max(0, c.state.stock.energy)) } } : c);
  const strip = (x: any): any => {
    if (Array.isArray(x)) return x.filter((v) => !(v && typeof v === "object" && !Array.isArray(v) && v.resource === "energy")).map(strip);
    if (!x || typeof x !== "object") return x;
    const out: any = {};
    for (const [k, v] of Object.entries(x)) {
      if (k === "energy") continue;
      // a flight carrying (or buying) energy flies on empty
      if ((k === "cargo" || k === "deal") && (v as any)?.resource === "energy") continue;
      out[k] = strip(v);
    }
    return out;
  };
  return strip({ ...empire, colonies: empire.colonies.map(charge), rivals: (empire.rivals ?? []).map((r: any) => ({ ...r, colonies: (r.colonies ?? []).map(charge) })) });
}

export function migrate(raw: unknown): Save | null {
  let s = raw as any;
  if (!s || typeof s !== "object") return null;
  if (s.version === undefined && s.sys && s.state) s = { ...s, version: 1 }; // the pre-versioning v9 shape
  while (s.version < SAVE_VERSION) {
    const step = MIGRATIONS[s.version];
    if (!step) return null;
    s = step(s);
  }
  return s.version === SAVE_VERSION && s.empire?.galaxy && Array.isArray(s.empire.colonies) ? (s as Save) : null;
}

function load(): Save | null {
  try {
    return migrate(JSON.parse(localStorage.getItem(SAVE_KEY) ?? localStorage.getItem(MAIN_KEY) ?? localStorage.getItem(LEGACY_KEY) ?? "null"));
  } catch { return null; }
}

const firstRocky = (x: StarSystem) => x.planets.find((p) => p.kind === "rocky")!;
/** A stand-in planet so views always have a GameState before any ship has gone anywhere. */
const placeholder = (x: StarSystem) => { const p = firstRocky(x); return newGame(p.seed, p.size, p.planetClass, p.sun); };

/** Can this body be looked at as a ring (gas giants and belts have no ground to show)? */
export const viewable = (p: SystemPlanet | undefined) => !!p && p.kind !== "gas" && p.kind !== "belt" && !!CLASS_BY_ID[p.planetClass];
/** A world you have no colony on and no one you know holds: its ring as your chart shows it (what your drones or a
 *  colony ship that flew on have seen; probes.ts), the rest fog. Kept while the chart stays the same. */
const wild = new Map<number, { chart: unknown; s: GameState }>();
function wildView(e: Empire, id: number): GameState {
  const w = wild.get(id);
  if (w && w.chart === e.charts[id]) return w.s;
  const p = planetOf(e.galaxy, id)!, s = charted(e, id, newGame(p.seed, p.size, p.planetClass, p.sun));
  wild.set(id, { chart: e.charts[id], s });
  return s;
}

const saved = load();
let spare: GameState | null = null;

/** How far the clock is into the current month (0..1), for things that glide between months (movers.ts). */
export const clock = { phase: 0 };

export const ui = {
  empire: saved?.empire ?? newEmpire(Date.now() % 100000),
  /** The galaxy-wide planet id whose colony is being viewed, or null before any ship has gone out. */
  colony: (saved?.colony ?? null) as number | null,
  /** The system being viewed (on the system map, or the viewed colony's system). */
  at: 0,
  get sys(): StarSystem { return this.empire.galaxy.systems[this.at]; },
  /** The viewed colony's planet game. */
  /** The rival whose planet is being viewed (you have no colony there): look, don't touch. */
  /** "wild": a world nobody you know of holds, looked at from orbit (unscanned, so all fog). */
  get foreign(): string | null {
    if (this.colony === null || colonyOn(this.empire, this.colony)) return null;
    return (this.empire.known.includes(sysOf(this.colony)) ? rivalOn(this.empire, this.colony)?.id : undefined) ?? "wild";
  },
  get state(): GameState {
    const c = this.colony !== null ? colonyOn(this.empire, this.colony) : null;
    // a rival's planet: its ring as seen from outside, every block it holds marked as theirs
    if (!c && this.colony !== null) {
      const r = rivalOn(this.empire, this.colony), rc = r?.colonies.find((x) => x.planet === this.colony);
      // (their troops are theirs: drawn from othersOn, never as this view's own garrison or stacks)
      if (r && rc && this.empire.known.includes(sysOf(this.colony))) return { ...rc.state, blocks: rc.state.blocks.map((b) => (b.owned ? { ...b, owned: false, holder: r.id } : b)), queue: [], units: 0, troops: {}, stacks: undefined };
    }
    // the viewed colony sees the spare goods in the rest of its system's depots (orbital builds can count on them)
    if (!c && this.colony !== null) return wildView(this.empire, this.colony);
    return c ? colonyView(this.empire, c) : (spare ??= placeholder(this.empire.galaxy.systems[0]));
  },
  set state(s: GameState) {
    if (this.colony !== null && colonyOn(this.empire, this.colony)) this.empire = withColony(this.empire, this.colony, s);
    else spare = s;
  },
  view: "system" as "galaxy" | "system" | "planet",
  /** Planet index (within ui.at) picked on the system map. */
  selected: null as number | null,
  /** System picked on the galaxy map. */
  gsel: null as number | null,
  /** The fleet picked in the outliner: right-clicks on the maps give it orders. */
  fleet: null as number | null,
  /** The mining ship picked in the outliner or on the map: right-clicks give it jobs. */
  miner: null as number | null,
  /** The army picked in the outliner (the planet it waits over): right-clicks send it there. */
  army: null as number | null,
  /** One warship picked (its id): the ship menu shows it. */
  ship: null as number | null,
  /** One of your civilian ships picked on the maps (key from civKey in fleet.ts): the ship menu shows it. */
  civ: null as string | null,
  /** The ship menu's Scrap was clicked once: a second click scraps that ship. */
  scrapArm: null as number | null,
  /** Fleets and Forces tab sections folded shut (Ships in flight and Elsewhere start folded: they can hold many ships). */
  folded: new Set<string>(["ships", "elsewhere"]),
  /** The menu whose ⋯ (rare options) is open, by key, if any. */
  more: null as string | null,
  /** The system under the mouse on the galaxy map (for the move preview), and whether Shift is down (queue). */
  hoverSys: null as number | null,
  shift: false,
  tool: null as Tool,
  /** The open context menu: what it is for and where it was clicked (screen px). */
  menu: null as { target: Target; x: number; y: number } | null,
  /** A menu choice being hovered: the planet view previews it. */
  preview: null as Action | null,
  hover: null as Target | null,
  /** The orbit spot under the mouse on a planet view, while a colony ship or survey drone there can fly to it. */
  orbitHover: null as { layer: 0 | 1; block: number } | null,
  pinned: null as Target | null,
  /** Picking where troops waiting over this planet (a planet id) drop: clicks on the ring choose the block. */
  drop: null as number | null,
  /** The ground stack picked on the ring in view (its id in your colony there): right-click a block to send it. */
  stack: null as number | null,
  /** The colony whose garrison row is open in the Forces tab. */
  garrison: null as number | null,
  /** ticks per second, 0 = paused */
  speed: 1,
  won: false,
  /** The next move of the picked fleet is a jump on fuel (its Jump button). */
  jumping: false,
  /** The research window is open. */
  research: false,
  /** How the ring is drawn: pixel art bent round the planet (or the classic solid bands), and whether the sun
   *  moves round it. Kept apart from the save, like the sound setting. */
  art: loadArt(),
  /** Which side-panel tab the planet and system views show ("fleets": shipyard and ships, "military": troops). */
  tab: "colony" as SideTab,
  /** The options popover (sound, ring style, new game) is open. */
  opts: false,
  /** Which side-panel tab the galaxy view shows. */
  gtab: "fleets" as GalaxyTab,
  /** The alerts tray is open. */
  tray: false,
  /** The keys overlay is open. */
  help: false,
  /** The game is over (you lost every colony, or every rival is gone): the end screen shows and the clock stops. */
  over: null as Outcome | null,
};
export type GalaxyTab = "factions" | "fleets" | "military" | "freight" | "trade";
export type SideTab = "colony" | "fleets" | "military" | "logistics";
/** The side tabs in order, for the Q W E R keys. */
export const SIDE_TABS: SideTab[] = ["colony", "fleets", "military", "logistics"];

function loadArt(): { pixel: boolean; night: boolean } {
  const fresh = { pixel: true, night: false };
  try { const { pixel, night } = JSON.parse(localStorage.getItem("radial-planets-art") ?? "{}"); return { pixel: pixel ?? true, night: night ?? false }; } catch { return fresh; }
}
export function saveArt() {
  try { localStorage.setItem("radial-planets-art", JSON.stringify(ui.art)); } catch { /* storage blocked */ }
}
ui.view = ui.colony === null ? "system" : "planet";
ui.at = ui.colony === null ? 0 : sysOf(ui.colony);
ui.selected = ui.colony === null ? null : idxOf(ui.colony);
ui.tool = ui.state.phase === "orbit" ? { kind: "fly" } : null;
ui.won = goalReached(ui.state);

ui.over = gameOver(ui.empire);

/** Start over in a fresh system. */
export function resetEmpire(seed: number) {
  ui.empire = newEmpire(seed); spare = null;
  Object.assign(ui, { menu: null, preview: null, colony: null, at: 0, selected: null, gsel: null, view: "system", won: false, pinned: null, tool: null, over: null, drop: null, fleet: null, miner: null, stack: null });
  try { localStorage.removeItem(CHECK_KEY); localStorage.removeItem(BACK_KEY); } catch { /* storage blocked */ }
}

// ------------------------------------------------------------------ checkpoints (the end screen's "rewind")
/** Every year of play the save is copied aside, and the copy before that is kept too: a lost game can go back
 *  one to two years, to before things went wrong. */
const CHECK_KEY = `${SAVE_KEY}-check`, BACK_KEY = `${SAVE_KEY}-back`;
const YEAR = 12;
export function checkpoint(wasMonth: number) {
  const m = ui.empire.month ?? 0;
  if (Math.floor(m / YEAR) === Math.floor(wasMonth / YEAR) || gameOver(ui.empire)) return;
  try {
    const cur = localStorage.getItem(CHECK_KEY);
    if (cur) localStorage.setItem(BACK_KEY, cur);
    localStorage.setItem(CHECK_KEY, JSON.stringify({ version: SAVE_VERSION, empire: ui.empire, colony: ui.colony } satisfies Save));
  } catch { /* storage blocked: no rewind */ }
}
/** The oldest kept checkpoint from before now that is still a game in play, if any. */
export function rewindPoint(): Save | null {
  for (const k of [BACK_KEY, CHECK_KEY]) {
    try {
      const s = migrate(JSON.parse(localStorage.getItem(k) ?? "null"));
      if (s && (s.empire.month ?? 0) < (ui.empire.month ?? 0) && !gameOver(s.empire)) return s;
    } catch { /* unreadable: try the next */ }
  }
  return null;
}
/** Go back to a checkpoint (it becomes the save; the checkpoint after it is dropped). */
export function rewind(s: Save) {
  play(s);
  try { localStorage.removeItem(CHECK_KEY); localStorage.setItem(CHECK_KEY, JSON.stringify(s)); localStorage.removeItem(BACK_KEY); } catch { /* storage blocked */ }
  save();
}
/** Play an imported save (a file or a pasted code): it becomes the save, paused, and the old game's checkpoints go. */
export function importSave(s: Save) {
  play(s);
  try { localStorage.removeItem(CHECK_KEY); localStorage.removeItem(BACK_KEY); } catch { /* storage blocked */ }
  save();
}
/** Swap in a whole saved game, paused, looking at its colony (or its first one). */
function play(s: Save) {
  ui.empire = s.empire; spare = null; wild.clear();
  const c = s.colony !== null && colonyOn(s.empire, s.colony) ? s.colony : s.empire.colonies[0]?.planet ?? null;
  Object.assign(ui, { colony: c, menu: null, preview: null, pinned: null, tool: null, over: gameOver(s.empire), drop: null, fleet: null, miner: null, stack: null, speed: 0,
    won: false, gsel: null, army: null, view: c === null ? "system" : "planet", at: c === null ? 0 : sysOf(c), selected: c === null ? null : idxOf(c) });
}

/** The galaxy clock runs once anything is happening: a landed colony, a ship in flight or spooling up, a ship on the slipway. */
export const clockRuns = () => ui.empire.colonies.some((c) => c.state.phase === "colony" || !!c.state.ship) || ui.empire.fleet.length > 0 || ui.empire.warships.some(jumping) || (ui.empire.yards ?? []).length > 0;

export function save() {
  lastSave = performance.now(); dirty = false;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: SAVE_VERSION, empire: ui.empire, colony: ui.colony } satisfies Save));
  } catch { /* storage blocked: play without saving */ }
}
/** How often the running clock writes the save (it used to write every month: the whole empire, three times a
 *  second at full speed). Your own actions still save at once, and leaving the page writes what is left. */
const AUTOSAVE_MS = 3000;
let lastSave = 0, dirty = false;
export function autosave() {
  dirty = true;
  if (performance.now() - lastSave >= AUTOSAVE_MS) save();
}
const flush = () => { if (dirty) save(); };
if (typeof document !== "undefined") { // (not under node --test)
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
}

export function actionFor(t: Tool, target: Target | null): Action | null {
  if (!t || !target) return null;
  // an orbital tool on a block goes in that structure's home layer; on a slot, in that slot's layer
  if (t.kind === "orbital") return { kind: "orbital", id: t.id, block: target.block, layer: (target.level ?? ORBITAL_BY_ID[t.id].layers[0]) as Layer };
  if (target.level !== undefined) return null; // block tools don't act on orbit structures
  if ("id" in t) return { kind: t.kind, id: t.id, block: target.block };
  // landing: the colony ship flies there if it isn't over it, then comes down as the clock runs (flight.ts descent)
  const ship = ui.state.phase === "orbit" ? ui.state.ship : undefined;
  if (t.kind === "land" && ship) return { kind: "fly", block: target.block, land: true };
  return { kind: t.kind, block: target.block };
}
export const sameTarget = (a: Target | null, b: Target | null) => JSON.stringify(a) === JSON.stringify(b);
export const hoverBlock = () => (ui.hover && ui.hover.level === undefined ? ui.hover.block : null);
