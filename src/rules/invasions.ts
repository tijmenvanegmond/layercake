// Invasions and the ground war: forces waiting in orbit, drops, bombardment, and the monthly fighting on shared rings.
import { GROUND, HAPPY, POP } from "./data.ts";
import { neighbours, newGame, ringDist, settle as settleRing, structure } from "./engine.ts";
import { addColony, addTroops, atWarWith, dropColony, factionOf, landersOf, patchFaction, r2, setColony, setLanders, sharedViews, shareTechs, shipsOf, sideName, sideOf, sides, syncPlanets, techsOf } from "./factions.ts";
import type { Colony, Drop, Empire, Flight, GroundFight, Lander } from "./factions.ts";
import { planetOf } from "./galaxy.ts";
import { addStack, armyStrength, beachhead, beaten, coverOf, dropShare, dropSites, flakLosses, flakShare, freeSites, groundOrders, hitArmy, landingSite, march, raise, shell, shellsOf, strength, strongEnough } from "./ground.ts";
import type { Layer, LogEntry, TroopId, Troops } from "./types.ts";
import { besieging, classOf, flying, layerOf, over, overPlanet, platformsOf } from "./war.ts";
import type { Unit } from "./war.ts";
import { autoGround, campaignOn, reboard } from "./campaigns.ts";
import { bombardOf, bombStructures, fleetFor, gunShots, reaching, ringSize } from "./berths.ts";
import { bridgeheadAt, bridgeUnits, underBridgehead } from "./zones.ts";

const shrink = (l: Lander, f: number): Lander => ({ ...l, units: r2(l.units * f),
  troops: Object.fromEntries(Object.entries(l.troops).map(([k, v]) => [k, Math.floor((v ?? 0) * f)]).filter(([, v]) => (v as number) > 0)) });
/** Warships and armed platforms of every side at war with `by`, over `planet`, in `layers`. */
export function hostile(e: Empire, by: string, planet: number, layers: Layer[]): Unit[] {
  return sides(e).filter((id) => atWarWith(e, by, id)).flatMap((id): Unit[] => [...shipsOf(e, id), ...platformsOf(sideOf(e, id)), ...bridgeUnits(factionOf(e, id)!)])
    .filter((u) => !flying(u) && overPlanet(u) === planet && layers.includes(layerOf(u)));
}
/** The side at war with `by` that has a colony on `planet`, and that colony. */
export function enemyOn(e: Empire, by: string, planet: number) {
  const owner = sides(e).find((id) => atWarWith(e, by, id) && sideOf(e, id).some((c) => c.planet === planet && c.state.phase === "colony"));
  return owner ? { owner, target: sideOf(e, owner).find((c) => c.planet === planet)! } : undefined;
}
/** A drop on `planet` right now: the share shot down, the ground's own flak, how many enemy units the pods fall past
 *  (low orbit), and how much your warships in low orbit cover them. */
export function dropOdds(e: Empire, planet: number, by = "player", block?: number) {
  const en = enemyOn(e, by, planet), n = ringSize(e, planet);
  // onto a block: only the units whose low-orbit slot reaches it count (berths.ts); without one, all of low orbit
  const near = <U extends Unit>(us: U[]) => (block === undefined ? us : reaching(us, planet, n, block));
  const passing = near(hostile(e, by, planet, [0])).length;
  const coverAttack = near(over(shipsOf(e, by), planet, 0)).reduce((t, w) => t + classOf(w).attack, 0);
  // under a bridgehead of yours the pods come down its tether: nothing is lost (zones.ts)
  const safe = block !== undefined && underBridgehead(e, by, planet, block);
  return { share: en && !safe ? dropShare(en.target.state, passing, coverAttack) : 0, safe, flak: en ? flakShare(en.target.state) : 0, passing, cover: coverOf(coverAttack) };
}
/** Is `by`'s force over `planet` exposed: enemy warships over the planet (a fleet blockading from low orbit climbs to
 *  it too) or enemy platforms in high orbit, and no warship of `by`'s over the planet? Platforms and cannons in low
 *  orbit don't reach high orbit, so a force can still gather out of their range over a defended planet. */
