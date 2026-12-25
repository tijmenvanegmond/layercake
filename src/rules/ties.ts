// How any two sides stand with each other: met, relation, pact, war and a threat of war. Pure.
//
// Between you and a rival this is kept on the Rival itself (as it always was). Between two rivals it is kept in
// Empire.ties, but only once there is something to say: without an entry they are neutral, or partners in a trade pact
// (Rival.partners), and never fight. So a solo game has no ties at all. A rival's seat a person plays (Rival.person,
// for playing together) gets an entry with every AI side it meets, and those can sour, threaten and go to war.
//
// The AI's plans (war.ts rivalWar, offensives.ts) are written as "this rival against you". facing() and asFoe() turn a
// pair of any two sides into exactly that, so the same plans work against anyone.
import { MARKET } from "./data.ts";
import { factionOf, gone, pairKey } from "./factions.ts";
import type { Empire, Rival, Tie } from "./factions.ts";
import { PLAYER } from "./trade.ts";

/** Played by a person: you, or a rival's seat somebody took. */
export const isPerson = (e: Empire, id: string) => id === PLAYER || !!e.rivals.find((r) => r.id === id)?.person;
const rivalIn = (e: Empire, id: string) => e.rivals.find((r) => r.id === id);

/** How two sides stand with each other. */
export function tieOf(e: Empire, a: string, b: string): Tie {
  if (a === PLAYER || b === PLAYER) {
    const r = rivalIn(e, a === PLAYER ? b : a);
    if (!r) return { met: false, relation: 0, pact: false, war: null };
    return { met: r.met, metAt: r.metAt, relation: r.relation, pact: r.pact, offer: r.offer,
      war: r.war && { since: r.war.since, by: r.war.theirs ? r.id : PLAYER, ...(r.war.suing ? { suing: r.war.askedBy ?? r.id } : {}) },
      threat: r.threat && { ...r.threat, by: r.id } };
  }
  const pact = !!rivalIn(e, a)?.partners.includes(b);
  return e.ties?.[pairKey(a, b)] ?? { met: pact, relation: MARKET.rivalRelation, pact, war: null };
}
/** Write down how two sides stand with each other. */
export function setTie(e: Empire, a: string, b: string, t: Tie): Empire {
  if (a !== PLAYER && b !== PLAYER) return { ...e, ties: { ...e.ties, [pairKey(a, b)]: t } };
  const id = a === PLAYER ? b : a;
  return { ...e, rivals: e.rivals.map((r) => (r.id === id ? { ...r, ...seenBy(t, id) } : r)) };
}
/** A tie as the fields a Rival has for "you", from side `id`'s end. */
function seenBy(t: Tie, id: string): Pick<Rival, "met" | "metAt" | "relation" | "pact" | "offer" | "war" | "threat"> {
  const w = t.war;
  return { met: t.met, metAt: t.metAt, relation: t.relation, pact: t.pact, offer: t.offer,
    war: w && { since: w.since, ...(w.by === id ? { theirs: true } : {}), ...(w.suing ? { suing: true, ...(w.suing === id ? {} : { askedBy: w.suing }) } : {}) },
    threat: t.threat?.by === id ? { at: t.threat.at, staging: t.threat.staging, tribute: t.threat.tribute } : undefined };
}

/** A rival with its stance towards `foe` in place of the one towards you. */
export const facing = (e: Empire, r: Rival, foe: string): Rival => (foe === PLAYER ? r : { ...r, ...seenBy(tieOf(e, r.id, foe), r.id) });
/** After a plan ran on facing(): what it changed of the rival itself, with its stance towards you as it was. */
export function backFrom(r: Rival, after: Rival, foe: string): Rival {
  if (foe === PLAYER) return after;
  const { met, metAt, relation, pact, offer, war, threat } = r;
  return { ...after, met, metAt, relation, pact, offer, war, threat };
}
/** After a plan ran on facing(): the stance towards `foe` it left. */
export function tieAfter(e: Empire, before: Rival, after: Rival, foe: string): Empire {
  if (foe === PLAYER || (after.war === before.war && after.threat === before.threat && after.pact === before.pact)) return e;
  const t = tieOf(e, after.id, foe), w = after.war;
  return setTie(e, after.id, foe, { ...t, pact: after.pact,
    war: w && { since: w.since, by: w.theirs ? after.id : foe, ...(w.suing ? { suing: w.askedBy ?? after.id } : {}) },
    threat: after.threat ? { ...after.threat, by: after.id } : t.threat?.by === after.id ? undefined : t.threat });
}
/** The empire with `foe` in your place, for the AI's plans: its colonies and what it knows, and the warships of
 *  everyone at war with `r` (its own ships too, before any war). */
export function asFoe(e: Empire, r: Rival, foe: string): Empire {
  if (!e.ties && foe === PLAYER) return e;
  const f = factionOf(e, foe)!, others = enemiesOf(e, r.id).filter((id) => id !== foe);
  return { ...e, colonies: f.colonies, known: f.known, credits: f.credits, hulls: f.hulls, warships: [...f.warships, ...others.flatMap((id) => factionOf(e, id)!.warships)] };
}

/** Everyone a side has dealings with that can come to war: you, and whoever it has a tie with (still in the game). */
export const knownTo = (e: Empire, id: string): string[] => [PLAYER, ...e.rivals.map((r) => r.id)]
  .filter((x) => x !== id && (x === PLAYER || id === PLAYER || !!e.ties?.[pairKey(id, x)]) && (!e.ties || !gone(factionOf(e, x)!)));
/** The sides at war with this one. */
export const enemiesOf = (e: Empire, id: string): string[] => knownTo(e, id).filter((x) => !!tieOf(e, id, x).war);
/** Who a rival's war plans are about: whoever its offensive is aimed at, else someone it is at war with (the war it is
 *  in longest), else someone it threatens, else whoever it likes least. In a solo game that is always you. */
export function mainFoe(e: Empire, r: Rival): string {
  if (!e.ties) return PLAYER;
  const all = knownTo(e, r.id).map((id) => ({ id, t: tieOf(e, r.id, id) }));
  const war = all.filter((x) => x.t.war).sort((a, b) => a.t.war!.since - b.t.war!.since);
  const aimed = r.invasion && war.find((x) => factionOf(e, x.id)!.colonies.some((c) => c.planet === r.invasion!.target));
  return (aimed ?? war[0] ?? all.find((x) => x.t.threat?.by === r.id) ?? all.filter((x) => x.t.met).sort((a, b) => a.t.relation - b.t.relation)[0])?.id ?? PLAYER;
}
