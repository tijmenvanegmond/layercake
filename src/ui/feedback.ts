// Turns state changes into juice: bursts, floating numbers, toasts and sounds.
import { activeSynergies, DEPOSIT_BY_ID, DISTRICT_BY_ID, economy, goalReached, ringDist, TECH_BY_ID, TERRAIN_BY_ID } from "../rules/engine.ts";
import type { ActiveSynergy } from "../rules/engine.ts";
import { RESOURCES } from "../rules/types.ts";
import type { Action, GameState, Resource } from "../rules/types.ts";
import { burst, flashPath, floatText, pulse, ring, sfx, shake, toast } from "./fx.ts";
import { ui } from "./state.ts";
import type { Target } from "./state.ts";
import { ang, bands, DEPOSIT_BAND, fmt, ORBIT_R0, ORBIT_STEP, RES_COLOR, RES_SHORT, wedge, xy } from "./util.ts";
import type { Layer } from "./util.ts";

// ------------------------------------------------------------------ feedback (juice)
export const synKey = (s: ActiveSynergy) => `${s.synergy.id}:${Math.min(s.a, s.b)}:${Math.max(s.a, s.b)}`;
export function centerOf(i: number, layer: Layer | "deposit" = "district"): [number, number] {
  const n = ui.state.blocks.length, b = ui.state.blocks[i];
  const [r0, r1] = layer === "deposit" ? DEPOSIT_BAND : bands(b.vision >= 1 ? b.height : 1)[layer];
  return xy((r0 + r1) / 2, ang(n, i));
}
export const pipAt = (i: number, level: number) => xy(ORBIT_R0 + level * ORBIT_STEP, ang(ui.state.blocks.length, i));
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
    pulse(document.querySelector(`[data-orb="${r}"] b`), d > 0 ? "#5fd38a" : "#ff6b6b");
    k++;
  }
  if (before.phase !== "colony") return;
  const n0 = economy(before).net, n1 = economy(after).net;
  for (const r of RESOURCES) {
    const d = n1[r] - n0[r];
    if (Math.abs(d) < 0.05) continue;
    floatText(x, y + k * 22, `${d > 0 ? "+" : ""}${fmt(d)} ${RES_SHORT[r]}/mo`, d > 0 ? "#7dffa8" : "#ff9b8b", { delay: 350 + k * 90, size: 18 });
    k++;
  }
}

export function synergyFeedback(before: GameState, after: GameState) {
  if (after.phase !== "colony") return;
  const n = after.blocks.length;
  const was = new Set(activeSynergies(before.blocks).map(synKey));
  let k = 0;
  for (const s of activeSynergies(after.blocks)) {
    if (was.has(synKey(s))) continue;
    let a0 = ang(n, s.a), a1 = ang(n, s.b);
    if (Math.abs(a1 - a0) > Math.PI) a1 += a1 < a0 ? 2 * Math.PI : -2 * Math.PI;
    const [x, y] = xy(bands(after.blocks[s.a].height).district[1] + 10, (a0 + a1) / 2);
    const col = s.synergy.bad ? "#ff6b6b" : "#5fd38a";
    setTimeout(() => { burst(x, y, col, 10, 36); ring(x, y, col, 40, 3); floatText(x, y - 14, s.synergy.bad ? "⚠" : "✦", col, { size: 26 }); }, 250 + k * 150);
    toast(`${s.synergy.bad ? "⚠ Clash" : "✦ Synergy"}: ${s.synergy.desc}`, s.synergy.bad ? "bad" : "syn");
    k++;
  }
  const orbKey = (o: { synergy: { id: string }; a: Target; b: Target }) => `${o.synergy.id}:${o.a.block}-${o.a.level}:${o.b.block}-${o.b.level}`;
  const owas = new Set(economy(before).orbitSynergies.map(orbKey));
  for (const o of economy(after).orbitSynergies) {
    if (owas.has(orbKey(o))) continue;
    toast(`✦ Orbit synergy: ${o.synergy.desc}`, "syn");
    k++;
  }
  if (k) setTimeout(() => (k && activeSynergies(after.blocks).some((s) => s.synergy.bad && !was.has(synKey(s))) ? sfx.bad() : sfx.synergy()), 220);
}

export function logFeedback(before: GameState, after: GameState, withSound: boolean) {
  const old = new Set(before.log ?? []);
  for (const e of after.log ?? []) {
    if (old.has(e)) continue;
    toast(e.text, e.kind);
    if (!withSound) continue;
    if (e.kind === "good") sfx.good();
    else if (e.kind === "bad") { sfx.bad(); shake(5); }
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
  if (!("block" in a)) return;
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
    toast(`🔬 ${TECH_BY_ID[a.id].name}: ${TECH_BY_ID[a.id].desc}`, "good");
    synergyFeedback(before, after);
    return;
  }
  const [x, y] = actionFx(before, after, a);
  moneyFloats(before, after, x, y);
  gainedFeedback(before, after, a.block);
  synergyFeedback(before, after);
  logFeedback(before, after, false);
}

