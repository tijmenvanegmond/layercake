// Devastation and repair (Tijmen 2026-12-17). Every block carries damage from 0 to DAMAGE.ruin: bombs, artillery,
// fighting over it, revolts and quakes add to it. A damaged block's district and buildings work that much less (at
// DAMAGE.ruin it is a ruin and gives nothing), and nothing new goes up on it from DAMAGE.noBuild until it is mended.
// Damage that reaches the top knocks down one structure (a building, else a district level) and settles back to
// DAMAGE.afterFall: a block under steady fire loses one thing after another. A district at level 1 never falls; it
// stands ruined until it is repaired.
// Repair is automatic: a block left alone for DAMAGE.calm months heals a little each month, faster beside one of your
// cities and with Construction Drones, paid in minerals as the colony can spare them (economy.ts counts the cost, the
// month's tick heals). Every side's colonies repair the same way. Empty ground (nothing built) takes no damage at all and
// sheds any it had (Tijmen 2026-12-18). Kept general so later hazards (floods) can wound too.
// Pure.
import { CLIMATE, DAMAGE } from "./data.ts";
import { sealOf } from "./climate.ts";
import { buildingsOn, logged, ringDist, withoutBuilding } from "./ring.ts";
import { economy } from "./economy.ts";
import type { Block, GameState } from "./types.ts";

/** A block's damage, 0 .. DAMAGE.ruin. */
export const damageOf = (b: Block | undefined) => Math.min(DAMAGE.ruin, Math.max(0, b?.damage ?? 0));
/** The share of its yield a block still gives (1 whole, 0 a ruin). */
export const intactOf = (b: Block | undefined) => 1 - damageOf(b) / DAMAGE.ruin;
/** How a block looks: "ok", "damaged" (under a third), "wrecked", or "ruined". */
export function damageStage(b: Block | undefined): "ok" | "damaged" | "wrecked" | "ruined" {
  const d = damageOf(b);
  return d <= 0 ? "ok" : d >= DAMAGE.ruin ? "ruined" : d < DAMAGE.ruin / 3 ? "damaged" : "wrecked";
}
/** Too damaged to build on: why, or null. */
export const tooDamaged = (b: Block | undefined) =>
  damageOf(b) >= DAMAGE.noBuild ? `Too damaged to build on (${Math.round(damageOf(b))}%): it must be repaired below ${DAMAGE.noBuild}% first` : null;

/** Nothing built on it: bombs, shells and quakes leave it as it was. */
export const isBare = (b: Block) => !b.district && !buildingsOn(b).length;
/** Is this block one of the colony's own (not held by someone else on the ring)? */
const mine = (b: Block) => !b.holder && (b.owned || !!b.taken);

/** What falls when damage on this block tops out: `pick` names the building (bombs choose military targets first),
 *  else the last building, else a district level above 1. Null: nothing left to fall. */
export type Fall = { kind: "building"; id: string } | { kind: "level" };
export function nextFall(b: Block): Fall | null {
  const bs = buildingsOn(b);
  if (bs.length) return { kind: "building", id: bs[bs.length - 1] };
  return b.district && b.level > 1 ? { kind: "level" } : null;
}
function fall(b: Block, f: Fall): Block {
  return f.kind === "level" ? { ...b, level: b.level - 1 } : withoutBuilding(b, f.id);
}

/** Add `pts` damage to block i of colony `s` (its owner's view, at its month): what tops DAMAGE.ruin knocks down one
 *  structure (`pick`, else nextFall) and the rest carries on. Returns the new state and the names of what fell. */
export function wound(s: GameState, i: number, pts: number, pick?: (b: Block) => Fall | null): { s: GameState; fell: Fall[] } {
  const b0 = s.blocks[i];
  // empty ground takes no devastation (Tijmen 2026-12-18): there is nothing on it to wreck
  if (!b0 || pts <= 0 || !mine(b0) || isBare(b0)) return { s, fell: [] };
  let b: Block = b0, d = damageOf(b0) + pts;
  const fell: Fall[] = [];
  while (d >= DAMAGE.ruin) {
    const f = (pick ?? nextFall)(b);
    if (!f) { d = DAMAGE.ruin; break; }
    b = fall(b, f); fell.push(f);
    d = DAMAGE.afterFall + (d - DAMAGE.ruin);
  }
  b = { ...b, damage: Math.round(d * 100) / 100, hitAt: s.tick };
  return { s: { ...s, blocks: s.blocks.map((x, k) => (k === i ? b : x)) }, fell };
}

