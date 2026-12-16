// The month's rules, off the page's own thread: main.ts sends the empire, this sends back the next month (ahead.ts).
import { tickEmpire } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import { economy } from "../rules/engine.ts";
import type { Economy } from "../rules/engine.ts";
import { colonyView } from "../rules/logistics.ts";

export type Ask = { id: number; empire: Empire };
/** Your colonies' economies (as stored, and as their panels see them when that differs): the page would otherwise work
 *  them all out again the moment the month lands. */
export type Ecos = ({ own: Economy; view?: Economy } | null)[];
/** `ms`: the worker's own time on the month (the page times sending and taking it). */
export type Answer = { id: number; next: Empire; ecos: Ecos; ms: number } | { id: number; error: string };

onmessage = (ev: MessageEvent<Ask>) => {
  const { id, empire } = ev.data;
  let answer: Answer;
  const t = performance.now();
  try {
    const next = tickEmpire(empire);
    const ecos: Ecos = next.colonies.map((c) => {
      if (c.state.phase !== "colony") return null;
      const v = colonyView(next, c);
      return v === c.state ? { own: economy(c.state) } : { own: economy(c.state), view: economy(v) };
    });
    answer = { id, next, ecos, ms: performance.now() - t };
  } catch (err) { answer = { id, error: err instanceof Error ? err.message : String(err) }; }
  postMessage(answer);
};
