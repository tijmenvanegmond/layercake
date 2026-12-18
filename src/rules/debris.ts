// Debris fields: the wrecks a battle leaves over the planet it was fought at (warships and armed stations destroyed),
// and mining ships caught by an enemy fleet. One field per planet; new wrecks add to it. Mining ships salvage them
// (bodies.ts); left alone a field drifts apart. Pure.
import { BRIDGEHEAD, DEBRIS, SHIP_CLASSES } from "./data.ts";
import { ORBITAL_BY_ID } from "./engine.ts";
import type { ShipClass } from "./data.ts";
import { RESOURCES } from "./types.ts";
import type { Resource, Stock } from "./types.ts";

/** A debris field over `planet`: the goods still in it, and the month it was first made. */
export interface Debris { planet: number; goods: Partial<Stock>; since: number }

/** All the goods in a field (or a hold). */
export const goodsIn = (g: Partial<Stock>) => RESOURCES.reduce((t, k) => t + (g[k] ?? 0), 0);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** What one wreck leaves: DEBRIS.share of what it cost in alloys and minerals, and some research. `what` is a ship
 *  class or an orbital (station) id, as in a battle's Fighter. */
export function wreckOf(what: string): Partial<Stock> {
  const cost = SHIP_CLASSES[what as ShipClass]?.cost ?? ORBITAL_BY_ID[what]?.cost ?? (what === "bridgehead" ? BRIDGEHEAD.cost : {});
  return { alloys: Math.round((cost.alloys ?? 0) * DEBRIS.share), minerals: Math.round((cost.minerals ?? 0) * DEBRIS.share), research: DEBRIS.research };
}

/** Add goods to the field over `planet` (a new field if there is none). */
export function addDebris(fields: readonly Debris[], planet: number, goods: Partial<Stock>, month: number): Debris[] {
  if (goodsIn(goods) <= 0) return [...fields];
  const f = fields.find((x) => x.planet === planet);
  if (!f) return [...fields, { planet, goods: { ...goods }, since: month }];
  const sum: Partial<Stock> = { ...f.goods };
  for (const [k, v] of Object.entries(goods) as [Resource, number][]) sum[k] = r1((sum[k] ?? 0) + v);
  return fields.map((x) => (x === f ? { ...f, goods: sum } : x));
}

/** Take up to `amount` goods out of the field over `planet`, from every good in proportion. Returns what was taken
 *  and the fields after (a field emptied below DEBRIS.min is gone). */
export function takeDebris(fields: readonly Debris[], planet: number, amount: number): { got: Partial<Stock>; fields: Debris[] } {
  const f = fields.find((x) => x.planet === planet), total = f ? goodsIn(f.goods) : 0;
  if (!f || total <= 0 || amount <= 0) return { got: {}, fields: [...fields] };
  const k = Math.min(1, amount / total), got: Partial<Stock> = {}, left: Partial<Stock> = {};
  for (const [r, v] of Object.entries(f.goods) as [Resource, number][]) {
    const t = k >= 1 ? v : r1(v * k);
    if (t > 0) got[r] = t;
    if (v - t > 0) left[r] = r1(v - t);
  }
  const rest = goodsIn(left) < DEBRIS.min ? fields.filter((x) => x !== f) : fields.map((x) => (x === f ? { ...f, goods: left } : x));
  return { got, fields: rest };
}

/** A month of drift: every field loses DEBRIS.decay of each good; one that falls below DEBRIS.min is gone. */
export function driftDebris(fields: readonly Debris[]): Debris[] {
  return fields.flatMap((f) => {
    const goods: Partial<Stock> = {};
    for (const [k, v] of Object.entries(f.goods) as [Resource, number][]) { const d = Math.floor(v * (1 - DEBRIS.decay) * 10) / 10; if (d > 0) goods[k] = d; }
    return goodsIn(goods) < DEBRIS.min ? [] : [{ ...f, goods }];
  });
}
