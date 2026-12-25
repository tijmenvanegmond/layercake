// Pixel-art ring: every block is a 16-pixel-wide column of a flat strip (x = around the ring, y = outward),
// drawn with little palette sprites, then bent round the planet with nearest-neighbour sampling, so each art
// pixel becomes a crisp curved tile. The canvas sits under the SVG ring, which keeps the hit areas, outlines,
// synergy arcs and orbit. Animation frames tick 6 times a second of unpaused play; each block animates in its own short
// bursts (blockFrame), so the ring never moves all at once.
import { BUILDING_BY_ID, buildingsOn, DISTRICT_BY_ID, FOCUS_BY_ID, isLandingSite, isTap, levelOf, maxLevelOf, SLOTS, slotsOf, TERRAIN_BY_ID } from "../rules/engine.ts";
import type { Block, Climate } from "../rules/types.ts";
import { bandAt, sealOf } from "../rules/climate.ts";
import { CLIFF } from "../rules/data.ts";
import { ui } from "./state.ts";
import { $, svg } from "./util.ts";
import { cropTo } from "./cam.ts";
import type { Crop } from "./cam.ts";
import { ringDetail, ringInView } from "./camera.ts";
import { makeWarp, TILE, warpGeo } from "./warp.ts";
import type { Warp } from "./warp.ts";
import type { Soldier } from "./war.ts";
import { drawUnit, isHeavy, tint, UNIT_ART } from "./units.ts";
import type { Glow } from "./links.ts";

export { TILE };
export const H = 48, R0 = 150, R1 = 390;
const ROW = (R1 - R0) / H;
const FPS = 6;
/** Ground top radius for a height, matching the SVG bands (util.bands). */
const top = (h: number) => 214 + 16 * h;
/** Surface row: the first row of air above the ground. */
export const surfaceRow = (h: number) => Math.round((top(h) - R0) / ROW) - 1;
const hash = (k: number) => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ------------------------------------------------------------------ palette
const P = {
  rock1: "#8a6a50", rock2: "#7a5c46", rock3: "#5e4636", clay: "#a8784e", deep1: "#5a4a5e", deep2: "#4a3c50", dep: "#2c2638", fog: "#262a40", fog2: "#2e3350",
  ore: "#e0905a", cry: "#c890ff", oil: "#14121a",
  plains: "#b8a060", plains2: "#8e7a48", fertile: "#6aa844", fertile2: "#4a7a30", mountain: "#9a90a0", mountain2: "#6e6678",
  water: "#3a80c8", water2: "#2a5c98", foam: "#a8d8ff", ore_t: "#b0603e", ore2: "#80483a", geo: "#d0802e", geothermal2: "#8a5028",
  volcano: "#6a3a2e", volcano2: "#4a2a24", jungle: "#3a7a38", jungle2: "#2a5a2a", ice: "#d8eef8", ice2: "#a0c8e0", seabed: "#c8b888", seabed2: "#9a8a62",
  salt_flat: "#e4dcc8", salt_flat2: "#b4aa94", swamp: "#4e6034", swamp2: "#2e4a3a",
  crater: "#7a6a58", crater2: "#5a4c40", ruins: "#a89a78", ruins2: "#7a6c58",
  toxic_marsh: "#6a7a24", toxic_marsh2: "#3e4a1c", tox: "#b8e030", tox2: "#7aa020", crystal_spires: "#8a78a8", crystal_spires2: "#5e4e78",
  chasm: "#2a2234", chasm2: "#3a3048", wreck: "#8a7a64", wreck2: "#6a5c4c", hull: "#8a90a0", hull2: "#5a6070",
  wall: "#d8d0c0", wall2: "#b0a898", wall3: "#c4c8d4", win: "#3a4a78", lit: "#ffd060", red: "#ff4848", green: "#58e070", off: "#2a2a3a",
  roof: "#a84432", roof2: "#7a2e24", silo: "#e0d8c0", steel: "#b8bcc8", steel2: "#7c8090", dark: "#4a4e5c", brick: "#b8503a", brick2: "#883828",
  smoke: "#c8ccd6", steam: "#eef0f6", ash: "#6a6070", lava: "#ff7a2a", lava2: "#ffd060", glass: "#90d8ff", glass2: "#4a8ab8",
  leaf: "#3a8a48", leaf2: "#5aa858", leaf3: "#246030", trunk: "#5a3c24", wood: "#8a6040",
  crop: "#8ad050", crop2: "#5a9a34", wheat: "#d8c060", blue: "#4a78e0", blue2: "#2a4890", cone: "#5a3028", cone2: "#8a4a38",
  crack: "#3a1420", crust: "#2a1c28", ember: "#ff6a2a", seam: "#3e3248", seam2: "#463a52", pebble: "#b0906c",
  ore2d: "#a85a30", oreHi: "#ffc880", cryHi: "#f0e0ff", sheen: "#4a4a6a",
  white: "#e0e4ec", grey: "#a8acb8", cell: "#5a6478", ore_pile: "#7a6e84",
  hatch: "#7a2834", jfuel: "#6a3ab8", soot: "#3a3440", rubble: "#7e7468", rubble2: "#5a524c", scaff: "#e0b040",
};

/** Sprite letters. Upper-case-ish specials: W window (lit at night), Y warm light, c glass; ALT letters swap colour each frame. */
const PAL: Record<string, string> = {
  w: P.wall, v: P.wall3, u: P.wall2, r: P.roof, R: P.roof2, o: P.silo, s: P.steel, S: P.steel2, k: P.dark, b: P.brick, B: P.brick2,
  g: P.crop, G: P.crop2, y: P.wheat, p: P.blue, P: P.blue2, l: P.leaf, d: P.leaf3, m: P.trunk, i: P.wood, e: P.white, h: P.grey,
  x: P.ore_pile, q: P.ore, O: P.oil, Z: P.crystal_spires, t: P.cell, n: P.mountain, N: P.mountain2, f: P.jfuel,
};
const GLOW: Record<string, string> = { Y: P.lit, c: P.glass, z: P.cry };
const ALT: Record<string, [string, string]> = {
  L: [P.red, P.off], E: [P.green, P.off], F: [P.lava, P.lava2], a: [P.crop, P.crop2], j: [P.glass, P.glass2],
  K: [P.dark, P.steel2], J: [P.steel2, P.dark], A: [P.lava2, P.off],
};

