// How a rival at odds with you gets its army over your world. Pure, like the rest of the rules.
//
// - The road: without gates an army would be years on its way, so a sour rival first opens a road to you: a gate at
//   the end of its territory nearest you, then a colony in the next system, and so on (roadTo; rivals.ts builds it).
//   It doesn't threaten war before the road is open, or before it has the Jump Drive and the fuel for it (jump.ts).
// - The offensive (Rival.invasion), once at war: it picks one of your colonies and a base (its own colony nearest it).
//   Warships and loaded troop ships gather in the open over the base; once the siege months are over (WAR.siege) and there are
//   enough of both, they all go together, the warships go down to low orbit (war.ts) and the troops drop
//   (invasions.ts landings). Empty transports go back for more while a foothold stands. A colony taken, or a landing beaten,
//   ends it, and the next one waits (Rival.invadeAfter). With the fuel for all of them they jump: there in a month, road or no road.
import { GROUND, JUMP, POP, WAR } from "./data.ts";
import { holdOf } from "./armies.ts";
import { landed, r2, rivalName, systemsOf } from "./factions.ts";
import type { Colony, Empire, Rival } from "./factions.ts";
import { gateRoad, laneNeighbours, planetOf, sysOf } from "./galaxy.ts";
import type { Galaxy } from "./galaxy.ts";
import { draft, draftable, garrisonCap, strongEnough } from "./ground.ts";
import { charge, fuelIn, jumpFuel, knowsJump, lanesApart } from "./jump.ts";
import type { LogEntry, TroopId, Troops } from "./types.ts";
import { aboard, armed, besieging, flying, isTransport, jumpShips, jumping, overPlanet, platformsOf, SEATS, unitAttack } from "./war.ts";
import type { Unit, Warship } from "./war.ts";

/** The next step of a road from systems `from` to any of `to`: along the fewest lanes (gates or not, never through
 *  `dead` systems), the first system of the way it holds and the one after it. Null: no way, or already there. */
export function roadTo(g: Galaxy, from: ReadonlySet<number>, to: ReadonlySet<number>, dead: ReadonlySet<number> = new Set()): { at: number; next: number } | null {
  const prev = new Map<number, number>(), todo = [...from].sort((a, b) => a - b);
  const seen = new Set(todo);
  if (todo.some((s) => to.has(s))) return null;
  while (todo.length) {
    const s = todo.shift()!;
    for (const t of laneNeighbours(g, s)) {
      if (seen.has(t) || (dead.has(t) && !to.has(t))) continue;
      seen.add(t); prev.set(t, s); todo.push(t);
      if (!to.has(t)) continue;
      let next = t;
      while (!from.has(prev.get(next)!)) next = prev.get(next)!;
      return { at: prev.get(next)!, next };
    }
  }
  return null;
}
/** Is there a road with a gate on every lane from a system in `from` to one in `to`? */
export const roadOpen = (g: Galaxy, from: ReadonlySet<number>, to: ReadonlySet<number>) => [...from].some((a) => [...to].some((b) => a === b || gateRoad(g, a, b).length > 0));

const force = (us: readonly Unit[]) => us.reduce((t, u) => t + u.hp * unitAttack(u), 0);
const load = (ws: readonly Warship[]) => ws.reduce((t, w) => {
  const troops: Troops = { ...t.troops };
  for (const [k, v] of Object.entries(w.load?.troops ?? {}) as [TroopId, number][]) troops[k] = (troops[k] ?? 0) + v;
  return { units: t.units + (w.load?.units ?? 0), troops };
}, { units: 0, troops: {} as Troops });
/** Troop ships it wants for a landing on `c`: enough full ones to go down, two at least, GROUND.aiGather at most. */
export function transportsFor(c: Colony, hold: number): number {
  for (let n = 2; n < GROUND.aiGather; n++) if (strongEnough(c.state, { units: n * hold, troops: {} })) return n;
  return GROUND.aiGather;
}

/** How far its army has to go from one of its worlds to another: systems along the gates, or lanes if it can jump; null: it can't. */
function wayTo(g: Galaxy, r: Rival, from: number, to: number): number | null {
  const a = sysOf(from), b = sysOf(to);
  return gateRoad(g, a, b).length || (knowsJump(r) && fuelIn(r.colonies, a) >= JUMP.army * lanesApart(g, a, b) ? lanesApart(g, a, b) + 1 : null);
}
/** Your colony it goes for and the colony it gathers at: few jumps, a small garrison, few warships there,
 *  and rather where its own ships already are. */