export const exposedAt = (e: Empire, planet: number, by = "player") =>
  hostile(e, by, planet, [0, 1]).some((u) => !u.platform || layerOf(u) === 1) && !over(shipsOf(e, by), planet).length && !bridgeheadAt(e, by, planet);
/** Are `by`'s warships in low orbit over an enemy colony, with no enemy ship or platform there, holding its Shield Domes
 *  down (Tijmen 2026-12-10): drops may then land under them. */
export const breaching = (e: Empire, planet: number, by = "player") => !!enemyOn(e, by, planet) && over(shipsOf(e, by), planet, 0).length > 0 && !hostile(e, by, planet, [0]).length;
/** Is `by` bombarding `planet`: warships in low orbit over an enemy colony, with no enemy ship or platform in low orbit
 *  (the same hold as breaching: whoever holds low orbit covers the drops and bombards). */
export const bombarding = breaching;
/** Blocks `by` can drop onto at `planet`: the enemy's drop sites, and `by`'s own land there (reinforcements). */
export function dropTargets(e: Empire, planet: number, by = "player"): number[] {
  const en = enemyOn(e, by, planet);
  if (!en) return [];
  const home = sideOf(e, by).find((c) => c.planet === planet);
  const mine = home ? home.state.blocks.map((b, i) => (b.owned && !b.holder ? i : -1)).filter((i) => i >= 0) : [];
  const br = breaching(e, planet, by);
  const notMine = (i: number) => !home || (!home.state.blocks[i].owned && !home.state.blocks[i].holder);
  const free = freeSites(en.target.state, br).filter(notMine);
  // under a bridgehead of yours domes don't stop the pods (zones.ts)
  const bridged = bridgeheadAt(e, by, planet) ? [...dropSites(en.target.state, true), ...freeSites(en.target.state, true).filter(notMine)].filter((i) => underBridgehead(e, by, planet, i)) : [];
  return [...new Set([...dropSites(en.target.state, br), ...free, ...mine, ...bridged])].sort((a, b) => a - b);
}
/** Where a force does best to come down (rivals always drop here): on the front of a foothold, else on enemy land as
 *  far from the defenders' cities as it gets, else anywhere it holds. -1: nowhere. */
export function bestDrop(e: Empire, planet: number, by = "player"): number {
  const en = enemyOn(e, by, planet);
  if (!en) return -1;
  const hb = sideOf(e, by).find((c) => c.planet === planet)?.state.blocks ?? [], n = hb.length;
  const ours = (i: number) => !!hb[i]?.owned && !hb[i].holder;
  const front = hb.findIndex((_, i) => ours(i) && neighbours(n, i).some((j) => hb[j].holder === en.owner));
  if (front >= 0) return front;
  // under a bridgehead: the block it covers nearest to it (its own block first)
  const bh = bridgeheadAt(e, by, planet);
  if (bh) {
    const m = ringSize(e, planet), under = dropTargets(e, planet, by).filter((i) => underBridgehead(e, by, planet, i)).sort((a, b) => ringDist(m, a, bh.slot) - ringDist(m, b, bh.slot) || a - b);
    if (under.length) return under[0];
  }
  // a foothold cut off from the enemy (big rings: sea or open land between) lands a new front on their ground instead
  const site = landingSite(en.target.state, breaching(e, planet, by));
  return site >= 0 ? site : hb.findIndex((_, i) => ours(i));
}
export function checkDrop(e: Empire, planet: number, block: number): string | null {
  const l = landersOf(e).find((x) => x.planet === planet);
  if (!l || strength(l) <= 0) return "No troop ships waiting in high orbit here";
  if (!enemyOn(e, "player", planet)) return "No enemy colony here at war with you";
  if (!dropTargets(e, planet).includes(block)) return "Can't drop there: not on cities, water, blocked land, or under a Shield Dome (warships in low orbit hold domes down)";
  return null;
}
/** Send the force waiting over `planet` down onto `block` next month (null: call it off). */
export function orderDrop(e: Empire, planet: number, block: number | null): Empire {
  if (block !== null) { const why = checkDrop(e, planet, block); if (why) throw new Error(why); }
  return setLanders(e, "player", landersOf(e).map((l) => (l.planet === planet ? { ...l, drop: block ?? undefined } : l)));
}

