// Turns state changes into juice: bursts, floating numbers, toasts and sounds.
import { activeSynergies, linkKey, orbitLinkKey, DEPOSIT_BY_ID, DISTRICT_BY_ID, economy, FOCUS_BY_ID, goalReached, ringDist, TECH_BY_ID, TERRAIN_BY_ID } from "../rules/engine.ts";
import { planetOf } from "../rules/galaxy.ts";
import { RESOURCES } from "../rules/types.ts";
import type { Action, GameState } from "../rules/types.ts";
import { burst, flashPath, floatText, note, pulse, ring, sfx, toast } from "./fx.ts";
import { ui } from "./state.ts";
import type { Target } from "./state.ts";
import { ang, bands, DEPOSIT_BAND, fmt, fresh, orbitRadius, RES_COLOR, RES_SHORT, wedge, xy } from "./util.ts";
import type { Layer } from "./util.ts";

// ------------------------------------------------------------------ feedback (juice)
export function centerOf(i: number, layer: Layer | "deposit" = "district"): [number, number] {
  const n = ui.state.blocks.length, b = ui.state.blocks[i];
  const [r0, r1] = layer === "deposit" ? DEPOSIT_BAND : bands(b.vision >= 1 ? b.height : 1)[layer];
  return xy((r0 + r1) / 2, ang(n, i));
}
export const pipAt = (i: number, level: number) => xy(orbitRadius(level), ang(ui.state.blocks.length, i));
export const bandPath = (i: number, layer: Layer) => wedge(ui.state.blocks.length, i, bands(ui.state.blocks[i].height)[layer]);
export const wholePath = (i: number) => wedge(ui.state.blocks.length, i, [DEPOSIT_BAND[0], bands(ui.state.blocks[i].height).building[1]]);

/** Float what an action cost or paid, then how it changed the monthly net. */
export function moneyFloats(before: GameState, after: GameState, x: number, y: number) {
  let k = 0;
  for (const r of RESOURCES) {
    const d = after.stock[r] - before.stock[r];
    if (Math.abs(d) < 0.5) continue;
    floatText(x, y + k * 22, `${d > 0 ? "+" : ""}${fmt(d)} ${RES_SHORT[r]}`, d > 0 ? RES_COLOR[r] : "#ff7b7b", { delay: k * 90, size: 21 });
    pulse(document.querySelector(`[data-res="${r}"] b`), d > 0 ? "#5fd38a" : "#ff6b6b");
    k++;
  }
  for (const r of RESOURCES) {
    const d = (after.orbitStock?.[r] ?? 0) - (before.orbitStock?.[r] ?? 0);
    if (Math.abs(d) < 0.5) continue;
    floatText(x, y + k * 22, `${d > 0 ? "+" : ""}${fmt(d)} ${RES_SHORT[r]} 🛰`, d > 0 ? RES_COLOR[r] : "#ff7b7b", { delay: k * 90, size: 21 });
    pulse(document.querySelector(`[data-orb="${r}"]`), d > 0 ? "#5fd38a" : "#ff6b6b");
    k++;
  }
}

export function synergyFeedback(before: GameState, after: GameState) {
  if (after.phase !== "colony") return;
  const n = after.blocks.length;
  const was = new Set(activeSynergies(before.blocks, before.techs).map(linkKey));
  let k = 0;
  for (const s of activeSynergies(after.blocks, after.techs)) {
    if (was.has(linkKey(s))) continue;
    let a0 = ang(n, s.a), a1 = ang(n, s.b);
    if (Math.abs(a1 - a0) > Math.PI) a1 += a1 < a0 ? 2 * Math.PI : -2 * Math.PI;
    const [x, y] = xy(bands(after.blocks[s.a].height).district[1] + 10, (a0 + a1) / 2);
    const col = s.synergy.bad ? "#ff6b6b" : "#5fd38a";
    setTimeout(() => { burst(x, y, col, 10, 36); ring(x, y, col, 40, 3); floatText(x, y - 14, s.synergy.bad ? "⚠" : "✦", col, { size: 26 }); }, 250 + k * 150);
    k++;
  }
  const owas = new Set(economy(before).orbitSynergies.map(orbitLinkKey));
  for (const o of economy(after).orbitSynergies) {
    if (owas.has(orbitLinkKey(o))) continue;
    const [x, y] = pipAt(o.a.block, o.a.level ?? 0);
    const col = o.synergy.bad ? "#ff6b6b" : "#5fd38a";
    setTimeout(() => { ring(x, y, col, 40, 3); floatText(x, y - 14, o.synergy.bad ? "⚠" : "✦", col, { size: 26 }); }, 250 + k * 150);
    k++;
  }
  if (k) setTimeout(() => (k && activeSynergies(after.blocks, after.techs).some((s) => s.synergy.bad && !was.has(linkKey(s))) ? sfx.bad() : sfx.synergy()), 220);
}

