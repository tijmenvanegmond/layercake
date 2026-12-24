// Trade between factions: markets, prices, tariffs and settling deals. Pure, like the engine.
//
// - Credits are each faction's treasury: a ledger, not cargo. Goods still only move by freighter (logistics.ts).
// - A faction's market prices each orbital good from supply (what its depots hold) and demand (what they keep back:
//   goods their builds wait for, an upkeep buffer and a floor). Scarce goods cost more, gluts sell cheap.
// - Trade routes are lane routes with `trade` set, from your depot to a depot of a faction you have a pact with:
//   "sell" carries goods there and is paid on delivery; "buy" flies out empty and brings goods home, paid on loading.
//   The host's prices hold, plus its tariff (lower the better it likes you). Flights of kind "trade" wait in the fleet
//   until settleTrades() runs for every faction at once; the return leg is ordinary freight, so war can intercept both.
import { FREIGHT, MARKET } from "./data.ts";
import { economy, LIFTABLE, waitingFor } from "./engine.ts";
import { pathBetween, sysOf, travelTime } from "./galaxy.ts";
import type { GameState, LogEntry, Resource, Stock } from "./types.ts";
import type { Colony, Empire, Flight, Rival } from "./empire.ts";
import { holdAt, hullDef } from "./logistics.ts";
import type { Route } from "./logistics.ts";

/** "player", or a rival's id. */
export type Party = string;
export const PLAYER: Party = "player";
export interface Deal { month: number; buyer: Party; seller: Party; planet: number; resource: Resource; amount: number; price: number }
export interface Quote { unit: number; amount: number; tariff: number }

const UPKEEP_MONTHS = 6;
const landed = (c: Colony) => c.state.phase === "colony";
const r2 = (x: number) => Math.round(x * 100) / 100;

// Kept per state (and per colony list for markets): states are never changed in place, and a rival's trade planner asks
// for every host's market once per candidate route, which was most of a late month (save slowdown_1: 300 ms to 1.9 s).
// Callers must not change what these return.
const reserveMemo = [new WeakMap<GameState, Partial<Stock>>(), new WeakMap<GameState, Partial<Stock>>()];
const marketMemo = [new WeakMap<Colony[], Market>(), new WeakMap<Colony[], Market>()];
type Market = Record<Resource, { have: number; want: number; price: number }>;

/** What a depot keeps back before it sells: goods its builds wait for, 6 months of orbital upkeep, and a floor. */
export function reserve(s: GameState, ai = false): Partial<Stock> {
  const memo = reserveMemo[Number(ai)];
  let out = memo.get(s);
  if (!out) { out = reserveOf(s, ai); memo.set(s, out); }
  return out;
}
function reserveOf(s: GameState, ai: boolean): Partial<Stock> {
  const out: Partial<Stock> = { ...waitingFor(s) };
  const orbit = economy(s).orbit.flat();
  for (const k of LIFTABLE) {
    const burn = -orbit.reduce((t, o) => t + Math.min(0, o?.yield[k] ?? 0), 0);
    out[k] = (out[k] ?? 0) + burn * UPKEEP_MONTHS + (ai ? MARKET.aiFloor[k] ?? MARKET.floor : MARKET.floor);
  }
  return out;
}
/** Units of k this depot could sell. */
export const spare = (s: GameState, k: Resource, ai = false) => Math.max(0, Math.floor(s.orbitStock[k] - (reserve(s, ai)[k] ?? 0)));

/** A faction's market: for each orbital good, what its depots hold, what they keep back, and the price in credits. */
export function market(colonies: Colony[], ai = false): Market {
  const memo = marketMemo[Number(ai)];
  let out = memo.get(colonies);
  if (!out) { out = marketOf(colonies, ai); memo.set(colonies, out); }
  return out;
}
function marketOf(colonies: Colony[], ai: boolean): Market {
  const out = {} as Market;
  const here = colonies.filter(landed);
  for (const k of LIFTABLE) {
    const have = here.reduce((t, c) => t + Math.max(0, c.state.orbitStock[k]), 0);
    const want = here.reduce((t, c) => t + (reserve(c.state, ai)[k] ?? 0), 0);
    const base = MARKET.base[k] ?? 1;
    const f = Math.min(MARKET.max, Math.max(MARKET.min, ((want + MARKET.depth) / (have + MARKET.depth)) ** MARKET.elasticity));
    out[k] = { have: r2(have), want: r2(want), price: r2(base * f) };
  }
  return out;
}
/** The host's tariff, from how it feels about the visitor. */
export const tariff = (relation: number) => (relation >= 40 ? MARKET.tariff.friendly : relation >= 0 ? MARKET.tariff.neutral : MARKET.tariff.wary);

