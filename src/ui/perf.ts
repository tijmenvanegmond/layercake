// Slow frames and a slow clock, caught like errors: a copyable event (toast + the alerts tray's Recent) that says what
// took the time, so a report can name the part. Throttled: one of each kind a minute at most.
import { toast } from "./fx.ts";
import { ui } from "./state.ts";

/** A frame (the game loop's own work) this long (ms) is slow; a gap this long between frames is a hang. */
const SLOW_FRAME = 100, HANG = 300;
/** The clock is slow when fewer than this share of the months due came, over a window this long (s). */
const SLOW_CLOCK = 0.7, WINDOW = 10;
/** No report in the first seconds (loading, the first render) or more often than this (ms) per kind. */
const WARMUP = 4000, QUIET = 60_000;

const parts = new Map<string, number>();
/** Run `fn`, counting its time to `part` for this frame. */
export function timed<T>(part: string, fn: () => T): T {
  const t = performance.now();
  try { return fn(); } finally { parts.set(part, (parts.get(part) ?? 0) + performance.now() - t); }
}

/** The month worker's numbers (ahead.ts fills them): its own time on a month, and what the page paid to send and take it. */
export const worker = { months: 0, workMs: 0, workMax: 0, sendMs: 0, takeMs: 0, takeMax: 0, roundMs: 0 };
export function workerMonth(work: number, send: number, take: number, round: number) {
  worker.months++; worker.workMs += work; worker.sendMs += send; worker.takeMs += take; worker.roundMs += round;
  worker.workMax = Math.max(worker.workMax, work); worker.takeMax = Math.max(worker.takeMax, take);
}

const ms = (x: number) => `${Math.round(x)} ms`;
const said = new Map<string, number>();
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => { hiddenAt = performance.now(); });

function where() {
  const e = ui.empire, w = worker.months;
  return [
    `month ${e.month}, view ${ui.view}, colony ${ui.colony ?? "-"}, speed ${ui.speed}`,
    `${e.colonies.length} colonies, ${e.warships.length} warships, ${e.rivals.length} rivals`,
    w ? `month worker (avg of ${w}): work ${ms(worker.workMs / w)} (max ${ms(worker.workMax)}), page send ${ms(worker.sendMs / w)}, page take ${ms(worker.takeMs / w)} (max ${ms(worker.takeMax)}), round trip ${ms(worker.roundMs / w)}`
      : "no month worker: months run on the page",
    navigator.userAgent,
    "To replay: Options > Save file > Copy save code, and send it with this.",
  ].join("\n");
}

function report(kind: string, text: string, detail: string) {
  const now = performance.now();
  if (now < WARMUP || now - (said.get(kind) ?? -QUIET) < QUIET) return;
  said.set(kind, now);
  console.warn("[layercake]", text, "\n" + detail);
  toast(`⏱ ${text}. Click to copy.`, "info", { ms: 6000, detail });
}

const breakdown = () => [...parts].filter(([, t]) => t >= 1).sort((a, b) => b[1] - a[1]).map(([p, t]) => `${p} ${ms(t)}`).join(", ") || "nothing timed";

/** Months due vs months come, over the window. */
let win = { start: 0, due: 0, came: 0, waited: 0 };
let lastEnd = 0;

/** Call around each frame's work: `start` before, `end` after, with what the clock did this frame. */
export function frameStart(now: number) {
  parts.clear();
  // a gap between frames longer than a hang, with the tab shown all along: something outside the loop held the page
  if (lastEnd && now - lastEnd > HANG && hiddenAt < lastEnd) {
    const gap = now - lastEnd;
    report("hang", `The page hung for ${ms(gap)} between frames`, `Outside the game loop's own work: the browser laying out and painting, a click, unpacking the month worker's answer, or garbage collection.\n${where()}`);
  }
}
/** `due`: months the clock should have run this frame at this speed; `came`: months that did; `waited`: the clock
 *  waited on the worker. Only call with `due` while the clock runs. */
export function frameEnd(now: number, took: number, due: number, came: number, waited: boolean) {
  lastEnd = performance.now();
  if (took > SLOW_FRAME) parts.set("other", Math.max(0, took - [...parts.values()].reduce((a, b) => a + b, 0)));
  if (took > SLOW_FRAME) report("frame", `Slow frame: ${ms(took)} (${breakdown()})`, `Frame ${ms(took)}: ${breakdown()}\n${where()}`);
  if (!due) { win = { start: now, due: 0, came: 0, waited: 0 }; return; }
  if (!win.start) win.start = now;
  win.due += due; win.came += came; if (waited) win.waited += due;
  // (a show or a pause resets the window: only a clock that ran the whole window is judged)
  const secs = (now - win.start) / 1000;
  if (secs < WINDOW) return;
  if (win.came < win.due * SLOW_CLOCK) {
    const rate = (x: number) => (x / secs).toFixed(1);
    const why = win.waited > win.due * 0.3 ? `waiting on the month worker ${Math.round((100 * win.waited) / win.due)}% of the time` : "the page is too busy";
    report("clock", `Months running slow: ${rate(win.came)}/s of ${rate(win.due)}/s (${why})`,
      `Over ${secs.toFixed(0)} s: ${win.came} months of ${win.due.toFixed(1)} due, ${why}.\n${where()}`);
  }
  win = { start: now, due: 0, came: 0, waited: 0 };
}