/** What a colony's log gained: the month's news goes to the alarm panel, with a sound; the answer to a click of yours pops up. */
export function logFeedback(before: GameState, after: GameState, month: boolean) {
  for (const e of fresh(before.log, after.log)) {
    const at = { planet: ui.colony ?? undefined, ...e.at };
    if (!month) { toast(e.text, e.kind, { at }); continue; }
    note(ui.colony === null ? e.text : `${planetOf(ui.empire.galaxy, ui.colony)!.name}: ${e.text}`, e.kind, { topic: e.topic, at });
    if (e.kind === "good") sfx.good();
    else if (e.kind === "bad") sfx.bad();
    else sfx.border();
  }
}

export function gainedFeedback(before: GameState, after: GameState, skip = -1) {
  after.blocks.forEach((b, j) => {
    if (!b.owned || before.blocks[j].owned || j === skip) return;
    flashPath(wholePath(j), "#ffd36b");
    const [x, y] = centerOf(j);
    ring(x, y, "#ffd36b", 45, 3);
  });
}

/** An order went into the construction queue: costs float off, scaffolding goes up. */
export function orderFeedback(before: GameState, after: GameState, a: Action) {
  if (!("block" in a) || a.kind === "extend") { sfx.click(); return; }
  const o = after.queue[after.queue.length - 1];
  const [x, y] = a.kind === "orbital" ? pipAt(a.block, a.layer) : centerOf(a.block);
  if (a.kind !== "orbital") flashPath(wholePath(a.block), "#ffd36b"); else ring(x, y, "#ffd36b", 40, 3);
  sfx.click();
  const wait = after.queue.slice(0, -1).reduce((t, q) => t + q.left, 0);
  floatText(x, y - 26, `⚒ ${o.total} mo${wait ? ` after ${wait} queued` : ""}`, "#ffd36b", { size: 18 });
  moneyFloats(before, after, x, y);
}

export function feedback(before: GameState, after: GameState, a: Action) {
  if (a.kind === "research") {
    sfx.research();
    pulse(document.querySelector(`[data-tech="${a.id}"]`), "#7dffa8");
    toast(`🔬 ${TECH_BY_ID[a.id].name}: ${TECH_BY_ID[a.id].desc}`, "good", { at: { research: true } });
    synergyFeedback(before, after);
    return;
  }
  if (a.kind === "altitude") { sfx.orbit(); return; }
  if (a.kind === "fly") { const [x, y] = centerOf(a.block); ring(x, y, a.land ? "#ffd36b" : "#7fa8ff", 60, 3); sfx.click(); return; }
  if (a.kind === "extend") { sfx.build(); toast(`💍 The ring grew to ${after.blocks.length} segments`, "good", { at: { planet: ui.colony ?? undefined } }); logFeedback(before, after, false); return; }
  const [x, y] = actionFx(before, after, a);
  moneyFloats(before, after, x, y);
  gainedFeedback(before, after, a.block);
  synergyFeedback(before, after);
  logFeedback(before, after, a.kind === "land");
}

