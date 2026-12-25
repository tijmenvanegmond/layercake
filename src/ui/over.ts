// The end screen: you lost your last colony, or every rival is gone. A short summary and the ways on from here.
// Clicks go through input.ts like every other button (data-over-*).
import { isColonyShip, RIVAL_BY_ID } from "../rules/empire.ts";
import { isWorker } from "../rules/war.ts";
import { knownTechs } from "../rules/research.ts";
import { rewindPoint, ui } from "./state.ts";
import type { Save } from "./state.ts";
import { $, setHtml } from "./util.ts";

/** The month the bar shows for a save (its colony's clock), so the button and the bar agree after a rewind. */
const monthOf = (s: Save) => s.empire.colonies.find((c) => c.planet === s.colony)?.state.tick ?? s.empire.month;

export function renderOver() {
  const el = $("over"), o = ui.over;
  el.hidden = !o;
  if (!o) return;
  const e = ui.empire, won = o.kind === "won";
  const pops = Math.round(e.colonies.reduce((t, c) => t + (c.state.pops ?? 0), 0));
  const best = e.best ?? { colonies: e.colonies.length, pops };
  const left = e.rivals.filter((r) => r.colonies.length).map((r) => RIVAL_BY_ID[r.id]?.name ?? r.id);
  const back = won ? null : rewindPoint();
  const years = Math.floor(o.month / 12), months = o.month % 12;
  const rows: [string, string | number][] = [
    ["⏱ Lasted", years ? `${years} yr ${months} mo` : `${months} mo`],
    ["🪐 Most colonies", best.colonies],
    ["👥 Most pops", best.pops],
    ["🔬 Techs", knownTechs(e).length],
    ["⚔ Warships", e.warships.filter((w) => !isColonyShip(w) && !isWorker(w)).length],
    [won ? "🌌 Rivals left" : "🌌 Still out there", won ? "none" : left.join(", ") || "nobody"],
  ];
  setHtml("over", `<div class="over-title ${won ? "won" : "lost"}">${won ? "GALAXY HELD" : "GAME OVER"}</div>`
    + `<p class="over-why">${won ? `Every rival is gone. Month ${o.month}.` : `Your last colony is gone. Month ${o.month}.`}</p>`
    + `<table class="over-stats">${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>`
    + `<div class="over-btns">`
    + (won ? `<button data-over-play class="big">▶ Keep playing<small>The galaxy is yours: build on</small></button>` : "")
    + (back ? `<button data-over-rewind class="big">⏳ Back to month ${monthOf(back)}<small>Load the save from before it went wrong</small></button>` : "")
    + `<button data-over-new class="big ${won ? "" : "go"}">✦ New game<small>A fresh galaxy</small></button>`
    + `</div>`);
}

// While the end screen is up, nothing behind it takes clicks or keys (its own buttons still work).
if (typeof document !== "undefined") {
  const block = (e: Event) => { if (ui.over && !(e.target as Element | null)?.closest?.("#over")) { e.stopImmediatePropagation(); e.preventDefault(); } };
  for (const t of ["click", "mousedown", "dblclick", "contextmenu", "wheel"]) document.addEventListener(t, block, { capture: true, passive: false });
  document.addEventListener("keydown", (e) => { if (ui.over) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
