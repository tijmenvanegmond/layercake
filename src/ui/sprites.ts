// Pixel sprites for orbit: the orbital structures (one per level, growing as they upgrade) and the warship classes.
// Palette strings like the ring art (pixel.ts); each sprite is drawn once to a canvas and used as a data URL in the
// SVG (orbit) or blitted onto the battle canvas (battle.ts). Ships take their side's colour on the `c`/`C` pixels.
import { FREIGHT } from "../rules/data.ts";
import type { Resource } from "../rules/types.ts";

const PAL: Record<string, string> = {
  k: "#161826", m: "#3a3e52", S: "#6e7488", s: "#a4aabb", h: "#d4d8e2", e: "#f2f4fa",
  o: "#e0905a", O: "#a85a30", y: "#ffe066", w: "#ffd060", r: "#ff4848", g: "#90d8ff", G: "#4a8ab8",
  b: "#4a78e0", B: "#2a4890", n: "#58e070", N: "#2e8a44", f: "#ff9a3a", F: "#ffe6a0", p: "#c890ff", t: "#7a5236",
  // goods in containers, as on the depot bar (style.css .sharebar), light and shaded: minerals, food, alloys, jump fuel
  i: "#e8904a", I: "#a85a28", v: "#8fd05a", V: "#4f8a35", u: "#7fa8ff", U: "#4a68b8", z: "#c78bff", Z: "#6a3ab8",
};