/** The burst, flash and sound for an action taking effect (now, or when its construction finishes). */
function actionFx(before: GameState, after: GameState, a: Exclude<Action, { kind: "research" } | { kind: "extend" } | { kind: "altitude" } | { kind: "fly" }>): [number, number] {
  const i = a.block, n = after.blocks.length, b = after.blocks[i];
  let [x, y] = centerOf(i);
  // whatever scanned (a sweep, a satellite, a city landing, founded or grown): the blocks it showed light up outward
  if (n === before.blocks.length) after.blocks.forEach((bb, j) => {
    if (bb.vision > before.blocks[j].vision) setTimeout(() => flashPath(bb.vision > 1 && before.blocks[j].vision > 0 ? wedge(n, j, DEPOSIT_BAND) : bandPath(j, "terrain"), "#7fa8ff"), ringDist(n, i, j) * 90);
  });
  switch (a.kind) {
    case "district": {
      const d = DISTRICT_BY_ID[a.id];
      flashPath(bandPath(i, "district"), d.color); burst(x, y, d.color, 18); ring(x, y, d.color, 60); sfx.build();
      break;
    }
    case "building":
      [x, y] = centerOf(i, "building");
      flashPath(bandPath(i, "building"), "#8fb0ff"); burst(x, y, "#8fb0ff", 16); ring(x, y, "#cfe0ff", 55); sfx.building();
      break;
    case "orbital":
      [x, y] = pipAt(i, a.layer);
      burst(x, y, "#b9cbff", 14, 45); ring(x, y, "#b9cbff", 50); sfx.orbit();
      break;
    case "demolish":
      burst(x, y, "#8a90a8", 22, 70); sfx.demolish();
      break;
    case "deorbit":
      [x, y] = pipAt(i, a.layer);
      burst(x, y, "#8a90a8", 14, 50); sfx.demolish();
      break;
    case "dig": {
      [x, y] = centerOf(i, "deposit");
      const dep = before.blocks[i].deposit;
      burst(x, y, "#a07a50", 26, 85); sfx.dig();
      if (dep !== "none") { ring(x, y, DEPOSIT_BY_ID[dep].color, 90, 5); setTimeout(sfx.good, 200); }
      break;
    }
    case "terrain":
      [x, y] = centerOf(i, "terrain");
      flashPath(bandPath(i, "terrain"), TERRAIN_BY_ID[b.terrain].color); burst(x, y, TERRAIN_BY_ID[b.terrain].color, 18); sfx.build();
      break;
    case "scan": {
      [x, y] = centerOf(i, "terrain");
      ring(x, y, "#7fa8ff", 160, 3, 900); sfx.scan();
      break;
    }
    case "land":
      ring(x, y, "#fff", 160, 6, 900); setTimeout(() => ring(x, y, "#ffd36b", 220, 4, 1100), 150); setTimeout(() => ring(x, y, "#7fa8ff", 300, 3, 1300), 300);
      burst(x, y, "#ffd36b", 34, 110); sfx.land();
      break;
    case "focus": {
      const f = FOCUS_BY_ID[a.id];
      flashPath(bandPath(i, "district"), f.color); burst(x, y, f.color, 22, 70); ring(x, y, f.color, 80, 4); sfx.building();
      floatText(x, y - 26, f.name, f.color, { size: 20 });
      break;
    }
    case "upgrade":
      flashPath(bandPath(i, "district"), "#ffd36b"); burst(x, y, "#ffd36b", 22, 70); ring(x, y, "#ffd36b", 80, 4); sfx.building();
      floatText(x, y - 26, `${b.district === "city" ? "City level" : "Level"} ${b.level}!`, "#ffd36b", { size: 22 });
      if (a.focus) floatText(x, y - 50, FOCUS_BY_ID[a.focus].name, FOCUS_BY_ID[a.focus].color, { size: 20 });
      break;
  }
  return [x, y];
}

function flightFeedback(before: GameState, after: GameState) {
  const n = after.blocks.length;
  if (n !== before.blocks.length) return;
  let k = 0;
  after.blocks.forEach((b, j) => {
    if (b.vision <= before.blocks[j].vision) return;
    const path = b.vision > 1 && before.blocks[j].vision > 0 ? wedge(n, j, DEPOSIT_BAND) : bandPath(j, "terrain");
    setTimeout(() => flashPath(path, b.vision > 1 ? "#ffd36b" : "#7fa8ff"), 80 * k++);
  });
  if (k) sfx.scan();
  if (after.phase === "colony") {
    const site = after.blocks.findIndex((b, j) => b.lander && !before.blocks[j].lander);
    if (site >= 0) feedback(before, after, { kind: "land", block: site });
  } else logFeedback(before, after, true);
}

export function tickFeedback(before: GameState, after: GameState) {
  const head = before.queue?.[0];
  // the colony ship's month in orbit: what its sweep showed lights up; arrived to land, it comes down
  if (before.phase === "orbit" && before.ship) { flightFeedback(before, after); return; }
  if (head && head.left <= 1 && "block" in head.action && head.action.kind !== "extend" && head.action.kind !== "fly" && after.queue.length < before.queue.length) actionFx(before, after, head.action);
  logFeedback(before, after, true);
  gainedFeedback(before, after);
  synergyFeedback(before, after);
}

export function reject(t: Target, why: string) {
  sfx.error();
  const [x, y] = t.level !== undefined ? pipAt(t.block, t.level) : centerOf(t.block);
  floatText(x, y, `✗ ${why.split(/[:;]/)[0]}`, "#ff8b8b", { size: 17 });
  if (t.level === undefined) flashPath(wholePath(t.block), "#ff6b6b");
}

export function checkWin() {
  if (ui.won || !goalReached(ui.state)) return;
  ui.won = true;
  sfx.win();
  note(`🏆 Goal reached in month ${ui.state.tick}!`, "good", { at: { planet: ui.colony ?? undefined } });
  for (let k = 0; k < 6; k++) setTimeout(() => { const a = Math.random() * 6.28; const [x, y] = xy(250 + Math.random() * 150, a); burst(x, y, ["#ffd36b", "#5fd38a", "#7fa8ff"][k % 3], 30, 120); ring(x, y, "#fff", 120); }, k * 260);
}