function pickTarget(e: Empire, r: Rival, hold: number): { target: number; base: number } | null {
  let best: { target: number; base: number; score: number } | null = null;
  for (const c of e.colonies.filter(landed)) {
    const guards = e.warships.filter((w) => armed(w) && !flying(w) && w.at === sysOf(c.planet)).length;
    for (const b of r.colonies.filter(landed)) {
      const hops = b.planet === c.planet ? 0 : wayTo(e.galaxy, r, b.planet, c.planet);
      if (hops === null) continue;
      const score = hops + transportsFor(c, hold) + guards - r.warships.filter((w) => armed(w) && overPlanet(w) === c.planet).length;
      if (!best || score < best.score) best = { target: c.planet, base: b.planet, score };
    }
  }
  return best;
}

/** Fill the empty transports over its colonies: the colony's specialists first (mechs, tanks, guns; as many seats each as they take), then the garrison above
 *  half its cap, then drafted pops. */
function board(r: Rival, hold: number): Rival {
  let { warships, colonies } = r;
  for (const w of r.warships) {
    if (!isTransport(w) || jumping(w) || aboard(w)) continue;
    const home = colonies.find((c) => c.planet === overPlanet(w) && landed(c));
    if (!home) continue;
    const s = home.state, troops: Troops = { ...(s.troops ?? {}) }, took: Troops = {};
    let room = hold;
    for (const [k, v] of Object.entries(troops) as [TroopId, number][]) { const n = Math.min(v, Math.floor(room / SEATS[k])); if (n > 0) { took[k] = n; troops[k] = v - n; room -= n * SEATS[k]; } }
    const garrison = Math.min(room, Math.max(0, Math.floor((s.units ?? 0) - garrisonCap(s) / 2)));
    const drafted = Math.max(0, Math.min(room - garrison, Math.floor(draftable(s) / POP.infantry)));
    if (hold - room + garrison + drafted < hold / 2) continue; // not enough to be worth the trip yet
    const state = draft({ ...s, units: r2((s.units ?? 0) - garrison), troops }, drafted * POP.infantry);
    colonies = colonies.map((c) => (c === home ? { ...c, state } : c));
    warships = warships.map((y) => (y.id === w.id ? { ...y, load: { units: garrison + drafted, troops: took } } : y));
  }
  return { ...r, warships, colonies };
}
/** These ships jump to `planet` (high orbit), those of one planet together. */
function send(g: Galaxy, all: Warship[], ships: readonly Warship[], planet: number, month: number): Warship[] {
  const go = ships.filter((w) => !jumping(w) && overPlanet(w) !== planet);
  for (const p of new Set(go.map(overPlanet))) all = jumpShips(g, all, new Set(go.filter((w) => overPlanet(w) === p).map((w) => w.id)), sysOf(planet), month, planet, 1);
  return all;
}

/** How many more troop ships it wants built now. */
export function transportsShort(e: Empire, r: Rival): number {
  const v = r.invasion, c = v && e.colonies.find((x) => x.planet === v.target);
  if (!c) return 0;
  const useful = r.warships.filter(isTransport).length;
  return transportsFor(c, holdOf(e, r.id)) - useful - r.yards.filter((y) => y.kind === "warship" && y.cls === "transport").length;
}

