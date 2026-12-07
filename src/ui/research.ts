// The research window: a full-screen, pannable graph of the tech tree, drawn as the layers of a cake (Interstellar on
// top, Deep at the bottom), with the research queue beside it. Opened with T or the 🔬 button. All rules come from
// ../rules/research.ts; this file only draws and forwards clicks.
import { BUILDINGS, HULLS, ORBITALS, TECH_BRANCHES, TECHS, TERRAIN, TERRAIN_ACTIONS, TERRAIN_BONUSES } from "../rules/data.ts";
import { TECH_BY_ID } from "../rules/engine.ts";
import { banked, checkQueue, dequeueTech, queueEtas, queueTech, remaining, researchRate, techDepth, techStatus } from "../rules/research.ts";
import type { TechStatus } from "../rules/research.ts";
import type { TechDef } from "../rules/types.ts";
import { sfx, toast } from "./fx.ts";
import { save, ui } from "./state.ts";
import { $, fmt, setHtml } from "./util.ts";

// ------------------------------------------------------------------ layout (fixed: the tree is data, not state)
const COL = 230, NODE_W = 188, NODE_H = 58, ROW = 72, BAND_PAD = 16, LEFT = 215, TOP = 20;
const depth = techDepth();
type Placed = { t: TechDef; x: number; y: number };
const placed: Record<string, Placed> = {};
const bands: { id: string; name: string; color: string; desc: string; soon?: string; y: number; h: number }[] = [];
{
  let y = TOP;
  for (const b of TECH_BRANCHES) {
    const rows: Record<number, number> = {};
    for (const t of TECHS.filter((x) => x.branch === b.id)) {
      const col = depth[t.id], row = rows[col] ?? 0;
      rows[col] = row + 1;
      placed[t.id] = { t, x: LEFT + col * COL, y: y + BAND_PAD + row * ROW };
    }
    const h = BAND_PAD * 2 + Math.max(1, ...Object.values(rows)) * ROW - (ROW - NODE_H);
    bands.push({ ...b, y, h });
    y += h + 6;
  }
}
const WIDTH = LEFT + (Math.max(...Object.values(depth)) + 1) * COL + 20;
const HEIGHT = bands.at(-1)!.y + bands.at(-1)!.h + TOP;

/** What a tech unlocks, read from the data tables (so new content shows up here by itself). */
export function unlocksOf(id: string): string[] {
  const out: string[] = [];
  for (const b of BUILDINGS) if (b.tech === id) out.push(`🏗 ${b.name} (${b.desc})`);
  for (const o of ORBITALS) if (o.tech === id) out.push(`🛰 ${o.name}`);
  for (const h of HULLS) if ("tech" in h && h.tech === id) out.push(`🚚 ${h.name} hull (hold ${h.hold})`);
  for (const a of TERRAIN_ACTIONS) if (a.tech === id) out.push(`⛰ ${a.name}: ${a.desc}`);
  for (const t of TERRAIN) if (t.needsTech === id) out.push(`⛰ Districts on ${t.name.toLowerCase()}`);
  for (const b of TERRAIN_BONUSES) if (b.tech === id) out.push(`✦ ${b.desc}`);
  return out;
}

// ------------------------------------------------------------------ camera
const cam = { x: 0, y: 0, k: 1 };
let fitted = false;
function fit() {
  const el = $("rs-graph");
  const w = el.clientWidth, h = el.clientHeight;
  cam.k = Math.max(0.45, Math.min(1, w / WIDTH, h / HEIGHT));
  cam.x = Math.max(0, (w - WIDTH * cam.k) / 2);
  cam.y = Math.max(0, (h - HEIGHT * cam.k) / 2);
  fitted = true;
}
function applyCam() {
  const g = document.getElementById("rs-cam");
  if (g) g.setAttribute("transform", `translate(${cam.x.toFixed(1)} ${cam.y.toFixed(1)}) scale(${cam.k.toFixed(3)})`);
}

// ------------------------------------------------------------------ render
let hover: string | null = null;
export function openResearch(open = !ui.research) {
  ui.research = open;
  $("research").hidden = !open;
  if (open) { fitted = false; renderResearch(); }
  sfx.click();
}