/** `frames`: other row sets the sprite cycles through on the ambient clock (rows = the first). */
/** `spin`: the frames turn faster the higher the block stands (a wind turbine in the wind). */
type Sprite = { rows: string[]; smoke?: [number, number, string][]; frames?: string[][]; spin?: boolean };
/** A wind turbine: three white blades round the nacelle (one up, then one down: a third of a turn each), on a tall mast. */
const TURBINE = [
  ["..e..", "..e..", "..S..", ".e.e.", "e.h.e", "..h..", "..h..", "..h..", "..h..", ".hhh."],
  ["e...e", ".e.e.", "..S..", "..e..", "..e..", "..h..", "..h..", "..h..", "..h..", ".hhh."],
];
/** An oil pumpjack: the beam nods on its post, horse head left, counterweight right, crude at the wellhead. */
const PUMPJACK = [
  ["kk...", "krr..", "k.rrr", "O.S.k", "O.S.k", "kkkkk"],
  [".....", "krrrr", "k.S.k", "O.S.k", "OS.S.", "kkkkk"],
  ["...rr", "..rrk", "krr.k", "k.S..", "OS.S.", "kkkkk"],
  [".....", "krrrr", "k.S.k", "O.S.k", "OS.S.", "kkkkk"],
];
/** A crystal harvester: a gantry over a cluster of crystal, its cutter running along the beam. */
const HARVESTER = [
  ["sssss", "sk..s", "sj..s", "S.z.S", "SzZ.S", "SzZzS", "kkkkk"],
  ["sssss", "s..ks", "s..js", "S.z.S", "SzZ.S", "SzZzS", "kkkkk"],
];
const COMPOUND = ["kkkskkkk", "kShYhShk", "SSSkkSSS"];
const RADAR = [
  ["h......L", "hh..e..s", ".hhs...s", "..hhh..s", "...s...s"],
  ["..hhh..L", ".hhehh.s", "..hhh..s", "...s...s", "...s...s"],
  ["......hL", "..e..hhs", "...shh.s", "..hhh..s", "...s...s"],
  ["...h...L", "...h...s", "..ehs..s", "...h...s", "...s...s"],
];
/** Districts: 8 wide. Buildings: 5 wide. Bottom row stands on the ground. */
const DISTRICT: Record<string, Sprite> = {
  farm: { rows: [
    "......S.",
    ".....ooo",
    "..R..ouo",
    ".RrR.ouo",
    "RrrrRouo",
    ".wYw.ouo",
    "awiwaouo"] },
  mine: { rows: [
    ".KJK....",
    ".S.S....",
    ".SsS....",
    ".S.S....",
    "S.s.S...",
    "S.s.S.x.",
    "S.s.Sxqx",
    "SiiiSxxx"] },
  energy: { rows: [
    "......L.",
    ".eeh..s.",
    ".eeh.sss",
    "..eh..s.",
    "..eh..s.",
    ".eeh..s.",
    ".eeeh.s.",
    "eeeeh.s.",
    "eeeeh.ss"], smoke: [[2, 9, "steam"]] },
  industry: { rows: [
    "....B..B",
    "....B..B",
    "b...B..B",
    "bb.bBbbB",
    "bbbbbbbb",
    "bYbbYbbY",
    "bbbbbbbb",
    "bbiibbbb"], smoke: [[4, 8, "smoke"], [7, 8, "smoke"]] },
  // a walled compound under a radar dish that sweeps round (left, facing you, right, edge on), beacon on its own mast
  military: { rows: [...RADAR[0], ...COMPOUND], frames: RADAR.map((top) => [...top, ...COMPOUND]) },
};
/** Districts shut in against the climate (climate.ts sealOf): a buried city's domes, and greenhouses. */
const SEALED: Record<"buried" | "glass", Sprite> = {
  buried: { rows: ["..eeee..", ".ehhhhS.", "ehWhhWhS", "hhhhhhhS", "SkSkSkSk"] },
  glass: { rows: ["..eeeee.", ".eccccce", "eccccccc", "eagagage", "egagagae", "SSSSSSSS"] },
};
/** Floors under a buried city on ground `s` rows high: one more per level, never down into the deposit seam. */
const buriedFloors = (level: number, s: number) => Math.max(1, Math.min(4, level + 1, Math.floor((s - 10) / 2)));
const BUILDING: Record<string, Sprite> = {
  observatory: { rows: ["..s..", ".vvv.", "vvSvv", "vvvvv", ".uWu.", ".uuu."] },
  spaceport: { rows: ["..e..", ".eee.", ".ePe.", ".eee.", ".eee.", "seees", "s.F.s", "sssss"] },
  lab: { rows: [".j.j.", "vvvvv", "vcvcv", "vvvvv", "vcvcv", "vvivv"] },
  park: { rows: [".ll..", "lldl.", "lldll", ".m.dl", ".m..m", "aGaGa"] },
  foundry: { rows: ["B...B", "B...B", "BuuuB", "uFFFu", "uuFuu", "uuuuu"], smoke: [[0, 6, "smoke"]] },
  recycler: { rows: ["..E..", ".GgG.", "GgGgG", "GgGgG", "tGGGt"] },
  purifier: { rows: [".vvv.", "vcccv", "vcjcv", "vcccv", ".v.v.", ".v.v."] },
  smelter: { rows: ["...B.", "...B.", "bb.B.", "bbbbb", "bFFbb", "bbbbb"], smoke: [[3, 6, "smoke"]] },
  battery: { rows: ["E.E.E", "t.t.t", "t.t.t", "t.t.t", "sssss"] },
  hydroponics: { rows: [".ccc.", "cclcc", "cldlc", "sssss"] },
  refinery: { rows: ["....A", "....F", "....s", ".oo.s", "oooos", "oooos", "sSsSs"] },
  // a pressure ball of violet fuel between two columns
  fuel_refinery: { rows: ["k...k", "k.f.k", "kfzfk", "kzffk", "k.f.k", "sssss", "kAkAk"], smoke: [[0, 7, "steam"]] },
  oil_rig: { rows: PUMPJACK[0], frames: PUMPJACK },
  crystal_harvester: { rows: HARVESTER[0], frames: HARVESTER },
  wind_turbine: { rows: TURBINE[0], frames: TURBINE, spin: true },
  power_plant: { rows: ["..e..", ".eee.", "vvvvv", "vYvYv", "vvvvv"], smoke: [[2, 5, "steam"]] },
  // two tilted mirrors throwing the sun at a hot receiver between them
  sun_mirrors: { rows: ["..A..", "..A..", "c.s.c", "ecsce", ".eSe.", "s.S.s", "sSSSs"] },
  // a round furnace under a big burning lens
  solar_furnace: { rows: [".ccc.", "cYYYc", "..Y..", "..Y..", "bAFAb", "bFFFb", "BbbbB"], smoke: [[0, 5, "smoke"]] },
  // a frosted tower of cold computers, its status lights running
  cryo_lab: { rows: ["..j..", ".eee.", "eccce", "eLcEe", "eccce", "eEcLe", "eccce", "hSSSh"] },
  vertical_farm: { rows: [".vvv.", ".lgl.", ".vvv.", ".gla.", ".vvv.", ".lgl.", ".vvv.", ".viv."] },
  // a turbine hall on piles, its rotors turning in the tide
  tidal: { rows: ["..L..", ".sss.", "sYsYs", "sssss", "S.S.S", "SjSjS"] },
  // a drill derrick over the bore, lava pumping up its middle, a hot beacon on top
  core_tap: { rows: ["..A..", "..s..", ".sFs.", ".sFs.", "s.F.s", "sSFSs", "SSFSS", "kFFFk"], smoke: [[0, 4, "steam"]] },
  // defences and barracks
  flak_battery: { rows: ["S...S", ".S.S.", "..k..", ".kkk.", "SkLkS", "SSSSS"] },
  bunker: { rows: [".NNN.", "NNNNN", "NkkkN", "NNNNN"] },
  rocket_battery: { rows: ["e...e", "s..s.", ".ss..", "SkkkS", "SkLkS", "SSSSS"] },
  plasma_battery: { rows: ["..j..", "..j..", ".sjs.", "s.c.s", "SkckS", "SSSSS"] },
  shield_dome: { rows: [".jjj.", "j...j", "j.s.j", "jsssj", "SSSSS"] },
  barracks: { rows: ["....r", "...rr", "rrrrr", "wWwWw", "wwiww"] },
  war_factory: { rows: ["B..B.", "B..B.", "BBBBB", "bkkkb", "bkkkb", "bbbbb"], smoke: [[0, 6, "smoke"]] },
  commando_school: { rows: ["..E..", "..s..", "kkkkk", "kWkWk", "kkikk"] },
  artillery_park: { rows: ["....s", "...s.", "..s..", ".SkS.", "SkLkS", "SSSSS"] },
};

// ------------------------------------------------------------------ strip drawing (into an RGBA buffer)
const rgbCache = new Map<string, [number, number, number]>();
const rgb = (c: string) => { let v = rgbCache.get(c); if (!v) { v = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) as [number, number, number]; rgbCache.set(c, v); } return v; };
const NIGHT = [16, 20, 44];
const MANTLE = ["#ffd070", "#ff8a32", "#d8482a", "#8a2430"];
/** Bare rock per terrain, for its cliffs: light and mid tone of the block's own ground (anything else is brown rock). */
const ROCK: Record<string, [string, string]> = {
  plains: ["#b89a68", "#94784e"], salt_flat: ["#d8ccb4", P.salt_flat2], seabed: [P.seabed2, "#7c6e50"], ice: [P.ice2, "#7aa4c4"],
  mountain: [P.mountain, "#827888"], volcano: [P.cone2, P.volcano], ore: [P.ore_t, P.ore2],
  crater: [P.crater, P.crater2], ruins: ["#988a6c", P.ruins2], crystal_spires: [P.crystal_spires, P.crystal_spires2],
  chasm: ["#5e5070", P.chasm2], wreck: [P.wreck, P.wreck2],
};
/** Terrain that is stone all through, not soil over brown rock. */
const SOLID = new Set(["mountain", "volcano", "ice", "crystal_spires"]);
/** Cliff rock from light to dark: sunlit edge, face, crack, shaded edge. */
type Rock = [string, string, string, string];
const rockOf = new Map<string, Rock>();
const rock = (terr: string): Rock => {
  let v = rockOf.get(terr);
  if (!v) { const [a, b] = ROCK[terr] ?? [P.rock1, P.rock2]; v = [tint(a, 1.25), a, b, tint(b, 0.68)]; rockOf.set(terr, v); }
  return v;
};
/** Where the sunlight comes from (the planet view draws its star that way too). */
export const LIGHT = Math.atan2(-0.75, -0.66);
/** Rows of hull under a ring habitat's ground (its outer skin, ribs and plates). */
const HULL = 9;

/** Your empty, scanned land: blocks a district can go on, and blocks nothing can. */
export interface Sites { open: number[]; closed: number[]; mending?: number[] }
const NO_SITES: Sites = { open: [], closed: [] };
/** What a building slot in the block's picture holds: a building, a free plot, one a later level opens, or an elevator's foot. */
export type PlotKind = "building" | "free" | "locked" | "foot";
type Box = { x0: number; x1: number; r0: number; r1: number };
const newBox = (): Box => ({ x0: 1e9, x1: -1, r0: 1e9, r1: -1 });
/** The block's picture (tileScene): block `at` is spread over three tiles, its district on the first and each building slot
 *  on a plot of its own on the next two (`tile`, `col`). `boxes` is filled with where each part was drawn. */
interface Scene { at: number; built: boolean; plots: { kind: PlotKind; id?: string; tile: number; col: number }[]; boxes: Box[] }
/** Draw the strip for these blocks, lit by a sun at angle `light`; `colony` dims land you don't hold. Blocks in `dark`
 *  have no power: every light and window is out, nothing smokes or blinks, and the block sits a little darker.
 *  `tethers`: blocks with a space elevator overhead (its foot stands in the building slot, its cable runs up out of the strip).
 *  `heat`: what is left of the molten core (core.ts): the mantle dims as it cools and goes dark once it is dead.
 *  `sites`: closed ground (nothing can be built on it) is hatched and darker. */
