// Research: one tech tree for the whole empire. Every colony's research output is pooled each month and spent on the
// head of the research queue; partial progress is kept per tech, so reordering or dropping a tech loses nothing.
// With an empty queue, research banks up in the colonies' stock and is spent as soon as something is queued.
// Pure, like the engine.
import { DIPLOMACY, TECHS } from "./data.ts";
import { economy, missingFor, TECH_BY_ID, techCost } from "./engine.ts";
import type { Empire } from "./empire.ts";
import type { LogEntry } from "./types.ts";

export interface Research {
  /** Techs to research, in order. Every tech's requirements are known or earlier in the queue. */
  queue: string[];
  /** Research points already put into a tech (kept when it leaves the queue). */
  progress: Record<string, number>;
}
export const newResearch = (): Research => ({ queue: [], progress: {} });
const R = (e: Empire): Research => e.research ?? newResearch();

const landedColonies = (e: Empire) => e.colonies.filter((c) => c.state.phase === "colony");
/** Every tech any colony knows (the empire's techs). */
export const knownTechs = (e: Pick<Empire, "colonies">) => [...new Set(e.colonies.flatMap((c) => c.state.techs))];

export type TechStatus = "known" | "queued" | "available" | "locked" | "soon";
export function techStatus(e: Empire, id: string): TechStatus {
  const known = knownTechs(e);
  if (known.includes(id)) return "known";
  if (TECH_BY_ID[id]?.soon) return "soon";
  if (R(e).queue.includes(id)) return "queued";
  return missingFor(known, id).length ? "locked" : "available";
}

/** Techs to queue, in order, so that `id` can be researched: its unknown, unqueued requirements first (deepest first), then itself. */
export function chainFor(e: Empire, id: string): string[] {
  const known = new Set(knownTechs(e)), queued = new Set(R(e).queue), out: string[] = [];
  const visit = (t: string) => {
    if (known.has(t) || queued.has(t) || out.includes(t)) return;
    for (const r of TECH_BY_ID[t]?.requires ?? []) visit(r);
    out.push(t);
  };
  visit(id);
  return out;
}

/** Why a tech can't be queued, or null. A tech whose requirements aren't known can still be queued: they are queued with it. */
export function checkQueue(e: Empire, id: string): string | null {
  const t = TECH_BY_ID[id];
  if (!t) return "Unknown tech";
  if (knownTechs(e).includes(id)) return "Already researched";
  if (R(e).queue.includes(id)) return "Already queued";
  const blocked = chainFor(e, id).map((c) => TECH_BY_ID[c]).find((c) => c.soon);
  if (blocked) return blocked.id === id ? `Comes with ${t.soon}` : `Needs ${blocked.name}, which comes with ${blocked.soon}`;
  return null;
}

/** Add a tech (and whatever it still needs) to the end of the queue, or with `front`, to the front. */
export function queueTech(e: Empire, id: string, front = false): Empire {
  const why = checkQueue(e, id);
  if (why && !(front && why === "Already queued")) throw new Error(why);
  const r = R(e);
  if (!front) return { ...e, research: { ...r, queue: [...r.queue, ...chainFor(e, id)] } };
  // to the front: the tech and everything it needs that is queued or not, in dependency order; the rest keeps its order
  const need: string[] = [];
  const known = new Set(knownTechs(e));
  const visit = (t: string) => {
    if (known.has(t) || need.includes(t)) return;
    for (const q of TECH_BY_ID[t]?.requires ?? []) visit(q);
    need.push(t);
  };
  visit(id);
  return { ...e, research: { ...r, queue: [...need, ...r.queue.filter((q) => !need.includes(q))] } };
}

/** Take a tech out of the queue, with every queued tech that needs it. Progress stays. */
export function dequeueTech(e: Empire, id: string): Empire {
  const r = R(e), drop = new Set([id]);
  for (const q of r.queue) if ((TECH_BY_ID[q]?.requires ?? []).some((x) => drop.has(x))) drop.add(q);
  return { ...e, research: { ...r, queue: r.queue.filter((q) => !drop.has(q)) } };
}

/** Research points still needed for a tech. */
export const remaining = (e: Empire, id: string) => Math.max(0, techCost(knownTechs(e), id) - (R(e).progress[id] ?? 0));
/** Research banked in the colonies, waiting for the queue. */
export const banked = (e: Empire) => landedColonies(e).reduce((t, c) => t + Math.max(0, c.state.stock.research), 0);
/** Research the empire makes a month: every landed colony's net output plus trade pacts. */
export function researchRate(e: Empire): number {
  const pacts = (e.rivals ?? []).filter((r) => r.pact).length;
  const n = landedColonies(e).length;
  return Math.round((landedColonies(e).reduce((t, c) => t + economy(c.state).net.research, 0) + pacts * n * DIPLOMACY.pactResearch) * 100) / 100;
}
/** Months until each queued tech is done at the current rate (Infinity with no research coming in). */
export function queueEtas(e: Empire): number[] {
  const rate = researchRate(e);
  let bank = banked(e), need = 0;
  return R(e).queue.map((id) => {
    need += remaining(e, id);
    const left = need - bank;
    return left <= 0 ? 1 : rate > 0 ? Math.ceil(left / rate) : Infinity;
  });
}

/** One month of research: pool the colonies' research and spend it on the queue, finishing techs in order. */
export function researchMonth(e: Empire, news: LogEntry[], month: number): Empire {
  let r = R(e);
  const known = knownTechs(e);
  const queue = r.queue.filter((id) => !known.includes(id) && TECH_BY_ID[id] && !TECH_BY_ID[id].soon);
  if (!queue.length) return queue.length === r.queue.length ? e : { ...e, research: { ...r, queue } };
  let pool = banked(e);
  const progress = { ...r.progress }, done: string[] = [];
  while (queue.length && pool > 0) {
    const id = queue[0], need = techCost([...known, ...done], id) - (progress[id] ?? 0);
    const put = Math.min(pool, need);
    progress[id] = (progress[id] ?? 0) + put;
    pool -= put;
    if (put < need) break;
    done.push(id); queue.shift(); delete progress[id];
  }
  // take what was spent from the colonies, in order
  let spend = banked(e) - pool;
  const techs = [...known, ...done];
  const colonies = e.colonies.map((c) => {
    let state = c.state;
    if (state.phase === "colony" && spend > 0) {
      const take = Math.min(spend, Math.max(0, state.stock.research));
      spend -= take;
      state = { ...state, stock: { ...state.stock, research: Math.round((state.stock.research - take) * 100) / 100 } };
    }
    return done.length ? { ...c, state: { ...state, techs } } : state === c.state ? c : { ...c, state };
  });
  for (const id of done) news.push({ tick: month, at: { research: true }, text: `Researched ${TECH_BY_ID[id].name}: ${TECH_BY_ID[id].desc}`, kind: "good" });
  r = { queue, progress };
  return { ...e, colonies, research: r };
}

// ------------------------------------------------------------------ layout
/** Column of each tech in the tree: the length of its longest chain of requirements. */
export function techDepth(): Record<string, number> {
  const depth: Record<string, number> = {};
  const of = (id: string): number => (depth[id] ??= Math.max(-1, ...(TECH_BY_ID[id]?.requires ?? []).map(of)) + 1);
  for (const t of TECHS) of(t.id);
  return depth;
}
