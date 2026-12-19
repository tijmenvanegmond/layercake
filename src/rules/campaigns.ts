// Invasion campaigns (Tijmen 2026-12-18: "invading is a bit too tedious, managing armies is a drag"): one order on an
// enemy colony and the rest runs itself. Armies are recruited at military districts and carried by transports (Tijmen
// 2026-12-18: real ships), so each month a campaign
//   - recruits armies at the military districts (and Military Cities) of your colonies nearest the target
//     (CAMPAIGN.pipeline in training at a time), and builds transports where the troops have too few seats, until the
//     force overhead, under way and in training, with your troops already on the ring, outweighs the defenders by
//     CAMPAIGN.odds after the pods expected shot down; it keeps doing so while the ground war lasts (reinforcements);
//   - boards the new armies standing on those districts, sends the loaded transport groups to high orbit over the
//     target, and brings empty ones back to be loaded again (it only moves fleets made of transports alone; an escort is
//     yours to send);
//   - tells you when the force waiting overhead is ready to go in: strong enough (or with a foothold to reinforce), the
//     high orbit safe and no more than CAMPAIGN.maxShot of the pods shot down. Where it lands is yours to pick, with the
//     best block (bestDrop) suggested; set Campaign.drop and it goes down there on its own;
//   - the stacks on the ring are yours to send (an order to a far block fights its way there); set Campaign.march and
//     they march like a rival's (groundOrders, in groundWar).
// Tijmen 2026-12-18, after the first, fully automatic version: "instead of tedious it's now boring". The chores run
// themselves; the choices (where to land, what to hit) stay yours unless you hand them over.
// It ends when the colony falls or the war ends, or when you call it off.
import { CAMPAIGN } from "./data.ts";
import { board, checkBoard, holdOf, loadOnto, seatsOver, transportsOver } from "./armies.ts";
import { isMilitary } from "./engine.ts";
import { addTroops, colonyOn, landed, landersOf, r2, withColony } from "./factions.ts";
import type { Empire } from "./factions.ts";
import { pathBetween, planetOf, sysOf, travelTime } from "./galaxy.ts";
import { armyStrength, checkRecruit, garrisonCap, recruit, recruitSize, stacksOf, strength, trainingOn } from "./ground.ts";
import { bestDrop, dropOdds, enemyOn, exposedAt, orderDrop } from "./invasions.ts";
import { members, sendFleet } from "./navy.ts";
import { checkBuildWarship, buildWarship } from "./ships.ts";
import type { LogEntry, Troops } from "./types.ts";
import { aboard, isTransport, jumping, overPlanet } from "./war.ts";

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

/** Your colonies that recruit armies for `target`: landed, with a military district or Military City, and a lane there
 *  that doesn't run through a system an enemy fleet holds (unless in the same system); nearest first. */
export function troopSources(e: Empire, target: number): number[] {
  return e.colonies.filter((c) => landed(c) && c.planet !== target && c.state.blocks.some((b) => b.owned && !b.holder && isMilitary(b))
    && (sysOf(c.planet) === sysOf(target) || pathBetween(e.galaxy, sysOf(c.planet), sysOf(target), e.avoid).length > 0))
    .map((c) => c.planet).sort((a, b) => travelTime(e.galaxy, a, target, e.avoid) - travelTime(e.galaxy, b, target, e.avoid) || a - b);
}

