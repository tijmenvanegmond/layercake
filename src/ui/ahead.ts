// The next month, worked out ahead in a worker. A late-game month (mostly the rivals' planners) took 60-150 ms: run on
// the page's thread, that froze a frame every month. Now the month is asked for as soon as the last one lands, and the
// clock takes it when it is due; if you change something meanwhile (a new empire object), it is asked for again. If the
// worker is slower than the clock, the clock waits for it (the page stays smooth); without a worker it runs here.
import { tickEmpire } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import TickWorker from "./tickworker.ts?worker&inline";
import type { Answer, Ecos } from "./tickworker.ts";
import { primeEconomy } from "../rules/economy.ts";
import { colonyView } from "../rules/logistics.ts";
import { workerMonth } from "./perf.ts";

let worker: Worker | null = null;
/** The empire last sent and the answer for it, if back. */
let asked: Empire | null = null, id = 0, askedAt = 0, sendMs = 0;
let answer: { from: Empire; next: Empire; ecos: Ecos } | { from: Empire; error: string } | null = null;
try {
  worker = new TickWorker();
  worker.onmessage = (ev: MessageEvent<Answer>) => {
    const t = performance.now();
    const d = ev.data; // (reading it is when the page unpacks the month: that time is the page's)
    if (d.id !== id || !asked) return; // an answer for an empire that has changed since
    answer = "next" in d ? { from: asked, next: d.next, ecos: d.ecos } : { from: asked, error: d.error };
    if ("next" in d) workerMonth(d.ms, sendMs, performance.now() - t, t - askedAt);
  };
  worker.onerror = (ev) => { ev.preventDefault(); worker = null; }; // it can't start (or died): months run here
} catch { worker = null; }

/** Start working out the month after `e` (does nothing if it is already asked for or done). */
export function ahead(e: Empire) {
  if (!worker || asked === e) return;
  asked = e; answer = null; askedAt = performance.now();
  worker.postMessage({ id: ++id, empire: e }); // (copying the empire over is the page's time too)
  sendMs = performance.now() - askedAt;
}

/** The month after `e`: ready, or null while the worker is still on it. A month the worker failed on is run here, so
 *  its error is thrown where the clock reports it. */
export function nextMonth(e: Empire): Empire | null {
  if (!worker) return tickEmpire(e);
  if (answer?.from === e) {
    const a = answer;
    answer = null; asked = null;
    if (!("next" in a)) return tickEmpire(e);
    a.next.colonies.forEach((c, i) => {
      const x = a.ecos[i];
      if (!x) return;
      primeEconomy(c.state, x.own);
      if (x.view) primeEconomy(colonyView(a.next, c), x.view);
    });
    return a.next;
  }
  ahead(e);
  // a worker that never answers (a page that can't run one, or it died quietly): give up on it, months run here
  if (asked === e && performance.now() - askedAt > GIVE_UP_MS) {
    console.warn("[layercake] the month worker didn't answer: months run on the page");
    worker.terminate(); worker = null;
    return tickEmpire(e);
  }
  return null;
}
/** How long (ms) a month may take in the worker before it counts as broken (a late month takes about a tenth of this). */
const GIVE_UP_MS = 8000;
