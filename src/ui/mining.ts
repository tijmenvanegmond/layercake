// Mining ships and debris fields in the UI: the outliner's Mining rows, the picked ship's order card, the debris drawn
// round planets on the system map and its line in the planet panel. The ships themselves are drawn moving on the
// maps by movers.ts (minerArt here).
import { BELT, DEBRIS } from "../rules/data.ts";
import { beltYield, depotOf, minerIncome, minerTime, underWay } from "../rules/bodies.ts";
import type { Job, Miner } from "../rules/bodies.ts";
import { goodsIn } from "../rules/debris.ts";
import type { Debris } from "../rules/debris.ts";
import { checkMinerJob, landed, playerSide, RIVAL_BY_ID } from "../rules/empire.ts";
import { laneNeighbours, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import type { Resource, Stock } from "../rules/types.ts";
import { esc } from "./esc.ts";
import { osec } from "./command.ts";
import { ui } from "./state.ts";
import { RES_SHORT } from "./util.ts";

const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";
const months = (m: number) => `${Math.max(0, m)} mo`;
const goodsText = (g: Partial<Stock>, sign = "") => (Object.entries(g) as [Resource, number][]).filter(([, v]) => v > 0).map(([k, v]) => `${sign}${Math.round(v)}${RES_SHORT[k]}`).join(" ") || "nothing";
export const debrisOf = (planet: number): Debris | undefined => (ui.empire.debris ?? []).find((d) => d.planet === planet);
/** A mining ship's name: its hull number. */
export const minerName = (m: Miner) => `Miner ${m.id}`;
const jobText = (j: Job) => `${j.kind === "belt" ? "⛏" : "♻"} ${pname(j.at)}`;

/** What a ship is doing, as a status word, a class for its colour, and where. */
export function minerStatus(m: Miner): { label: string; cls: string; where: string } {
  const e = ui.empire, depot = depotOf(e.galaxy, playerSide(e), m);
  if (m.to !== undefined && underWay(m, e.month)) {
    const left = months((m.arrive ?? 0) - e.month), home = goodsIn(m.hold) > 0 && depot?.planet === m.to && m.to !== m.job?.at;
    return home ? { label: "⇣ Hauling", cls: "good", where: `${goodsText(m.hold)} → ${pname(m.to)} · ${left}` } : { label: "➤ Flying", cls: "", where: `${pname(m.to)} · ${left}` };
  }
  if (m.job && m.at === m.job.at) return m.job.kind === "belt" ? { label: "⛏ Mining", cls: "", where: pname(m.at) } : { label: "♻ Salvaging", cls: "warn", where: pname(m.at) };
  if (goodsIn(m.hold) > 0 && depot?.planet === m.at && depot.state.blockaded) return { label: "⚠ Can't unload", cls: "bad", where: `${pname(m.at)} is blockaded` };
  return { label: m.auto ? "… Looking for work" : "Idle", cls: "dim", where: pname(m.at) };
}

/** The outliner's Mining rows: one per ship. */
export function minerRows(): string {
  const ms = ui.empire.miners;
  if (!ms.length) return "";
  const hauling = ms.filter((m) => minerStatus(m).label.includes("Hauling")).length, idle = ms.filter((m) => !m.job && !m.auto).length;
  let html = osec("mining", "Mining", `${ms.length}${hauling ? ` · ${hauling} hauling` : ""}${idle ? ` · ${idle} idle` : ""}`);
  if (ui.folded.has("mining")) return html;
  for (const m of ms) {
    const st = minerStatus(m), fill = goodsIn(m.hold) / BELT.hold;
    html += `<button class="orow miner ${ui.miner === m.id ? "on" : ""}" data-minercard="${m.id}" title="Pick ${minerName(m)}: give it a job, or right-click a belt, a debris field or your colony on the system map">`
      + `<span class="on">${minerName(m)}${m.auto ? ' <small class="zero">auto</small>' : ""}</span><span class="os">${holdPips(fill)}</span>`
      + `<span class="ol"><span class="st ${st.cls}">${st.label}</span> <span class="where">${esc(st.where)}</span></span></button>`;
  }
  return html;
}
/** A little bar of how full the hold is. */
const holdPips = (f: number) => `<span class="hold" title="Hold ${Math.round(f * 100)}% full"><span style="width:${Math.round(Math.min(1, f) * 100)}%"></span></span>`;

/** Jobs worth offering a ship: belts in systems where you have a colony and next door, and every debris field you
 *  know of, nearest first. */
function jobsFor(m: Miner): Job[] {
  const e = ui.empire, mine = new Set(e.colonies.filter(landed).map((c) => sysOf(c.planet)));
  const near = new Set([...mine, ...[...mine].flatMap((s) => laneNeighbours(e.galaxy, s))].filter((s) => e.known.includes(s)));
  const jobs: Job[] = (e.debris ?? []).filter((d) => e.known.includes(sysOf(d.planet))).map((d) => ({ kind: "salvage", at: d.planet }));
  for (const s of near) e.galaxy.systems[s].planets.forEach((p, k) => { if (p.kind === "belt") jobs.push({ kind: "belt", at: pid(s, k) }); });
  const from = m.to ?? m.at, t = (j: Job) => minerTime(e.galaxy, from, j.at);
  return jobs.sort((a, b) => t(a) - t(b)).slice(0, 8);
}

/** The picked mining ship: what it does and carries, and its orders. */
export function minerPanel(m: Miner): string {
  const e = ui.empire, st = minerStatus(m), depot = depotOf(e.galaxy, playerSide(e), m);
  const inc = minerIncome(e.galaxy, [m], e.debris ?? []);
  let html = `<div class="opanel"><div class="row ptitle"><b>⛏ ${minerName(m)}</b>`
    + `<button class="ib" data-minerjump="${m.id}" title="Show it on the system map">⌖</button><button class="ib" data-unpick title="Let go (Esc)">✕</button></div>`
    + `<div class="fwhere"><span class="st ${st.cls}">${st.label}</span> <span class="where">${esc(st.where)}</span></div>`
    + `<div class="fstats"><span title="What it carries: full (${BELT.hold}), it flies home to unload">Hold ${Math.round(goodsIn(m.hold))}/${BELT.hold} ${holdPips(goodsIn(m.hold) / BELT.hold)}</span>`
    + `${m.job ? `<span title="Roughly, over its trips">${goodsText(inc, "+")}/mo</span>` : ""}</div>`
    + `<div class="fcargo">Job: <b>${m.job ? jobText(m.job) : "none"}</b>${m.auto ? " <small class=\"zero\">(auto picks)</small>" : ""} · unloads at <b>${depot ? esc(pname(depot.planet)) : "?"}</b></div>`;
  // jobs: a button each, nearest first
  const jobs = jobsFor(m);
  if (jobs.length) {
    html += `<div class="osec">Send it to</div><div class="minejobs">`;
    for (const j of jobs) {
      const why = checkMinerJob(e, j, m.id), on = m.job?.kind === j.kind && m.job.at === j.at;
      const t = minerTime(e.galaxy, m.to ?? m.at, j.at);
      const what = j.kind === "belt" ? `${goodsText(beltYield(planetOf(e.galaxy, j.at)!), "+")}/mo dug` : `${Math.round(goodsIn(debrisOf(j.at)?.goods ?? {}))} goods of wreckage`;
      html += `<button class="${on ? "on" : ""}" data-minerjob="${m.id}" data-kind="${j.kind}" data-at="${j.at}" ${why ? `disabled title="${why}"` : `title="Work here: ${what}, ${t ? `${months(t)} away` : "right here"}"`}>`
        + `${jobText(j)} <small>${what} · ${t ? months(t) : "here"}${why ? ` · ${why}` : ""}</small></button>`;
    }
    html += `</div>`;
  }
  const homes = e.colonies.filter(landed);
  html += `<div class="row escort">Unload at <select data-minerhome="${m.id}"><option value="-1" ${m.home === undefined ? "selected" : ""}>Nearest colony</option>`
    + homes.map((c) => `<option value="${c.planet}" ${m.home === c.planet ? "selected" : ""}>${esc(pname(c.planet))}</option>`).join("") + `</select></div>`;
  html += `<div class="row fbtns"><button data-minerauto="${m.id}" class="${m.auto ? "on" : ""}" title="${m.auto ? "It picks its own job every trip (fresh debris first). Click to stop that" : "Let it pick its own job every trip: the best paying belt or debris field near your colonies"}">⟳ Auto</button>`
    + `<button data-minerhomego="${m.id}" ${goodsIn(m.hold) > 0 && depot && depot.planet !== m.at ? `title="Take what it carries home now"` : `disabled title="Nothing to take home, or it is home"`}>⇣ Unload now</button>`
    + `<button data-minerstop="${m.id}" ${m.job || m.auto ? `title="Drop its job: it waits where it ends up"` : `disabled title="Nothing to stop"`}>■ Stop</button></div>`
    + `<div class="fhint">Right-click a belt or a debris field: work it · your colony: unload there</div></div>`;
  return html;
}

/** A mining ship drawn small: a squat grey hull, a stripe of its side's colour, a glowing engine, and ore on its back
 *  when loaded. Heading in degrees (0: pointing right). */
export function minerArt(color: string, heading: number, loaded: boolean, sel: boolean, attrs: string, title: string): string {
  return `<g class="minership ${sel ? "sel" : ""}" ${attrs} transform="rotate(${heading.toFixed(0)}) scale(2)">`
    + (sel ? `<rect x="-7" y="-6" width="14" height="12" class="msel"/>` : "")
    + `<rect x="-4" y="-3" width="8" height="6" fill="#c8ccd6"/><rect x="2" y="-2" width="3" height="4" fill="#8d93a3"/>`
    + `<rect x="-4" y="-3" width="8" height="1" fill="${color}"/><rect x="-6" y="-1" width="2" height="2" fill="#ffcf5a"/>`
    + (loaded ? `<rect x="-2" y="-5" width="4" height="2" fill="#e0a050"/>` : "")
    + `<rect x="-9" y="-9" width="18" height="18" fill="transparent"/><title>${title}</title></g>`;
}

/** A debris field over a body on the system map: grey and rust scraps drifting round it, more for a bigger field. */
export function debrisArt(planet: number, x: number, y: number, r: number): string {
  const d = debrisOf(planet);
  if (!d) return "";
  const n = Math.min(22, 6 + Math.round(goodsIn(d.goods) / 20)), t = performance.now() / 1000;
  let out = `<g class="debris"><title>Debris field: ${goodsText(d.goods)} to salvage</title>`;
  for (let i = 0; i < n; i++) {
    const a = (i * 2.399 + planet * 0.7 + t * (0.05 + (i % 3) * 0.02)) % (2 * Math.PI), dist = r + 8 + ((i * 11) % 26);
    const s = 4 + (i % 3) * 1.5, c = i % 4 === 0 ? "#c8703a" : i % 2 ? "#9aa0b0" : "#666c7c";
    const x0 = x + Math.cos(a) * dist, y0 = y + Math.sin(a) * dist;
    out += `<rect x="${(x0 - s / 2).toFixed(1)}" y="${(y0 - s / 2).toFixed(1)}" width="${s}" height="${(s * (i % 2 ? 0.6 : 1)).toFixed(1)}" fill="${c}" transform="rotate(${(i * 37) % 90} ${x0.toFixed(1)} ${y0.toFixed(1)})"/>`;
    if (i % 5 === 0) out += `<rect x="${(x0 + s / 2).toFixed(1)}" y="${(y0 - s / 2 - 1).toFixed(1)}" width="2" height="2" fill="#ffcf5a" class="glint"/>`;
  }
  return out + `</g>`;
}

/** The planet panel's debris line (system map): what is left, who picks at it, and sending a ship. */
export function debrisPanel(planet: number): string {
  const d = debrisOf(planet);
  if (!d) return "";
  const e = ui.empire, job: Job = { kind: "salvage", at: planet };
  const mine = e.miners.filter((m) => m.job?.kind === "salvage" && m.job.at === planet).length;
  const others = e.rivals.map((r) => ({ r, n: r.miners.filter((m) => m.job?.kind === "salvage" && m.job.at === planet).length })).filter((x) => x.n);
  const why = checkMinerJob(e, job);
  return `<div class="debrisline"><b>♻ Debris field</b> · ${goodsText(d.goods)} <small class="zero">(${e.month - d.since} mo old, drifting apart)</small>`
    + `${mine ? `<div>⛏ Your ships salvaging: <b>${mine}</b> (${DEBRIS.rate} goods a month each)</div>` : ""}`
    + `${others.length ? `<div style="font-size:12px">${others.map((x) => `<span style="color:${RIVAL_BY_ID[x.r.id].color}">⚑ ${RIVAL_BY_ID[x.r.id].name}: ${x.n}</span>`).join(" · ")}</div>` : ""}`
    + `<button data-salvage="${planet}" ${why ? `disabled title="${why}"` : `title="Your nearest idle mining ship comes and salvages it"`}>♻ Salvage it <small>${why ?? `${e.miners.filter((m) => !m.job && !m.auto).length} idle`}</small></button></div>`;
}