export function checkCampaign(e: Empire, target: number): string | null {
  if (campaignOn(e, target)) return "Already invading it";
  if (!enemyOn(e, "player", target)) return "No enemy colony at war with you there";
  if (!troopSources(e, target).length) return "No colony of yours with a military district to recruit armies";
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

/** Fleets of yours made of transports alone (the only ones a campaign moves), with their ships. */
const transportGroups = (e: Empire) => e.navy.map((f) => ({ f, ms: members(e.warships, f.id) })).filter((x) => x.ms.length > 0 && x.ms.every(isTransport));
/** Armies of yours standing on a military block of a colony (fresh from training): what a campaign boards. */
const recruits = (e: Empire, planet: number) => {
  const s = colonyOn(e, planet)?.state;
  return s ? stacksOf(s).filter((x) => x.to === undefined && s.blocks[x.block]?.owned && !s.blocks[x.block].holder && isMilitary(s.blocks[x.block])) : [];
};

/** Where a campaign stands: the strength it has (on the ring, overhead, under way, in training) against what it wants,
 *  and what it is doing or waiting on. */
export function campaignStatus(e: Empire, target: number) {
  const en = enemyOn(e, "player", target);
  const mine = colonyOn(e, target)?.state;
  const ground = mine?.phase === "colony" ? armyStrength(mine) : 0;
  const waiting = landersOf(e).find((l) => l.planet === target);
  const coming = e.warships.filter((w) => isTransport(w) && aboard(w) > 0 && jumping(w) && w.dest === target);
  const sources = troopSources(e, target);
  const training = sources.reduce((t, p) => { const s = colonyOn(e, p)!.state; return t + (s.training ?? []).reduce((u, x) => u + recruitSize(s, s.blocks[x.block]), 0); }, 0);
  const ready = sources.reduce((t, p) => t + recruits(e, p).reduce((u, x) => u + strength(x), 0), 0)
    + e.warships.filter((w) => isTransport(w) && aboard(w) > 0 && !jumping(w) && overPlanet(w) !== target).reduce((t, w) => t + aboard(w), 0);
  const building = sources.reduce((t, p) => t + (colonyOn(e, p)!.state.training?.length ?? 0), 0);
  const block = en ? bestDrop(e, target) : -1;
  const share = en ? dropOdds(e, target, "player", block >= 0 ? block : undefined).share : 0;
  const pipe = coming.reduce((t, w) => t + aboard(w), 0) + training + ready;
  const over = waiting ? strength(waiting) : 0;
  const have = ground + (over + pipe) * (1 - share);
  const want = en ? armyStrength(en.target.state) * CAMPAIGN.odds : 0;
  const foothold = !!mine && mine.phase === "colony" && mine.blocks.some((b) => b.owned && !b.holder);
  // the waiting force alone is enough to go in (or there is a foothold to reinforce)
  const go = !!waiting && over > 0 && (foothold || ground + over * (1 - share) >= want);
  const blocked = !en ? "" : exposedAt(e, target) ? "enemy warships over the planet: send a fleet to hold the orbit"
    : share > CAMPAIGN.maxShot ? `${Math.round(share * 100)}% of the pods would be shot down: clear low orbit or cover the drop`
    : block < 0 ? "nowhere to land" : "";
  return { have, want, ground, over, pipe, flying: coming.length, building, share, ready: go, blocked, foothold, block, sources };
}

/** A won invasion's stacks: infantry fill the new colony's garrison (so its cities don't draft their few people), and the
 *  rest board the transports over the planet again (where troops eat nothing), ready for the next campaign; with no seat
 *  left they join the garrison too. */
export function reboard(e: Empire, planet: number): Empire {
  const c = colonyOn(e, planet);
  if (!c || c.state.phase !== "colony" || !c.state.stacks?.length) return e;
  const s = c.state, units = s.stacks!.reduce((t, x) => t + x.units, 0);
  const troops = s.stacks!.reduce((t, x) => addTroops(t, x.troops), {} as Troops);
  const stay = Math.min(units, Math.max(0, garrisonCap(s) - (s.units ?? 0)));
  let out = withColony(e, planet, { ...s, units: r2((s.units ?? 0) + stay), stacks: undefined });
  const rest = { units: r2(units - stay), troops };
  if (strength(rest) < 1) return out;
  const r = transportsOver(out, "player", planet).length ? loadOnto(out, "player", planet, rest.units, rest.troops) : { e: out, ...rest };
  out = r.e;
  if (strength({ units: r.units, troops: r.troops }) < 0.5) return out;
  const cs = colonyOn(out, planet)!.state;
  return withColony(out, planet, { ...cs, units: r2((cs.units ?? 0) + r.units), troops: addTroops(cs.troops ?? {}, r.troops) });
}

/** A month of every campaign you run: end the finished ones, recruit, board and send armies, and drop the forces that are ready. */
export function campaignMonth(e: Empire, news: LogEntry[]): Empire {
  if (!e.campaigns.length) return e;
  let next = e;
  for (const c of e.campaigns) {
    const name = planetOf(e.galaxy, c.target)?.name ?? "?";
    if (!enemyOn(next, "player", c.target)) {
      next = stopCampaign(next, c.target);
      const won = colonyOn(next, c.target)?.state.phase === "colony";
      news.push({ tick: e.month, text: won ? `Invasion of ${name} won: the planet is yours. The troops not needed for its garrison wait aboard their transports for the next one` : `Invasion of ${name} ended: no enemy colony at war with you there any more`, kind: won ? "good" : "info" });
      continue;
    }
    let st = campaignStatus(next, c.target);
    // new armies on the military districts board the transports over their colony
    for (const p of st.sources) for (const x of recruits(next, p)) if (!checkBoard(next, p, x.id)) next = board(next, p, x.id);
    // transport groups: loaded ones that sit idle away from the fight set out for it; empty ones come back to be loaded
    for (const { f, ms } of transportGroups(next)) {
      if (ms.some(jumping) || f.route?.length || f.order.kind !== "hold") continue;
      const at = overPlanet(ms[0]), full = ms.some((w) => aboard(w) > 0);
      if (full && at !== c.target && !enemyOn(next, "player", at) && !campaignOn(next, at)) {
        next = sendFleet(next, f.id, sysOf(c.target), c.target, 1);
        news.push({ tick: e.month, text: `${f.name} set out with its army to join the invasion of ${name}`, kind: "info" });
      } else if (!full && at === c.target && st.sources.length) {
        const home = st.sources[0];
        next = sendFleet(next, f.id, sysOf(home), home, 1);
      }
    }
    st = campaignStatus(next, c.target);
    // reinforcements: recruit while the force falls short (a few armies in training at a time), and transports for them
    if (st.have < st.want + holdOf(next)) {
      for (const p of st.sources) {
        if (campaignStatus(next, c.target).building >= CAMPAIGN.pipeline) break;
        const s = colonyOn(next, p)!.state, k = s.blocks.findIndex((b, i) => b.owned && !b.holder && isMilitary(b) && !trainingOn(s, i) && !checkRecruit(s, i));
        if (k >= 0) { next = withColony(next, p, recruit(s, k)); break; }
      }
    }
    for (const p of st.sources) {
      const s = colonyOn(next, p)!.state;
      const need = recruits(next, p).reduce((t, x) => t + x.units + Object.values(x.troops).reduce((u: number, v) => u + (v ?? 0), 0), 0)
        + (s.training ?? []).reduce((t, x) => t + recruitSize(s, s.blocks[x.block]), 0);
      const seats = seatsOver(next, "player", p) + next.yards.filter((y) => y.planet === p && y.kind === "warship" && y.cls === "transport").length * holdOf(next);
      if (need > seats && !checkBuildWarship(next, p, "transport")) next = buildWarship(next, p, "transport");
    }
    // the drop, once ready and safe: on its own onto the best block if handed over, else you are told (once)
    st = campaignStatus(next, c.target);
    const l = landersOf(next).find((x) => x.planet === c.target);
    const go = st.ready && !st.blocked && !!l && l.drop === undefined;
    if (go && c.drop) next = orderDrop(next, c.target, st.block);
    else if (go && !c.told) news.push({ tick: e.month, text: `Invasion force over ${name} is ready: pick where to drop (block ${st.block + 1} looks best)`, kind: "good" });
    if (!!(go && !c.drop) !== !!c.told) next = { ...next, campaigns: next.campaigns.map((x) => (x.target === c.target ? { ...x, told: (go && !c.drop) || undefined } : x)) };
  }
  return next;
}