/** 16 x 16 art pixels each, drawn at 2x. Level 1 is small; each level adds to it. */
export const ORBITAL_ART: Record<string, string[]> = {
  depot: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "......kkkk......",
    "..kkkkhhsSkkkk..",
    ".kooOkhssSkoOOk.",
    ".kooOkhssSkoOOk.",
    "..kkkkSSSSkkkk..",
    "......kkkk......",
    ".......kk.......",
    "................",
    "................",
    "................",
    "................"],
  depot2: [
    "................",
    "................",
    "................",
    "..kkkk....kkkk..",
    ".kgggk....kbbbk.",
    ".kooOkkkkkkoOOk.",
    ".kooOkhhsSkoOOk.",
    "kkkkkkhssSkkkkkk",
    "koOOkkhssSkkooOk",
    "koOOkkSSSSkkooOk",
    "kkkkkkkkkkkkkkkk",
    ".kooOk.kk.koOOk.",
    ".kkkkk.kk.kkkkk.",
    ".......kk.......",
    "................",
    "................"],
  depot3: [
    ".......kk.......",
    ".......rk.......",
    "..kkkk.kk.kkkk..",
    ".kgggkkhhkkbbbk.",
    ".kooOkkhskkoOOk.",
    "kkkkkkhhsSkkkkkk",
    "koOOkhhssSSkooOk",
    "koOOkhwssSwkooOk",
    "koOOkhhssSSkooOk",
    "kkkkkkSSSSkkkkkk",
    ".kooOkkSSkkoOOk.",
    ".kgggkk..kkbbbk.",
    "..kkkk.kk.kkkk..",
    ".......kk.......",
    ".......yk.......",
    "................"],
  shipyard: [
    "................",
    "................",
    "................",
    "................",
    "..kkkkkkkkkkk...",
    "..kSk..k..kSk...",
    "..kskkkkkkksk...",
    "..kSk.....kSk...",
    "..ksk.kkk.kskk..",
    "..kSkkhsSkkSkyk.",
    "..ksk.kkk.kskk..",
    "..kSk.....kSk...",
    "..kskkkkkkksk...",
    "..kkkkkkkkkkk...",
    "................",
    "................"],
  shipyard2: [
    "................",
    "................",
    "................",
    ".kkkkkkkkkkkkk..",
    ".kSk...k...kSk..",
    ".kskkkkkkkkksk..",
    ".kSk.......kSkk.",
    ".ksk.kkkkk.kskyk",
    ".kSkkhhsSSkkSkk.",
    ".kskkhwwsSkkskyk",
    ".kSk.kkkkk.kSkk.",
    ".kskkkkkkkkksk..",
    ".kSk...k...kSk..",
    ".kkkkkkkkkkkkk..",
    "................",
    "................"],
  shipyard3: [
    "kkkkkkkkkkkkkkk.",
    "kSk...k...k.kSk.",
    "kskkkkkkkkkkksk.",
    "kSk.kkkkk...kSkk",
    "kskkhhsSSkk.kskr",
    "kSk.kkkkk...kSkk",
    "kskkkkkkkkkkksk.",
    "kSk.kkkkkkk.kSkk",
    "kskkhhwwsSSkkskr",
    "kSkkhhsssSSkkSkk",
    "ksk.kkkkkkk.ksk.",
    "kskkkkkkkkkkksk.",
    "kSk...k...k.kSk.",
    "kkkkkkkkkkkkkkk.",
    "................",
    "................"],
  satellite: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    ".......k........",
    "kkkk..kek..kkkk.",
    "kbBkkkhsSkkkbBk.",
    "kbBk..kSk..kbBk.",
    "kkkk...k...kkkk.",
    ".......r........",
    "................",
    "................",
    "................",
    "................"],
  solar: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "................",
    "kkkkkk..kkkkkk..",
    "kbBbBkkkkbBbBk..",
    "kBbBbkhSkBbBbk..",
    "kbBbBkkkkbBbBk..",
    "kkkkkk..kkkkkk..",
    "................",
    "................",
    "................",
    "................",
    "................"],
  solar2: [
    "................",
    "................",
    "................",
    "................",
    "kkkkkkk.kkkkkkk.",
    "kbBbBbk.kbBbBbk.",
    "kBbBbBkkkBbBbBk.",
    "kbBbBbkhkbBbBbk.",
    "kBbBbBkSkBbBbBk.",
    "kbBbBbkkkbBbBbk.",
    "kkkkkkk.kkkkkkk.",
    "................",
    "................",
    "................",
    "................",
    "................"],
  solar3: [
    "................",
    "....kkkkkkk.....",
    "....kbBbBbk.....",
    "....kBbBbBk.....",
    "kkkkkkkkkkkkkkk.",
    "kbBbBbkhkbBbBbk.",
    "kBbBbBkykBbBbBk.",
    "kbBbBbkSkbBbBbk.",
    "kBbBbBkkkBbBbBk.",
    "kkkkkkkkkkkkkkk.",
    "....kbBbBbk.....",
    "....kBbBbBk.....",
    "....kkkkkkk.....",
    "................",
    "................",
    "................"],
  habitat: [
    "................",
    "................",
    "................",
    "................",
    "................",
    ".....kkkkk......",
    "....khhhsSk.....",
    "...khwkkkwSk....",
    "...khk...kSk....",
    "...khwkkkwSk....",
    "....khsssSk.....",
    ".....kkkkk......",
    "................",
    "................",
    "................",
    "................"],
  habitat2: [
    "................",
    "................",
    "................",
    "....kkkkkkk.....",
    "...khhhhsssk....",
    "..khwkkkkkwSk...",
    ".khwk.....kwSk..",
    ".khk..knk..kSk..",
    ".khwk.....kwSk..",
    "..khwkkkkkwSk...",
    "...khssssSSk....",
    "....kkkkkkk.....",
    "................",
    "................",
    "................",
    "................"],
  habitat3: [
    "................",
    "....kkkkkkkk....",
    "..kkhhhhhsssk...",
    ".khwwkkkkkkwSk..",
    "khwk..kkk..kwSk.",
    "khk..kgggk..kSk.",
    "khwk.kgnGk.kwSk.",
    "khk..kgggk..kSk.",
    "khwk..kkk..kwSk.",
    ".khwwkkkkkkwSk..",
    "..kkssssssSSk...",
    "....kkkkkkkk....",
    "................",
    "................",
    "................",
    "................"],
  zero_g: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "......kk........",
    "......kSk.......",
    "....kkkkkkk.....",
    "....ksssSSk.....",
    "....kfFfffk.....",
    "....kSSSmmk.....",
    "....kkkkkkk.....",
    "................",
    "................",
    "................",
    "................"],
  zero_g2: [
    "................",
    "................",
    "................",
    "......kk..kk....",
    "......kSk.kSk...",
    "..kkkkkkkkkkkk..",
    "..ksssssssSSSk..",
    "..kfFffkkfFffk..",
    "..kffffkkffffk..",
    "..kSSSSmmSSmmk..",
    "..kkkkkkkkkkkk..",
    "....kOk..kOk....",
    "....kkk..kkk....",
    "................",
    "................",
    "................"],
  zero_g3: [
    "................",
    "....kk..kk..kk..",
    "....kSk.kSk.kSk.",
    ".kkkkkkkkkkkkkk.",
    ".ksssssssssSSSk.",
    ".kfFffkfFffkffk.",
    ".kffffkffffkffk.",
    ".kFfffkFfffkfFk.",
    ".kSSSSmSSSSmSSk.",
    ".kkkkkkkkkkkkkk.",
    "..kOk.kOk.kOk...",
    "..kOk.kOk.kOk...",
    "..kkk.kkk.kkk...",
    "................",
    "................",
    "................"],
  elevator: [
    "................",
    "................",
    "................",
    "................",
    "................",
    "....kkkkkkk.....",
    "...khhssSSSk....",
    "...kSkkwkkSk....",
    "....kSSSSSk.....",
    "......kSk.......",
    "......kSk.......",
    "......kSk.......",
    "......kSk.......",
    "......kSk.......",
    "......kSk.......",
    "......kSk......."],
  elevator2: [
    "................",
    "................",
    "...kkkkkkkkk....",
    "..khhhsssSSSk...",
    ".kykSkkwkkSkyk..",
    "..kSSSSSSSSSk...",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk....",
    "...kSk...kSk...."],
  defence: [
    "................",
    "................",
    "................",
    "................",
    "................",
    ".......kk.......",
    ".......ks.......",
    ".....kkkskk.....",
    "....khhssSSk....",
    "....khrssrSk....",
    "....kSSSSmmk....",
    ".....kkkkkk.....",
    "................",
    "................",
    "................",
    "................"],
  // a ground gun's shell in low orbit over its military district: a barrel turret on a ring mount
  cannon: [
    "................",
    "................",
    "................",
    "................",
    ".........kk.....",
    "........ksk.....",
    ".......ksk......",
    "......ksk.......",
    "....kkskkk......",
    "...khhssSSk.....",
    "...khrssrSk.....",
    "...kSSSSSSk.....",
    "..kkkkkkkkkk....",
    "..kSmSmSmSmk....",
    "...kkkkkkkk.....",
    "................"],
  cannon2: [
    "................",
    "................",
    "...........kk...",
    "..........ksk...",
    ".........ksk....",
    "...kk...ksk.....",
    "...ksk.ksk......",
    "....kskskk......",
    "....kkskkkk.....",
    "...khhssSSSk....",
    "...khrsssrSk....",
    "...kSSSSSSSk....",
    "..kkkkkkkkkkk...",
    "..kSmSmSmSmSk...",
    "...kkkkkkkkk....",
    "................"],
  defence2: [
    "................",
    "................",
    "................",
    "....kk....kk....",
    "....ks....ks....",
    "..kkkskkkkskkk..",
    ".khhhsssssssSSk.",
    ".khrhsskkssSrSk.",
    ".khhhssk.ksSSSk.",
    ".kSSSSSkkSSSmmk.",
    "..kkkkkkkkkkkk..",
    "......kSSk......",
    ".......kk.......",
    "................",
    "................",
    "................"],
  defence3: [
    ".......kk.......",
    "...kk..ks..kk...",
    "...ks..ks..ks...",
    ".kkkskkkskkkskk.",
    "khhhhsssssssSSSk",
    "khrhhsskkkssSrSk",
    "khhhssk.y.ksSSSk",
    "khrhssk...ksSrSk",
    "kSSSSSSkkkSSSmmk",
    ".kkkkkkkkkkkkkk.",
    "...ks..kk..ks...",
    "...kk.kSSk.kk...",
    "......kSSk......",
    ".......kk.......",
    "................",
    "................"],
};