/** Troop ships that are due join their side's force in high orbit over the target. Forces there with enemy ships or
 *  platforms beside them (and no escort) take losses. Forces with a drop order go down: onto enemy land (a beachhead, or
 *  more land for a foothold) or their own (reinforcements), through flak, enemy units in low orbit, and under
 *  the cover of their warships in low orbit. Rivals drop as soon as they blockade the planet. */
export function landings(e: Empire, news: LogEntry[]): Empire {
  const month = e.month, gone = (f: Flight) => f.kind === "troops" && f.arrive <= month;
  let next: Empire = e.drops ? { ...e, drops: undefined } : e;
  for (const id of sides(e)) {
    const fl = factionOf(e, id)!.fleet;
    const due = fl.filter(gone);
    if (!due.length) continue;
    const rest = fl.filter((f) => !gone(f));
    next = patchFaction(next, id, () => ({ fleet: rest }));
    const ls = [...landersOf(next, id)];
    for (const f of due) {
      const at = ls.findIndex((l) => l.planet === f.to);
      if (at < 0) ls.push({ planet: f.to, units: f.units ?? 0, troops: f.troops ?? {} });
      else ls[at] = { ...ls[at], units: r2(ls[at].units + (f.units ?? 0)), troops: addTroops(ls[at].troops, f.troops ?? {}) };
      if (id === "player") news.push({ tick: month, text: campaignOn(next, f.to) ? `Troop ship joined the invasion force over ${planetOf(e.galaxy, f.to)!.name}` : enemyOn(next, "player", f.to) ? `Troop ship in high orbit over ${planetOf(e.galaxy, f.to)!.name}: pick a block to drop on` : `Army waiting in high orbit over ${planetOf(e.galaxy, f.to)!.name}`, kind: "info" });
    }
    next = setLanders(next, id, ls);
  }
  const drops: Drop[] = [];
  for (const by of sides(next)) {
    const keep: Lander[] = [], mine = by === "player";
    for (let l of landersOf(next, by)) {
      const p = planetOf(e.galaxy, l.planet)!, en = enemyOn(next, by, l.planet);
      if (!en && mine) {
        // your army waits where you sent it (until you move it, or stand it down over a colony of yours); enemy guns
        // with no escort of yours still hit it. Over a colony of yours it doesn't sit there under fire: it lands and
        // joins the garrison (Tijmen 2026-12-11: troop ships idled in high orbit through a blockade)
        const home = sideOf(next, by).find((c) => c.planet === l.planet && c.state.phase === "colony");
        if (home && exposedAt(next, l.planet, by)) {
          next = setColony(next, by, l.planet, { ...home.state, units: r2((home.state.units ?? 0) + l.units), troops: addTroops(home.state.troops ?? {}, l.troops) });
          news.push({ tick: month, text: `Enemy warships over ${p.name}: your army there took cover on the ground and joined the garrison`, kind: "bad" });
          continue;
        }
        if (exposedAt(next, l.planet, by)) {
          const before = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
          l = shrink(l, 1 - GROUND.exposed);
          const lost = Math.round(before - l.units - Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0));
          if (lost) news.push({ tick: month, text: `Enemy guns over ${p.name} hit your waiting army: ${lost} lost`, kind: "bad" });
          if (strength(l) < 1) continue;
        }
        keep.push(l.drop === undefined ? l : { ...l, drop: undefined });
        continue;
      }
      if (!en) {
        // nobody to fight here any more: they come down on their own side's land, or go home
        const home = sideOf(next, by).find((c) => c.planet === l.planet && c.state.phase === "colony");
        if (home) next = setColony(next, by, l.planet, { ...home.state, units: r2((home.state.units ?? 0) + l.units), troops: addTroops(home.state.troops ?? {}, l.troops) });
        if (mine) news.push({ tick: month, text: home ? `Your troops over ${p.name} came down on your own land` : `Your troops over ${p.name} stood down: no war there`, kind: "info" });
        continue;
      }
      if (exposedAt(next, l.planet, by)) {
        const before = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0);
        l = shrink(l, 1 - GROUND.exposed);
        const after = l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0), lost = Math.round(before - after);
        if (lost && (mine || en.owner === "player")) news.push({ tick: month, text: mine ? `Enemy guns over ${p.name} hit your waiting troop ships: ${lost} lost` : `Your guns over ${p.name} hit ${sideName(by)}'s waiting troop ships: ${lost} lost`, kind: mine ? "bad" : "good" });
        if (strength(l) < 1) continue;
      }
      // a rival goes down once the orbit is held and it has gathered enough (or to reinforce a foothold)
      if (!mine && l.drop === undefined && (en.target.state.blockaded || breaching(next, l.planet, by) || bridgeheadAt(next, by, l.planet))
        && (sideOf(next, by).some((c) => c.planet === l.planet) || strongEnough(en.target.state, l))) l = { ...l, drop: -1 };
      if (l.drop === undefined) { keep.push(l); continue; }
      const r = dropDown(next, by, l, en, news, drops);
      next = r.e;
      if (r.kept) keep.push(r.kept);
    }
    next = setLanders(next, by, keep);
  }
  return drops.length ? { ...next, drops } : next;
}

