// Ground units as pixel art, one family at one scale (Tijmen 2026-12-24): the sprites that stand on the ring (pixel.ts
// draws them, war.ts armyOnRing says who stands where), the same sprites as pictures on the recruit cards and in the
// troop rows, and those cards. The rules are ../rules/ground.ts (recruit, TROOPS).
import { RECRUIT, TROOPS } from "../rules/data.ts";
import { checkRecruit, recruitPops, recruitSite, recruitSize, TROOP_BY_ID, trainingOn, unitLock, unlockedBy } from "../rules/ground.ts";
import type { GameState, Resource, TroopDef, Troops, UnitId } from "../rules/types.ts";
import { esc } from "./esc.ts";
import { RES_SHORT } from "./util.ts";

export const YOU = "#ffd36b";
/** What a unit is doing: it shows other frames standing, marching and firing. */
export type Act = "idle" | "walk" | "fire";
type Art = Record<Act, string[][]>;

// Letters: h c d the side's colour (lit, plain, shaded), k dark metal, g grey metal, s steel, n skin, o orange work gear,
// v visor glass, f muzzle flash. All face up the ring (+x); the bottom row stands on the ground.
const person = (head: string, face: string, chest: string, waist: string): Art => {
  const top = [head, face, chest, waist];
  return {
    idle: [[...top, ".kk..", ".k.k."]],
    walk: [[...top, ".kk..", "k..k."], [...top, ".kk..", ".kk.."], [...top, ".kkk.", ".k..."], [...top, ".kk..", ".kk.."]],
    fire: [[...top, ".kk..", "k..k."], [head, face, chest.replace(/s$/, "f"), waist, ".kk..", "k..k."]],
  };
};
const TANK = [
  "...hhh.......",
  "..hccccgsssss",
  "...kkkkkk....",
  ".hhhhhhhhhhh.",
  "hccdccdccdcdd",
];
const tank = (tracks: string, top = TANK) => [...top, ...[tracks, ".kkkkkkkkkkk."]];
const T0 = "kgkkgkkgkkgkk", T1 = "kkgkkgkkgkkgk", T2 = "kkkgkkgkkgkkk";
// the gun runs back into the turret as it fires
const TANK_FIRE = [TANK[0], "..hccccgsssff", TANK[2], TANK[3], TANK[4]];
const GUN = [
  "........ss",
  "......sss.",
  "..hhsss...",
  "..hcgg....",
  ".dccckk...",
  "gg.kgk....",
  "....k.....",
];
const GUN_FIRE = [
  "........ff",
  ".....ssf..",
  ".hhsss....",
  ".hcgg.....",
  "dccckk....",
  "g..kgk....",
  "....k.....",
];
// the mech, a Strider (Tijmen 2026-12-24 picked "A hunter"): a low lunging cockpit, a
// missile rack on its back, a long gun at the nose, on two legs stamped under it at their place in the stride
const HULL = [
  "....................",
  ".kkkkkk.............",
  ".gkgkgksss..........",
  ".kkkkkkkhhh.........",
  "...kkhhhcccch.......",
  "..hhhccccckvvvk.....",
  ".hcccccccckvvvvk....",
  ".dccckccccckkkkcc...",
  ".ddcckkcccccccccd...",
  "..dddkkkddddddd.ssss",
  "....kkkkkkkggggkkkk.",
  "......gggkk....ss...",
];
const HULL_FIRE = [HULL[0], HULL[1], ".gkgkgkssf..........", ...HULL.slice(3, 8), ".ddcckkcccccccccd..f", "..dddkkkddddddd.ssff", "....kkkkkkkggggkkkkf", HULL[11]];
// knee at the back, shin and claw reaching forward (Tijmen: "legs should bend the other way though")
const LEG = ["..hcck.", ".hccck.", "hccck..", "dcgk...", "gkg....", "kgk....", ".ggk...", "..ggk..", "..hcck.", ".hccccc", ".kgkkgk"];
/** The hull over two legs, each [x, how far off the ground]. */
const mech = (legs: [number, number][], hull = HULL, leg = LEG): string[] => {
  const top = hull.length - 1, g = [...hull, ...leg.slice(1).map(() => ".".repeat(hull[0].length))].map((r) => [...r]);
  for (const [x, up] of legs) leg.forEach((row, r) => [...row].forEach((ch, c) => { if (ch !== ".") g[top + r - up][x + c] = ch; }));
  return g.map((r) => r.join(""));
};
/** The mech down on its knees as it lands. */
export const MECH_CROUCH = mech([[0, 0], [11, 0]], HULL, [...LEG.slice(0, 4), ...LEG.slice(7)]);
export const UNIT_ART: Record<UnitId, Art> = {
  infantry: person(".hh..", ".hn..", "dccgs", "dcc.."),
  engineer: person(".oo..", ".ono.", "gocgg", "gooc."),
  commando: person(".kk..", ".kvv.", "ckkgs", ".kk.."),
  artillery: { idle: [GUN], walk: [GUN], fire: [GUN, GUN_FIRE, GUN, GUN] },
  armor: { idle: [tank(T0)], walk: [tank(T0), tank(T1), tank(T2)], fire: [tank(T0), tank(T0, TANK_FIRE)] },
  mech: { idle: [mech([[1, 0], [10, 0]])], walk: [mech([[0, 0], [11, 0]]), mech([[3, 1], [9, 0]]), mech([[5, 0], [7, 0]]), mech([[2, 0], [10, 1]])], fire: [mech([[0, 0], [11, 0]]), mech([[0, 0], [11, 0]], HULL_FIRE)] },
};
/** The big ones: one to a block, the crowd stands round it. */
export const HEAVY: UnitId[] = ["mech", "armor", "artillery"];
export const isHeavy = (k: UnitId) => HEAVY.includes(k);