export function drawStrip(blocks: Block[], frame: number, light: number, colony: boolean, army: Soldier[] = [], dark: number[] = [], tethers: number[] = [], body = "planet", heat = 1, glows: Glow[] = [], sites: Sites = NO_SITES, climate?: Climate, scene?: Scene): Uint8ClampedArray {
  const n = blocks.length, W = n * TILE, buf = new Uint8ClampedArray(W * H * 4);
  const unlit = new Set(dark), closed = new Set(sites.closed), mending = new Set(sites.mending ?? []);
  let f = 1, dim = 1, x0 = 0, out = false, mark: Box | null = null;
  const put = (x: number, row: number, col: string, raw: boolean) => {
    if (row < 0 || row >= H || x < 0 || x >= TILE) return;
    if (mark) { mark.x0 = Math.min(mark.x0, x0 + x); mark.x1 = Math.max(mark.x1, x0 + x); mark.r0 = Math.min(mark.r0, row); mark.r1 = Math.max(mark.r1, row); }
    const c = rgb(col), t = raw ? 1 : (0.3 + 0.7 * f) * dim, o = ((H - 1 - row) * W + x0 + x) * 4;
    buf[o] = raw ? c[0] : NIGHT[0] + (c[0] - NIGHT[0]) * t; buf[o + 1] = raw ? c[1] : NIGHT[1] + (c[1] - NIGHT[1]) * t; buf[o + 2] = raw ? c[2] : NIGHT[2] + (c[2] - NIGHT[2]) * t; buf[o + 3] = 255;
  };
  const px = (x: number, row: number, col: string) => put(x, row, col, false);
  const glow = (x: number, row: number, col: string, on = true) => (out ? put(x, row, P.off, true) : put(x, row, on ? col : P.off, on));
  const rect = (x: number, row: number, w: number, h: number, col: string) => { for (let a = 0; a < w; a++) for (let b = 0; b < h; b++) px(x + a, row + b, col); };
  let night = false, seed = 0;
  /** Each block's own animation clock. Blocks move in short bursts at their own pace (a few seconds apart, out of step
   *  with each other) and rest in between; wild land you don't hold only stirs if it is water or lava. */
  let bf = frame, cf = frame, hgt = 1;
  /** Each block's ambient clock: smoke, beacons and blinkers never rest, but every block runs at its own pace and
   *  phase so nothing pulses in step. Dark blocks show none of it (puff and glow check `out`). */
  const ambient = (i: number) => Math.floor(frame * (0.7 + hash(i * 3.31 + 5) * 0.6)) + Math.floor(hash(i * 1.93 + 7) * 48);
  const blockFrame = (i: number, b: Block) => {
    const per = 22 + Math.floor(hash(i * 5.31 + 1) * 26), ph = Math.floor(hash(i * 2.17 + 3) * per), t = (frame + ph) % per;
    const burst = t < 6 + Math.floor(hash(i * 7.7) * 6);
    if (b.terrain === "water" || b.terrain === "volcano") return frame + ph; // the sea and lava never rest, just out of step
    if (colony && !b.owned) return ph;
    return burst ? frame + ph : frame + ph - t; // at rest: frozen on the burst's first frame
  };
  /** A rising puff column: smoke, steam or ash drifting up from (x, row). */
  const puff = (x: number, row: number, kind: string, k0 = 0) => {
    if (out) return;
    const hold = mark; mark = null; // smoke is no part of a building's box
    const col = kind === "steam" ? P.steam : kind === "ash" ? P.ash : kind === "soot" ? P.soot : P.smoke;
    for (let k = 0; k < 3; k++) { const p = (cf + k * 2 + k0) % 6; px(x + (p >> 1) * (k0 % 2 ? -1 : 1) * (p > 3 ? 1 : 0) + (p > 3 ? 1 : 0), row + p, col); }
    mark = hold;
  };
  const sprite = (sp: Sprite, x: number, row: number) => {
    const step = sp.spin ? Math.floor((cf * (1 + Math.max(0, hgt))) / 4) : Math.floor(cf / 2);
    const rows = sp.frames && !out ? sp.frames[step % sp.frames.length] : sp.rows, h = rows.length;
    rows.forEach((line, r) => {
      const y = row + h - 1 - r;
      for (let c = 0; c < line.length; c++) {
        const ch = line[c];
        if (ch === ".") continue;
        if (ch === "W") { const on = night && hash(seed * 9 + c * 5 + r) > 0.25; glow(x + c, y, on ? P.lit : P.win, on); continue; }
        if (GLOW[ch]) { glow(x + c, y, GLOW[ch]); continue; }
        const alt = ALT[ch];
        if (alt) { const col = alt[(cf + c) % 2]; if (col === P.off) glow(x + c, y, col, false); else if (ch === "a" || ch === "K" || ch === "J") px(x + c, y, col); else glow(x + c, y, col); continue; }
        px(x + c, y, PAL[ch] ?? "#ff00ff");
      }
    });
    for (const [sx, sr, kind] of sp.smoke ?? []) puff(x + sx, row + sr, kind, sx);
  };

  // the ground row and the surface (sea or ground) row of every block, and the cliffs at its two edges
  const wetOf = blocks.map((b) => b.vision >= 1 && (b.terrain === "water" || b.terrain === "shelf"));
  const gOf = blocks.map((b) => surfaceRow(b.vision >= 1 ? b.height : 1));
  const sOf = blocks.map((_, i) => (wetOf[i] && climate ? Math.max(gOf[i], surfaceRow(climate.sea)) : gOf[i]));
  const terrOf = (i: number) => (wetOf[i] ? "seabed" : blocks[i].terrain);
  /** The neighbour on `side` (-1 or 1) across a cliff: `drop` levels below block i (negative: above it), or null. */
  const cliffAt = (i: number, side: number) => {
    const j = (i + side + n) % n, drop = blocks[i].height - blocks[j].height;
    return body !== "ring" && blocks[i].vision >= 1 && blocks[j].vision >= 1 && Math.abs(drop) >= CLIFF ? { side, j, drop } : null;
  };

  blocks.forEach((b, i) => {
    x0 = i * TILE; seed = i; bf = blockFrame(i, b); cf = colony && !b.owned ? 0 : ambient(i); hgt = b.height;
    const a = Math.PI + (2 * Math.PI * i) / n;
    // a ring habitat has no sun of its own: lit evenly by its mirrors
    f = scene ? 1 : body === "ring" ? 0.9 : Math.max(0, Math.cos(a - light)) * 0.55 + 0.45;
    night = f < 0.65;
    out = unlit.has(i);
    dim = (colony && !b.owned ? 0.72 : 1) * (out ? 0.55 : 1) * (closed.has(i) ? 0.72 : 1);
    const seen = b.vision >= 1;
    // the sea (climate.ts): a block under it has its own ground (`g`) low down and the water's surface (`s`) up at the
    // sea level, so the waterline runs level round the whole ring; an ice shelf is that water frozen at the top
    const wet = wetOf[i], g = gOf[i], s = sOf[i];
    const band = seen && climate ? bandAt(climate, Math.max(b.height, climate.sea)) : "mild";
    // ---- strata: molten mantle (rows 0-2), crust, deposit seam (rows 4-6), deep rock, rock bands, clay, soil, topsoil
    const terr = seen ? (wet ? "seabed" : b.terrain) : "fog";
    const topCol = P[(terr === "ore" ? "ore_t" : terr === "geothermal" ? "geo" : terr) as keyof typeof P] ?? TERRAIN_BY_ID[b.terrain]?.color ?? P.plains;
    const soilCol = P[(terr + "2") as keyof typeof P] ?? P.plains2;
    const X = (x: number) => i * TILE + x; // column round the whole ring, so patterns run on across blocks
    for (let x = 0; x < TILE; x++) for (let r = 0; r < s; r++) {
      const k = hash(i * 977 + x * 31 + r * 7);
      if (r >= g) { // open water over the sea bed, lighter near the top; an ice shelf's top rows are ice
        const fromTop = s - 1 - r, ice = b.terrain === "shelf" && fromTop < 2;
        px(x, r, ice ? (fromTop === 0 ? P.ice : P.ice2) : fromTop < 2 ? P.water : (X(x) + r + (bf >> 2)) % 7 === 0 ? P.water : P.water2);
        continue;
      }
      if (r < 4 && (body === "moon" || heat <= 0)) { px(x, r, k < 0.5 ? P.deep2 : P.crust); continue; } // a small moon's core is cold, and so is a dead one
      if (r < 3) { // the mantle glows on its own: slow bright currents, dark cracks
        const flow = Math.sin(X(x) * 0.31 + frame * 0.35 + r * 1.7) + Math.sin(X(x) * 0.13 - frame * 0.2);
        const crack = r === 2 && hash(X(x) * 13) < 0.18;
        // a cooling core runs a shade darker, with more crust between the currents
        const cool = heat < 0.5 ? 1 : 0, crust = cool && hash(X(x) * 5 + r) < 0.3;
        glow(x, r, crack || crust ? P.crack : MANTLE[Math.max(0, Math.min(3, r + cool + (flow > 1.1 ? -1 : flow < -1.2 ? 1 : 0)))]);
        continue;
      }
      if (r === 3) { if (hash(X(x) * 7 + frame) < 0.04) glow(x, r, P.ember); else px(x, r, P.crust); continue; }
      if (!seen || (r < 7 && b.vision < 2)) { px(x, r, k < 0.5 ? P.fog : P.fog2); continue; }
      if (r < 7) { px(x, r, (X(x) + r) % 2 ? P.seam : P.seam2); continue; }
      if (r === 7) { px(x, r, P.crust); continue; }
      const wob = Math.round(Math.sin(X(x) * 0.4) * 0.8), rr = r + wob;
      let col: string;
      if (rr < 11) col = k < 0.5 ? P.deep1 : P.deep2;
      else if (r < g - 4) { const band = Math.floor(rr / 3); col = rr % 3 === 0 ? P.rock3 : band % 2 ? P.rock1 : P.rock2; if (k < 0.05) col = P.pebble; }
      else col = r < g - 2 ? P.clay : r < g - 1 ? soilCol : topCol;
      px(x, r, col);
    }
    // ---- cliffs: the high block ends in a face of its own rock, standing in upright pillars that broaden to the foot,
    // under an overhanging lip of topsoil; blocks of the same rock lie at the foot on the low side
    const edges = [cliffAt(i, -1), cliffAt(i, 1)].filter((c) => c !== null), drops = edges.filter((c) => c.drop > 0);
    const wipe = (x: number, r: number) => { buf[((H - 1 - r) * W + x0 + x) * 4 + 3] = 0; };
    const at = (side: number, k: number) => (side < 0 ? k : TILE - 1 - k); // k columns in from that edge
    const sunny = (side: number) => Math.cos(a + (side * Math.PI) / 2 - light) > 0;
    // rocky ground is its own stone all through, from the lowest cliff's foot up (tapering out beside softer ground)
    if (SOLID.has(terr) && drops.length) {
      const foot = Math.max(8, Math.min(...drops.map((c) => gOf[c.j]))), [, face, crack] = rock(terr);
      const soft = [-1, 1].filter((side) => { const j = (i + side + n) % n; return !cliffAt(i, side) && !(SOLID.has(terrOf(j)) && [-1, 1].some((q) => (cliffAt(j, q)?.drop ?? 0) > 0)); });
      for (let x = 0; x < TILE; x++) {
        const lo = Math.max(foot, ...soft.map((side) => g - 2 - 2 * (side < 0 ? x : TILE - 1 - x)));
        for (let r = lo; r < g - 1; r++) px(x, r, (r + Math.floor(X(x) / 5) * 2) % 5 === 0 ? crack : face);
      }
    }
    for (const { side, j } of drops) {
      const lo = Math.max(8, gOf[j]), d = g - lo, [hi, face, crack, dk] = rock(terr), sun = sunny(side);
      for (let r = lo; r < g - 1; r++) {
        const up = r - lo, tier = Math.floor((up + Math.floor(hash(i * 5.3 + side) * 3)) / 4); // pillars break and shift every 4 rows
        const w = 3 + Math.round(2 * (1 - up / d)) + (hash(i * 3.7 + side + tier * 9) < 0.5 ? 1 : 0);
        for (let k = 0; k < w; k++) {
          const joint = (k + tier) % 3 === 2, under = r === g - 2 && (terr !== "mountain" || !!b.district);
          px(at(side, k), r, under ? dk : k === 0 ? (sun ? hi : dk) : joint ? (sun ? crack : dk) : sun ? face : crack);
        }
      }
      // the lip overhangs: the rock is cut back under it (never under water, nor under a bare mountain's flank)
      if (!wet && (terr !== "mountain" || b.district)) for (let r = g - 2; r >= g - (d > 8 ? 4 : 3) && r > sOf[j]; r--) {
        wipe(at(side, 0), r); px(at(side, 1), r, sun && r < g - 2 ? hi : dk);
      }
    }
    for (const { side, j, drop } of edges) if (drop < 0) {
      const [hi, face, crack, dk] = rock(terrOf(j)), sun = sunny(-side), tall = Math.min(4, Math.round((gOf[j] - g) / 4));
      for (let k = 0; k < 4; k++) {
        const h = Math.max(0, tall + (wet ? s - g : 0) - k + (hash(i * 9.1 + k * 3 + side) < 0.4 ? 1 : 0) - (k === 3 ? 1 : 0));
        for (let r = 0; r < h; r++) px(at(side, k), g + r, r === h - 1 ? (sun ? hi : face) : (k + r) % 3 === 0 ? dk : sun ? face : crack);
      }
    }
    // a ring habitat stands on its hull: plates and ribs under a few rows of made soil, running lights on the outer skin
    if (body === "ring") for (let x = 0; x < TILE; x++) for (let r = s - HULL; r < s - 3; r++) {
      // one hull segment per tile: seams on the tile's edges, a rib across its middle, rivets by the seams
      const rel = r - (s - HULL), edge = x === 0 || x === TILE - 1;
      if (rel < 2) { if (rel === 1 && x === 8) glow(x, r, (frame + i) % 6 < 3 ? P.lit : P.off, (frame + i) % 6 < 3); else px(x, r, edge ? P.crust : P.dark); continue; }
      px(x, r, edge ? (x === 0 ? P.dark : P.steel2) : rel === 4 ? P.dark : (x === 2 || x === TILE - 3) && (rel === 3 || rel === 5) ? P.grey : rel < 4 ? P.steel2 : P.steel);
    }
    // what the deposit seam holds, once deep-surveyed: ore veins, crystal clusters or oil pockets
    if (seen && b.vision >= 2) {
      if (b.deposit === "minerals") for (let x = 0; x < TILE; x++) {
        const v = 5 + Math.round(Math.sin(X(x) * 0.55) * 1.2), v2 = 4 + Math.round(Math.sin(X(x) * 0.9 + 2));
        px(x, v, P.ore); if (x % 3) px(x, v2, P.ore2d);
        if ((X(x) * 7 + bf) % 23 === 0) glow(x, v, "#ffffff"); else if (x % 4 === 1) glow(x, v, P.oreHi);
      }
      if (b.deposit === "crystals") for (const c of [2, 7, 12]) {
        const tw = (bf + c + i) % 9 === 0;
        for (const [dx, dr] of [[0, 4], [0, 6], [-1, 5], [1, 5]]) glow(c + dx, dr, P.cry);
        glow(c, 5, tw ? "#ffffff" : P.cryHi); glow(c + 2, 4 + (c % 2), P.cry);
      }
      if (b.deposit === "oil") for (let x = 2; x < 14; x++) for (const r of [4, 5, 6]) {
        if (r !== 5 && (x < 4 || x > 11)) continue;
        px(x, r, (x + bf) % 10 === 0 && r === 6 ? P.sheen : P.oil);
      }
    }
    if (!seen) return;
    // ---- a Core Tap's bore: a lined shaft from under its building down through the crust to the mantle, lava rising up it
    // (all the way through the mantle: drawCore carries it a little way into the core)
    if (isTap(b)) bore(11);
    // ---- terrain features
    const t = b.terrain, built = !!b.district || !!scene?.built;
    if (t === "water") for (let x = 0; x < TILE; x++) { px(x, s - 1, (x + bf) % 6 === 0 ? P.foam : P.water); if ((x + bf) % 5 === 0) px(x, s - 2, P.water); }
    if (t === "shelf") { for (let x = 0; x < TILE; x++) if (hash(X(x) * 3) < 0.2) px(x, s - 1, P.ice2); if (!built) glow((bf * 5) % 16, s - 1, "#ffffff", bf % 5 === 0); }
    if (t === "salt_flat" && !built) for (let x = 0; x < TILE; x++) if (hash(X(x) * 11) < 0.25) px(x, s - 1, P.salt_flat2);
    // the climate shows on the ground: frost on frozen land, a cracked crust and shimmer on scorched land
    if (!wet && band === "frozen") for (let x = 0; x < TILE; x++) if ((X(x) + i) % 3) px(x, s - 1, (X(x) % 5) ? P.white : P.ice2);
    if (!wet && band === "scorched") {
      for (let x = 0; x < TILE; x++) if (hash(X(x) * 17) < 0.2) px(x, s - 1, P.crack);
      if (!built && !out) { const sx = (bf * 3 + i * 5) % 16; px(sx, s + 1 + (bf % 2), "#c8a070"); }
    }
    if (t === "geothermal" && !built) for (const x of [4, 11]) { px(x, s - 1, P.dark); puff(x, s, "steam", x); }
    if (t === "geothermal" && built) puff(1, s, "steam", 1);
    // above a cliff the mountain's flank runs out to the edge, so peak and face are one rock
    if (t === "mountain" && !built && drops.length) {
      const [hi, face, crack] = rock(t), sunL = sunny(-1);
      for (let x = 0; x < TILE; x++) {
        const steep = drops.some((c) => (c.side < 0) === (x < 8)), off = Math.abs(x - 7.5);
        const h = Math.round(steep ? 6.5 - off * 0.62 : 6 - off * 1.1);
        for (let r = steep ? -1 : 0; r < h; r++) {
          const lit = (x < 8) === sunL;
          px(x, s + r, r > 3 ? (lit ? P.white : "#b4bace") : r === h - 1 && lit ? hi : (off + r) % 4 < 1 ? crack : lit ? face : P.mountain2);
        }
      }
    } else if (t === "mountain" && !built) for (let x = 3; x < 13; x++) for (let r = 0; r < 5 - Math.abs(x - 8) / 1.2; r++) px(x, s + r, r > 2 ? "#e8e8f0" : x < 8 ? P.mountain : P.mountain2);
    if (t === "fertile" && !built) for (const x of [2, 6, 9, 13]) { px(x, s, P.leaf2); px(x + 1, s, P.leaf); }
    if (t === "ore" && !built) for (const [x, h] of [[4, 2], [5, 3], [6, 2], [10, 1], [11, 2]]) for (let r = 0; r < h; r++) px(x, s + r, r === h - 1 ? P.ore : P.ore2);
    if (t === "jungle") for (const [cx, h] of [[2, 5], [6, 7], [10, 6], [13, 4]]) {
      px(cx, s, P.trunk); px(cx, s + 1, P.trunk);
      const sw = (bf + cx) % 4 === 0 ? 1 : 0;
      for (let dx = -2; dx <= 2; dx++) for (let r = 0; r < h - Math.abs(dx); r++) px(cx + dx + (r > 2 ? sw : 0), s + 2 + r, r > h - 3 ? P.leaf2 : dx < 0 ? P.leaf : dx > 0 ? P.leaf3 : P.leaf);
    }
    if (t === "volcano" && built) { // built over: the cone is levelled into a crust of cooled lava, still glowing in its cracks
      for (let x = 0; x < TILE; x++) { px(x, s - 1, P.crust); if (hash(X(x) * 3) < 0.25) glow(x, s - 1, (bf + x) % 4 ? P.lava : P.lava2); }
      puff(1, s, "ash", 1);
    }
    if (t === "volcano" && !built) {
      for (let r = 0; r < 12; r++) { const hw = 7 - r * 0.45; for (let x = Math.round(8 - hw); x <= Math.round(7 + hw); x++) px(x, s + r, x < 8 ? P.cone2 : P.cone); }
      for (const [x, r] of [[7, 11], [8, 11], [7, 9], [6, 7], [9, 8], [10, 5], [5, 4]]) glow(x, s + r, (bf + x + r) % 3 ? P.lava : P.lava2);
      puff(7, s + 12, "ash", 0); puff(8, s + 13, "ash", 3);
    }
    if (t === "ice" && !built) for (const [x, h] of [[3, 4], [7, 7], [11, 5], [14, 3]]) for (let r = 0; r < h; r++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(dx) <= (h - r) / 2) px(x + dx, s + r, dx < 0 ? P.ice : P.ice2);
    if (t === "ice" && !built) { const g = (bf * 3) % 16; glow(g, s + 2, "#ffffff", (bf % 4) === 0); }
    if (t === "swamp") {
      for (let x = 1; x < 15; x++) if (hash(i + x) > 0.45) px(x, s - 1, P.swamp2);
      for (const x of [3, 6, 10, 13]) for (let r = 0; r < 2 + (x % 3); r++) px(x + (r > 1 && (bf + x) % 2 ? 1 : 0), s + r, "#8a9a50");
      const bub = (bf + i) % 5; if (bub < 3) px(8, s + bub, "#7a9a6a");
    }
    if (t === "ruins") {
      for (const [x, h] of [[3, 6], [7, 3], [12, 8]]) { rect(x, s, 1, h, P.ruins); px(x - 1, s + h, P.ruins); px(x + 1, s + h, P.ruins2); }
      rect(3, s + 6, 4, 1, P.ruins); px(9, s, P.ruins2); px(10, s, P.ruins2); px(10, s + 1, P.ruins2);
      glow(12, s + 9, P.glass, cf % 3 === 0);
    }
    if (t === "toxic_marsh") {
      for (let x = 0; x < TILE; x++) px(x, s - 1, (x + bf) % 5 === 0 ? P.tox : P.tox2);
      for (const x of [2, 9, 13]) { px(x, s, P.trunk); px(x, s + 1, P.dark); }
      const b1 = (bf + i) % 6, b2 = (bf + i + 3) % 6;
      if (b1 < 4) glow(5, s + b1, P.tox, true);
      if (b2 < 4) glow(11, s + b2, P.tox, true);
    }
    if (t === "crystal_spires") for (const [x, h, w] of [[3, 7, 1], [7, 12, 2], [12, 9, 1]]) {
      for (let r = 0; r < h; r++) for (let dx = 0; dx < w; dx++) glow(x + dx, s + r, r === h - 1 ? P.cryHi : dx ? P.cry : P.crystal_spires);
      if ((bf + x) % 7 === 0) glow(x, s + h, "#ffffff");
    }
    if (t === "chasm") {
      for (let x = 2; x < 14; x++) { const d = Math.min(6, 2 + Math.round(4 - Math.abs(x - 7.5))); for (let r = 1; r <= d; r++) px(x, s - r, r === d ? P.crack : P.chasm); }
      if ((bf + i) % 4 === 0) glow(7, s - 5, P.ember, true);
    }
    if (t === "wreck") {
      for (let x = 1; x < 14; x++) { const h = x < 4 ? x - 0 : x > 11 ? 14 - x : 4; for (let r = 0; r < h; r++) px(x, s + r, r === h - 1 ? P.hull : P.hull2); }
      rect(5, s + 4, 4, 2, P.hull2); px(6, s + 6, P.hull); px(12, s + 3, P.dark); px(13, s + 2, P.dark);
      glow(4, s + 2, P.red, cf % 6 === 0); puff(10, s + 4, "smoke", 1);
    }
    if (t === "crater" && !built) { for (let x = 3; x < 13; x++) { const d = Math.round(2 - Math.abs(x - 8) / 3); for (let r = 1; r <= d; r++) px(x, s - r, P.crater2); } px(2, s, P.crater); px(13, s, P.crater); }

    // ---- a space elevator's cable: from the ground up out of the strip, through the block's middle (where the station
    // hangs), with a climber riding up it; the district stands in front of its foot
    if (tethers.includes(i)) {
      const climb = s + ((bf * 2) % Math.max(1, H - s));
      for (let r = s; r < H; r++) {
        px(7, r, r % 2 ? P.steel : P.white); px(8, r, P.steel2);
        if (r === climb || r === climb + 1) { glow(6, r, P.lit, true); glow(9, r, P.lit, true); }
      }
      for (let x = 8; x < 12; x++) px(x, s, P.steel2); // ground link to the anchor house
    }
    // ---- district (cols 3-10, or centred without a building), building (cols 11-15)
    const d = b.district, two = slotsOf(b) > 1, dx = buildingsOn(b).length || two || tethers.includes(i) ? 3 : 5;
    if (scene && d) mark = scene.boxes[0] = newBox();
    const seal = sealOf(blocks, i, climate);
    if (d === "city" && isLandingSite(b)) lander(dx);
    else if (seal?.kind === "buried") buried(b.level ?? 1, dx);
    else if (seal) glasshouse(dx);
    else if (d === "city") city(b.level ?? 1, dx);
    else if (d && DISTRICT[d]) {
      if (d === "farm") for (let x = 0; x < TILE; x++) px(x, s, (x + bf) % 3 ? P.crop : P.crop2);
      sprite(DISTRICT[d], dx, s);
    } else if (d) rect(dx, s, 8, 3, DISTRICT_BY_ID[d]?.color ?? P.wall);
    mark = null;
    // the district's level: a 2-pixel gold pip per level above 1 up its left edge (a red cap at the top level)
    const plots = scene?.plots.map((q, k) => ({ ...q, box: k + 1 })).filter((q) => (scene.at + q.tile) % n === i) ?? [];
    if (d) for (let k = 0, L = levelOf(b); k < L - 1; k++) for (const c of [dx - 3, dx - 2]) glow(c, s + 1 + k * 2, k === maxLevelOf(b) - 2 ? P.red : P.lit);
    // an upgraded district stacks its second building on the first (on a steel deck), or on the arcology's roof
    const both = buildingsOn(b).filter((x) => x === "arcology" || !!BUILDING[x]);
    let stack = tethers.includes(i) ? s + 5 : s; // the elevator's foot holds the first slot
    if (stack > s && both.length) { for (let c = 11; c < 16; c++) px(c, stack, P.steel2); stack += 1; }
    both.sort((x, y) => +(y === "arcology") - +(x === "arcology")).forEach((id, k) => {
      if (k) { for (let c = 11; c < 16; c++) px(c, stack, P.steel2); stack += 1; }
      if (id === "arcology") { arcology(11); stack = s + 20; } else { sprite(BUILDING[id], 11, stack); stack += BUILDING[id].rows.length; }
    });
    // an upgraded district with its second slot still free: an empty steel deck waits for it
    if (two && both.length < slotsOf(b) && d && !scene) for (let c = 11; c < 16; c++) px(c, stack, c % 2 ? P.steel : P.steel2);
    if (tethers.includes(i) && !scene) anchor(11);
    if (scene) {
      for (const q of plots) { mark = scene.boxes[q.box] = newBox(); plot(q.kind, q.id, q.col); mark = null; }
    }

    /** One building slot of the block's picture. */
    function plot(kind: PlotKind, id: string | undefined, x: number) {
      if (kind === "foot") anchor(x);
      else if (id === "arcology") arcology(x);
      else if (id && BUILDING[id]) { if (BUILDING_BY_ID[id]?.core) bore(x); sprite(BUILDING[id], x, s); }
      else {
        // a steel deck: free, with a plus over it between corner posts, or fenced off until the district has grown
        for (let c = 0; c < 5; c++) px(x + c, s, c % 2 ? P.steel : P.steel2);
        const lit = kind === "free" ? P.lit : P.dark, sign = kind === "free" ? [".....", "..#..", ".###.", "..#..", "....."] : ["..#..", ".#.#.", ".###.", ".###.", "....."];
        for (const c of [0, 4]) for (const r of [1, 2, 6, 7]) if (kind === "free" || r < 3) glow(x + c, s + r, lit);
        if (kind === "free") for (const c of [1, 3]) glow(x + c, s + 7, lit);
        sign.forEach((line, k) => { for (let c = 0; c < 5; c++) if (line[c] === "#") glow(x + c, s + 6 - k, kind === "free" ? lit : P.steel2); });
      }
    }
    /** A Core Tap's shaft, under the building standing at column x. */
    function bore(x: number) {
      for (let r = 0; r < s; r++) {
        px(x + 1, r, P.steel2); px(x + 3, r, P.steel2);
        if (heat <= 0 || out) px(x + 2, r, P.dark);
        else glow(x + 2, r, (r - frame) % 4 === 0 ? P.lava2 : r < 7 ? MANTLE[1] : P.lava);
      }
    }
    /** The elevator's foot: an anchor house in the building slot (its cable is drawn behind the district). */
    function anchor(x: number) {
      const foot = ["..s..", ".sSs.", "wSsSw", "SSkSS", "SSSSS"];
      foot.forEach((line, r) => { for (let c = 0; c < 5; c++) { const ch = line[c]; if (ch !== ".") px(x + c, s + foot.length - 1 - r, ch === "s" ? P.steel : ch === "S" ? P.steel2 : ch === "w" ? P.lit : P.dark); } });
    }

    function city(level: number, x: number) {
      const towers = 2 + Math.min(3, level), span = 8;
      for (let k = 0; k < towers; k++) {
        const w = k % 2 ? 2 : 3, tx = x + Math.round((k * (span - w)) / Math.max(1, towers - 1));
        const h = 4 + Math.round(hash(i * 3 + k) * (2 + level * 2)) + (k === 1 ? level * 2 : 0);
        const wall = [P.wall, P.wall3, P.wall2][k % 3];
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
          if (r % 2 === 1 && r < h - 1 && c === w - 2) { const on = night && hash(i * 9 + k * 5 + r) > 0.25; glow(tx + c, s + r, on ? P.lit : P.win, on); }
          else px(tx + c, s + r, c === w - 1 ? P.wall2 : wall);
        }
        if (k === 1 && level >= 2) {
          px(tx + 1, s + h, P.steel); px(tx + 1, s + h + 1, P.steel);
          // a city's focus flies its colour as a pennant on the mast
          const fc = b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus]?.color : undefined;
          if (fc) { px(tx + 1, s + h + 2, P.steel); px(tx + 1, s + h + 3, P.steel); const wave = (bf + i) % 4 < 2 ? 0 : 1;
            glow(tx + 2, s + h + 3, fc); glow(tx + 3, s + h + 3 - wave, fc); glow(tx + 2, s + h + 2, fc); }
          else glow(tx + 1, s + h + 2, P.red, cf % 2 === 0);
        }
        if (k === towers - 1 && level >= 3) { px(tx, s + h, P.roof); px(tx + 1, s + h, P.roof); }
      }
      // a little shuttle hopping between the towers
      if (level >= 2 && !out) { const p = bf % 8; glow(x + p, s + 3 + level * 2 + (p % 2), P.lit, true); }
    }
    /** A buried city (climate.ts sealOf): armoured domes half sunk in the ground, and under them its floors of lit rooms
     *  cut into the rock round a lift shaft, a floor more per level (never down into the deposit seam). */
    function buried(level: number, x: number) {
      const floors = buriedFloors(level, s);
      for (let f = 0; f <= floors; f++) for (let c = -1; c < 9; c++) {
        const r = s - 4 - f * 2, on = hash(i * 9 + (f * 9 + c) * 5) > 0.2;
        px(x + c, r + 1, P.steel2);
        if (f === floors) continue;
        if (c === 3 || c === 4) glow(x + c, r, c === 3 && (bf + f) % 4 === 0 ? P.white : P.glass2);
        else if (c % 3 === 1) px(x + c, r, P.wall2);
        else glow(x + c, r, on ? P.lit : "#6a4a30", on);
      }
      for (let r = s - 2; r < s; r++) { px(x + 3, r, P.glass2); px(x + 4, r, P.steel2); }
      sprite(SEALED.buried, x, s);
    }
    /** Greenhouses (climate.ts sealOf): the farm under one long glass roof, warm light inside. */
    function glasshouse(x: number) {
      sprite(SEALED.glass, x, s);
      glow(x + 4, s + 3, P.lit);
      puff(x + 7, s + SEALED.glass.rows.length - 1, "steam", 1);
    }
    /** A Landing Site: the colony ship (the build menu's rocket, as in orbit) standing nose up on its fins, porthole
     *  lit at night, beacon blinking, its engine still warm, and a hydroponics bed at its foot. */
    function lander(x: number) {
      const ship = [
        "...kk...",
        "..keek..",
        "..keek..",
        "..kcck..",
        "..kcck..",
        "..keek..",
        "..kehk..",
        ".kkehkk.",
        "krkehkrk",
        "krkehkrk",
        "kk.kk.kk",
        "k..YY..k",
      ];
      ship.forEach((line, k) => { const r = ship.length - 1 - k; for (let c = 0; c < 8; c++) {
        const ch = line[c];
        if (ch === ".") continue;
        if (ch === "c") glow(x + c, s + r, P.glass, night);
        else if (ch === "Y") glow(x + c, s + r, (bf + c) % 3 ? P.lava : P.lit, true);
        else px(x + c, s + r, ch === "e" ? P.white : ch === "h" ? P.grey : ch === "r" ? P.red : P.dark);
      } });
      glow(x + 3, s + ship.length, P.red, cf % 2 === 0); glow(x + 4, s + ship.length, P.red, cf % 2 === 0);
      // scorched ground under the engine, and the hydroponics bed at its foot
      for (let c = 2; c < 6; c++) px(x + c, s - 1, P.dark);
      for (const c of [-2, -1]) { px(x + c, s, (bf + c) % 3 ? P.crop : P.crop2); px(x + c, s + 1, P.crop2); }
    }
    function arcology(x: number) {
      const h = 18;
      for (let r = 0; r < h; r++) for (let c = 0; c < 3; c++) {
        const w = r > h - 4 ? (c === 1 ? 1 : 0) : 1;
        if (!w) continue;
        if (c === 1 && r % 3 === 1) glow(x + 1 + c, s + r, P.glass, true);
        else px(x + 1 + c, s + r, c === 2 ? "#7890c8" : "#a8c0ff");
      }
      px(x + 2, s + h, P.steel); glow(x + 2, s + h + 1, P.glass, cf % 2 === 0);
    }
    // ---- devastation (damage.ts): cracks and soot over what stands, the worse the more; badly hit blocks smoke and
    // burn, a ruin is a heap of rubble; a block being repaired gets scaffolding and a blinking work light
    const dmg = Math.min(100, b.damage ?? 0);
    if (dmg > 0) {
      const share = dmg / 100;
      for (let x = 0; x < TILE; x++) for (let r = s; r < Math.min(H, s + 24); r++) {
        const o = ((H - 1 - r) * W + x0 + x) * 4;
        if (!buf[o + 3]) continue; // only what is drawn: buildings, towers, features
        const k = hash(i * 131 + x * 17 + r * 29);
        const m = k < share * 0.3 ? 0.3 : k < share * 0.65 ? 0.65 : 1;
        if (m < 1) { buf[o] *= m; buf[o + 1] *= m * 0.95; buf[o + 2] *= m * 0.95; }
      }
      for (let x = 0; x < TILE; x++) if (hash(i * 53 + x) < share * 0.6) px(x, s - 1, P.crack);
      if (dmg >= 100) {
        for (let x = 1; x < TILE - 1; x++) {
          const h = 1 + Math.round(hash(i * 71 + x) * 2 + (x > 3 && x < 12 ? 1 : 0));
          for (let r = 0; r < h; r++) px(x, s + r, hash(i * 7 + x * 3 + r) < 0.5 ? P.rubble : P.rubble2);
        }
        if (!out && (cf + i) % 5 < 2) glow(5 + (i % 6), s + 1, P.ember, true);
      }
      if (dmg >= 33) {
        puff(3 + (i % 4), s + (dmg >= 100 ? 4 : 7), "soot", 2);
        if (dmg >= 60) puff(10 + (i % 3), s + 5, "soot", 5);
        if (!out && dmg < 100 && (cf + i * 3) % 4 < 2) glow(8 + (i % 5), s + 2, (cf % 2) ? P.lava : P.ember, true);
      }
    }
    if (mending.has(i)) {
      for (let r = s; r < s + 9; r++) { px(0, r, P.scaff); if (r % 3 === 0) px(1, r, P.scaff); }
      px(1, s + 9, P.scaff); px(2, s + 9, P.scaff); px(3, s + 9, P.scaff); px(3, s + 8, P.steel2);
      glow(0, s + 10, P.lit, cf % 4 < 2);
    }
    // your empty land that nothing can go on (Tijmen 2026-12-12, "make buildable ground more clear"; no stakes on
    // open ground, Tijmen: "dont like the survey stakes"): hatched across its topsoil, and drawn darker
    if (closed.has(i)) for (let x = 0; x < TILE; x++) for (let r = s - 4; r < s; r++) if ((x + r) % 3 === 0 && buf[((H - 1 - r) * W + x0 + x) * 4 + 3]) px(x, r, P.hatch);
  });
  // a ring habitat is a thin hull: nothing below it
  if (body === "ring") blocks.forEach((b, i) => {
    const s = surfaceRow(b.vision >= 1 ? b.height : 1);
    for (let x = 0; x < TILE; x++) for (let r = 0; r < s - HULL; r++) buf[((H - 1 - r) * W + i * TILE + x) * 4 + 3] = 0;
  });
  // neighbour links: a light rising from the shared edge, in front of the land and behind the troops
  for (const g of glows) linkGlow(buf, W, blocks, g, frame);
  // troops stand on the ground in front of everything: a mech, tank or gun first, its crowd round it (units.ts)
  for (const u of army) {
    const b = blocks[u.block];
    if (!b) continue;
    x0 = u.block * TILE; f = 1; dim = 1; out = false;
    const frames = UNIT_ART[u.kind][u.act], big = isHeavy(u.kind), pace = u.act === "walk" ? (u.kind === "mech" ? 3 : 2) : 4;
    const rows = frames[Math.floor((frame + u.slot * 3 + u.block * 5) / pace) % frames.length], w = rows[0].length;
    const s0 = surfaceRow(b.vision >= 1 ? b.height : 1);
    drawUnit(rows, u.color, u.face < 0, (x, y, col) => put((big ? Math.floor((TILE - w) / 2) : u.at) + x, s0 + y, col, true));
  }
  return buf;
}