/** The share of a bomb's or shell's damage that reaches block i: a buried city (climate.ts) lies deep. */
export const bombShare = (s: GameState, i: number) => (sealOf(s.blocks, i, s.climate)?.kind === "buried" ? CLIMATE.seal.bombs : 1);
/** A month without power for sealed districts (climate.ts sealOf): the frost or the heat gets in and damages them, up to
 *  CLIMATE.seal.harmCap. One a neighbour keeps warm is safe. News when it starts, not every month. */
export function exposeMonth(s: GameState, dark: ReadonlySet<number>): GameState {
  const { harm, harmCap } = CLIMATE.seal;
  let out = s;
  for (const i of dark) {
    const b = s.blocks[i], seal = b && mine(b) ? sealOf(s.blocks, i, s.climate) : null;
    if (!seal?.power) continue;
    const pts = Math.min(harm, harmCap - damageOf(b));
    if (pts <= 0) { out = { ...out, blocks: out.blocks.map((x, k) => (k === i ? { ...x, hitAt: s.tick } : x)) }; continue; }
    if (s.tick - (b.hitAt ?? -Infinity) > 1) out = logged(out, { tick: s.tick, at: { block: i }, text: `No power on block ${i + 1}: its ${seal.kind === "buried" ? "buried city" : "greenhouses"} ${seal.kind === "buried" ? "is" : "are"} ${seal.against === "heat" ? "overheating" : "freezing"}`, kind: "bad" });
    out = wound(out, i, pts).s;
  }
  return out;
}

/** What auto repair would mend this month on colony `s` with `minerals` to spend: points per block (cities first, then
 *  the worst hit) and the minerals it costs. */
export function repairPlan(s: GameState, minerals: number): { points: Record<number, number>; minerals: number; want: number } {
  const points: Record<number, number> = {};
  if (s.phase !== "colony" || s.noRepair) return { points, minerals: 0, want: 0 };
  const n = s.blocks.length;
  const cities = s.blocks.map((_, i) => i).filter((i) => mine(s.blocks[i]) && s.blocks[i].district === "city");
  const todo = s.blocks.map((_, i) => i).filter((i) => damageOf(s.blocks[i]) > 0 && mine(s.blocks[i]) && s.tick - (s.blocks[i].hitAt ?? -Infinity) >= DAMAGE.calm)
    .sort((a, b) => Number(s.blocks[b].district === "city") - Number(s.blocks[a].district === "city") || damageOf(s.blocks[b]) - damageOf(s.blocks[a]) || a - b);
  const k = s.techs.includes(DAMAGE.drones) ? DAMAGE.droneMult : 1;
  let left = Math.max(0, minerals), spent = 0, want = 0;
  for (const i of todo) {
    const rate = (DAMAGE.repair + (cities.some((c) => ringDist(n, c, i) <= 1) ? DAMAGE.nearCity : 0)) * k;
    const pts = Math.min(rate, damageOf(s.blocks[i]));
    want += pts * DAMAGE.minerals;
    const got = Math.min(pts, left / DAMAGE.minerals);
    if (got <= 0) continue;
    points[i] = Math.round(got * 100) / 100;
    left -= got * DAMAGE.minerals; spent += got * DAMAGE.minerals;
  }
  return { points, minerals: Math.round(spent * 100) / 100, want: Math.round(want * 100) / 100 };
}

/** Mend what the month's repair plan paid for (the minerals are already in the economy's net). */
export function mend(blocks: Block[], points: Record<number, number>): Block[] {
  if (!Object.keys(points).length && !blocks.some((b) => b.damage !== undefined && isBare(b))) return blocks;
  return blocks.map((b, i) => {
    // ground cleared of everything carries no devastation: a demolished ruin leaves clean ground
    if (b.damage !== undefined && isBare(b)) { const { damage: _d, hitAt: _h, ...rest } = b; return rest; }
    const p = points[i];
    if (!p) return b;
    const d = Math.round((damageOf(b) - p) * 100) / 100;
    if (d > 0) return { ...b, damage: d };
    const { damage: _d, hitAt: _h, ...rest } = b;
    return rest;
  });
}

/** Switch auto repair on or off for a colony. */
export function setRepair(s: GameState, on: boolean): GameState {
  if (!on === !!s.noRepair) return s;
  if (on) { const { noRepair: _n, ...rest } = s; return rest; }
  return { ...s, noRepair: true };
}
/** The colony's damage at a glance: damaged blocks of its own, the worst, and how many are being mended. */
export function damageSummary(s: GameState): { blocks: number; worst: number; mending: number } {
  const own = s.blocks.filter((b) => mine(b) && damageOf(b) > 0);
  return { blocks: own.length, worst: Math.max(0, ...own.map(damageOf)), mending: Object.keys(economy(s).repair.points).length };
}