const hex = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
/** `c` made lighter (k > 1, toward white) or darker (k < 1). */
const tint = (c: string, k: number) => "#" + hex(c).map((v) => Math.round(k >= 1 ? v + (255 - v) * (k - 1) : v * k).toString(16).padStart(2, "0")).join("");
const palettes = new Map<string, Record<string, string>>();
/** The sprite letters' colours for a side. */
export function unitPalette(color: string): Record<string, string> {
  let p = palettes.get(color);
  if (!p) palettes.set(color, p = { h: tint(color, 1.45), c: color, d: tint(color, 0.62), k: "#3a4054", g: "#747c92", s: "#c4c8d4", n: "#e8b890", o: "#ff8a2a", v: "#7ae8ff", f: "#fff0a0" });
  return p;
}
/** The dark line round every unit, so it stands out from ground and buildings. */
export const UNIT_EDGE = "#12141c";
/** Draw a frame through `put(x, y)` (y up from the ground), outline first; `flip` faces it the other way. */
export function drawUnit(rows: string[], color: string, flip: boolean, put: (x: number, y: number, col: string) => void) {
  const p = unitPalette(color), w = rows[0].length, h = rows.length, at = (r: number, c: number) => rows[r]?.[c] ?? ".";
  const X = (c: number) => (flip ? w - 1 - c : c);
  for (let r = -1; r < h; r++) for (let c = -1; c <= w; c++)
    if (at(r, c) === "." && (at(r + 1, c) !== "." || at(r - 1, c) !== "." || at(r, c - 1) !== "." || at(r, c + 1) !== ".")) put(X(c), h - 1 - r, UNIT_EDGE);
  rows.forEach((line, r) => { for (let c = 0; c < w; c++) if (line[c] !== ".") put(X(c), h - 1 - r, p[line[c]]); });
}
const pics = new Map<string, string>();
/** A unit's picture (its standing frame) as an <img>, `zoom` screen pixels to an art pixel. */
export function unitImg(kind: UnitId, zoom = 2, color = YOU): string {
  const rows = UNIT_ART[kind].idle[0], w = rows[0].length + 2, h = rows.length + 1, key = `${kind}:${color}`;
  let url = pics.get(key);
  if (!url) {
    const cv = document.createElement("canvas"), g = cv.getContext("2d")!;
    cv.width = w; cv.height = h;
    drawUnit(rows, color, false, (x, y, col) => { g.fillStyle = col; g.fillRect(x + 1, h - 1 - y, 1, 1); });
    pics.set(key, url = cv.toDataURL());
  }
  return `<img class="unit" src="${url}" width="${w * zoom}" height="${h * zoom}" alt="">`;
}

