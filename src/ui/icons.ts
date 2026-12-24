// Pixel icons: 8x8 palette-string sprites (like the ring art in pixel.ts), drawn once to data URLs and used as CSS
// backgrounds. The UI still writes emoji in its strings; px() swaps the ones in text for these icons, so every panel
// gets them without each having to know (attributes, <option>s and <select>s keep the emoji: they can't hold images).

const K = "#14121e"; // outline
const BASE: Record<string, string> = { k: K, w: "#f0ead6", h: "#b8afa0", g: "#8d8478", y: "#ffd34a", Y: "#fff4b0", r: "#e0604f", b: "#7fa8ff", B: "#c8dcff" };

type Sprite = { rows: string[]; pal?: Record<string, string> };
const S: Record<string, Sprite> = {
  minerals: { pal: { o: "#e8a650", g: "#7d7468", h: "#a89f90" }, rows: [
    "..kkkk..", ".khhggk.", "khgoggok", "kggggogk", "kgoggggk", "kggoogk.", ".kggggk.", "..kkkk.."] },
  energy: { rows: [
    "....kkkk", "...kYyk.", "..kYyk..", ".kYyyykk", "kkkkyyk.", "...kyk..", "..kyk...", "..kk...."] },
  food: { pal: { g: "#6fbf4f", l: "#b6f08a", s: "#4f8a35" }, rows: [
    "kk....kk", "klk..klk", "kglkklgk", ".kggggk.", "..kssk..", "...sk...", "..kssk..", ".kkkkkk."] },
  alloys: { pal: { h: "#e4eaf8", s: "#8f9ab8", m: "#c0c8e0" }, rows: [
    "........", "..kkkkk.", ".khhhhmk", "khhhhmmk", "kmmmmmsk", "kssssssk", "kkkkkkk.", "........"] },
  research: { pal: { c: "#7fb0ff", C: "#e0ecff", w: "#c8d4e8" }, rows: [
    ".kkkkkk.", "..kwwk..", "..kwwk..", "..kcck..", ".kcCcck.", "kccccCck", "kcCcccck", ".kkkkkk."] },
  // a fuel cell glowing violet
  fuel: { pal: { v: "#a05cff", V: "#e2c4ff", g: "#8f9ab8" }, rows: [
    "..kkkk..", "..kggk..", ".kkkkkk.", ".kvVvvk.", ".kVVvvk.", ".kvvvvk.", ".kggggk.", ".kkkkkk."] },
  pops: { pal: { p: "#e9d0a8", c: "#7fa8ff", C: "#5a7fd0" }, rows: [
    "..kkkk..", ".kppppk.", ".kppppk.", "..kkkk..", ".kcccck.", "kcccccCk", "kcccccCk", "kkkkkkkk"] },
  battery: { pal: { g: "#6fdc6f", G: "#b8f8a8" }, rows: [
    "...kk...", "..kkkk..", ".kGgggk.", ".kggggk.", ".kGgggk.", ".kggggk.", ".kggggk.", ".kkkkkk."] },
  plug: { rows: [
    "..k..k..", "..k..k..", ".kkkkkk.", ".khhhhk.", ".khhhhk.", "..khhk..", "...kk...", "...kk..."] },
  happy: { rows: [
    "..kkkk..", ".kyyyyk.", "kykyykyk", "kyyyyyyk", "kykyykyk", "kyykkyyk", ".kyyyyk.", "..kkkk.."] },
  meh: { pal: { y: "#e8c060" }, rows: [
    "..kkkk..", ".kyyyyk.", "kykyykyk", "kyyyyyyk", "kyyyyyyk", "kykkkkyk", ".kyyyyk.", "..kkkk.."] },
  frost: { pal: { f: "#90d8ff", F: "#e0f4ff" }, rows: [
    "...f....", ".f.F.f..", "..fFf...", "fFFFFFf.", "..fFf...", ".f.F.f..", "...f....", "........"] },
  fire: { pal: { f: "#ff7a2a", F: "#ffb040" }, rows: [
    "...k....", "..kfk...", ".kffk.k.", ".kfFfkfk", "kfFFffk.", "kfFYFfk.", "kffFffk.", ".kkkkk.."] },
  wrench: { rows: [
    "....k.k.", "....khk.", "...khhk.", "..khhk..", ".khhk...", "khhk....", "kgk.....", ".k......"] },
  angry: { pal: { y: "#e8804a" }, rows: [
    "..kkkk..", ".kyyyyk.", "kkyyyykk", "kykyykyk", "kyyyyyyk", "kyykkyyk", ".kkyykk.", "..kkkk.."] },
  credits: { pal: { o: "#c99a20" }, rows: [
    "..kkkk..", ".kyyyyk.", "kyYoyyok", "kyYyoyyk", "kyYyyoyk", "kyyoyyok", ".koyyok.", "..kkkk.."] },
  core: { pal: { o: "#ff8a32", Y: "#ffd070", r: "#d8482a", c: "#6a3a2e" }, rows: [
    "..kkkk..", ".kcccck.", "kcrrrrck", "kcroorck", "kcroYrck", "kcrrrrck", ".kcccck.", "..kkkk.."] },
  orbit: { rows: [
    "bbk..kbb", "Bbk..kBb", "bbkkkkbb", "Bbkhwkbb", "bbkhhkBb", "bbkkkkbb", "bbk..kbb", "Bbk..kbb"] },
  surface: { pal: { g: "#7d8f5a", s: "#5d6b45" }, rows: [
    "........", "...kk...", "..kwwk..", "..kwgk.k", ".kgggkkg", ".kggsgsg", "kggsggsg", "kkkkkkkk"] },
  build: { pal: { r: "#c8664a", R: "#e8906a" }, rows: [
    "kkkkkkkk", "kRrkRrrk", "kkkkkkkk", "kRrrkRrk", "kkkkkkkk", "kRrkRrrk", "kkkkkkkk", "........"] },
  wait: { rows: [
    "kkkkkkkk", ".kyyyyk.", "..kyyk..", "...kk...", "...kk...", "..k.yk..", ".kyyyyk.", "kkkkkkkk"] },
  crate: { pal: { o: "#b0804a", d: "#7a5530" }, rows: [
    "kkkkkkkk", "kooooook", "kkkkkkkk", "kodkkdok", "kodkkdok", "kooooook", "kddddddk", "kkkkkkkk"] },
  rocket: { pal: { o: "#ffa040" }, rows: [
    "...kk...", "..kwwk..", "..kwbk..", "..kwwk..", ".kkwwkk.", "krkwwkrk", "kk.oo.kk", "...oo..."] },
  home: { rows: [
    "...kk...", "..krrk..", ".krrrrk.", "krrrrrrk", ".kwwwwk.", ".kwkkwk.", ".kwkkwk.", ".kkkkkk."] },
  star: { rows: [
    "...y....", ".y.y.y..", "..yyy...", "yyyYyyy.", "..yyy...", ".y.y.y..", "...y....", "........"] },
  planet: { pal: { p: "#c98a5a", P: "#e8b080", r: "#ffd36b" }, rows: [
    "..kkkk..", ".kpppPk.", "kppppPPk", "rrrrrrrr", "kppppppk", ".kppppk.", "..kkkk..", "........"] },
  galaxy: { pal: { v: "#a08cff", W: "#fff4d0" }, rows: [
    "...vvv..", ".vv...v.", "v..ww..v", "v.wWWw.v", "v.wWWw.v", "v..ww..v", ".v...vv.", "..vvv..."] },
  soundOn: { rows: [
    "...k....", "..kk.w..", "kkhk..w.", "khhk..w.", "khhk..w.", "kkhk..w.", "..kk.w..", "...k...."] },
  soundOff: { rows: [
    "...k....", "..kk....", "kkhkr.r.", "khhk.r..", "khhkr.r.", "kkhk....", "..kk....", "...k...."] },
  pause: { rows: [
    "........", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", ".ww..ww.", "........"] },
  play: { rows: [
    "........", ".w......", ".www....", ".wwwww..", ".wwwww..", ".www....", ".w......", "........"] },
  fast: { rows: [
    "........", "w...w...", "ww..ww..", "www.www.", "www.www.", "ww..ww..", "w...w...", "........"] },
  up: { rows: [
    "...ww...", "..wwww..", ".wwwwww.", "...ww...", "...ww...", "...ww...", "...ww...", "........"] },
  down: { rows: [
    "........", "...ww...", "...ww...", "...ww...", "...ww...", ".wwwwww.", "..wwww..", "...ww..."] },
  close: { rows: [
    "........", ".w....w.", "..w..w..", "...ww...", "...ww...", "..w..w..", ".w....w.", "........"] },
  synergy: { pal: { g: "#5fd38a", G: "#b6ffd0" }, rows: [
    "...g....", "...g....", "..gGg...", "ggGwGgg.", "..gGg...", "...g....", "...g....", "........"] },
  warn: { rows: [
    "...yy...", "..yyyy..", "..ykky..", ".yykkyy.", ".yykkyy.", "yyyyyyyy", "yyykkyyy", "yyyyyyyy"] },
  lock: { rows: [
    "..kkkk..", ".kh..hk.", ".kh..hk.", "kkkkkkkk", "kyyyyyyk", "kyyykyyk", "kyyykyyk", "kkkkkkkk"] },
  clock: { rows: [
    "..kkkk..", ".kwwwwk.", "kwwkwwwk", "kwwkwwwk", "kwwkkkwk", "kwwwwwwk", ".kwwwwk.", "..kkkk.."] },
  auto: { rows: [
    "...kk...", ".kkkkkk.", "kwwwwwwk", "kwbwwbwk", "kwwwwwwk", "kwkkkkwk", ".kkkkkk.", "........"] },
  freighter: { pal: { o: "#d0a060" }, rows: [
    "........", "kkkkk...", "koookkk.", "koookbbk", "koookkkk", "kkkkkkkk", ".kk..kk.", "........"] },
  yard: { rows: [
    "....kk.k", "....khkh", "....khhk", "...khhk.", "..khhk..", ".khhk...", "khhk....", "kkk....."] },
  swords: { pal: { s: "#a07a50" }, rows: [
    "w.....w.", ".w...w..", "..w.w...", "...w....", "..w.w...", ".sw.ws..", "s.....s.", "........"] },
  map: { pal: { p: "#d8c89a", s: "#a8986a" }, rows: [
    "kkkkkkkk", "kppspppk", "kpsspbpk", "kpspbbpk", "kppbbppk", "kpbbppsk", "kppppssk", "kkkkkkkk"] },
  menu: { rows: [
    "........", "wwwwwww.", "........", "wwwwwww.", "........", "wwwwwww.", "........", "........"] },
  pixel: { pal: { a: "#5fd38a", c: "#7fa8ff", e: "#e8a650" }, rows: [
    "aaaacccc", "aaaacccc", "aaaacccc", "aaaacccc", "eeeewwww", "eeeewwww", "eeeewwww", "eeeewwww"] },
  night: { pal: { m: "#c8dcff" }, rows: [
    "..kkkk..", ".kmmkyk.", "kmmk.yyk", "kmk..yyk", "kmk..yyk", "kmmk.yyk", ".kmmkyk.", "..kkkk.."] },
};

/** Which emoji become which icon. */
const EMOJI: Record<string, string> = {
  "⛏": "minerals", "⚡": "energy", "🌾": "food", "⚙": "alloys", "🔬": "research", "⛽": "fuel", "👥": "pops", "👷": "pops", "💰": "credits", "🔋": "battery", "🔌": "plug",
  "🛰": "orbit", "🏔": "surface", "⛰": "surface", "⚒": "build", "🏗": "build", "⏳": "wait", "📦": "crate", "🚀": "rocket", "🏠": "home",
  "☀": "star", "🪐": "planet", "🌌": "galaxy", "🔊": "soundOn", "🔇": "soundOff", "⏸": "pause", "▶": "play", "⏩": "fast",
  "⬆": "up", "⬇": "down", "✕": "close", "✦": "synergy", "⚠": "warn", "🔒": "lock", "⏱": "clock", "🤖": "auto", "🚚": "freighter",
  "⚔": "swords", "🛠": "yard", "😊": "happy", "😐": "meh", "😠": "angry", "🌋": "core", "🔥": "fire", "❄": "frost", "🔧": "wrench",
};
const EMOJI_RE = new RegExp(`(${Object.keys(EMOJI).map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\uFE0F?`, "gu");

export const icon = (name: string) => `<i class="ic i-${name}"></i>`;

/** Swap emoji in an HTML string's text (never inside tags, <option>s or <select>s) for pixel icons. */
export function px(html: string): string {
  if (!EMOJI_RE.test(html)) return html;
  EMOJI_RE.lastIndex = 0;
  let depth = 0; // inside <select>/<option>
  return html.split(/(<[^>]*>)/).map((part) => {
    if (part.startsWith("<")) {
      if (/^<(select|option)\b/i.test(part)) depth++;
      else if (/^<\/(select|option)>/i.test(part)) depth = Math.max(0, depth - 1);
      return part;
    }
    return depth ? part : part.replace(EMOJI_RE, (_, e: string) => icon(EMOJI[e]));
  }).join("");
}

/** Escape plain text, then give it icons (toasts and log lines are plain text from the rules). */
export const pxText = (text: string) => px(text.replace(/&/g, "&amp;").replace(/</g, "&lt;"));

/** 9-slice pixel frames: 6x6 art pixels (2 css px each) with notched corners, an outline and a bevel. Published as CSS
 *  variables for border-image, so any element can wear one: border-image: var(--f-btn) 4 fill / 4px. */
const FRAMES: Record<string, [fill: string, light: string, shade: string, outline: string]> = {
  panel: ["#151829", "#262b48", "#0d0f1c", "#05060c"],
  well: ["#0e1020", "#090a14", "#1f2440", "#05060c"],
  btn: ["#232945", "#3a4372", "#141830", "#05060c"],
  hover: ["#2a3256", "#56629c", "#161a34", "#05060c"],
  on: ["#2c3a78", "#6f86e0", "#1a2350", "#05060c"],
  down: ["#1a1f38", "#10132a", "#3a4372", "#05060c"],
  gold: ["#2a2618", "#8a7438", "#17140b", "#05060c"],
  bad: ["#2e1518", "#7a3438", "#170a0c", "#05060c"],
  good: ["#14281e", "#3a7a52", "#0a160f", "#05060c"],
  tab: ["#10132a", "#1f2440", "#0b0d1c", "#05060c"],
};
function frame([f, l, s, o]: (typeof FRAMES)[string]) {
  const r = (x: number, y: number, w: number, h: number, c: string) => `<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='${c}'/>`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 6 6' shape-rendering='crispEdges'>`
    + r(1, 0, 4, 1, o) + r(1, 5, 4, 1, o) + r(0, 1, 1, 4, o) + r(5, 1, 1, 4, o) + r(1, 1, 4, 4, f)
    + r(1, 1, 4, 1, l) + r(1, 1, 1, 4, l) + r(1, 4, 4, 1, s) + r(4, 2, 1, 3, s) + `</svg>`;
  return `url("data:image/svg+xml,${svg.replace(/#/g, "%23").replace(/</g, "%3C").replace(/>/g, "%3E")}")`;
}

/** Draw every sprite once and publish them as CSS classes, plus the frames as CSS variables. */
export function initIcons() {
  if (typeof document === "undefined" || document.getElementById("px-icons")) return;
  const c = document.createElement("canvas");
  c.width = 8; c.height = 8;
  const g = c.getContext("2d");
  if (!g) return;
  let css = `:root{${Object.entries(FRAMES).map(([k, v]) => `--f-${k}:${frame(v)};`).join("")}}\n`;
  for (const [name, s] of Object.entries(S)) {
    g.clearRect(0, 0, 8, 8);
    const pal: Record<string, string> = { ...BASE, K, ...s.pal };
    s.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === "." || ch === " " || !pal[ch]) return;
      g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1);
    }));
    css += `.i-${name}{background-image:url(${c.toDataURL()})}\n`;
  }
  const st = document.createElement("style");
  st.id = "px-icons";
  st.textContent = css;
  document.head.appendChild(st);
}
