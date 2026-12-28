// Browser entry: wires up effects, then runs the game clock.
import { afterShow, showing, skipShows } from "./arcade.ts";
import { colonyOn, gameOver } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import { idxOf, planetOf, sysOf } from "../rules/galaxy.ts";
import { checkWin, tickFeedback } from "./feedback.ts";
import { jumpFeedback } from "./jumpfx.ts";
import { warFeedback } from "./warfx.ts";
import { drawSiege, siegeFeedback } from "./siege.ts";
import { glideColonyShip } from "./planet.ts";
import { initFx, note, resetNotes, setClock, sfx, toast } from "./fx.ts";
import { render, renderNewGame } from "./render.ts";
import { autosave, checkpoint, clock, clockRuns, SAVE_KEY, ui } from "./state.ts";
import { renderMovers } from "./movers.ts";
import { placeBodies } from "./system.ts";
import { loadHistory, recordHistory } from "./history.ts";
import { $, fresh } from "./util.ts";
import { ahead, nextMonth } from "./ahead.ts";
import { frameEnd, frameStart, timed } from "./perf.ts";

import "./input.ts"; // registers mouse, keyboard and button handlers
import "./saveio.ts"; // export and import saves (the options popover)
import "./zoom.ts"; // wheel, pinch and drag: zoom, pan and the zoom between levels
import { initIcons } from "./icons.ts";

initIcons();
setClock(() => ui.empire.month);
resetNotes(ui.empire.news);

initFx($("fx") as unknown as SVGSVGElement, $("toasts"));

// ------------------------------------------------------------------ backdrop
function starfield() {
  let r = 1234567;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  let dots = "";
  for (let k = 0; k < 220; k++) {
    const x = (rand() * 1600).toFixed(0), y = (rand() * 1000).toFixed(0), s = (rand() ** 3 * 1.6 + 0.3).toFixed(2), o = (0.25 + rand() * 0.65).toFixed(2);
    const d = Number(s) > 1.2 ? 4 : 2; // square pixel stars, a few big ones
    dots += `<rect x='${x}' y='${y}' width='${d}' height='${d}' fill='%23${rand() < 0.15 ? "ffd9a8" : rand() < 0.3 ? "a8c4ff" : "ffffff"}' fill-opacity='${o}'/>`;
  }
  $("planet-wrap").style.backgroundImage = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice' shape-rendering='crispEdges'>${dots}</svg>")`;
}

// ------------------------------------------------------------------ loop
/** News of what happened at colonies you aren't looking at. */
function newsFromElsewhere(was: Empire) {
  for (const c of ui.empire.colonies) {
    if (ui.view === "planet" && c.planet === ui.colony) continue;
    for (const e of fresh(colonyOn(was, c.planet)?.state.log, c.state.log)) note(`${planetOf(ui.empire.galaxy, c.planet)!.name}: ${e.text}`, e.kind, { topic: e.topic, at: { planet: c.planet, ...e.at } });
  }
}

/** The longest stretch of real time one frame may count. A hidden tab gets no frames at all: without this, coming
 *  back after twenty minutes ran thousands of months in a single frame (the page froze, then the game had raced on). */