// ------------------------------------------------------------------ link glows
const GLOW_COL = { good: ["#3fe07a", "#c8ffd8"], bad: ["#ff3a3a", "#ff9a88"], lost: ["#8a90a4", "#d0d4e0"], new: ["#8affb8", "#ffffff"] };
/** A neighbour link as a column of light standing on the edge two blocks share: a bright core two pixels wide, a soft halo,
 *  fading in steps as it rises past the buildings, with sparks drifting up it. A good and a bad link on one edge split the
 *  column (good left, bad right). Not yet built (the hovered order makes it) or about to go: dashed. */
function linkGlow(buf: Uint8ClampedArray, W: number, blocks: Block[], g: Glow, frame: number) {
  const n = blocks.length, j = (g.seam + 1) % n, edge = ((g.seam + 1) % n) * TILE;
  const h = (b: Block) => (b.vision >= 1 ? b.height : 1);
  const base = surfaceRow(Math.min(h(blocks[g.seam]), h(blocks[j]))) - 2, len = Math.min(H - 1 - base, 17);
  const k = g.mode === "dim" ? 0.3 : g.mode === "lost" ? 0.55 : 1;
  const shimmer = g.mode === "on" ? 0.88 + 0.12 * Math.sin(frame * 0.7 + g.seam * 1.7) : 1;
  const wide = g.links.length > 1 ? 1 : 0, dashed = g.mode === "new" || g.mode === "lost";
  const tone = (left: boolean) => (g.mode === "lost" ? GLOW_COL.lost : g.mode === "new" && !g.bad ? GLOW_COL.new
    : g.good && g.bad ? (left ? GLOW_COL.good : GLOW_COL.bad) : g.bad ? GLOW_COL.bad : GLOW_COL.good);
  const add = (dx: number, row: number, col: string, a: number) => {
    if (row < 0 || row >= H || a <= 0) return;
    const x = (edge + dx + W) % W, o = ((H - 1 - row) * W + x) * 4, c = rgb(col);
    if (buf[o + 3] === 0) { buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = Math.round(255 * Math.min(1, a)); return; }
    // over land and buildings the light adds on, and an air pixel already lit only brightens
    for (let q = 0; q < 3; q++) buf[o + q] = Math.min(255, buf[o + q] + c[q] * a * (buf[o + 3] < 255 ? 1 : 0.8));
    buf[o + 3] = Math.max(buf[o + 3], Math.round(255 * Math.min(1, a)));
  };
  for (let y = 0; y <= len; y++) {
    if (dashed && Math.floor(y / 2) % 2) continue;
    const fade = [1, 1, 0.9, 0.75, 0.55, 0.35][Math.min(5, Math.floor((y / len) * 6))] * k * shimmer; // six steps, not a smooth ramp
    for (let dx = -3 - wide; dx <= 2 + wide; dx++) {
      const left = dx < 0, core = dx === -1 || dx === 0, ring = core ? 0 : dx === -2 || dx === 1 ? 1 : 2;
      const [halo, bright] = tone(left);
      if ((ring === 2 && y > len * 0.5) || (ring === 1 && y > len * 0.85)) continue; // it narrows as it rises
      add(dx, base + y, core ? bright : halo, fade * (core ? 1 : ring === 1 ? 0.6 : 0.25));
    }
  }
  if (g.mode === "dim" || g.mode === "lost") return;
  // sparks: three motes climbing the column at their own pace
  for (let s = 0; s < 3; s++) {
    const p = Math.floor(hash(g.seam * 3.7 + s * 11.3) * len), y = (frame + p + s * 5) % len, dx = s === 1 ? 0 : -1 + (s === 2 ? 2 : -1);
    add(dx, base + y, tone(dx < 0)[1], 0.9 * (1 - y / len));
  }
}

