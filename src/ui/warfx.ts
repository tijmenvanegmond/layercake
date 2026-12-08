// War juice: turns what changed in a month of war into effects on whatever map is open. Reads two empires, never rules.
import { RIVAL_BY_ID } from "../rules/empire.ts";
import type { Empire, Flight } from "../rules/empire.ts";
import { idxOf, sysOf } from "../rules/galaxy.ts";
import { neighbours } from "../rules/engine.ts";
import { strength } from "../rules/ground.ts";
import { LIFTABLE } from "../rules/engine.ts";
import type { GameState } from "../rules/types.ts";
import { centerOf, wholePath } from "./feedback.ts";
import { banner, burst, flashPath, floatText, ring, sfx, shake } from "./fx.ts";
import { systemXY } from "./galaxy.ts";
import { ui } from "./state.ts";
import { planetPos } from "./system.ts";
import { ang, fmt, ORBIT_R0, xy } from "./util.ts";
import { fleetAnchor, holderColor } from "./war.ts";
import { afterShow, playDrop, playSkirmish } from "./arcade.ts";
import { playBattle } from "./battle.ts";
import type { PodKind } from "./arcade.ts";
import type { Drop } from "../rules/empire.ts";
import type { Warship } from "../rules/war.ts";

const YOU = "#ffd36b";
type Pt = [number, number];
const explode = ([x, y]: Pt, color = "#ffb057", big = 1) => { burst(x, y, "#fff3c4", Math.round(10 * big), 30 * big); burst(x, y, color, Math.round(16 * big), 55 * big); ring(x, y, color, 50 * big, 4); };

