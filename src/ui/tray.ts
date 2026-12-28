// The alarm panel (the bell, N): what needs you now, and the news, behind one set of filters. News only shows here,
// never over the map. Clicks come from input.ts (trayClick); the filters' rules are in notes.ts.
import { planetOf, sysOf } from "../rules/galaxy.ts";
import type { NewsTopic } from "../rules/types.ts";
import { alerts } from "./alerts.ts";
import type { Alert } from "./alerts.ts";
import { esc } from "./esc.ts";
import { copyLog, notes } from "./fx.ts";
import type { Note, Place } from "./fx.ts";
import { passes, passesRest, readFilter, TOPICS, topicOf } from "./notes.ts";
import type { Filter, Here } from "./notes.ts";
import { ui } from "./state.ts";
import { $, setHtml } from "./util.ts";

const KEY = "radial-planets-notes";
let filter: Filter = readFilter((() => { try { return localStorage.getItem(KEY); } catch { return null; } })());
function setFilter(f: Filter) {
  filter = f; fresh = true;
  try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* storage blocked: for this visit only */ }
}
/** The last news you have seen (the panel was open), and where that was when it opened: later lines are marked new. */
let seen = 0, from = 0;
let wasOpen = false, fresh = false;
/** The group of alerts opened up, by its key. */
let openGroup: string | null = null;
const MAX_NEWS = 60;
/** What is on the panel now: clicks look here, since the game may have moved on under it. */
let shown: { alerts: Alert[]; news: Note[] } = { alerts: [], news: [] };

const here = (): Here => (ui.view === "planet" && ui.colony !== null ? { planet: ui.colony, sys: sysOf(ui.colony) } : { sys: ui.view === "galaxy" ? ui.gsel ?? ui.at : ui.at });
const hereName = () => { const h = here(), g = ui.empire.galaxy; return h.planet !== undefined ? planetOf(g, h.planet)?.name ?? "here" : g.systems[h.sys].name; };
const line = (a: Alert) => ({ kind: a.kind, topic: a.topic, at: a.go });

/** The bell in the bar: how many things want you, red if any is urgent, and a dot while there is news you haven't seen. */
export function alertButton() {
  const list = alerts(ui.empire), urgent = list.filter((a) => a.kind !== "info"), bad = list.some((a) => a.kind === "bad");
  const news = ui.tray ? [] : notes.filter((n) => !n.old && n.id > seen && passes(filter, n, here()));
  const dot = news.length ? `<span class="dot ${news.some((n) => n.kind === "bad") ? "bad" : ""}"></span>` : "";
  return `<button data-tray class="ib tray-btn ${ui.tray ? "on" : ""} ${bad ? "bad" : urgent.length ? "warn" : ""}" title="Alarm panel (N): ${urgent.length} need you${news.length ? `, ${news.length} new` : ""}">⚠${urgent.length ? `<span class="badge">${urgent.length}</span>` : ""}${dot}</button>`;
}

/** Alerts that say the same of three worlds or more share a row. */
function alertRows(list: Alert[]): string {
  const groups = new Map<string, { a: Alert; i: number; name: string }[]>();
  list.forEach((a, i) => {
    const name = a.go.planet !== undefined ? planetOf(ui.empire.galaxy, a.go.planet)?.name ?? "" : "";
    const key = name && a.text.startsWith(name) ? a.kind + a.text.slice(name.length) : `${i}`;
    groups.set(key, [...(groups.get(key) ?? []), { a, i, name }]);
  });
  const mark = (a: Alert) => (a.kind === "bad" ? "⚠" : a.kind === "warn" ? "⏳" : "·");
  return [...groups].map(([key, g]) => {
    if (g.length < 3) return g.map(({ a, i }) => `<button class="alert ${a.kind}" data-alert="${i}">${mark(a)} ${esc(a.text)}</button>`).join("");
    const a = g[0].a, what = a.text.slice(g[0].name.length).replace(/^(: | is )/, ""), open = openGroup === key;
    return `<button class="alert ${a.kind}" data-group="${esc(key)}" title="${open ? "Fold" : "Show which"}">${mark(a)} ${esc(what[0].toUpperCase() + what.slice(1))} <span class="many">${g.length} worlds ${open ? "▴" : "▾"}</span></button>`
      + (open ? `<div class="which">${g.map(({ i, name }) => `<button data-alert="${i}">${esc(name)}</button>`).join("")}</div>` : "");
  }).join("");
}
const newsRow = (n: Note) => `<div class="logrow ${n.kind} ${!n.old && n.id > from ? "new" : ""}"><span class="m">M${n.month}</span>`
  + (n.at ? `<button class="t go" data-golog="${n.id}" title="Go there">${esc(n.text)}</button>` : `<span class="t">${esc(n.text)}</span>`)
  + `<button class="cp" data-copylog="${n.id}" title="${n.detail ? "Copy this with its details" : "Copy this line"}">copy</button></div>`;