// ------------------------------------------------------------------ core
/** The core's art pixels across (a disc of radius R0, at the strip's own pixel size, so the two meet seamlessly). */
const CORE_PX = Math.round((2 * R0) / ROW);
/** A small bright heart, darker molten bands, and the mantle's bright shades again at the edge, where the strip's mantle
 *  takes over. */
const CORE_HOT = ["#ffe7a0", "#ffd070", "#ff8a32", "#d8482a", "#a83228", "#8a2430"];

/** The planet's core as pixel art, the same molten stuff as the mantle in the strip: a small bright heart, then bands of
 *  slowly swirling currents with dark crust drifting through, brightening again at the edge to meet the mantle. A
 *  cooling core runs a shade darker with more crust; a dead core (or a small moon's) is cold rock. */
/** Where a Core Tap's bore meets the core: the angle of block i's shaft column (x 13 of the tile), as the warp lays it. */
/** How far in (as a share of the core's radius from its middle) a bore reaches. */
const BORE_END = 0.72;
const tapAngle = (n: number, i: number) => (2 * Math.PI * ((i * TILE + 13.5) / TILE - 0.5 - n / 2)) / n;

/** Core Taps' bores break a little way into the core (Tijmen: not to its heart): lined shafts, lava pulsing up them, a
 *  bright pool where each one drinks, and a heart that flares
 *  with every lit tap drawing on it. `taps`: each bore's block and whether it is lit (powered). */
