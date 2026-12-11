// Browser entry: wires up effects, then runs the game clock.
import { afterShow, flushLater, showing } from "./arcade.ts";
import { onBattleEnd } from "./battle.ts";
import { colonyOn, gameOver, tickEmpire } from "../rules/empire.ts";
import type { Empire } from "../rules/empire.ts";
import { idxOf, planetOf, sysOf } from "../rules/galaxy.ts";
import { checkWin, tickFeedback } from "./feedback.ts";
import { warFeedback } from "./warfx.ts";
import { initFx, setClock, sfx, toast } from "./fx.ts";
import { render, renderNewGame } from "./render.ts";
import { autosave, checkpoint, clock, clockRuns, SAVE_KEY, ui } from "./state.ts";
import { renderMovers } from "./movers.ts";
import { loadHistory, recordHistory } from "./history.ts";
import { $ } from "./util.ts";

import "./input.ts"; // registers mouse, keyboard and button handlers
import "./zoom.ts"; // wheel, pinch and drag: zoom, pan and the zoom between levels
import { initIcons } from "./icons.ts";

initIcons();
onBattleEnd(() => { render(); flushLater(); });
setClock(() => ui.empire.month);

initFx($("fx") as unknown as SVGSVGElement, $("toasts"), $("stage"));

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
/** Toasts for what happened at colonies you aren't looking at. */
function newsFromElsewhere(was: Empire) {
  for (const c of ui.empire.colonies) {
    if (ui.view === "planet" && c.planet === ui.colony) continue;
    const old = new Set(colonyOn(was, c.planet)?.state.log ?? []);
    for (const e of c.state.log ?? []) if (!old.has(e)) toast(`${planetOf(ui.empire.galaxy, c.planet)!.name}: ${e.text}`, e.kind);
  }
}

/** The longest stretch of real time one frame may count. A hidden tab gets no frames at all: without this, coming
 *  back after twenty minutes ran thousands of months in a single frame (the page froze, then the game had raced on). */
const MAX_STEP = 0.25;
let last = performance.now(), acc = 0, lastMovers = 0;
function frame(now: number) {
  acc += ui.speed && clockRuns() && !showing() && !ui.over ? Math.min(MAX_STEP, (now - last) / 1000) * ui.speed : 0;
  last = now;
  clock.phase = Math.min(0.999, acc);
  if (now - lastMovers > 90) { lastMovers = now; renderMovers(); }
  if (acc >= 1) {
    const before = ui.state, was = ui.empire;
    while (acc >= 1) { ui.empire = tickEmpire(ui.empire); recordHistory(ui.empire); acc -= 1; }
    if (ui.view === "planet") tickFeedback(before, ui.state);
    newsFromElsewhere(was);
    warFeedback(was, ui.empire);
    afterShow(() => render()); // troops hidden while their pods come down appear once they land
    // your first colony ship arriving anywhere: go straight to it
    const fresh = ui.empire.colonies.find((c) => !colonyOn(was, c.planet));
    if (fresh && (ui.colony === null || !colonyOn(ui.empire, ui.colony))) {
      Object.assign(ui, { colony: fresh.planet, at: sysOf(fresh.planet), selected: idxOf(fresh.planet), view: "planet", tool: { kind: "scan" }, pinned: null, menu: null });
      sfx.orbit(); setTimeout(sfx.scan, 250);
    }
    const seen = new Set(was.news ?? []); // news made by your own clicks was toasted already
    for (const n of ui.empire.news ?? []) if (!seen.has(n)) afterShow(() => { toast(n.text.startsWith("Researched") ? `🔬 ${n.text}` : n.text, n.kind, 6000); if (n.kind === "bad") sfx.bad(); else if (n.text.startsWith("Researched")) sfx.research(); else sfx.good(); });
    checkWin();
    checkpoint(was.month ?? 0);
    const end = gameOver(ui.empire);
    if (end && !ui.over) { ui.over = end; ui.menu = null; ui.drop = null; if (end.kind === "won") sfx.win(); else sfx.bad(); }
    autosave();
    render();
  }
  requestAnimationFrame(frame);
}
starfield();
loadHistory(SAVE_KEY);
recordHistory(ui.empire);
renderNewGame();
render();
if (ui.colony === null && !ui.empire.fleet.length) toast(`${ui.sys.name}: pick a world to settle.`);
else if (ui.state.phase === "orbit" && ui.state.scansLeft > 0) toast("In orbit: scan, then land.");
requestAnimationFrame(frame);
