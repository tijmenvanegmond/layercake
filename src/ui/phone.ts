// Phones: the map fills the screen. The side panel becomes a sheet that slides up from the bottom (from the right when
// the phone lies on its side), shut down to its tab strip until a tab or a pick opens it; the neighbours list is a
// drawer. Touch has no hover and no right button: a long press on the map is the right-click (move, attack, fly), and
// a long press anywhere else shows that thing's tooltip, where the sentences live. CSS does the rest (html.phone).
import { ui } from "./state.ts";
import { navOpen, toggleNav } from "./nav.ts";
import { tipAt } from "./tip.ts";
import { $ } from "./util.ts";
import { elementOf } from "./target.ts";

const query = matchMedia("(max-width: 760px), (max-height: 520px)");
export let phone = query.matches;
let sheet = false, lastPick = "", lastView = "";

function apply() {
  document.documentElement.classList.toggle("phone", phone);
  $("side").classList.toggle("open", sheet);
}
query.addEventListener("change", () => { phone = query.matches; if (phone && navOpen) toggleNav(); apply(); });
if (phone && navOpen) toggleNav(); // on a phone the list starts shut: the map comes first
apply();

/** After every render: a new pick (a planet on the maps, a fleet, an army, a ship) opens the sheet; a new view shuts it. */
export function phoneAfterRender() {
  if (!phone) return;
  const view = `${ui.view}:${ui.colony}:${ui.at}`;
  const pick = `${ui.view === "planet" ? "" : `${ui.selected}:${ui.gsel}`}:${ui.fleet}:${ui.army}:${ui.miner}:${ui.civ}:${ui.ship}:${ui.stack}`;
  if (view !== lastView) { lastView = view; lastPick = pick; sheet = false; }
  else if (pick !== lastPick) { lastPick = pick; if (/[0-9a-z]/.test(pick.replace(/null|undefined/g, ""))) sheet = true; }
  apply();
}

// tabs: a tap on another tab opens the sheet at it, a tap on the open tab shuts it
document.addEventListener("click", (e) => {
  if (!phone) return;
  const t = elementOf(e.target);
  const tab = t?.closest<HTMLElement>("#tabs button");
  if (tab) { sheet = !(sheet && tab.classList.contains("on")); apply(); return; }
  if (t?.closest("[data-sheet]")) { sheet = !sheet; apply(); return; }
  // a row in the neighbours drawer takes you there: the drawer gets out of the way
  if (navOpen && t?.closest("[data-nav-planet], [data-nav-sys]")) toggleNav();
}, true);

// ------------------------------------------------------------------ long press
const HOLD_MS = 450, SLOP = 10;
let press: { x: number; y: number; timer: number } | null = null;
let swallow = false, pressedAt = 0;
function cancel() { if (press) clearTimeout(press.timer); press = null; }
document.addEventListener("pointerdown", (e) => {
  swallow = false;
  if (e.pointerType !== "touch" || !e.isPrimary) { cancel(); return; }
  cancel();
  pressedAt = performance.now();
  const x = e.clientX, y = e.clientY, target = elementOf(e.target);
  press = { x, y, timer: window.setTimeout(() => { press = null; if (target) hold(target, x, y); }, HOLD_MS) };
}, true);
document.addEventListener("pointermove", (e) => { if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) cancel(); }, true);
document.addEventListener("pointerup", cancel, true);
document.addEventListener("pointercancel", cancel, true);
function hold(target: Element, x: number, y: number) {
  if (!target.isConnected) target = document.elementFromPoint(x, y) ?? target;
  if (target.closest("#stage")) {
    swallow = true;
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
  } else if (tipAt(target, x, y)) swallow = true;
  if (swallow) navigator.vibrate?.(12);
}
// the finger lifting after a long press is not a tap
document.addEventListener("click", (e) => { if (swallow) { swallow = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
// the browser's own long-press menu (Android) would give a second right-click: ours already went
document.addEventListener("contextmenu", (e) => {
  if (e.isTrusted && performance.now() - pressedAt < 1500 && (phone || swallow)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