export function drawCore(frame: number, heat: number, body: string, taps: { i: number; lit: boolean }[] = [], n = 1): Uint8ClampedArray<ArrayBuffer> {
  const S = CORE_PX, c = (S - 1) / 2, buf = new Uint8ClampedArray(S * S * 4);
  const cold = body === "moon" || heat <= 0, cool = heat < 0.5 ? 1 : 0;
  const bores = taps.map((t) => ({ a: tapAngle(n, t.i), lit: t.lit && !cold }));
  const drawing = bores.filter((t) => t.lit).length;
  // the heart swells and throbs while taps draw on it
  const heart = 0.14 + (drawing ? 0.05 + 0.03 * Math.sin(frame * 0.5) : 0);
  // a cooling core also dims as a whole
  const dim = cold ? 1 : 0.7 + 0.25 * Math.min(1, heat * 1.6);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x - c, dy = y - c, d = Math.hypot(dx, dy) / (S / 2);
    if (d > 1) continue;
    const a = Math.atan2(dy, dx), k = hash(x * 61 + y * 7);
    let col: string;
    if (cold) {
      // cold rock: dark layered shells, a few dull flecks
      const shell = Math.floor(d * 5 + Math.sin(a * 3) * 0.3);
      col = k < 0.04 ? P.pebble : shell % 2 ? P.deep1 : k < 0.5 ? P.deep2 : P.crust;
    } else {
      // currents swirl round the heart (slower further in); plates of crust drift through the middle bands
      const flow = Math.sin(a * 4 + d * 8 - frame * 0.08) + Math.sin(a * 2 - d * 5 + frame * 0.05);
      const band = d < heart ? 0 : d < 0.3 ? 1 : d < 0.5 ? 2 : d < 0.68 ? 3 : d < 0.86 ? 4 : 2;
      const idx = Math.max(0, Math.min(5, band + cool + (flow > 1.3 ? -1 : flow < -1.2 ? 1 : 0)));
      const plate = d > 0.32 && d < 0.84 && hash(Math.floor((a + frame * 0.004) * 12) * 13 + Math.floor(d * 10) * 7) < 0.08 + 0.15 * cool;
      col = plate ? (k < 0.3 ? P.crust : P.crack) : CORE_HOT[idx];
    }
    // a bore: pixels within a pixel and a half of its line, from the rim in to the heart
    for (const t of bores) {
      const along = (dx * Math.cos(t.a) + dy * Math.sin(t.a)) / (S / 2), off = Math.abs(-dx * Math.sin(t.a) + dy * Math.cos(t.a));
      const tip = Math.hypot(along - BORE_END, off / (S / 2)) * (S / 2);
      if (t.lit && tip < 2.2) { col = tip < 1.2 ? CORE_HOT[0] : CORE_HOT[1]; break; }
      if (along < BORE_END || off > 1.3) continue;
      if (off > 0.55) { col = P.steel2; break; }
      // lava climbing the shaft: bright knots moving outward
      col = !t.lit ? P.dark : (Math.round(along * (S / 2)) - frame) % 4 === 0 ? P.lava2 : P.lava;
      break;
    }
    const [r, g, b] = rgb(col), o = (y * S + x) * 4;
    buf[o] = NIGHT[0] + (r - NIGHT[0]) * dim; buf[o + 1] = NIGHT[1] + (g - NIGHT[1]) * dim; buf[o + 2] = NIGHT[2] + (b - NIGHT[2]) * dim; buf[o + 3] = 255;
  }
  return buf;
}