// ------------------------------------------------------------------ the visitor's side (works in any faction's view)
/** The other faction holding this planet, as seen from this empire (rivals' views list you as a Rival too). */
export const hostOf = (e: Empire, planet: number): Rival | null => e.rivals.find((r) => r.colonies.some((c) => c.planet === planet && landed(c))) ?? null;
const hostColony = (h: Rival, planet: number) => h.colonies.find((c) => c.planet === planet)!;
const isAi = (id: Party) => id !== PLAYER;
/** Prices at a foreign depot right now: per unit, tariff included, and how much this route could trade on its next trip. */
export function quote(e: Empire, r: Route, home?: Stock): Quote | null {
  const h = hostOf(e, r.to);
  if (!h || !r.trade) return null;
  const t = tariff(h.relation);
  const p = market(h.colonies, isAi(h.id))[r.resource].price;
  const own = home ?? e.colonies.find((c) => c.planet === r.from)?.state.orbitStock;
  if (!own) return null;
  if (r.trade.side === "sell") {
    const unit = r2(p * (1 - t));
    const want = r.rule.kind === "fixed" ? r.rule.amount : 0;
    const amount = Math.floor(Math.min(want, holdAt(e, r.from), own[r.resource], unit > 0 ? h.credits / unit : 0));
    return { unit, amount: Math.max(0, amount), tariff: t };
  }
  const unit = r2(p * (1 + t));
  const coming = e.fleet.reduce((n, f) => n + ((f.route === r.id && (f.deal?.amount ?? f.cargo?.amount)) || 0), 0);
  const want = r.rule.kind === "fixed" ? r.rule.amount : Math.max(0, r.rule.level - own[r.resource] - coming);
  const amount = Math.floor(Math.min(want, holdAt(e, r.from), spare(hostColony(h, r.to).state, r.resource, isAi(h.id)), e.credits / unit));
  return { unit, amount: Math.max(0, amount), tariff: t };
}

/** Why a trade route can't be opened, or null. Shared limits (per colony, duplicates) are checked by checkRoute. */
export function checkTrade(e: Empire, r: Omit<Route, "id" | "priority">): string | null {
  if (!e.colonies.some((c) => c.planet === r.from && landed(c))) return "Trade from one of your landed colonies";
  const h = hostOf(e, r.to);
  if (!h) return "Pick a colony of another faction";
  if (!e.known.includes(sysOf(r.to))) return "Survey their system first";
  if (!h.met) return "You haven't met them";
  if (!h.pact) return "Needs a trade pact with them";
  if (!LIFTABLE.includes(r.resource)) return "Unknown cargo";
  if (r.trade!.side === "sell" ? !(r.rule.kind === "fixed" && FREIGHT.amounts.includes(r.rule.amount))
    : r.rule.kind === "fixed" ? !FREIGHT.amounts.includes(r.rule.amount) : !FREIGHT.keepLevels.includes(r.rule.level)) return "Unknown rule";
  return null;
}
/** What keeps a trade route from flying this month (for the dispatcher and the route status), or null. */
export function tradeBlock(e: Empire, r: Route, home?: Stock): string | null {
  const h = hostOf(e, r.to);
  if (!h) return "their colony is gone";
  if (!h.pact) return "no trade pact";
  if (r.trade!.side === "buy" && h.embargo.includes(r.resource)) return `they won't sell ${r.resource}`;
  const q = quote(e, r, home)!;
  if (q.amount >= 1) return null;
  if (r.trade!.side === "sell") return (home ?? e.colonies.find((c) => c.planet === r.from)!.state.orbitStock)[r.resource] < 1 ? "nothing to sell here" : "they can't pay";
  if (r.rule.kind === "keep" && r.rule.level - (home ?? e.colonies.find((c) => c.planet === r.from)!.state.orbitStock)[r.resource] < 1) return "stocked";
  if (spare(hostColony(h, r.to).state, r.resource, isAi(h.id)) < 1) return "nothing for sale there";
  return "not enough credits";
}

// ------------------------------------------------------------------ settling deals (every faction at once)
interface Book { id: Party; credits: number; colonies: Colony[]; fleet: Flight[] }

