// The month's rules, off the page's own thread: main.ts sends the empire, this sends back the next month (ahead.ts).
import { tickEmpire } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";

export type Ask = { id: number; empire: Empire };
export type Answer = { id: number; next: Empire } | { id: number; error: string };

onmessage = (ev: MessageEvent<Ask>) => {
  const { id, empire } = ev.data;
  let answer: Answer;
  try { answer = { id, next: tickEmpire(empire) }; } catch (err) { answer = { id, error: err instanceof Error ? err.message : String(err) }; }
  postMessage(answer);
};