/** Warships, facing right (toward +x). `c` hull in the side's colour, `C` its shade. */
export const SHIP_ART: Record<string, string[]> = {
  frigate: [
    "..kk......",
    ".kCck.....",
    "fkCcckkk..",
    "FkcccchSkk",
    "fkCcckkk..",
    ".kCck.....",
    "..kk......"],
  cruiser: [
    "...kkkk.........",
    "..kCcccK........",
    ".kCcccckkkkkk...",
    "fkCccsshhsSSkkk.",
    "FkcccswwhhsSSSkk",
    "fkCccsshhsSSkkk.",
    ".kCcccckkkkkk...",
    "..kCcccK........",
    "...kkkk........."],
  // a battleship: a long armoured wedge, three turrets along the spine, a triple engine block and a bridge tower
  battleship: [
    "....kkkkkk............",
    "...kCccccCkkk.........",
    "..kCccckmmmkCkkkk.....",
    "fkkCcckmhsmkcccCCkkk..",
    "FkCccccksskccmskcSSkk.",
    "fkCcccccsshhhhssssSSSk",
    "FkCccccksskccmskcSSkk.",
    "fkkCcckmhsmkcccCCkkk..",
    "..kCccckmmmkCkkkk.....",
    "...kCccccCkkk.........",
    "....kkkkkk............"],
  // the colony ship (flight.ts): the build menu's rocket laid on its side (Tijmen 2026-12-19: "colony ships should look
  // like their old build sprite, everywhere"): white hull, blue porthole, red fins, a band in the side's colour, flame aft
  colony: [
    "..kkk..........",
    ".krrk..........",
    ".krrkkkkkkkk...",
    "fkkkkCheeeeekk.",
    "FfokkCheebgeeek",
    "fkkkkCheeeeekk.",
    ".krrkkkkkkkk...",
    ".krrk..........",
    "..kkk.........."],
  // a troop transport: a boxy hull with a rack of drop pods underneath
  transport: [
    "..kkkkkkkk..",
    ".kCcccccccK.",
    "fkcsssssscCk",
    "FkcshhhhscCk",
    "fkcsssssscCk",
    ".kCcccccccK.",
    "..koOkoOko..",
    "...k..k..k.."],
  // a survey drone (probes.ts): a tiny probe with a sensor dish up front and two solar paddles
  probe: [
    ".gg..kk..",
    "kGGkkCck.",
    ".k.kchhgk",
    "kGGkkCck.",
    ".gg..kk.."],
  // a survey ship (it charts whole systems): a slim scout with a big dish on its nose
  survey: [
    "......kk..",
    "..kkkkgGk.",
    "fkCcchhgGk",
    "..kkkkgGk.",
    "......kk.."],
};