/** Every trade flight that has reached its foreign depot trades there, then flies home as ordinary freight. */
export function settleTrades(e: Empire, news: LogEntry[]): Empire {
  const due = (fl: Flight[] | undefined) => (fl ?? []).some((f) => f.kind === "trade" && f.arrive <= e.month);
  if (!due(e.fleet) && !e.rivals.some((r) => due(r.fleet))) return e;
  const copy = (cs: Colony[]) => cs.map((c) => ({ ...c })); // a trade swaps in a new state (never changed in place)
  const books: Book[] = [{ id: PLAYER, credits: e.credits, colonies: copy(e.colonies), fleet: [...e.fleet] },
    ...e.rivals.map((r) => ({ id: r.id, credits: r.credits, colonies: copy(r.colonies), fleet: [...r.fleet] }))];
  const rel = new Map(e.rivals.map((r) => [r.id, r.relation]));
  const rival = (id: Party) => e.rivals.find((r) => r.id === id)!;
  const pact = (a: Party, b: Party) => (a === PLAYER ? rival(b).pact : b === PLAYER ? rival(a).pact : rival(a).partners.includes(b));
  const relation = (a: Party, b: Party) => (a === PLAYER ? rel.get(b)! : b === PLAYER ? rel.get(a)! : MARKET.rivalRelation);
  const embargo = (id: Party) => (id === PLAYER ? e.embargo : rival(id).embargo);
  const deals: Deal[] = [];

  for (const v of books) {
    const arriving = v.fleet.filter((f) => f.kind === "trade" && f.arrive <= e.month);
    if (!arriving.length) continue;
    v.fleet = v.fleet.filter((f) => !arriving.includes(f));
    for (const f of arriving) {
      const d = f.deal!;
      const host = books.find((b) => b.colonies.some((c) => c.planet === f.to && landed(c)));
      let back = d.side === "sell" ? d.amount : 0;
      const turned = !host || host === v ? "their colony is gone" : !pact(v.id, host.id) ? "no trade pact" : d.side === "buy" && embargo(host.id).includes(d.resource) ? `${d.resource} is embargoed` : null;
      if (turned) {
        if (v.id === PLAYER) news.push({ tick: e.month, text: `Trade freighter turned away (${turned}); it flies home${back ? " with its cargo" : ""}`, kind: "bad" });
      } else {
        const hc = host!.colonies.find((c) => c.planet === f.to)!;
        const before = deals.length;
        const p = market(host!.colonies, isAi(host!.id))[d.resource].price, t = tariff(relation(v.id, host!.id));
        if (d.side === "sell") {
          const unit = r2(p * (1 - t)), sold = Math.floor(Math.min(d.amount, unit > 0 ? host!.credits / unit : 0));
          if (sold >= 1) {
            hc.state = { ...hc.state, orbitStock: { ...hc.state.orbitStock, [d.resource]: r2(hc.state.orbitStock[d.resource] + sold) } };
            host!.credits = r2(host!.credits - sold * unit); v.credits = r2(v.credits + sold * unit);
            deals.push({ month: e.month, buyer: host!.id, seller: v.id, planet: f.to, resource: d.resource, amount: sold, price: unit });
          }
          back = d.amount - sold;
        } else {
          const unit = r2(p * (1 + t));
          const got = Math.floor(Math.min(d.amount, spare(hc.state, d.resource, isAi(host!.id)), v.credits / unit));
          if (got >= 1) {
            hc.state = { ...hc.state, orbitStock: { ...hc.state.orbitStock, [d.resource]: r2(hc.state.orbitStock[d.resource] - got) } };
            host!.credits = r2(host!.credits + got * unit); v.credits = r2(v.credits - got * unit);
            deals.push({ month: e.month, buyer: v.id, seller: host!.id, planet: f.to, resource: d.resource, amount: got, price: unit });
          }
          back = got;
        }
        if ((v.id === PLAYER || host!.id === PLAYER) && deals.length > before) {
          const other = v.id === PLAYER ? host!.id : v.id;
          rel.set(other, Math.min(100, r2(rel.get(other)! + MARKET.warmth)));
        }
      }
      // the return leg: ordinary freight home, with what it bought (or what it couldn't sell)
      const hull = (v.id === PLAYER ? e.hulls : rival(v.id).hulls).find((h) => h.id === f.hull), perHop = hull && hullDef(hull).perHop;
      const ret: Flight = { kind: "freight", from: f.to, to: f.from, depart: e.month, arrive: e.month + travelTime(e.galaxy, f.to, f.from, [], perHop), path: pathBetween(e.galaxy, sysOf(f.to), sysOf(f.from), [], perHop) };
      if (f.hull !== undefined) ret.hull = f.hull;
      if (f.route !== undefined) ret.route = f.route;
      if (back >= 1) ret.cargo = { resource: d.resource, amount: back };
      v.fleet.push(ret);
    }
  }
  const mine = books[0];
  return {
    ...e, credits: mine.credits, colonies: mine.colonies, fleet: mine.fleet,
    deals: [...(e.deals ?? []), ...deals].slice(-MARKET.log),
    rivals: e.rivals.map((r, i) => { const b = books[i + 1]; return { ...r, credits: b.credits, colonies: b.colonies, fleet: b.fleet, relation: rel.get(r.id)! }; }),
  };
}

/** Trade routes running from or to this faction's depots, as a list for the overview. */
export function tradeRoutesOf(e: Empire) {
  const mine = e.routes.filter((r) => r.trade);
  const incoming = e.rivals.flatMap((r) => r.routes.filter((x) => x.trade && e.colonies.some((c) => c.planet === x.to)).map((x) => ({ rival: r.id, route: x })));
  return { mine, incoming };
}