export function renderTray() {
  const el = $("tray");
  el.hidden = !ui.tray;
  if (!ui.tray) { wasOpen = false; return; }
  if (!wasOpen) { from = seen; el.scrollTop = 0; }
  // under the mouse nothing moves (a month's news would push another line under the click): it catches up on leaving
  else if (!fresh && el.matches(":hover") && matchMedia("(hover: hover)").matches) return;
  wasOpen = true; fresh = false;
  const all = alerts(ui.empire), h = here();
  const list = all.filter((a) => passes(filter, line(a), h)), news = notes.filter((n) => passes(filter, n, h)).slice(-MAX_NEWS).reverse();
  shown = { alerts: list, news };
  const count = (t: NewsTopic) => all.filter((a) => a.kind !== "info" && a.topic === t && passesRest(filter, line(a), h)).length;
  const chips = TOPICS.filter((t) => t.id !== "game" || filter.topics.includes("game") || notes.some((n) => topicOf(n) === "game")).map((t) => {
    const c = count(t.id);
    return `<button data-topic="${t.id}" class="${filter.topics.includes(t.id) ? "on" : ""}" title="${t.tip}">${t.label}${c ? ` <b>${c}</b>` : ""}</button>`;
  }).join("");
  const on = filter.topics.length || filter.problems || filter.here, hidden = all.length - list.length;
  const none = (what: string) => `<div class="zero hint">${on ? "Nothing with these filters." : what}</div>`;
  setHtml("tray", `<div class="filters"><button data-topic="all" class="${filter.topics.length ? "" : "on"}" title="Every topic">All</button>${chips}</div>`
    + `<div class="filters"><button data-problems class="${filter.problems ? "on" : ""}" title="Only what is going wrong">⚠ Problems</button>`
    + `<button data-here class="${filter.here ? "on" : ""}" title="Only what is about the place you are looking at">Only ${esc(hereName())}</button></div>`
    + `<h3>Needs you <span class="sub">${list.length || ""}${hidden ? ` · ${hidden} filtered out` : ""}</span></h3>${alertRows(list) || none("All quiet.")}`
    + `<h3>News ${news.length ? `<button class="cp" data-copylog="all" title="Copy the lines shown, errors with their details">copy all</button>` : ""}</h3>${news.map(newsRow).join("") || none("Nothing yet.")}`);
  seen = notes.at(-1)?.id ?? seen;
}
if (typeof document !== "undefined") $("tray").addEventListener("mouseleave", () => { if (ui.tray) { fresh = true; renderTray(); } });

/** A click on a button in the panel: the place to go to, null when the panel itself changed, "done" when nothing needs drawing. */
export function trayClick(el: HTMLElement): Place | null | "done" {
  const d = el.dataset;
  if (d.copylog) { void copyLog(d.copylog === "all" ? shown.news : shown.news.filter((n) => n.id === Number(d.copylog))); return "done"; }
  if (d.alert) return shown.alerts[Number(d.alert)]?.go ?? null;
  if (d.golog) return shown.news.find((n) => n.id === Number(d.golog))?.at ?? null;
  fresh = true;
  if (d.topic === "all") setFilter({ ...filter, topics: [] });
  else if (d.topic) { const t = d.topic as NewsTopic; setFilter({ ...filter, topics: filter.topics.includes(t) ? filter.topics.filter((x) => x !== t) : [...filter.topics, t] }); }
  else if (d.problems !== undefined) setFilter({ ...filter, problems: !filter.problems });
  else if (d.here !== undefined) setFilter({ ...filter, here: !filter.here });
  else if (d.group !== undefined) openGroup = openGroup === d.group ? null : d.group;
  return null;
}