/** The pods that landed bring GROUND.rations months of their troops' food into the colony's store there. */
function withRations(e: Empire, by: string, planet: number, units: number, troops: Troops): Empire {
  const c = sideOf(e, by).find((x) => x.planet === planet);
  if (!c) return e;
  const specialists = Object.values(troops).reduce((t: number, v) => t + (v ?? 0), 0);
  const food = r2((units * POP.infantry + specialists * POP.specialist) * POP.food * GROUND.rations);
  return setColony(e, by, planet, { ...c.state, stock: { ...c.state.stock, food: r2(c.state.stock.food + food) } });
}
/** One force goes down onto its block. Returns the empire after, and the force if it couldn't go (kept waiting). */
function dropDown(e: Empire, by: string, l: Lander, en: { owner: string; target: Colony }, news: LogEntry[], drops: Drop[]): { e: Empire; kept?: Lander } {
  const p = planetOf(e.galaxy, l.planet)!, mine = by === "player", { owner, target } = en, month = e.month;
  const found = sideOf(e, by).find((c) => c.planet === l.planet);
  const hb = found?.state.blocks ?? [];
  const ours = (i: number) => !!hb[i]?.owned && !hb[i].holder;
  const block = l.drop! < 0 ? bestDrop(e, l.planet, by) : l.drop!;
  const br = breaching(e, l.planet, by) || (block >= 0 && underBridgehead(e, by, l.planet, block));
  if (block < 0 || !(ours(block) || dropSites(target.state, br).includes(block) || freeSites(target.state, br).includes(block))) {
    if (mine) news.push({ tick: month, text: `Your troops over ${p.name} can't drop on block ${block + 1} any more: pick another`, kind: "bad" });
    return { e, kept: { ...l, drop: undefined } };
  }
  const flak = flakLosses(target.state, l.units, l.troops, dropOdds(e, l.planet, by, block).share), lost = flak.lost;
  const units = r2(l.units - flak.infantry), troops: Troops = {};
  for (const [k, v] of Object.entries(l.troops) as [TroopId, number][]) if (v - (flak.troops[k] ?? 0) > 0) troops[k] = v - (flak.troops[k] ?? 0);
  const sent = Math.round(l.units + Object.values(l.troops).reduce((t, v) => t + (v ?? 0), 0)), landed = sent - lost;
  drops.push({ planet: l.planet, block, by, owner, units: l.units, troops: l.troops, lost, lostInfantry: flak.infantry, lostTroops: flak.troops });
  let next = e;
  if (landed <= 0) {
    if (!mine) next = { ...next, rivals: next.rivals.map((r) => (r.id === by ? { ...r, invadeAfter: month + GROUND.retryMonths } : r)) };
    if (mine || owner === "player") news.push({ tick: month, text: mine ? `${sent === 1 ? "Your only troop pod was" : `All ${sent} of your troop pods were`} shot down over ${p.name}` : `Your defences shot down all ${sent} of ${sideName(by)}'s troop pods over ${p.name}!`, kind: mine ? "bad" : "good" });
    return { e: next };
  }
  // one pod per unit: those that get through stand on the block as a stack, to be moved from there
  if (ours(block)) {
    next = setColony(next, by, l.planet, addStack(found!.state, block, units, troops));
  } else {
    if (found) {
      // a foothold takes another block (pods overwhelm the spot), or its stack stands on the free land it came down on
      const src = target.state.blocks[block], enemy = src.owned && !src.holder;
      next = setColony(next, by, l.planet, settleRing(addStack({ ...found.state,
        blocks: enemy ? found.state.blocks.map((b, i) => (i === block ? { ...b, ...structure(src), holder: undefined, taken: true, takenAt: found.state.tick } : b)) : found.state.blocks }, block, units, troops)));
      if (!enemy) { next = syncPlanets(withRations(next, by, l.planet, units, troops), l.planet); if (mine || owner === "player") news.push({ tick: month, text: mine ? `${landed} of your troops landed on ${p.name}${lost ? ` (${lost} shot down)` : ""}` : `${sideName(by)} landed ${landed} troops on ${p.name}!`, kind: mine ? "good" : "bad" }); return { e: next }; }
    } else {
      const state = beachhead(newGame(p.seed, p.size, p.planetClass, p.sun), target.state, owner, block, units, techsOf(next, by), troops);
      next = addColony(next, by, { planet: l.planet, state });
    }
    // the defender's own view loses the block at once (as in a fight)
    next = setColony(next, owner, l.planet, settleRing({ ...target.state, blocks: target.state.blocks.map((b, i) => (i === block ? { ...b, holder: by, owned: false, taken: undefined, takenAt: undefined, border: 0, growth: 0 } : b)) }));
  }
  next = withRations(next, by, l.planet, units, troops);
  next = syncPlanets(next, l.planet);
  const shot = lost ? ` (${lost} shot down)` : "";
  if (mine || owner === "player") news.push({ tick: month, text: mine ? `${landed} of your troops landed on ${p.name}${shot}` : `${sideName(by)} landed ${landed} troops on ${p.name}!${shot}`, kind: mine ? "good" : "bad" });
  return { e: next };
}