const STATUS_TEXT: Record<TechStatus, string> = { known: "Researched", queued: "Queued", available: "Available", locked: "Locked", soon: "Coming later" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

export function renderResearch() {
  if (!ui.research) return;
  const e = ui.empire, rate = researchRate(e), bank = banked(e), queue = e.research?.queue ?? [], etas = queueEtas(e);
  const etaOf = (id: string) => etas[queue.indexOf(id)];
  const months = (m: number) => (Number.isFinite(m) ? `${m} mo` : "never at this rate");
  const status = Object.fromEntries(TECHS.map((t) => [t.id, techStatus(e, t.id)])) as Record<string, TechStatus>;

  // header
  setHtml("rs-head", `<b>🔬 Research</b><span class="zero">+${fmt(rate)} a month from every colony together${bank >= 1 ? ` · ${fmt(bank)} banked` : ""}</span>`
    + `<span class="spacer"></span><span class="zero hint">Click: queue (with what it needs) · Shift-click: research next · Click a queued tech: remove · Drag to pan, wheel to zoom</span>`
    + `<button data-rs-fit title="Fit the tree to the window">⤢ Fit</button><button data-rs-close title="Close (T or Esc)">✕</button>`);

  // graph
  let g = "";
  for (const b of bands) {
    g += `<rect class="band" x="0" y="${b.y}" width="${WIDTH}" height="${b.h}" rx="10" fill="${b.color}" fill-opacity="${b.soon ? 0.05 : 0.09}" stroke="${b.color}" stroke-opacity=".3" ${b.soon ? `stroke-dasharray="6 5"` : ""}/>`
      + `<text class="bname" x="14" y="${b.y + 24}" fill="${b.color}">${b.name}</text>`
      + `<text class="bdesc" x="14" y="${b.y + 40}">${b.soon ? `coming with ${b.soon}` : ""}</text>`;
  }
  for (const p of Object.values(placed)) for (const r of p.t.requires ?? []) {
    const q = placed[r];
    const x1 = q.x + NODE_W, y1 = q.y + NODE_H / 2, x2 = p.x, y2 = p.y + NODE_H / 2, mx = (x1 + x2) / 2;
    const cls = status[r] === "known" ? (status[p.t.id] === "known" ? "done" : "open") : "";
    const hot = hover === p.t.id || hover === r ? "hot" : "";
    g += `<path class="edge ${cls} ${hot} ${p.t.soon ? "soon" : ""}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}"/>`;
  }
  for (const p of Object.values(placed)) {
    const t = p.t, st = status[t.id], col = TECH_BRANCHES.find((b) => b.id === t.branch)!.color;
    const pct = st === "known" ? 1 : Math.min(1, (e.research?.progress[t.id] ?? 0) / t.cost);
    const k = queue.indexOf(t.id);
    const sub = st === "known" ? "✓ researched" : st === "soon" ? `coming with ${t.soon}` : st === "queued" ? `#${k + 1} · ${fmt(remaining(e, t.id))} 🔬 left · ${months(etaOf(t.id))}`
      : `${t.cost} 🔬 · ${rate > 0 ? `~${Math.ceil(remaining(e, t.id) / rate)} mo` : "no research yet"}`;
    g += `<g class="node ${st} ${hover === t.id ? "hover" : ""}" data-rt="${t.id}" transform="translate(${p.x} ${p.y})">`
      + `<rect class="nb" width="${NODE_W}" height="${NODE_H}" rx="8"/>`
      + (pct > 0 ? `<rect class="np" width="${(NODE_W * pct).toFixed(1)}" height="${NODE_H}" rx="8" fill="${col}"/>` : "")
      + `<rect width="5" height="${NODE_H}" rx="2" fill="${col}"/>`
      + `<text class="nn" x="14" y="23">${st === "locked" ? "🔒 " : st === "soon" ? "⋯ " : ""}${esc(t.name)}</text>`
      + `<text class="ns" x="14" y="43">${sub}</text>`
      + (k >= 0 ? `<circle cx="${NODE_W - 4}" cy="4" r="11" class="qb"/><text class="qn" x="${NODE_W - 4}" y="8">${k + 1}</text>` : "")
      + `</g>`;
  }
  const graph = $("rs-graph");
  if (!graph.querySelector("svg")) graph.innerHTML = `<svg id="rs-svg"><g id="rs-cam"><g id="rs-tree"></g></g></svg>`;
  const tree = document.getElementById("rs-tree")!;
  if (tree.getAttribute("data-html") !== g) { tree.innerHTML = g; tree.setAttribute("data-html", g); }
  if (!fitted) fit();
  applyCam();

  // queue and details
  const qHtml = queue.length ? queue.map((id, i) => {
    const t = TECH_BY_ID[id], pct = Math.round(Math.min(1, (e.research.progress[id] ?? 0) / t.cost) * 100);
    return `<div class="qrow ${i === 0 ? "active" : ""}" data-rhover="${id}"><span class="qfill" style="width:${pct}%"></span><span>${i + 1}. ${t.name}</span>`
      + `<span class="eta">${months(etas[i])}</span>${i ? `<button data-rs-front="${id}" title="Research this next">↑</button>` : ""}<button data-rs-drop="${id}" title="Remove (and what needs it)">✕</button></div>`;
  }).join("") : `<div class="zero">Nothing queued. Research banks up in your colonies${bank >= 1 ? ` (${fmt(bank)} so far)` : ""} and is spent as soon as you queue a tech.</div>`;
  const d = hover ? TECH_BY_ID[hover] : null;
  let det = "";
  if (d) {
    const st = status[d.id], un = unlocksOf(d.id), why = st === "known" ? null : checkQueue(e, d.id);
    det = `<h3 style="margin-top:12px">${d.name}</h3><div class="zero">${TECH_BRANCHES.find((b) => b.id === d.branch)!.name} · ${STATUS_TEXT[st]} · ${d.cost} 🔬</div><div>${d.desc}</div>`
      + (d.requires?.length ? `<div class="zero">Needs: ${d.requires.map((r) => `${status[r] === "known" ? "✓" : "○"} ${TECH_BY_ID[r].name}`).join(", ")}</div>` : "")
      + (un.length ? `<ul>${un.map((u) => `<li>${esc(u)}</li>`).join("")}</ul>` : "")
      + (why && st !== "queued" ? `<div class="why">${why}</div>` : "");
  }
  setHtml("rs-side", `<h3>Queue</h3>${qHtml}${det || `<div class="zero" style="margin-top:12px;font-size:12px">Hover a tech to see what it unlocks.</div>`}`);
}

// ------------------------------------------------------------------ input
function act(id: string, front: boolean) {
  const st = techStatus(ui.empire, id);
  if (st === "known") return;
  if (st === "queued" && !front) { ui.empire = dequeueTech(ui.empire, id); sfx.demolish(); }
  else {
    const why = st === "queued" ? null : checkQueue(ui.empire, id);
    if (why) { sfx.error(); toast(why, "bad"); return; }
    const before = ui.empire.research.queue.length;
    ui.empire = queueTech(ui.empire, id, front);
    const added = ui.empire.research.queue.length - before;
    sfx.research();
    if (added > 1) toast(`🔬 Queued ${TECH_BY_ID[id].name} and ${added - 1} tech${added > 2 ? "s" : ""} it needs`, "good");
  }
  save();
  renderResearch();
}

const root = $("research");
let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
root.addEventListener("pointerdown", (ev) => {
  if (!(ev.target as Element).closest("#rs-graph") || ev.button !== 0) return;
  drag = { x: ev.clientX, y: ev.clientY, cx: cam.x, cy: cam.y, moved: false };
});
window.addEventListener("pointermove", (ev) => {
  if (drag) {
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) { cam.x = drag.cx + dx; cam.y = drag.cy + dy; applyCam(); $("rs-graph").classList.add("dragging"); }
    return;
  }
  if (!ui.research) return;
  const n = (ev.target as Element).closest?.("[data-rt],[data-rhover]");
  const id = n ? n.getAttribute("data-rt") ?? n.getAttribute("data-rhover") : null;
  if (id !== hover) { hover = id; renderResearch(); }
});
window.addEventListener("pointerup", (ev) => {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  $("rs-graph").classList.remove("dragging");
  if (moved) return;
  const n = (ev.target as Element).closest?.("[data-rt]");
  if (n) act(n.getAttribute("data-rt")!, ev.shiftKey);
});
$("research").addEventListener("wheel", (ev) => {
  if (!(ev.target as Element).closest("#rs-graph")) return;
  ev.preventDefault();
  const r = $("rs-graph").getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top;
  const k = Math.max(0.35, Math.min(1.8, cam.k * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
  cam.x = px - ((px - cam.x) * k) / cam.k; cam.y = py - ((py - cam.y) * k) / cam.k; cam.k = k;
  applyCam();
}, { passive: false });
root.addEventListener("click", (ev) => {
  const el = (ev.target as Element).closest("button") as HTMLButtonElement | null;
  if (!el) return;
  if (el.dataset.rsClose !== undefined) openResearch(false);
  else if (el.dataset.rsFit !== undefined) { fit(); applyCam(); }
  else if (el.dataset.rsFront) act(el.dataset.rsFront, true);
  else if (el.dataset.rsDrop) { ui.empire = dequeueTech(ui.empire, el.dataset.rsDrop); save(); sfx.demolish(); renderResearch(); }
});
window.addEventListener("resize", () => { if (ui.research) { fitted = false; renderResearch(); } });

/** The side panel's research summary: what is being researched, how fast, and a way into the tree. */
export function renderTechs() {
  const e = ui.empire, queue = e.research?.queue ?? [], etas = queueEtas(e), rate = researchRate(e), bank = banked(e);
  const rows = queue.slice(0, 3).map((id, i) => {
    const t = TECH_BY_ID[id], pct = Math.round(Math.min(1, (e.research.progress[id] ?? 0) / t.cost) * 100);
    return `<div class="qrow ${i === 0 ? "active" : ""}"><span class="qfill" style="width:${pct}%"></span><span>${t.name}</span><span class="eta">${Number.isFinite(etas[i]) ? `${etas[i]} mo` : "…"}</span></div>`;
  }).join("");
  const more = queue.length > 3 ? `<div class="zero" style="font-size:12px">+${queue.length - 3} more queued</div>` : "";
  const idle = queue.length ? "" : `<div class="zero" style="font-size:12px">Nothing queued${bank >= 1 ? `: ${fmt(bank)} 🔬 banked` : ""}. Open the tree to pick what to research.</div>`;
  setHtml("techs", `<h3>Research <span class="zero" style="text-transform:none;letter-spacing:0">+${fmt(rate)} 🔬/month empire-wide</span></h3>${rows}${more}${idle}`
    + `<button data-openresearch class="big" style="margin-top:4px">🔬 Research tree <kbd>T</kbd></button>`);
}