// ------------------------------------------------------------------ canvas
let canvas: HTMLCanvasElement | null = null, warp: Warp | null = null, coreCv: HTMLCanvasElement | null = null;
let current: { taps: { i: number; lit: boolean }[]; blocks: Block[]; colony: boolean; army: Soldier[]; dark: number[]; tethers: number[]; body: string; heat: number; glows: Glow[]; sites: Sites; climate?: Climate; key: string; ver: number } | null = null;
let ver = 0;
let shown = "";
/** Seconds of unpaused play: animations hold still while paused and never restart on a re-render. */
let artT = 0, artLast = 0;

function ensureCanvas() {
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.id = "pixels";
  $("stage").insertBefore(canvas, svg);
  warp = makeWarp(canvas, R0, R1);
  coreCv = document.createElement("canvas");
  coreCv.id = "pixcore"; coreCv.width = coreCv.height = CORE_PX;
  $("stage").insertBefore(coreCv, svg);
  return canvas;
}

/** Is the pixel ring on screen right now? */
const active = () => ui.view === "planet" && ui.art.pixel;

/** Called by renderPlanet with the blocks to show (the ghost preview included). Redraws only if they changed. */
export function pixelRing(blocks: Block[], colony: boolean, army: Soldier[] = [], dark: number[] = [], tethers: number[] = [], body = "planet", heat = 1, glows: Glow[] = [], sites: Sites = NO_SITES, climate?: Climate) {
  const key = JSON.stringify(blocks) + colony + JSON.stringify(army) + dark.join(",") + "|" + tethers.join(",") + body + warpGeo.inv + "|" + heat + "|" + JSON.stringify(climate ?? null)
    + "|" + glows.map((g) => `${g.seam}${g.mode}${g.good}${g.bad}`).join(",") + "|" + sites.closed.join(",") + "|" + (sites.mending ?? []).join(",");
  const taps = blocks.flatMap((b, i) => (b.vision >= 1 && isTap(b) ? [{ i, lit: !dark.includes(i) }] : []));
  if (current?.key !== key) current = { taps, blocks, colony, army, dark, tethers, body, heat, glows, sites, climate, key, ver: ++ver };
  draw();
}

let box = { w: 0, h: 0 }, measured = 0;
/** The part of the ring's picture on the canvas (only what is on screen, zoomed in), and the picture's size it was cut from. */
let crop: Crop | null = null, cropSize = 0;
const measure = () => { box = { w: svg.clientWidth, h: svg.clientHeight }; measured = performance.now(); };
window.addEventListener("resize", () => { measure(); shown = ""; draw(); });

function draw() {
  const cv = ensureCanvas(), on = active();
  const coreOn = on && !!current && current.body !== "ring" && !warpGeo.inv;
  if (cv.style.display !== (on ? "" : "none")) { cv.style.display = on ? "" : "none"; shown = ""; }
  if (coreCv!.style.display !== (coreOn ? "" : "none")) { coreCv!.style.display = coreOn ? "" : "none"; shown = ""; }
  if (!on || !current) return;
  const now = performance.now(), paused = ui.speed === 0 || !current.colony;
  if (artLast && !paused) artT += Math.min(1, (now - artLast) / 1000);
  artLast = now;
  const frame = Math.floor(artT * FPS);
  const light = ui.art.night ? LIGHT + frame * 0.025 : LIGHT;
  if (!box.w || now - measured > 500) measure(); // the panels around the ring can change its size
  const side = Math.min(box.w, box.h);
  if (side <= 0) { box.w = 0; return; }
  // zoomed in, the ring is drawn at more pixels so its art stays crisp (the camera scales the canvas with the stage)
  const detail = ringDetail(), size = Math.min(1400 * detail, Math.round(side * (window.devicePixelRatio || 1) * detail));
  // and only the part on screen: the whole ring at that sharpness is up to 3500 pixels square, dear to show at every frame
  const seen = warp!.crops && detail > 1 ? ringInView(box.w, box.h) : null;
  crop = seen ? cropTo(seen, size, cropSize === size ? crop : null) : { x: 0, y: 0, w: size, h: size };
  cropSize = size;
  // nothing changed since the last picture: no work at all
  const key = `${size}:${crop.x},${crop.y},${crop.w},${crop.h}:${frame}:${light}:${current.ver}`;
  if (key === shown) return;
  shown = key;
  // the part is put in place by a transform: the browser rounds a box to whole pixels, and the zoom would blow that up
  const u = side / size, whole = crop.w === size && crop.h === size, left = (box.w - side) / 2, top = (box.h - side) / 2;
  Object.assign(cv.style, whole ? { width: `${side}px`, height: `${side}px`, left: `${left}px`, top: `${top}px`, transform: "" }
    : { width: `${crop.w}px`, height: `${crop.h}px`, left: "0", top: "0", transform: `translate(${left + crop.x * u}px, ${top + crop.y * u}px) scale(${u})` });
  if (coreOn) {
    const k = (2 * R0) / 1000, cs = side * k;
    Object.assign(coreCv!.style, { width: `${cs}px`, height: `${cs}px`, left: `${(box.w - cs) / 2}px`, top: `${(box.h - cs) / 2}px` });
    coreCv!.getContext("2d")!.putImageData(new ImageData(drawCore(frame, current.heat, current.body, current.taps, current.blocks.length), CORE_PX, CORE_PX), 0, 0);
  }
  warp!.resize(size, crop);
  warp!.draw(drawStrip(current.blocks, frame, light, current.colony, current.army, current.dark, current.tethers, current.body, current.heat, current.glows, current.sites, current.climate), current.blocks.length, H);
}