/** Warships in low orbit over an enemy colony, with no enemy ship or platform in low orbit, bomb the block right under
 *  their slot as their fleet's order says (berths.ts): over the enemy's land, its troops lose GROUND.bombard strength
 *  per point of attack a month (specialists last), and its buildings wear down (all: district levels too). */
/** `by`'s warships bombing `planet` this month (one each, the block under its slot), with the colony they hit; null if none. */
function bombers(e: Empire, by: string, planet: number) {
  const low = over(shipsOf(e, by).filter((w) => !flying(w) && w.slot !== undefined), planet, 0);
  if (!low.length || !bombarding(e, planet, by)) return null;
  const en = enemyOn(e, by, planet)!, st = en.target.state;
  const ships = low.map((w) => ({ id: w.id, cls: classOf(w).id, slot: w.slot!, attack: classOf(w).attack, mode: bombardOf(fleetFor(e, by, w)) }))
    .filter((x) => x.mode !== "off" && st.blocks[x.slot]?.owned && !st.blocks[x.slot].holder);
  return ships.length ? { en, st, ships } : null;
}

/** Everything firing over `planet` this month, for the planet view to draw (Tijmen 2026-12-12: bombardment and the
 *  guns firing back should be seen): each bombing warship and the block under it, and each ground gun and the ship
 *  it shoots at. The same picks as bombardment and skyFire make. */
