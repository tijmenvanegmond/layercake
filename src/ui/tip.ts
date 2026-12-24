// The one tooltip: a pixel panel that follows the cursor, for everything with a title (attribute or SVG <title>).
// Native titles are moved to data-tip as they appear, so the browser's own tooltip never shows. Modules can register
// providers for richer tips (the planet ring, the resource chips); those are refreshed on every render while shown.
// Hold Shift to keep a tip where it is.
import { px, pxText } from "./icons.ts";
import { $ } from "./util.ts";
import { elementOf } from "./target.ts";

/** Returns the tip's HTML for an element under the cursor, or null to let the next provider (or the plain title) try. */
export type Provider = { match: (el: Element) => Element | null; html: (anchor: Element) => string; delay?: number };
const providers: Provider[] = [];
export function tipProvider(p: Provider) { providers.push(p); }

const DELAY = 350; // plain titles
const tip = $("tip");
let anchor: Element | null = null, prov: Provider | null = null;
let mx = 0, my = 0, shown = false, held = false;
let timer = 0;

// ------------------------------------------------------------------ native titles -> data-tip
function adopt(root: Element | Document) {
  if (root instanceof Element && root.hasAttribute("title")) { root.setAttribute("data-tip", root.getAttribute("title")!); root.removeAttribute("title"); }
  for (const el of root.querySelectorAll("[title]")) { el.setAttribute("data-tip", el.getAttribute("title")!); el.removeAttribute("title"); }
  for (const t of root.querySelectorAll("svg title")) { t.parentElement?.setAttribute("data-tip", t.textContent ?? ""); t.remove(); }
}
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === "attributes") { if ((m.target as Element).hasAttribute("title")) adopt(m.target as Element); continue; }
    for (const n of m.addedNodes) if (n instanceof Element) { if (n.tagName === "title" && n.parentElement) adopt(n.parentElement); else adopt(n); }
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["title"] });
adopt(document);

// ------------------------------------------------------------------ what is under the cursor
function find(at: unknown): [Element, Provider | null] | null {
  const el = elementOf(at);
  if (!el || el === tip || tip.contains(el)) return null;
  for (const p of providers) { const a = p.match(el); if (a) return [a, p]; }
  const a = el.closest("[data-tip]");
  return a && a.getAttribute("data-tip") ? [a, null] : null;
}
function content(): string {
  if (!anchor) return "";
  if (prov) return prov.html(anchor);
  const [head, ...rest] = (anchor.getAttribute("data-tip") ?? "").split("\n");
  return `<div class="tt">${pxText(head)}</div>${rest.map((l) => `<div class="tl">${pxText(l)}</div>`).join("")}`;
}
function place() {
  const w = tip.offsetWidth, h = tip.offsetHeight;
  let x = mx + 16, y = my + 18;
  if (x + w > innerWidth - 4) x = Math.max(4, mx - w - 10);
  if (y + h > innerHeight - 4) y = Math.max(4, my - h - 10);
  // a build card's numbers stand beside the menu, so they never cover the other cards
  const menu = anchor?.matches("[data-mi]") ? anchor.closest("#menu")?.getBoundingClientRect() : null;
  if (menu && menu.right + w + 8 < innerWidth) x = menu.right + 4;
  else if (menu && menu.left - w - 8 > 0) x = menu.left - w - 4;
  tip.style.left = `${x}px`; tip.style.top = `${y}px`;
}
function draw() {
  timer = 0;
  const html = content();
  if (!html) { hide(); return; }
  if (tip.dataset.raw !== html) { tip.dataset.raw = html; tip.innerHTML = px(html); }
  tip.style.display = "block"; shown = true;
  tip.classList.toggle("held", held);
  if (!held) place();
}
function hide() { clearTimeout(timer); timer = 0; tip.style.display = "none"; shown = false; }

function aim(el: Element | null) {
  if (held) return;
  const f = find(el);
  const [a, p] = f ?? [null, null];
  if (a === anchor && p === prov) { if (shown || (p && !p.delay)) draw(); return; }
  anchor = a; prov = p;
  clearTimeout(timer);
  if (!a) { hide(); return; }
  const wait = shown ? 0 : (p?.delay ?? DELAY); // moving from tip to tip feels instant
  if (wait) { hide(); timer = window.setTimeout(draw, wait); } else draw();
}

// a re-render may have swapped the element under the cursor out already: look again at the point
const under = (e: MouseEvent) => { const t = elementOf(e.target); return t?.isConnected ? t : document.elementFromPoint(e.clientX, e.clientY); };
// a finger has no hover: the mouse events a tap makes don't pop tips up (a long press does, see tipAt)
let touchy = false;
for (const t of ["pointerdown", "pointermove"] as const) document.addEventListener(t, (e) => { touchy = e.pointerType === "touch"; }, true);
document.addEventListener("mousemove", (e) => { if (touchy) return; mx = e.clientX; my = e.clientY; aim(under(e)); });
document.addEventListener("mouseleave", () => { if (!held) { anchor = null; hide(); } });
document.addEventListener("mousedown", (e) => { const t = elementOf(e.target); if (!held && !(t && prov?.match(t))) { anchor = null; hide(); } }, true);
document.addEventListener("wheel", () => { if (!held && !prov) { anchor = null; hide(); } }, { passive: true });
document.addEventListener("keydown", (e) => { if (e.key === "Shift" && shown && !held) { held = true; tip.classList.add("held"); } });
document.addEventListener("keyup", (e) => { if (e.key === "Shift" && held) { held = false; tip.classList.remove("held"); anchor = null; aim(document.elementFromPoint(mx, my)); } });
addEventListener("blur", () => { held = false; anchor = null; hide(); });

/** Touch (phone.ts): a long press shows the tip of what is under the finger and keeps it up, out from under the
 *  finger, until the next touch. False when there is nothing to tell there. */
export function tipAt(el: Element, x: number, y: number): boolean {
  const f = find(el);
  if (!f) return false;
  held = false; [anchor, prov] = f; mx = x; my = y;
  draw();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  tip.style.left = `${Math.max(4, Math.min(x - w / 2, innerWidth - w - 4))}px`;
  tip.style.top = `${y - h - 30 >= 4 ? y - h - 30 : Math.min(y + 30, innerHeight - h - 4)}px`;
  held = true; tip.classList.add("held");
  return true;
}
document.addEventListener("pointerdown", (e) => { if (held && e.pointerType === "touch") { held = false; tip.classList.remove("held"); anchor = null; hide(); } }, true);

/** Call after every render: re-reads the tip (numbers change each month) and finds its element again if it was redrawn. */
export function refreshTip() {
  if (held) {
    const k = anchor?.getAttribute("data-tipk");
    if (anchor && !anchor.isConnected && k) anchor = document.querySelector(`[data-tipk="${k}"]`) ?? anchor;
    if (anchor?.isConnected) draw(); else { held = false; anchor = null; hide(); }
    return;
  }
  if (!shown && !timer) return;
  if (!anchor?.isConnected) { anchor = null; prov = null; aim(document.elementFromPoint(mx, my)); return; }
  if (shown) draw();
}
