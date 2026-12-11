// Armies: troop ships waiting in high orbit (Landers), raised at a colony and moved alone or under escort.
import { GROUND } from "./data.ts";
import { tick } from "./engine.ts";
import { addTroops, colonyOn, landed, landersOf, r2, setLanders, withColony } from "./factions.ts";
import type { Empire, Flight } from "./factions.ts";
import { pathBetween, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { strength } from "./ground.ts";
import { enemyOn } from "./invasions.ts";
import { sendFleet } from "./navy.ts";
import { pay, takeCrew, troopCheck } from "./ships.ts";
import type { LogEntry } from "./types.ts";
import { flying, over } from "./war.ts";

// ------------------------------------------------------------------ armies
// An army is your troop ships waiting in high orbit over a planet (a Lander; one per planet, they stack). Raise one at
// a colony, then move it like a fleet: alone (a troop flight, which enemy fleets holding a system on the way destroy)
// or aboard an escort fleet (Fleet.army: it unloads when the fleet reaches the target's system, and dies with it).
// Over an enemy colony it drops when you pick a block; over your own colony it can stand down into the garrison.

/** Why this colony can't raise an army (a troop ship that waits over it), or null. */
export function checkRaiseArmy(e: Empire, planet: number): string | null {
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Armies are raised at a landed colony";
  return troopCheck(e, planet);
}
/** Build a troop ship that joins the army waiting in high orbit over this colony. */
export function raiseArmy(e: Empire, planet: number): Empire {
  const why = checkRaiseArmy(e, planet);
  if (why) throw new Error(why);
  return pay(takeCrew(e, planet), { planet, left: GROUND.troopShip.buildMonths, kind: "troops", target: planet }, GROUND.troopShip.cost);
}
/** Why the army over `from` can't move to `to` (alone, or aboard fleet `escort`), or null. */
export function checkMoveArmy(e: Empire, from: number, to: number, escort?: number): string | null {
  const l = landersOf(e).find((x) => x.planet === from);
  if (!l || strength(l) <= 0) return "No army waiting there";
  if (from === to) return "Already there";
  if (!planetOf(e.galaxy, to)) return "No such planet";
  if (!e.known.includes(sysOf(to))) return "Survey that system first";
  if (l.drop !== undefined) return "It is about to drop: call that off first";
  if (escort === undefined) {
    if (sysOf(from) !== sysOf(to) && !pathBetween(e.galaxy, sysOf(from), sysOf(to), e.avoid ?? []).length) return "No safe lane leads there: take an escort";
    return null;
  }
  const f = (e.navy ?? []).find((x) => x.id === escort), ms = (e.warships ?? []).filter((w) => w.fleet === escort && !w.joining);
  if (!f || !ms.length) return "No such fleet";
  if (f.army) return `${f.name} already carries an army`;
  if (!ms.every((w) => !flying(w) && w.at === sysOf(from))) return `${f.name} must be parked in this system`;
  if (sysOf(from) !== sysOf(to) && !pathBetween(e.galaxy, sysOf(from), sysOf(to)).length) return "No lane leads there";
  return null;
}
/** Send the army over `from` to wait over `to`: alone as a troop flight, or aboard `escort` (which flies there and holds). */
export function moveArmy(e: Empire, from: number, to: number, escort?: number): Empire {
  const why = checkMoveArmy(e, from, to, escort);
  if (why) throw new Error(why);
  const l = landersOf(e).find((x) => x.planet === from)!;
  let out = setLanders(e, "player", landersOf(e).filter((x) => x !== l));
  if (escort === undefined) {
    const avoid = e.avoid ?? [];
    const f: Flight = { kind: "troops", from, to, depart: e.month, arrive: e.month + travelTime(e.galaxy, from, to, avoid), units: l.units, troops: l.troops, path: pathBetween(e.galaxy, sysOf(from), sysOf(to), avoid) };
    return { ...out, fleet: [...out.fleet, f] };
  }
  out = { ...out, navy: (out.navy ?? []).map((f) => (f.id === escort ? { ...f, army: { units: l.units, troops: l.troops, to } } : f)) };
  out = sendFleet(out, escort, sysOf(to), to, 1);
  return unloadArmies(out, []);
}
/** Why the army over `planet` can't stand down into the garrison there, or null. */
export function checkDisband(e: Empire, planet: number): string | null {
  const l = landersOf(e).find((x) => x.planet === planet);
  if (!l) return "No army waiting there";
  const c = colonyOn(e, planet);
  if (!c || !landed(c)) return "Only over a colony of yours";
  return null;
}
/** The army over one of your colonies comes down and joins its garrison. */
export function disbandArmy(e: Empire, planet: number): Empire {
  const why = checkDisband(e, planet);
  if (why) throw new Error(why);
  const l = landersOf(e).find((x) => x.planet === planet)!, c = colonyOn(e, planet)!;
  const out = setLanders(e, "player", landersOf(e).filter((x) => x !== l));
  return withColony(out, planet, { ...c.state, units: r2((c.state.units ?? 0) + l.units), troops: addTroops(c.state.troops ?? {}, l.troops) });
}
/** Armies aboard your fleets: lost with a fleet that is gone, unloaded into high orbit over their target once the
 *  fleet is parked in its system. */
export function unloadArmies(e: Empire, news: LogEntry[]): Empire {
  const carriers = (e.navy ?? []).filter((f) => f.army);
  if (!carriers.length) return e;
  let out = e;
  for (const f of carriers) {
    const a = f.army!, ws = (out.warships ?? []).filter((w) => w.fleet === f.id), ms = ws.filter((w) => !w.joining);
    const name = planetOf(e.galaxy, a.to)?.name ?? "?";
    if (!ws.length) {
      news.push({ tick: e.month, text: `${f.name} was destroyed with the army aboard (${Math.round(a.units)} infantry)`, kind: "bad" });
      out = { ...out, navy: (out.navy ?? []).map((x) => (x.id === f.id ? { ...x, army: undefined } : x)) };
      continue;
    }
    if (!ms.length || !ms.every((w) => !flying(w) && w.at === sysOf(a.to))) continue;
    const ls = [...landersOf(out)], at = ls.findIndex((l) => l.planet === a.to);
    if (at < 0) ls.push({ planet: a.to, units: a.units, troops: a.troops });
    else ls[at] = { ...ls[at], units: r2(ls[at].units + a.units), troops: addTroops(ls[at].troops, a.troops) };
    out = setLanders({ ...out, navy: (out.navy ?? []).map((x) => (x.id === f.id ? { ...x, army: undefined } : x)) }, "player", ls);
    news.push({ tick: e.month, text: `${f.name} unloaded its army over ${name}${enemyOn(out, "player", a.to) ? ": pick a block to drop on" : ""}`, kind: "info" });
  }
  return out;
}