export function siegeOf(e: Empire, planet: number) {
  const bombs = sides(e).flatMap((by) => { const b = bombers(e, by, planet); return (b?.ships ?? []).map((x) => ({ by, owner: b!.en.owner, ship: x.id, cls: x.cls, block: x.slot, mode: x.mode })); });
  const guns = sides(e).flatMap((by) => gunShots(e, by, planet));
  return { bombs, guns };
}

/** Artillery firing on `planet` this month (shellsOf over the sides on it), for the planet view to draw. */
export function shellingOf(e: Empire, planet: number) {
  const views = sharedViews(e, planet).get(planet);
  return views ? shellsOf(views, (a, b) => atWarWith(e, a, b)) : [];
}

export function bombardment(e: Empire, news: LogEntry[] = []): Empire {
  let next = e;
  for (const by of sides(e)) {
    const low = shipsOf(e, by).filter((w) => !flying(w) && layerOf(w) === 0 && w.slot !== undefined);
    for (const planet of new Set(low.map(overPlanet))) {
      const b = bombers(next, by, planet);
      if (!b) continue;
      const { en, st, ships } = b;
      const power = ships.reduce((t, x) => t + x.attack, 0) * GROUND.bombard;
      const r = bombStructures(armyStrength(st) > 0 ? hitArmy(st, power) : st, ships);
      const hit = { ...r.s, scars: HAPPY.scars }; // a bombed colony remembers it (happiness)
      next = setColony(next, en.owner, planet, r.fell ? settleRing(hit) : hit);
      if (r.fell && (by === "player" || en.owner === "player")) {
        const name = planetOf(e.galaxy, planet)?.name ?? "?";
        news.push({ tick: e.month, text: by === "player" ? `Your bombs knocked down ${r.fell} structure${r.fell > 1 ? "s" : ""} on ${name}` : `${sideName(by)} bombs knocked down ${r.fell} structure${r.fell > 1 ? "s" : ""} on ${name}`, kind: by === "player" ? "good" : "bad" });
      }
    }
  }
  return next;
}