/** The freighter classes (data.ts HULLS), facing right: box trains, a spine in the side's colour with racks of containers
 *  (`X`/`x`) along it (Tijmen 2026-12-24, picked from three looks: "I like C, with the change that they show freight type
 *  colors on their little containers", then "25 per, 4,6,8,12 haulers?"): 4, 6, 8 and 12 containers, one per
 *  FREIGHT.container of the hold; the third with big engine pods, the last plated all round. */
const FREIGHTER_ROWS: Record<string, string[]> = {
  freighter: [
    ".kkkkkkkk.....",
    ".kXXkXXk......",
    "fkXxkXxkkkkk..",
    "FkcCcCckhhbSk.",
    "fkXxkXxkkkkk..",
    ".kXXkXXk......",
    ".kkkkkkkk....."],
  bulk: [
    ".kkkkkkkkkkk.....",
    ".kXXkXXkXXk......",
    "fkXxkXxkXxkkkkk..",
    "Fkkkkkkkkkkkhhbk.",
    "FkcCcCcCcCkkhhbSk",
    "Fkkkkkkkkkkkhhbk.",
    "fkXxkXxkXxkkkkk..",
    ".kXXkXXkXXk......",
    ".kkkkkkkkkkk....."],
  clipper: [
    "kkk....................",
    "kSsk.kkkkkkkkkkkkk.....",
    "fkSk.kXXkXXkXXkXXk.....",
    "FFkkkkXxkXxkXxkXxkkkk..",
    "fFkcCcCcCcCcCcCcCkhbbkk",
    "FFkkkkXxkXxkXxkXxkkkk..",
    "fkSk.kXXkXXkXXkXXk.....",
    "kSsk.kkkkkkkkkkkkk.....",
    "kkk...................."],
  ironclad: [
    ".kkkkkkkkkkkkkkkkk......",
    "kSsssSsssSsssSsssSkk....",
    "kkkkkkkkkkkkkkkkkkkSk...",
    "fkXXkXXkXXkXXkXXkXXkSkk.",
    "FkXxkXxkXxkXxkXxkXxkhhSk",
    "FFkcCcCcCcCcCcCcCcCkhbbk",
    "FkXxkXxkXxkXxkXxkXxkhhSk",
    "fkXXkXXkXXkXXkXXkXXkSkk.",
    "kkkkkkkkkkkkkkkkkkkSk...",
    "kSsssSsssSsssSsssSkk....",
    ".kkkkkkkkkkkkkkkkk......"],
};
const GOODS: Partial<Record<Resource, string>> = { minerals: "iI", food: "vV", alloys: "uU", fuel: "zZ" };
/** A freighter's art with one container (FREIGHT.container goods) in the colour of its cargo for each it has aboard,
 *  filled from the cab back, the rest of its racks empty. "mixed": some of each, for cards. */
