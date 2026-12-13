// The next month, worked out ahead in a worker. A late-game month (mostly the rivals' planners) took 60-150 ms: run on
// the page's thread, that froze a frame every month. Now the month is asked for as soon as the last one lands, and the
// clock takes it when it is due; if you change something meanwhile (a new empire object), it is asked for again. If the
// worker is slower than the clock, the clock waits for it (the page stays smooth); without a worker it runs here.
import { tickEmpire } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import TickWorker from "./tickworker.ts?worker&inline";
import type { Answer } from "./tickworker.ts";

let worker: Worker | null = null;
/** The empire last sent and the answer for it, if back. */
let asked: Empire | null = null, id = 0;
let answer: { from: Empire; next: Empire } | { from: Empire; error: string } | null = null;
try {
  worker = new TickWorker();
  worker.onmessage = (ev: MessageEvent<Answer>) => {
    if (ev.data.id !== id || !asked) return; // an answer for an empire that has changed since
    answer = "next" in ev.data ? { from: asked, next: ev.data.next } : { from: asked, error: ev.data.error };
  };
  worker.onerror = (ev) => { ev.preventDefault(); worker = null; }; // it can't start (or died): months run here
} catch { worker = null; }

/** Start working out the month after `e` (does nothing if it is already asked for or done). */
export function ahead(e: Empire) {
  if (!worker || asked === e) return;
  asked = e; answer = null;
  worker.postMessage({ id: ++id, empire: e });
}

/** The month after `e`: ready, or null while the worker is still on it. A month the worker failed on is run here, so
 *  its error is thrown where the clock reports it. */
export function nextMonth(e: Empire): Empire | null {
  if (!worker) return tickEmpire(e);
  if (answer?.from === e) {
    const a = answer;
    answer = null; asked = null;
    return "next" in a ? a.next : tickEmpire(e);
  }
  ahead(e);
  return null;
}