/** A month on every ring: cities raise units; colonies at war that share a border fight; a beaten colony falls. */
export function groundWar(e: Empire, news: LogEntry[]): Empire {
  let next = e;
  for (const id of sides(e)) for (const c of sideOf(e, id)) { const st = raise(c.state); if (st !== c.state) next = setColony(next, id, c.planet, st); }
  const war = (a: string, b: string) => atWarWith(next, a, b);
  // a rival that started the war blockades first: it marches on you only after its siege months
  const marchOn = (a: string, b: string) => war(a, b) && !next.rivals.some((r) => (r.id === a || r.id === b) && besieging(r, next.month));
  const fights: GroundFight[] = [];
  // every shared ring, and any ring where a side's stacks are under way (alone on a planet they still walk)
  const marching = sides(next).flatMap((id) => sideOf(next, id).filter((c) => c.state.stacks?.some((x) => x.to !== undefined)).map((c) => c.planet));
  for (const planet of new Set([...sharedViews(next).keys(), ...marching])) {
    const name = planetOf(e.galaxy, planet)!.name;
    const views = () => sharedViews(next, planet).get(planet) ?? sides(next).flatMap((id) => sideOf(next, id).filter((c) => c.planet === planet).map((c) => ({ by: id, state: c.state })));
    // the guns fire first (every side's artillery at once), then rivals give their stacks orders (you give yours by
    // hand, unless an invasion runs there: campaigns.ts), then every stack takes its step
    const sh = shell(views(), war);
    if (sh.shells.length) { for (const v of sh.views) next = setColony(next, v.by, planet, v.state); next = syncPlanets(next, planet); }
    for (const v of views()) if (v.by !== "player" || autoGround(next, planet)) { const st = groundOrders(views(), v.by, marchOn); if (st !== v.state) next = setColony(next, v.by, planet, st); }
    const r = march(views(), war);
    for (const v of r.views) next = setColony(next, v.by, planet, v.state);
    next = syncPlanets(next, planet);
    for (const ev of r.events) {
      fights.push({ planet, ...ev });
      if (!ev.took || (ev.by !== "player" && ev.foe !== "player")) continue;
      const you = ev.by === "player";
      news.push({ tick: e.month, text: `${name}: ${you ? "your troops took" : `${sideName(ev.by)} took`} ${ev.city ? "the city on " : ""}block ${ev.block + 1}`, kind: you ? "good" : "bad" });
    }
    // a colony with no city and no units falls: its land goes to the strongest side at war with it here
    for (const v of sharedViews(next, planet).get(planet) ?? []) {
      if (!beaten(v.state)) continue;
      const foes = (sharedViews(next, planet).get(planet) ?? []).filter((x) => atWarWith(next, x.by, v.by));
      if (!foes.length) continue;
      const w = [...foes].sort((x, y) => armyStrength(y.state) - armyStrength(x.state))[0];
      // the winner's foothold, if it was one, is a colony now: the planet is theirs to settle
      // and whatever people and stores the fallen colony had left are the winner's now
      const spoils = { ...w.state.stock, food: r2(w.state.stock.food + Math.max(0, v.state.stock.food)), minerals: r2(w.state.stock.minerals + Math.max(0, v.state.stock.minerals)) };
      next = setColony(next, w.by, planet, { ...w.state, beachhead: undefined, stock: spoils, ...(w.state.pops !== undefined ? { pops: r2(w.state.pops + (v.state.pops ?? 0) * (1 - POP.cityDeaths)) } : {}),
        blocks: w.state.blocks.map((b) => (b.holder === v.by ? { ...b, holder: undefined, taken: true, takenAt: w.state.tick } : b)) });
      // an invasion's foothold is wiped out (whatever it took on the way); a colony that was settled falls
      const landing = !!v.state.beachhead;
      next = syncPlanets(dropColony(next, v.by, planet), planet);
      // your troops there go home to the garrison or board their ships (they would eat the new colony bare)
      if (w.by === "player" && !enemyOn(next, "player", planet)) next = reboard(next, planet);
      if (v.by !== "player") next = { ...next, rivals: next.rivals.map((r) => (r.id === v.by ? { ...r, invadeAfter: e.month + GROUND.retryMonths } : r)) };
      const them = sideName(v.by).replace("the ", "");
      // a landing beaten the month it came down gets one line, not "landed" and "took" and "wiped out" side by side
      const landedNow = landing && news.some((n) => n.tick === e.month && n.text.includes(`on ${name}`) && /landed/.test(n.text));
      if (landedNow) for (let k = news.length - 1; k >= 0; k--) if (news[k].tick === e.month && (news[k].text.includes(`on ${name}`) && /landed/.test(news[k].text) || news[k].text.startsWith(`${name}: `) && /took/.test(news[k].text))) news.splice(k, 1);
      const now = landedNow ? " as soon as it touched down" : "";
      if (v.by === "player") news.push({ tick: e.month, text: landing ? `${name}: your landing force was wiped out by ${sideName(w.by)}${now}` : `${name}: your colony fell to ${sideName(w.by)}`, kind: "bad" });
      else if (w.by === "player") news.push({ tick: e.month, text: landing ? `${name}: the ${them} landing force was wiped out${now}. Their troops are gone from your planet` : `${name}: the ${them} colony was conquered. Its land is yours`, kind: "good" });
    }
  }
  next = { ...next, groundFights: fights.length ? fights : undefined };
  return shareTechs(next);
}
