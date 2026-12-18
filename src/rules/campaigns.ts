// Invasion campaigns (Tijmen 2026-12-18: "invading is a bit too tedious, managing armies is a drag"): one order on an
// enemy colony and the rest runs itself. Each month a campaign
//   - builds troop ships at the nearest colony of yours that can (CAMPAIGN.pipeline at a time), until the force waiting
//     overhead, in flight and on the slipway, with your troops already on the ring, outweighs the defenders by
//     CAMPAIGN.odds after the pods expected shot down; it keeps doing so while the ground war lasts (reinforcements);
//   - tells you when the force waiting overhead is ready to go in: strong enough (or with a foothold to reinforce), the
//     high orbit safe and no more than CAMPAIGN.maxShot of the pods shot down. Where it lands is yours to pick, with the
//     best block (bestDrop) suggested; set Campaign.drop and it goes down there on its own;
//   - the stacks on the ring are yours to send (an order to a far block fights its way there); set Campaign.march and
//     they march like a rival's (groundOrders, in groundWar).
// Tijmen 2026-12-18, after the first, fully automatic version: "instead of tedious it's now boring". The chores run
// themselves; the choices (where to land, what to hit) stay yours unless you hand them over.
// It ends when the colony falls or the war ends, or when you call it off. Warships stay yours to send: a campaign never
// moves a fleet (the planet panel says what holding the orbit would buy).
import { CAMPAIGN } from "./data.ts";
import { checkMoveArmy, moveArmy } from "./armies.ts";
import { addTroops, colonyOn, landed, landersOf, r2, setLanders, withColony } from "./factions.ts";
import type { Empire } from "./factions.ts";
import { pathBetween, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { armyStrength, garrisonCap, strength } from "./ground.ts";
import { bestDrop, dropOdds, enemyOn, exposedAt } from "./invasions.ts";
import { checkInvade, invade, troopShipUnits } from "./ships.ts";
import type { LogEntry, Troops } from "./types.ts";

export interface Campaign {
  /** The enemy colony's planet. */
  target: number;
  /** The month it was ordered. */
  since: number;
  /** Hand-overs (off: yours to do): the force drops on the suggested block once ready; the stacks march on their own. */
  drop?: boolean;
  march?: boolean;
  /** You were told the force is ready to drop (cleared when it goes down or falls short again). */
  told?: boolean;
}

export const campaignOn = (e: Empire, planet: number) => e.campaigns.find((c) => c.target === planet);
/** Your stacks on this ring march on their own (an invasion running there, with its stacks handed over). */
export const autoGround = (e: Empire, planet: number) => e.campaigns.some((c) => c.target === planet && c.march);

/** Your colonies that can build a troop ship for `target` now, nearest first (a lane that doesn't run through a system
 *  an enemy fleet holds, unless it's in the same system). */
export function troopSources(e: Empire, target: number): number[] {
  return e.colonies.filter((c) => landed(c) && c.planet !== target && !checkInvade(e, c.planet, target)
    && (sysOf(c.planet) === sysOf(target) || pathBetween(e.galaxy, sysOf(c.planet), sysOf(target), e.avoid).length > 0))
    .map((c) => c.planet).sort((a, b) => travelTime(e.galaxy, a, target, e.avoid) - travelTime(e.galaxy, b, target, e.avoid) || a - b);
}

export function checkCampaign(e: Empire, target: number): string | null {
  if (campaignOn(e, target)) return "Already invading it";
  if (!enemyOn(e, "player", target)) return "No enemy colony at war with you there";
  if (!e.colonies.some((c) => landed(c) && c.planet !== target)) return "No colony of yours to send troops from";
  return null;
}
/** Order the invasion of an enemy colony: it gathers, drops and marches on its own from next month. */
export function startCampaign(e: Empire, target: number): Empire {
  const why = checkCampaign(e, target);
  if (why) throw new Error(why);
  return { ...e, campaigns: [...e.campaigns, { target, since: e.month }] };
}
/** Call it off: nothing more is built or dropped; what is under way stays where it is, yours to move. */
export const stopCampaign = (e: Empire, target: number): Empire => ({ ...e, campaigns: e.campaigns.filter((c) => c.target !== target) });
/** Hand the drop or the stacks over to the campaign (true), or take them back. */
export const campaignAuto = (e: Empire, target: number, what: "drop" | "march", on: boolean): Empire =>
  ({ ...e, campaigns: e.campaigns.map((c) => (c.target === target ? { ...c, [what]: on || undefined } : c)) });

/** Where a campaign stands: the strength it has (on the ring, overhead, in flight, building) against what it wants, and
 *  what it is doing or waiting on. */
export function campaignStatus(e: Empire, target: number) {
  const en = enemyOn(e, "player", target);
  const mine = colonyOn(e, target)?.state;
  const ground = mine?.phase === "colony" ? armyStrength(mine) : 0;
  const waiting = landersOf(e).find((l) => l.planet === target);
  const flying = e.fleet.filter((f) => f.kind === "troops" && f.to === target);
  const building = e.yards.filter((y) => y.kind === "troops" && y.target === target).length;
  const block = en ? bestDrop(e, target) : -1;
  const share = en ? dropOdds(e, target, "player", block >= 0 ? block : undefined).share : 0;
  const pipe = flying.reduce((t, f) => t + (f.units ?? 0) + Object.values(f.troops ?? {}).reduce((u, v) => u + (v ?? 0), 0), 0) + building * troopShipUnits(e);
  const over = waiting ? strength(waiting) : 0;
  const have = ground + (over + pipe) * (1 - share);
  const want = en ? armyStrength(en.target.state) * CAMPAIGN.odds : 0;
  const foothold = !!mine && mine.phase === "colony" && mine.blocks.some((b) => b.owned && !b.holder);
  // the waiting force alone is enough to go in (or there is a foothold to reinforce)
  const ready = !!waiting && over > 0 && (foothold || ground + over * (1 - share) >= want);
  const blocked = !en ? "" : exposedAt(e, target) ? "enemy warships over the planet: send a fleet to hold the orbit"
    : share > CAMPAIGN.maxShot ? `${Math.round(share * 100)}% of the pods would be shot down: clear low orbit or cover the drop`
    : block < 0 ? "nowhere to land" : "";
  return { have, want, ground, over, pipe, flying: flying.length, building, share, ready, blocked, foothold, block };
}

/** A won invasion's stacks: infantry fill the new colony's garrison (so its cities don't draft their few people), and the
 *  rest board their troop ships again to wait in high orbit (where troops eat nothing), ready for the next campaign. */
export function reboard(e: Empire, planet: number): Empire {
  const c = colonyOn(e, planet);
  if (!c || c.state.phase !== "colony" || !c.state.stacks?.length) return e;
  const s = c.state, units = s.stacks!.reduce((t, x) => t + x.units, 0);
  const troops = s.stacks!.reduce((t, x) => addTroops(t, x.troops), {} as Troops);
  const stay = Math.min(units, Math.max(0, garrisonCap(s) - (s.units ?? 0)));
  let out = withColony(e, planet, { ...s, units: r2((s.units ?? 0) + stay), stacks: undefined });
  const aboard = { units: r2(units - stay), troops };
  if (strength(aboard) < 1) return out;
  const ls = landersOf(out), at = ls.findIndex((l) => l.planet === planet);
  out = setLanders(out, "player", at < 0 ? [...ls, { planet, ...aboard }]
    : ls.map((l, k) => (k === at ? { ...l, units: r2(l.units + aboard.units), troops: addTroops(l.troops, aboard.troops) } : l)));
  return out;
}

/** A month of every campaign you run: end the finished ones, build troop ships, and drop the forces that are ready. */
export function campaignMonth(e: Empire, news: LogEntry[]): Empire {
  if (!e.campaigns.length) return e;
  let next = e;
  for (const c of e.campaigns) {
    const name = planetOf(e.galaxy, c.target)?.name ?? "?";
    if (!enemyOn(next, "player", c.target)) {
      next = stopCampaign(next, c.target);
      const won = colonyOn(next, c.target)?.state.phase === "colony";
      news.push({ tick: e.month, text: won ? `Invasion of ${name} won: the planet is yours. The troops not needed for its garrison wait in high orbit for the next one` : `Invasion of ${name} ended: no enemy colony at war with you there any more`, kind: won ? "good" : "info" });
      continue;
    }
    // armies idling in orbit anywhere (a won invasion's, or ones you raised) join the campaign
    for (const l of landersOf(next)) {
      if (l.planet === c.target || l.drop !== undefined || enemyOn(next, "player", l.planet) || campaignOn(next, l.planet) || checkMoveArmy(next, l.planet, c.target)) continue;
      next = moveArmy(next, l.planet, c.target);
      news.push({ tick: e.month, text: `The army over ${planetOf(e.galaxy, l.planet)?.name ?? "?"} set out to join the invasion of ${name}`, kind: "info" });
    }
    let st = campaignStatus(next, c.target);
    // reinforcements: more troop ships while the force falls short (a few at a time)
    for (let k = st.flying + st.building; k < CAMPAIGN.pipeline && st.have < st.want + troopShipUnits(next); k++) {
      const from = troopSources(next, c.target)[0];
      if (from === undefined) break;
      next = invade(next, from, c.target);
      st = campaignStatus(next, c.target);
    }
    // the drop, once ready and safe: on its own onto the best block if handed over, else you are told (once)
    const l = landersOf(next).find((x) => x.planet === c.target);
    const go = st.ready && !st.blocked && !!l && l.drop === undefined;
    if (go && c.drop) next = setLanders(next, "player", landersOf(next).map((x) => (x === l ? { ...x, drop: st.block } : x)));
    else if (go && !c.told) news.push({ tick: e.month, text: `Invasion force over ${name} is ready: pick where to drop (block ${st.block + 1} looks best)`, kind: "good" });
    if (!!(go && !c.drop) !== !!c.told) next = { ...next, campaigns: next.campaigns.map((x) => (x.target === c.target ? { ...x, told: (go && !c.drop) || undefined } : x)) };
  }
  return next;
}