/** Where a flight is drawn right now on the open map (null if it isn't on it). */
function flightAt(e: Empire, f: Flight): Pt | null {
  const t = Math.min(1, Math.max(0, (e.month - f.depart) / Math.max(1, f.arrive - f.depart)));
  const a = sysOf(f.from), b = sysOf(f.to);
  if (ui.view === "galaxy") { const p = systemXY(a), q = systemXY(b); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  if (ui.view === "system" && a === ui.at && b === ui.at) { const p = planetPos(idxOf(f.from)), q = planetPos(idxOf(f.to)); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  if (ui.view === "system" && (a === ui.at || b === ui.at)) return planetPos(idxOf(a === ui.at ? f.from : f.to));
  return null;
}
/** Where a system's fleet of `side` (index k in the side list) is drawn on the open map. */
function fleetAt(sideId: string, k: number, s: number): Pt | null {
  if (ui.view === "galaxy") { const [x, y] = systemXY(s), a = -2.3 + k * 1.6; return [x + Math.cos(a) * 30, y + Math.sin(a) * 30]; }
  if (ui.view === "system" && s === ui.at) return fleetAnchor(sideId, s, k);
  return null;
}

export function warFeedback(was: Empire, now: Empire) {
  const sides = [{ id: "player", was: was.warships ?? [], now: now.warships ?? [], fleet: [was.fleet ?? [], now.fleet ?? []] as const },
    ...now.rivals.map((r) => { const o = was.rivals.find((x) => x.id === r.id); return { id: r.id, was: o?.warships ?? [], now: r.warships ?? [], fleet: [o?.fleet ?? [], r.fleet ?? []] as const }; })];
  let booms = 0;
  // warships lost: an explosion where their fleet was
  sides.forEach((sd, k) => {
    const alive = new Set(sd.now.map((w) => w.id));
    const lost = sd.was.filter((w: Warship) => w.to === undefined && !alive.has(w.id));
    for (const [n, w] of lost.entries()) {
      const p = fleetAt(sd.id, k, w.at);
      if (!p) continue;
      setTimeout(() => explode([p[0] + (n % 3) * 8 - 8, p[1] + n * 5], sd.id === "player" ? YOU : RIVAL_BY_ID[sd.id]?.color, 1.1), n * 180);
      booms++;
    }
    // civilian ships caught: a flash where they were, in flight
    const gone = new Set(sd.fleet[1]);
    for (const f of sd.fleet[0]) {
      if (gone.has(f) || f.arrive <= now.month || sd.fleet[1].some((x) => x.hull !== undefined && x.hull === f.hull && x.depart === f.depart)) continue;
      if (f.kind === "troops" && f.arrive <= now.month + 0) continue;
      const p = flightAt(now, f);
      if (!p) continue;
      explode(p, "#ff6b6b", 0.7); floatText(p[0], p[1] - 16, "intercepted", "#ff9b8b", { size: 15 });
      booms++;
    }
  });
  if (booms) { sfx.boom(); shake(Math.min(10, 3 + booms * 2)); }
  // depot raids: sparks over each blockaded depot that lost goods
  const raids = (cols: { planet: number; state: GameState }[], old: { planet: number; state: GameState }[]) => {
    for (const c of cols) {
      const o = old.find((x) => x.planet === c.planet);
      if (!c.state.blockaded || !o) continue;
      const lost = LIFTABLE.reduce((t, k) => t + Math.max(0, o.state.orbitStock[k] - c.state.orbitStock[k]), 0);
      if (lost < 1) continue;
      let p: Pt | null = null;
      if (ui.view === "system" && sysOf(c.planet) === ui.at) p = planetPos(idxOf(c.planet));
      else if (ui.view === "planet" && ui.colony === c.planet) p = xy(ORBIT_R0, ang(8, (now.month * 3) % 8));
      if (!p) continue;
      burst(p[0], p[1], "#ffcf6b", 10, 30); burst(p[0], p[1], "#ff6b6b", 6, 22);
      floatText(p[0], p[1] - 22, `-${fmt(lost)} raided`, "#ff9b8b", { size: 15 });
      sfx.zap();
    }
  };
  raids(now.colonies, was.colonies);
  for (const r of now.rivals) raids(r.colonies, was.rivals.find((x) => x.id === r.id)?.colonies ?? []);
  // your own beachhead: if you're on a map rather than another ring, go and watch it land
  const mine = (now.drops ?? []).find((d) => d.by === "player" && !was.colonies.some((c) => c.planet === d.planet) && now.colonies.some((c) => c.planet === d.planet));
  if (mine && ui.view !== "planet") Object.assign(ui, { colony: mine.planet, at: sysOf(mine.planet), selected: idxOf(mine.planet), view: "planet", pinned: null, menu: null });
  // the ring you are looking at: blocks changing hands, troops landing
  if (ui.view === "planet" && ui.colony !== null) {
    const a = was.colonies.find((c) => c.planet === ui.colony)?.state, b = now.colonies.find((c) => c.planet === ui.colony)?.state;
    const drops = (now.drops ?? []).filter((d) => d.planet === ui.colony);
    const ground = () => { if (b && b.phase === "colony" && (!a || a.phase === "colony")) ringFeedback(a ?? b, b, drops, !a); };
    // a space battle over this planet plays out first, then the landings and the ring
    const fight = (now.battles ?? []).find((x) => x.planet === ui.colony);
    if (fight && b) {
      const count = (l: typeof fight.mine) => { const ships = l.filter((f) => f.block === undefined).length, guns = l.length - ships; return `${ships} ship${ships === 1 ? "" : "s"}${guns ? ` + ${guns} platform${guns === 1 ? "" : "s"}` : ""}`; };
      const title = `<b>Battle in orbit</b> with the ${RIVAL_BY_ID[fight.foe]?.name ?? "enemy"}: ${count(fight.mine)} against ${count(fight.theirs)}`;
      playBattle(fight, b.blocks.length, YOU, holderColor(fight.foe), title, ground);
    } else ground();
  }
  // turning points get a banner
  const seen = new Set(was.news ?? []);
  for (const n of now.news ?? []) {
    if (seen.has(n)) continue;
    const big = /fell|wiped out|conquered|is yours|landed|declared war|Peace with|sue for peace/.test(n.text);
    if (!big) continue;
    afterShow(() => banner(n.text.split(/\. |: accept/)[0], n.kind === "good" ? "#7dffa8" : n.kind === "bad" ? "#ff8b8b" : YOU));
    if (/declared war|fell/.test(n.text)) { sfx.horn(); shake(8); }
  }
}

/** The defender's cities on the ring in view (`owner` is a side id; "player" is you). */
function gunsOf(st: GameState, owner: string) {
  return st.blocks.map((b, i) => (b.district === "city" && (owner === "player" ? b.owned && !b.holder : b.holder === owner) ? i : -1)).filter((i) => i >= 0);
}

/** Blocks on the viewed ring changing hands, troop landings played out (arcade.ts), and the front's monthly fighting. */
function ringFeedback(a: GameState, b: GameState, drops: Drop[], arrived: boolean) {
  const effects: (() => void)[] = [];
  const landedAt = new Set(drops.map((d) => d.block));
  if (!arrived) b.blocks.forEach((x, i) => {
    const was = a.blocks[i];
    if (x.holder && x.holder !== was.holder) {
      const color = holderColor(x.holder);
      const fresh = landedAt.has(i);
      const [cx, cy] = centerOf(i);
      effects.push(() => { flashPath(wholePath(i), color); explode([cx, cy], color, fresh ? 1.4 : 0.9); floatText(cx, cy - 22, fresh ? "landing!" : was.district === "city" ? "city lost!" : "lost", "#ff8b8b", { size: fresh ? 20 : 16 }); shake(fresh ? 9 : 4); if (!fresh) sfx.boom(); });
    } else if (!x.holder && was.holder && x.owned) {
      const [cx, cy] = centerOf(i);
      effects.push(() => { flashPath(wholePath(i), YOU); explode([cx, cy], YOU, 0.9); ring(cx, cy, YOU, 70, 4); floatText(cx, cy - 22, was.district === "city" ? "city taken!" : "taken!", YOU, { size: 18 }); sfx.good(); });
    }
  });
  const rest = () => effects.forEach((f) => f());
  if (!drops.length) {
    rest();
    // the front: if both sides lost troops this month, they traded fire across it
    if (!arrived && strength(b) < strength(a)) {
      const n = b.blocks.length, fronts: [number, number][] = [];
      b.blocks.forEach((x, i) => { if (x.owned && !x.holder) for (const j of neighbours(n, i)) if (b.blocks[j].holder) fronts.push([i, j]); });
      const foe = fronts.length ? b.blocks[fronts[0][1]].holder! : "";
      if (fronts.length) { playSkirmish(fronts, YOU, holderColor(foe)); sfx.zap(); }
    }
    return;
  }
  // a landing: the pods come down first, then whatever it changed on the ring
  const d = drops[0], mine = d.by === "player", color = mine ? YOU : holderColor(d.by);
  sfx.pod();
  const pods: { kind: PodKind; hit: boolean }[] = [];
  const add = (kind: PodKind, n: number, hit: number) => { for (let k = 0; k < n; k++) pods.push({ kind, hit: k < hit }); };
  add("infantry", d.units, d.lostInfantry);
  for (const k of ["armor", "engineer", "commando"] as const) add(k, d.troops[k] ?? 0, d.lostTroops[k] ?? 0);
  const theirs = (i: number) => (d.owner === "player" ? b.blocks[i].owned && !b.blocks[i].holder : b.blocks[i].holder === d.owner);
  const having = (id: string) => b.blocks.map((x, i) => (x.building === id && theirs(i) ? i : -1)).filter((i) => i >= 0);
  const sent = pods.length;
  playDrop({ target: d.block, pods, color, guns: gunsOf(b, d.owner), batteries: having("flak_battery"), domes: having("shield_dome"), mine, done: () => {
    const [cx, cy] = centerOf(d.block), made = sent - d.lost;
    if (made <= 0) { floatText(cx, cy - 30, mine ? "all shot down" : "invasion repelled!", mine ? "#ff8b8b" : YOU, { size: 22 }); if (!mine) sfx.good(); else sfx.bad(); }
    else { explode([cx, cy], color, 1.2); floatText(cx, cy - 30, `${made} of ${sent} landed`, mine ? YOU : "#ff8b8b", { size: 18 }); shake(7); sfx.boom(); }
    rest();
  } });
}