/** The burst, flash and sound for an action taking effect (now, or when its construction finishes). */
function actionFx(before: GameState, after: GameState, a: Exclude<Action, { kind: "research" }>): [number, number] {
  const i = a.block, n = after.blocks.length, b = after.blocks[i];
  let [x, y] = centerOf(i);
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
      burst(x, y, "#8a90a8", 22, 70); shake(3); sfx.demolish();
      break;
    case "deorbit":
      [x, y] = pipAt(i, a.layer);
      burst(x, y, "#8a90a8", 14, 50); sfx.demolish();
      break;
    case "dig": {
      [x, y] = centerOf(i, "deposit");
      const dep = before.blocks[i].deposit;
      burst(x, y, "#a07a50", 26, 85); shake(6); sfx.dig();
      if (dep !== "none") { ring(x, y, DEPOSIT_BY_ID[dep].color, 90, 5); setTimeout(sfx.good, 200); }
      break;
    }
    case "terrain":
      [x, y] = centerOf(i, "terrain");
      flashPath(bandPath(i, "terrain"), TERRAIN_BY_ID[b.terrain].color); burst(x, y, TERRAIN_BY_ID[b.terrain].color, 18); sfx.build();
      break;
    case "scan": {
      [x, y] = centerOf(i, "terrain");
      after.blocks.forEach((bb, j) => { if (bb.vision > before.blocks[j].vision) setTimeout(() => flashPath(bandPath(j, "terrain"), "#7fa8ff"), ringDist(n, i, j) * 90); });
      ring(x, y, "#7fa8ff", 160, 3, 900); sfx.scan();
      break;
    }
    case "survey":
      [x, y] = centerOf(i, "terrain");
      flashPath(bandPath(i, "terrain"), "#7fa8ff"); ring(x, y, "#7fa8ff", 60, 3); sfx.scan();
      floatText(x, y - 20, `${TERRAIN_BY_ID[b.terrain].name} · h${b.height}`, "#cfe0ff", { size: 18 });
      break;
    case "deep": {
      [x, y] = centerOf(i, "deposit");
      const dep = DEPOSIT_BY_ID[b.deposit];
      flashPath(wedge(n, i, DEPOSIT_BAND), dep.color); ring(x, y, dep.color, 70, 4); sfx.scan();
      floatText(x, y - 20, b.deposit === "none" ? "nothing down here" : `${dep.name}!`, b.deposit === "none" ? "#8a90a8" : "#ffd36b", { size: 20 });
      if (b.deposit !== "none") { burst(x, y, dep.color, 14, 40); setTimeout(sfx.good, 250); }
      break;
    }
    case "land":
      ring(x, y, "#fff", 160, 6, 900); setTimeout(() => ring(x, y, "#ffd36b", 220, 4, 1100), 150); setTimeout(() => ring(x, y, "#7fa8ff", 300, 3, 1300), 300);
      burst(x, y, "#ffd36b", 34, 110); shake(10); sfx.land();
      break;
    case "upgrade":
      flashPath(bandPath(i, "district"), "#ffd36b"); burst(x, y, "#ffd36b", 22, 70); ring(x, y, "#ffd36b", 80, 4); sfx.building();
      floatText(x, y - 26, `City level ${b.level}!`, "#ffd36b", { size: 22 });
      break;
  }
  return [x, y];
}

export function tickFeedback(before: GameState, after: GameState) {
  const head = before.queue?.[0];
  if (head && head.left <= 1 && "block" in head.action && after.queue.length < before.queue.length) actionFx(before, after, head.action);
  logFeedback(before, after, true);
  gainedFeedback(before, after);
  synergyFeedback(before, after);
  // the monthly harvest: each working block puffs its main product (thinned out at fast speed)
  if (ui.speed > 1 && after.tick % 3 !== 0) return;
  const eco = economy(after);
  after.blocks.forEach((b, i) => {
    if (!b.district) return;
    let best: Resource | null = null;
    for (const r of RESOURCES) if ((eco.blocks[i].yield[r] ?? 0) > (best ? eco.blocks[i].yield[best] ?? 0 : 0.4)) best = r;
    if (!best) return;
    const [x, y] = xy(bands(b.height).building[1] + 14, ang(after.blocks.length, i));
    floatText(x, y, `+${fmt(eco.blocks[i].yield[best]!)}${RES_SHORT[best]}`, RES_COLOR[best], { size: 14, delay: i * 18, rise: 26 });
  });
}

export function reject(t: Target, why: string) {
  sfx.error(); shake(4);
  const [x, y] = t.level !== undefined ? pipAt(t.block, t.level) : centerOf(t.block);
  floatText(x, y, `✗ ${why.split(/[:;]/)[0]}`, "#ff8b8b", { size: 17 });
  if (t.level === undefined) flashPath(wholePath(t.block), "#ff6b6b");
}

export function checkWin() {
  if (ui.won || !goalReached(ui.state)) return;
  ui.won = true;
  sfx.win();
  toast(`🏆 Goal reached in month ${ui.state.tick}!`, "good", 9000);
  for (let k = 0; k < 6; k++) setTimeout(() => { const a = Math.random() * 6.28; const [x, y] = xy(250 + Math.random() * 150, a); burst(x, y, ["#ffd36b", "#5fd38a", "#7fa8ff"][k % 3], 30, 120); ring(x, y, "#fff", 120); }, k * 260);
}