const ORDER = TROOPS.map((t) => t.id);
const counts = (x: { units?: number; troops?: Troops }): [UnitId, number][] =>
  ORDER.map((k): [UnitId, number] => [k, k === "infantry" ? Math.floor(x.units ?? 0) : x.troops?.[k] ?? 0]).filter(([, n]) => n > 0);
/** "8 infantry, 2 tanks, 1 mech" */
export const unitText = (x: { units?: number; troops?: Troops }) => counts(x).map(([k, n]) => `${n} ${nameOf(k, n)}`).join(", ") || "nobody";
const nameOf = (k: UnitId, n: number) => { const s = TROOP_BY_ID[k].name.toLowerCase(); return n === 1 ? s.replace(/s$/, "") : k === "mech" ? "mechs" : s; };
/** Who is in a stack, a garrison or aboard: a little picture and a number for each kind. */
export const unitChips = (x: { units?: number; troops?: Troops }) => `<span class="uchips">${counts(x).map(([k, n]) =>
  `<span class="uchip" title="${n} ${nameOf(k, n)}. ${esc(TROOP_BY_ID[k].desc)}">${unitImg(k, k === "mech" ? 1 : 2)}${n}</span>`).join("")}</span>`;

const costText = (t: TroopDef) => Object.entries(t.recruit.cost).map(([r, v]) => `<span>${v}${RES_SHORT[r as Resource]}</span>`).join("");
/** The recruit cards: one per kind of unit, ordered on block `block` (left out: wherever it is ready soonest), and the line
 *  of orders in training. "" where the colony has nowhere to recruit. */
export function recruitCards(planet: number, s: GameState): string {
  const at = recruitSite(s);
  if (at < 0) return "";
  const b = s.blocks[at];
  const cards = TROOPS.map((t) => {
    const lock = unitLock(s, t.id), why = checkRecruit(s, at, t.id), n = recruitSize(s, b, t.id), by = unlockedBy(t.id);
    const tip = `${t.name}: ${t.desc}. Strength ${t.power} each${t.seats > 1 ? `, ${t.seats} seats on a transport` : ""}. ${recruitPops(s, b, t.id)} pops, ${t.recruit.months} months, on block ${at + 1}${by && !lock ? ` (${by.name})` : ""}${why ? `. ✗ ${why}` : ""}`;
    return `<button class="rcard${why ? " off" : ""}${lock ? " locked" : ""}" data-recruit="${planet}:${at}:${t.id}" title="${esc(tip)}"><span class="rpic">${unitImg(t.id, t.id === "mech" ? 2 : isHeavy(t.id) ? 3 : 4)}</span>`
      + `<b>${t.name}${n > 1 ? ` ×${n}` : ""}</b><span class="rcost">${lock ? `🔒 ${lock.replace(/^(Build a|Research) /, "")}` : `${costText(t)}<span>⏱${t.recruit.months}</span>`}</span></button>`;
  }).join("");
  const lines = [...new Set((s.training ?? []).map((t) => t.block))].map((i) => trainingOn(s, i).map((t, k) =>
    `<button class="rjob${k ? " wait" : ""}" data-unrecruit="${planet}:${i}:${k}" title="${k ? "Next in line" : t.left ? `Ready in ${t.left} months` : "Waiting for pops to draft"} on block ${i + 1} (${trainingOn(s, i).length} of ${RECRUIT.queue}). Click to call it off: the goods come back">${unitImg(t.unit, 1)}${k ? "" : `⏳${t.left}`} ✕</button>`).join("")).join("");
  return `<div class="rcards">${cards}</div>${lines ? `<div class="rline">${lines}</div>` : ""}`;
}
