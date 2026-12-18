// Shared planets: several factions' colonies on one ring. Pure.
//
// Every faction on a planet keeps its own colony (its own GameState: stockpiles, depot, queue, garrison, vision and
// orbit slots). The ground is one ring: each block belongs to at most one of them. syncRing() runs every month and
// after every action: a block a faction owns in its own view (city reach, a district, or taken in war) is marked in
// every other view with `holder` and a copy of what stands on it. The engine already treats holder blocks as foreign:
// no yield, not owned, nothing can be built there, and city borders stop at them, so borders grow until they meet.
import { sharedWarm } from "./climate.ts";
import { refund, settle, sharedCore, structure } from "./engine.ts";
import type { Block, GameState } from "./types.ts";

export interface View { by: string; state: GameState }

const mine = (b: Block) => b.owned && !b.holder;
const same = (a: Block, b: Block) => a.terrain === b.terrain && a.height === b.height && a.deposit === b.deposit && a.district === b.district
  && a.building === b.building && (a.building2 ?? null) === (b.building2 ?? null) && (a.building3 ?? null) === (b.building3 ?? null) && a.focus === b.focus && a.level === b.level && (a.damage ?? 0) === (b.damage ?? 0) && a.holder === b.holder && a.vision === b.vision && a.owned === b.owned && !a.taken === !b.taken;

/** Who holds each block of a shared ring: an index into `views`, or -1 for free land.
 *  Two claims on one block: a block taken in war beats everything, then a district beats bare reach, then the earlier view wins. */
export function holders(views: View[]): number[] {
  const n = views[0]?.state.blocks.length ?? 0;
  return Array.from({ length: n }, (_, i) => {
    const claims = views.map((v, k) => (v.state.phase === "colony" && mine(v.state.blocks[i]) ? k : -1)).filter((k) => k >= 0);
    if (claims.length < 2) return claims[0] ?? -1;
    const rank = (k: number) => (views[k].state.blocks[i].taken ? 2 : 0) + (views[k].state.blocks[i].district ? 1 : 0);
    return [...claims].sort((a, b) => rank(b) - rank(a) || a - b)[0];
  });
}

/** Bring every view of one ring in line with who holds what. Returns the views' states (unchanged ones are the same objects). */
export function syncRing(views: View[]): GameState[] {
  if (views.length < 2) return views.map((v) => v.state);
  const who = holders(views);
  // one molten core under all of them: what every view's taps drew this month comes off the same heat
  const core = sharedCore(views.map((v) => v.state));
  // one warming over all of them too (climate.ts): what every view's own industry and taps added this month
  const warm = sharedWarm(views.map((v) => v.state));
  return views.map((v, k) => {
    let changed = false;
    const blocks = v.state.blocks.map((b, i) => {
      const o = who[i];
      let next: Block = b;
      if (o === k) next = b.holder ? { ...b, holder: undefined } : b;
      else if (o >= 0) {
        const src = views[o].state.blocks[i];
        next = { ...b, terrain: src.terrain, height: src.height, deposit: src.deposit, under: src.under, drowned: src.drowned, ...structure(src),
          border: 0, growth: 0, taken: undefined, takenAt: undefined, holder: views[o].by, owned: false, vision: Math.max(b.vision, 1) as Block["vision"] };
      } else if (b.holder) {
        // free again: what its last holder left (if that colony is still here), else the land is cleared
        // (nobody's district is a ruin, so it is cleared; terrain work its last holder did stays)
        const last = views.find((x) => x.by === b.holder)?.state.blocks[i];
        next = { ...b, holder: undefined, district: null, building: null, building2: null, building3: null, focus: undefined, level: 0, damage: undefined, terrain: last?.terrain ?? b.terrain, height: last?.height ?? b.height };
      }
      if (next !== b && same(next, b)) next = b;
      if (next !== b) changed = true;
      return next;
    });
    const c = v.state.climate;
    const heat = {
      ...(v.state.core === core && v.state.coreDrain === undefined ? {} : { core, coreDrain: undefined }),
      ...(!c || ((c.warm ?? 0) === warm && v.state.warmAdd === undefined) ? {} : { climate: { ...c, warm }, warmAdd: undefined }),
    };
    if (!changed) return Object.keys(heat).length ? { ...v.state, ...heat } : v.state;
    let s = settle({ ...v.state, blocks, ...heat });
    // orders on land that is someone else's now are cancelled and refunded
    for (let q = (s.queue ?? []).length - 1; q >= 0; q--) {
      const a = s.queue[q].action;
      if ("block" in a && a.kind !== "orbital" && s.blocks[a.block]?.holder) s = { ...refund(s, s.queue[q]), queue: s.queue.filter((_, j) => j !== q) };
    }
    return s;
  });
}

/** Land nobody holds yet on a ring (for settling beside others). */
export const freeLand = (views: View[], n: number) => {
  if (!views.length) return n;
  return holders(views).filter((o) => o < 0).length;
};

/** Border edges between two factions on a shared ring (blocks i and i+1 held by one each). */
export function borders(views: View[]): Map<string, number> {
  const who = holders(views), n = who.length, out = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const a = who[i], b = who[(i + 1) % n];
    if (a < 0 || b < 0 || a === b) continue;
    const key = [views[a].by, views[b].by].sort().join("|");
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}