const MAX_STEP = 0.25;
let last = performance.now(), acc = 0, lastMovers = 0;
function frame(now: number) {
  // whatever goes wrong in one frame, the next one still comes: an error thrown here used to end the loop for good, so
  // the months (resources, building) stopped while the page itself kept answering clicks
  requestAnimationFrame(frame);
  frameStart(now);
  const t = performance.now();
  clockFrame = { due: 0, came: 0, waited: false };
  try { step(now); } catch (err) { report(err); }
  try { frameEnd(now, performance.now() - t, clockFrame.due, clockFrame.came, clockFrame.waited); } catch { /* a report never breaks the loop */ }
}
/** What the clock did this frame, for perf.ts: months due at this speed, months that came, and whether it waited. */
let clockFrame = { due: 0, came: 0, waited: false };
/** Errors seen so far: each distinct message is shown once (console + a toast that stays), not every frame. */
const reported = new Set<string>();
function report(err: unknown, pause = true) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error("[layercake]", err);
  // a month that fails would fail again next frame: pause, so the player sees it and the save stays the last good month
  if (pause) { ui.speed = 0; acc = 0; }
  if (reported.has(msg) && !pause) return;
  reported.add(msg);
  const stack = err instanceof Error && err.stack ? err.stack : "(no stack)";
  const where = `view ${ui.view}, colony ${ui.colony ?? "-"}, speed ${ui.speed}, ${navigator.userAgent}`;
  toast(`⚠ Something broke (${msg}). The game is ${pause ? "paused; your save is the month before" : "still running"}. Click to copy it for a report.`, "bad", { ms: 20000, detail: `${stack}\n${where}` });
  try { render(); } catch { /* the toast is what counts */ }
}
// errors outside the loop (a click handler, a show's own animation) are shown too, without pausing
window.addEventListener("error", (ev) => report(ev.error ?? ev.message, false));
window.addEventListener("unhandledrejection", (ev) => report(ev.reason, false));
/** A landing or space battle show that stays up this long (real seconds) is stuck: end it, so the clock goes on. */
const SHOW_LIMIT = 20;
let showSince: number | null = null;
function step(now: number) {
  if (showing()) {
    showSince ??= now;
    if (now - showSince > SHOW_LIMIT * 1000) { showSince = null; skipShows(); report(new Error("a battle or landing show got stuck and was skipped"), false); }
  } else showSince = null;
  const runs = !!ui.speed && clockRuns() && !showing() && !ui.over;
  acc += runs ? Math.min(MAX_STEP, (now - last) / 1000) * ui.speed : 0;
  // for perf.ts the months due count the whole frame (a slow frame is exactly the slowness), but not a hidden tab's gap
  clockFrame.due = runs ? Math.min(2, (now - last) / 1000) * ui.speed : 0;
  last = now;
  clock.phase = Math.min(0.999, acc);
  timed("bodies", placeBodies); // the system map's bodies glide every frame
  if (now - lastMovers > 90) { lastMovers = now; timed("movers", renderMovers); }
  timed("siege", () => drawSiege(now));
  glideColonyShip();
  const running = !!ui.speed && clockRuns() && !ui.over;
  if (running) timed("send month", () => ahead(ui.empire)); // the next month is worked out in a worker while this one plays
  if (acc >= 1) {
    const before = ui.state, was = ui.empire;
    // a month that throws leaves the empire as it was (report() drops acc and pauses the clock)
    const next = timed("month", () => nextMonth(was));
    // not worked out yet (you changed something, or the worker is slower than the clock): the clock waits, the page doesn't
    if (!next) { acc = 1; clockFrame.waited = true; return; }
    acc = Math.min(acc - 1, 0.999);
    clockFrame.came = 1;
    ui.empire = next; timed("history", () => recordHistory(next));
    // the colony ship came down where it flew to land: its tools go with it
    if (ui.tool && ["fly", "scan", "land"].includes(ui.tool.kind) && ui.state.phase === "colony") ui.tool = null;
    if (running) timed("send month", () => ahead(next));
    timed("feedback", () => {
      if (ui.view === "planet") tickFeedback(before, ui.state);
      newsFromElsewhere(was);
      warFeedback(was, ui.empire);
      jumpFeedback(was, ui.empire);
      siegeFeedback(was, ui.empire);
    });
    if (showing()) afterShow(() => render()); // troops hidden while their pods come down appear once they land
    // your first colony ship arriving anywhere: go straight to it
    const settled = ui.empire.colonies.find((c) => !colonyOn(was, c.planet));
    if (settled && (ui.colony === null || (!colonyOn(ui.empire, ui.colony) && ui.foreign !== "wild") || settled.planet === ui.colony)) {
      Object.assign(ui, { colony: settled.planet, at: sysOf(settled.planet), selected: idxOf(settled.planet), view: "planet", tool: settled.state.phase === "orbit" ? { kind: "fly" } : null, pinned: null, menu: null });
      sfx.orbit(); setTimeout(sfx.scan, 250);
    }
    // into the alarm panel; news made by your own clicks was answered already
    for (const n of fresh(was.news, ui.empire.news)) afterShow(() => { note(n.text, n.kind, { topic: n.topic, at: n.at }); if (n.kind === "bad") sfx.bad(); else if (n.text.startsWith("Researched")) sfx.research(); else sfx.good(); });
    timed("checks", checkWin);
    timed("checkpoint", () => checkpoint(was.month ?? 0));
    const end = gameOver(ui.empire);
    if (end && !ui.over) { ui.over = end; ui.menu = null; ui.drop = null; if (end.kind === "won") sfx.win(); else sfx.bad(); }
    timed("autosave", autosave);
    timed("render", render);
  }
}
starfield();
loadHistory(SAVE_KEY);
recordHistory(ui.empire);
renderNewGame();
render();
if (ui.colony === null && !ui.empire.fleet.length && !ui.empire.colonies.length) toast(`${ui.sys.name}: pick a world to settle.`);
else if (ui.state.phase === "orbit" && ui.state.ship) toast("In orbit: fly the ship round to scan (right-click a block), then land.");
requestAnimationFrame(frame);