export function freighterRows(cls: string, cargo: Resource | "mixed" | null = null, amount = 0): string[] {
  const rows = FREIGHTER_ROWS[cls] ?? FREIGHTER_ROWS.freighter;
  // where each pair of containers starts, from the cab back
  const cols = [...new Set(rows.flatMap((r) => [...r.matchAll(/X[Xx]/g)].map((m) => m.index)))].sort((a, b) => b - a);
  const filled = Math.ceil(amount / FREIGHT.container), mix = Object.values(GOODS);
  return rows.map((r, y) => r.replace(/X[Xx]/g, (m, x: number) => {
    const n = 2 * cols.indexOf(x) + (y > rows.length / 2 ? 1 : 0), pal = cargo === "mixed" ? mix[n % mix.length] : cargo && n < filled ? GOODS[cargo] : undefined;
    return pal ? [...m].map((ch) => pal[ch === "X" ? 0 : 1]).join("") : "mm";
  }));
}
for (const cls of Object.keys(FREIGHTER_ROWS)) SHIP_ART[cls] = freighterRows(cls, "mixed");

/** A mining ship, facing right: a stubby hauler with an open ore hold amidships (`x`), a stripe of its side's colour
 *  down the spine, a glass cab and a pair of grab claws out front, two engine bells at the back. */
const MINER_ROWS = [
  "...kkkkkk.......",
  "..kSssssSk...kk.",
  ".kSxxxxxxSk.kSsk",
  "fkSxxxxxxSkkhk.k",
  "FkccccccccSgGk..",
  "FkccccccccSGgk..",
  "fkSxxxxxxSkkhk.k",
  ".kSxxxxxxSk.kSsk",
  "..kSssssSk...kk.",
  "...kkkkkk......."];
const ORE = "oOyoOoyO";
/** The mining ship's art, its hold empty (dark) or heaped with ore. */
export const minerRows = (loaded: boolean): string[] =>
  MINER_ROWS.map((r, y) => [...r].map((ch, x) => (ch === "x" ? (loaded ? ORE[(x * 3 + y * 5) % ORE.length] : "m") : ch)).join(""));

SHIP_ART.miner = minerRows(false);

/** Wrecks for debris fields: a broken-off bow, a gutted mid-section and a twisted spar, grey with rust and burn marks. */
export const WRECK_ART: string[][] = [
  ["..kk....",
   ".kSsk...",
   "kSmsOk.k",
   "kSsmok.k",
   ".kSOk.k.",
   "..kk...."],
  [".k..kk.",
   "kSkkSOk",
   "kmOssmk",
   "kSmoSk.",
   ".kk.kk."],
  ["k......",
   "kSk....",
   ".kOsk..",
   "...kSOk",
   ".....kk"],
];

const shade = (hex: string, f: number) => `#${[1, 3, 5].map((k) => Math.round(Math.min(255, parseInt(hex.slice(k, k + 2), 16) * f)).toString(16).padStart(2, "0")).join("")}`;
const cache = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

/** A sprite as a canvas (1 px per art pixel), `color` filling the c/C pixels, mirrored if `flip`. */
export function spriteCanvas(rows: string[], color = "#ffd36b", flip = false, tint?: string): HTMLCanvasElement {
  const key = `${rows.join("|")}:${color}:${flip}:${tint}`;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement("canvas");
  c.width = Math.max(...rows.map((r) => r.length)); c.height = rows.length;
  const g = c.getContext("2d")!;
  const pal: Record<string, string> = { ...PAL, c: color, C: shade(color, 0.6), K: shade(color, 0.35) };
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    const col = pal[ch];
    if (!col || ch === ".") return;
    g.fillStyle = tint ?? col; g.fillRect(flip ? c!.width - 1 - x : x, y, 1, 1);
  }));
  cache.set(key, c);
  return c;
}
/** The same sprite as a data URL (for an SVG <image>). */
export function spriteUrl(rows: string[], color?: string, flip = false): string {
  const key = `${rows.join("|")}:${color}:${flip}`;
  let u = urls.get(key);
  if (!u) { u = spriteCanvas(rows, color, flip).toDataURL(); urls.set(key, u); }
  return u;
}
