// The alarm panel's filters, without the page: which topic a line is about, and whether the filters let it through.
import { sysOf } from "../rules/galaxy.ts";
import type { NewsAt, NewsTopic } from "../rules/types.ts";

/** What the panel shows: these topics (none picked: all), only what went wrong, only what is about here. */
export interface Filter { topics: NewsTopic[]; problems: boolean; here: boolean }
export const NO_FILTER: Filter = { topics: [], problems: false, here: false };
/** Where you are looking: a planet, or a whole system. */
export interface Here { planet?: number; sys: number }
export interface Line { kind: string; topic?: NewsTopic; at?: NewsAt }

export const TOPICS: { id: NewsTopic; label: string; tip: string }[] = [
  { id: "war", label: "⚔ War", tip: "Battles, blockades, landings, your fleets" },
  { id: "worlds", label: "🪐 Worlds", tip: "Your colonies: food, power, pops, building" },
  { id: "ships", label: "🚀 Ships", tip: "Shipyards, freight, colony ships, drones, mining" },
  { id: "factions", label: "⚑ Factions", tip: "Rivals and how you stand with them" },
  { id: "research", label: "🔬 Research", tip: "Techs" },
  { id: "game", label: "⏱ Game", tip: "Errors and slow months, to copy into a report" },
];

export const topicOf = (x: Line): NewsTopic => x.topic ?? (x.at?.research ? "research" : x.at?.side !== undefined ? "factions" : "worlds");
const isHere = (at: NewsAt | undefined, h: Here) =>
  at?.planet !== undefined ? (h.planet === undefined ? sysOf(at.planet) === h.sys : at.planet === h.planet) : at?.sys === h.sys;
/** Whether the filters let a line through, the topics aside (the topic buttons count these). */
export const passesRest = (f: Filter, x: Line, h: Here) => (!f.problems || x.kind === "bad" || x.kind === "warn") && (!f.here || isHere(x.at, h));
export const passes = (f: Filter, x: Line, h: Here) => (!f.topics.length || f.topics.includes(topicOf(x))) && passesRest(f, x, h);
/** A filter read back from storage: anything unknown in it is dropped. */
export function readFilter(raw: string | null): Filter {
  try {
    const f = JSON.parse(raw ?? "null") ?? {};
    return { topics: TOPICS.map((t) => t.id).filter((t) => Array.isArray(f.topics) && f.topics.includes(t)), problems: f.problems === true, here: f.here === true };
  } catch { return NO_FILTER; }
}