/** A rival's month of its offensive: pick a target, gather, go, and follow up. */
export function offensive(e: Empire, r: Rival, month: number, news: LogEntry[]): Rival {
  const g = e.galaxy, name = (p: number) => planetOf(g, p)?.name ?? "?", where = (p: number) => (e.known.includes(sysOf(p)) ? `at ${name(p)}` : "beyond your charts");
  const idle = (ws: readonly Warship[]) => ws.filter((w) => !jumping(w));
  const over = (p: number) => idle(r.warships).filter((w) => overPlanet(w) === p);
  const end = (after: number): Rival => { const { invasion: _i, ...rest } = r; return { ...rest, invadeAfter: Math.max(r.invadeAfter ?? 0, month + after) }; };
  // no war (any more), or it is asking for peace: armies aboard go home (and down into the garrison, invasions.ts)
  if (!r.war || r.war.suing) {
    const home = r.colonies.find(landed);
    if (r.invasion) r = end(0);
    const out = idle(r.warships).filter((w) => isTransport(w) && !r.colonies.some((c) => landed(c) && c.planet === overPlanet(w)));
    return home && out.length ? { ...r, warships: send(g, r.warships, out, home.planet, month) } : r;
  }
  let v = r.invasion;
  if (v) {
    const theirs = e.colonies.some((c) => landed(c) && c.planet === v!.target), foothold = r.colonies.some((c) => c.planet === v!.target);
    const coming = r.warships.some((w) => aboard(w) > 0 && (jumping(w) ? (w.dest ?? -1) : overPlanet(w)) === v!.target);
    if (!theirs) r = end(foothold ? WAR.digest : 0);
    else if (v.sent !== undefined && month > v.sent && !coming && !foothold) r = end(GROUND.retryMonths);
    else if (v.sent === undefined && (!r.colonies.some((c) => landed(c) && c.planet === v!.base) || !(v.base === v.target || wayTo(g, r, v.base, v.target) !== null))) r = end(0);
    v = r.invasion;
  }
  const hold = holdOf(e, r.id);
  if (!v) {
    if ((r.invadeAfter ?? 0) > month) return r;
    const t = pickTarget(e, r, hold);
    if (!t) return r;
    v = { target: t.target, base: t.base, since: month };
    r = { ...r, invasion: v };
    news.push({ tick: month, topic: "war", at: e.known.includes(sysOf(t.base)) ? { planet: t.base } : { side: r.id }, text: `The ${rivalName(r)} are gathering an invasion fleet ${where(t.base)}: troop ships and warships`, kind: "bad" });
  }
  r = board(r, hold);
  const target = e.colonies.find((c) => c.planet === v!.target)!;
  const resting = new Set(r.navy.filter((f) => f.repairing).map((f) => f.id));
  const fit = (p: number) => over(p).filter((w) => armed(w) && (w.fleet === undefined || !resting.has(w.fleet)));
  if (v.sent !== undefined) {
    // under way or landed: a fresh pair of warships follows, and so does whoever is loaded while warships hold the way
    // there (else the army waits for an escort, or comes home); empties go back for more
    const { base, target: to } = v, warships = fit(base), follow = base !== to && warships.length >= WAR.aiEscort;
    const held = follow || r.warships.some((w) => armed(w) && (jumping(w) ? w.dest : overPlanet(w)) === to);
    const loaded = idle(r.warships).filter((w) => isTransport(w) && aboard(w) > 0), empty = idle(r.warships).filter((w) => isTransport(w) && !aboard(w));
    let ws = follow ? send(g, r.warships, [...warships, ...loaded.filter((w) => overPlanet(w) === base)], to, month) : r.warships;
    ws = send(g, ws, idle(ws).filter((w) => loaded.some((x) => x.id === w.id)), held ? to : base, month);
    if (r.colonies.some((c) => landed(c) && c.planet === base)) ws = send(g, ws, empty, base, month);
    return { ...r, warships: ws };
  }
  // gathering: loaded troop ships come to the base (the warships do too, war.ts rivalWar)
  r = { ...r, warships: send(g, r.warships, idle(r.warships).filter((w) => isTransport(w) && aboard(w) > 0), v.base, month) };
  // (warships that hold the target already count, and stay there)
  const escort = v.base === v.target ? [] : fit(v.base), guns = [...escort, ...fit(v.target)], army = over(v.base).filter((w) => aboard(w) > 0);
  if (besieging(r, month) || guns.length < WAR.aiReady || !army.length || (v.base !== v.target && escort.length < WAR.aiEscort)) return r;
  // your warships in its systems first: it won't leave them behind (war.ts sends it at them)
  const homes = systemsOf(r.colonies);
  if (e.warships.some((w) => armed(w) && !flying(w) && homes.has(w.at) && w.at !== sysOf(v!.target))) return r;
  const guard: Unit[] = [...e.warships.filter((w) => armed(w) && overPlanet(w) === v!.target), ...platformsOf(e.colonies.filter((c) => c === target))];
  const strong = army.length >= Math.min(transportsFor(target, hold), GROUND.aiGather) && strongEnough(target.state, load(army)) && force(guns) >= force(guard) * WAR.aiMargin;
  // after a long wait it goes with what it has: the troop ships wait in high orbit while the warships wear you down
  if (!strong && month - v.since < WAR.patience) return r;
  if (v.base === v.target) return { ...r, invasion: { ...v, sent: month } }; // already there: landings() takes them down
  // with fuel for all of them they jump there; without a road they wait for it
  const a = sysOf(v.base), b = sysOf(v.target), jump = a !== b && knowsJump(r) && fuelIn(r.colonies, a) >= jumpFuel(g, a, b, [...escort, ...army]);
  if (!jump && !gateRoad(g, a, b).length) return r;
  const { warships: ws, colonies } = jump ? charge(r, [...escort, ...army], v.target, month, g) : { warships: send(g, r.warships, [...escort, ...army], v.target, month), colonies: r.colonies };
  const arrive = ws.find((w) => w.id === army[0].id)!.arrive ?? month;
  if (jump) news.push({ tick: month, topic: "war", at: { planet: v.target }, text: `The ${rivalName(r)}'s invasion fleet is charging to jump to ${name(v.target)}: ${escort.length} warships and ${army.length} troop ship${army.length > 1 ? "s" : ""}, there next month`, kind: "bad" });
  else news.push({ tick: month, topic: "war", at: { planet: v.target }, text: `The ${rivalName(r)}'s invasion fleet is on its way to ${name(v.target)}: ${escort.length} warships and ${army.length} troop ship${army.length > 1 ? "s" : ""}, there in ${arrive - month} months`, kind: "bad" });
  return { ...r, warships: ws, colonies, invasion: { ...v, sent: arrive } };
}