// ------------------------------------------------------------------ one block, straight
const tiles = new Map<string, string>();
let tileCv: HTMLCanvasElement | null = null;
/** One block of the ring as it is drawn there, but upright and flat (for the block's popup and tooltip): its own column
 *  of the strip, in full daylight, cropped to the art above the empty sky. "" before the ring is drawn. */
export function tileArt(i: number): string {
  if (!current || i < 0 || i >= current.blocks.length) return "";
  const key = `${current.ver}:${i}`;
  let url = tiles.get(key);
  if (url !== undefined) return url;
  if (tiles.size > 64) tiles.clear();
  const n = current.blocks.length, W = n * TILE;
  // the sun straight over this block, so the picture is never in the planet's night
  const strip = drawStrip(current.blocks, 0, Math.PI + (2 * Math.PI * i) / n, current.colony, current.army, current.dark, current.tethers, current.body, current.heat, [], current.sites, current.climate);
  let top = H;
  for (let y = 0; y < H && top === H; y++) for (let x = 0; x < TILE; x++) if (strip[(y * W + i * TILE + x) * 4 + 3]) { top = y; break; }
  const h = Math.max(1, H - Math.max(0, top - 2)), y0 = H - h, img = new ImageData(TILE, h);
  for (let y = 0; y < h; y++) img.data.set(strip.subarray(((y0 + y) * W + i * TILE) * 4, ((y0 + y) * W + i * TILE + TILE) * 4), y * TILE * 4);
  tileCv ??= document.createElement("canvas");
  tileCv.width = TILE; tileCv.height = h;
  tileCv.getContext("2d")!.putImageData(img, 0, 0);
  url = tileCv.toDataURL();
  tiles.set(key, url);
  return url;
}

// ------------------------------------------------------------------ one block across the whole menu
/** One thing in the block's picture: where it stands, in percent of the picture. */
export interface ScenePart { slot: number; kind: "district" | PlotKind; id?: string; x: number; y: number; w: number; h: number }
export interface TileScene { url: string; w: number; h: number; parts: ScenePart[] }
const scenes = new Map<string, TileScene>();
/** Three tiles across; rows of the seam kept below the cut, and of the ground above it. */
const SCENE_TILES = 3, SEAM = 7, TOPSOIL = 4;
/** Block i as a wide picture (Tijmen 2026-12-24: "a full width (of menu) sprite of the tile with hoverable buildings"): its
 *  own ground with the deposit seam under it (the rock between is cut out), the district, and every building slot side by
 *  side. It shows the ring as drawn, so a hovered order stands in it already. `air` rows of sky; null before the ring is drawn. */
export function tileScene(i: number, air: number): TileScene | null {
  if (!current || i < 0 || i >= current.blocks.length) return null;
  const c = current, key = `${c.ver}:${i}:${air}`, old = scenes.get(key);
  if (old) return old;
  if (scenes.size > 32) scenes.clear();
  const n = c.blocks.length, W = n * TILE, b = c.blocks[i], foot = c.tethers.includes(i);
  const most = b.district ? slotsOf({ ...b, level: maxLevelOf(b) }) : 0, spots = [[[1, 5]], [[1, 5], [2, 3]], [[1, foot ? 5 : 1], [1, foot ? 11 : 10], [2, 5]]][most - 1] ?? [];
  const plots = spots.map(([tile, col], k) => {
    const id = b[SLOTS[k]] ?? undefined;
    return { tile, col, id, kind: (id ? "building" : k === 0 && foot ? "foot" : k < slotsOf(b) ? "free" : "locked") as PlotKind };
  });
  const bare: Block = { ...b, building: null, building2: null, building3: null }, land: Block = { ...bare, district: null };
  const all = (xs: number[] | undefined) => (xs?.includes(i) ? c.blocks.map((_, k) => k) : []);
  const scene: Scene = { at: i, built: !!b.district, plots, boxes: [] };
  const strip = drawStrip(c.blocks.map((_, k) => (k === i ? bare : land)), 0, 0, false, [], all(c.dark), foot ? [(i + 1) % n] : [], c.body, c.heat, [],
    { open: [], closed: all(c.sites.closed), mending: (c.sites.mending ?? []).filter((k) => k === i) }, c.climate, scene);
  const g = surfaceRow(b.vision >= 1 ? b.height : 1), wet = b.vision >= 1 && (b.terrain === "water" || b.terrain === "shelf");
  const s = wet && c.climate ? Math.max(g, surfaceRow(c.climate.sea)) : g, dug = sealOf(c.blocks, i, c.climate)?.kind === "buried" ? 4 + 2 * buriedFloors(levelOf(b), s) : TOPSOIL, cut = Math.min(s - dug, g - 2);
  const ground = Array.from({ length: s }, (_, r) => r).filter((r) => (c.body === "ring" ? r >= s - HULL : (r > 0 && r <= SEAM) || r >= cut));
  const w = SCENE_TILES * TILE, h = ground.length + air, img = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    const r = y < air ? s + air - 1 - y : ground[h - 1 - y];
    if (r < H) for (let x = 0; x < w; x++) { const o = ((H - 1 - r) * W + ((i * TILE + x) % W)) * 4; img.data.set(strip.subarray(o, o + 4), (y * w + x) * 4); }
  }
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h; cv.getContext("2d")!.putImageData(img, 0, 0);
  const parts = scene.boxes.flatMap((q, k): ScenePart[] => {
    if (q.x1 < 0) return [];
    // columns count from this block's own edge, round the seam of the ring; a pixel of room all round
    const x = Math.max(0, ((q.x0 - i * TILE + W) % W) - 1), x2 = Math.min(w, ((q.x1 - i * TILE + W) % W) + 2), y = Math.max(0, s + air - 2 - q.r1), y2 = Math.min(h, s + air + 1 - Math.max(s, q.r0));
    return [{ slot: k - 1, kind: k ? plots[k - 1].kind : "district", id: k ? plots[k - 1].id : b.district ?? undefined, x: (100 * x) / w, y: (100 * y) / h, w: (100 * (x2 - x)) / w, h: (100 * (y2 - y)) / h }];
  });
  const made = { url: cv.toDataURL(), w, h, parts };
  scenes.set(key, made);
  return made;
}

/** Blocks each side in the skyline, and its rows of sky and of ground. */
const SKYLINE = { side: 3, air: 21, ground: 5 };
/** The ring round block i as a flat skyline with it in the middle: what an orbit slot hangs over. "" before the ring is drawn. */
export function skyline(i: number): string {
  if (!current || i < 0 || i >= current.blocks.length) return "";
  const c = current, key = `sky:${c.ver}:${i}`, old = tiles.get(key);
  if (old) return old;
  const n = c.blocks.length, W = n * TILE, b = c.blocks[i], w = (2 * SKYLINE.side + 1) * TILE, h = SKYLINE.air + SKYLINE.ground;
  const strip = drawStrip(c.blocks, 0, Math.PI + (2 * Math.PI * i) / n, c.colony, [], c.dark, c.tethers, c.body, c.heat, [], c.sites, c.climate);
  const top = surfaceRow(b.vision >= 1 ? b.height : 1) + SKYLINE.air, img = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = top - 1 - y, o = ((H - 1 - r) * W + ((i - SKYLINE.side) * TILE + x + W * 8) % W) * 4;
    if (r < H) img.data.set(strip.subarray(o, o + 4), (y * w + x) * 4);
  }
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h; cv.getContext("2d")!.putImageData(img, 0, 0);
  const url = cv.toDataURL();
  tiles.set(key, url);
  return url;
}

// ------------------------------------------------------------------ pictures for the build cards
export interface Pic { url: string; w: number; h: number }
const pics = new Map<string, Pic>();
/** A city as a small skyline (2: the specialization's flag). */
const CITY_PIC = ["....s...", "....s...", "..uwww..", "..uWwW..", "vvuwwwuu", "vWuWwWuW", "vvuwwwuu", "vWuWwWuW"];
const FLAG_PIC = ["....s22.", "....s22.", ...CITY_PIC];
const ARCOLOGY_PIC = ["..A..", "..3..", ".334.", ".3c4.", ".334.", ".3c4.", ".334.", ".3c4.", ".334.", ".3c4."];
function paint(key: string, w: number, h: number, put: (g: CanvasRenderingContext2D) => void): Pic {
  let p = pics.get(key);
  if (!p) {
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h; put(cv.getContext("2d")!);
    pics.set(key, p = { url: cv.toDataURL(), w, h });
  }
  return p;
}
/** A district's or building's own sprite as it stands on the ring, alone; `flag` colours a specialized city's. null if it has none. */
export function structurePic(id: string, flag = ""): Pic | null {
  const rows = id === "buried" || id === "glass" ? SEALED[id].rows : id === "city" ? (flag ? FLAG_PIC : CITY_PIC) : id === "arcology" ? ARCOLOGY_PIC : (DISTRICT[id] ?? BUILDING[id])?.rows;
  if (!rows) return null;
  const col: Record<string, string> = { ...PAL, ...GLOW, W: P.win, "2": flag, "3": "#a8c0ff", "4": "#7890c8" };
  return paint(`${id}:${flag}`, rows[0].length, rows.length, (g) => rows.forEach((line, y) => [...line].forEach((ch, x) => {
    if (ch !== ".") { g.fillStyle = col[ch] ?? ALT[ch]?.[0] ?? P.wall; g.fillRect(x, y, 1, 1); }
  })));
}
/** A patch of bare ground of this terrain and height: what shaping the land leaves. */
export function groundPic(terrain: string, height: number): Pic {
  const up = 6, down = 4, s = surfaceRow(height);
  return paint(`ground:${terrain}:${height}`, TILE, up + down, (g) => {
    const b = { terrain, height, deposit: "none", vision: 2, district: null, building: null, owned: true, border: 0, growth: 0 } as Block;
    const strip = drawStrip([b], 0, Math.PI, false);
    g.putImageData(new ImageData(new Uint8ClampedArray(strip.subarray((H - s - up) * TILE * 4, (H - s + down) * TILE * 4)), TILE, up + down), 0, 0);
  });
}

function loop() { draw(); requestAnimationFrame(loop); }
requestAnimationFrame(loop);
