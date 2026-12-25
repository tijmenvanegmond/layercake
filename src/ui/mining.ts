// Mining ships and debris fields in the UI: the outliner's Mining rows, the picked ship's order card, the debris drawn
// round planets on the system map and its line in the planet panel. The ships themselves are drawn moving on the
// maps by movers.ts (minerArt here).
import { BELT, DEBRIS } from "../rules/data.ts";
import { beltYield, depotOf, headedFor, minerIncome, minerTime } from "../rules/bodies.ts";
import type { Job, Miner } from "../rules/bodies.ts";
import { goodsIn } from "../rules/debris.ts";
import type { Debris } from "../rules/debris.ts";
import { checkMinerJob, landed, minerShip, minersWithShips, playerSide, RIVAL_BY_ID } from "../rules/empire.ts";
import { laneNeighbours, pid, planetOf, sysOf } from "../rules/galaxy.ts";
import type { Resource, Stock } from "../rules/types.ts";
import { flying, jumping, maxHp, overPlanet } from "../rules/war.ts";
import { esc } from "./esc.ts";
import { jumpBtn, moreBtn, moreRow, openRow, ZOOM_BTN } from "./command.ts";
import { ui } from "./state.ts";
import { ang, orbitRadius, RES_SHORT, xy } from "./util.ts";
import { minerRows, spriteUrl, WRECK_ART } from "./sprites.ts";
import { holderColor } from "./war.ts";

const pname = (p: number) => planetOf(ui.empire.galaxy, p)?.name ?? "?";
const months = (m: number) => `${Math.max(0, m)} mo`;
const goodsText = (g: Partial<Stock>, sign = "") => (Object.entries(g) as [Resource, number][]).filter(([, v]) => v > 0).map(([k, v]) => `${sign}${Math.round(v)}${RES_SHORT[k]}`).join(" ") || "nothing";
export const debrisOf = (planet: number): Debris | undefined => (ui.empire.debris ?? []).find((d) => d.planet === planet);
/** A mining ship's name: its hull number. */
export const minerName = (m: Miner) => `Miner ${m.id}`;
const jobText = (j: Job) => `${j.kind === "belt" ? "⛏" : "♻"} ${pname(j.at)}`;

/** What a ship is doing, as a status word, a class for its colour, and where. */
export function minerStatus(m: Miner): { label: string; cls: string; where: string } {
  const e = ui.empire, w = minerShip(e, m.id);
  if (!w) return { label: "Lost", cls: "bad", where: "" };
  const at = headedFor(w), depot = depotOf(e.galaxy, playerSide(e), m, at);
  if (jumping(w)) {
    const left = months((w.arrive ?? 0) - e.month), home = goodsIn(m.hold) > 0 && depot?.planet === at && at !== m.job?.at;
    return home ? { label: "⇣ Hauling", cls: "good", where: `${goodsText(m.hold)} → ${pname(at)} · ${left}` } : { label: w.jump ? "⛽ Jumping" : "➤ Flying", cls: "", where: `${pname(at)} · ${left}` };
  }
  if (m.job && at === m.job.at) return m.job.kind === "belt" ? { label: "⛏ Mining", cls: "", where: pname(at) } : { label: "♻ Salvaging", cls: "warn", where: pname(at) };
  if (goodsIn(m.hold) > 0 && depot?.planet === at && depot.state.blockaded) return { label: "⚠ Can't unload", cls: "bad", where: `${pname(at)} is blockaded` };
  return { label: m.auto ? "… Looking for work" : "Idle", cls: "dim", where: pname(at) };
}

/** The Mining section's count: ships, and how many haul or sit idle. */
export function minerCount(ms: Miner[]): string {
  const hauling = ms.filter((m) => minerStatus(m).label.includes("Hauling")).length, idle = ms.filter((m) => !m.job && !m.auto).length;
  return `${ms.length}${hauling ? ` · ${hauling} hauling` : ""}${idle ? ` · ${idle} idle` : ""}`;
}
/** One mining ship's row in the Fleets tab, open with its orders when picked. */
export function minerRow(m: Miner): string {
  const st = minerStatus(m), fill = goodsIn(m.hold) / BELT.hold, open = ui.miner === m.id;
  return openRow(`<button class="orow miner ${open ? "on" : ""}" data-minercard="${m.id}" title="${open ? "Close" : `Pick ${minerName(m)}: give it a job, or right-click a belt, a debris field or your colony on the system map`}">`
    + `<span class="on">${minerName(m)}${m.auto ? ' <small class="zero">auto</small>' : ""}</span><span class="os">${holdPips(fill)}</span>`
    + `<span class="ol"><span class="st ${st.cls}">${st.label}</span> <span class="where">${esc(st.where)}</span></span></button>`, open ? minerBody(m) : "");
}
/** A little bar of how full the hold is. */
const holdPips = (f: number) => `<span class="hold" title="Hold ${Math.round(f * 100)}% full"><span style="width:${Math.round(Math.min(1, f) * 100)}%"></span></span>`;

/** Jobs worth offering a ship: belts in systems where you have a colony and next door, and every debris field you
 *  know of, nearest first. */
function jobsFor(from: number): Job[] {
  const e = ui.empire, mine = new Set(e.colonies.filter(landed).map((c) => sysOf(c.planet)));
  const near = new Set([...mine, ...[...mine].flatMap((s) => laneNeighbours(e.galaxy, s))].filter((s) => e.known.includes(s)));
  const jobs: Job[] = (e.debris ?? []).filter((d) => e.known.includes(sysOf(d.planet))).map((d) => ({ kind: "salvage", at: d.planet }));
  for (const s of near) e.galaxy.systems[s].planets.forEach((p, k) => { if (p.kind === "belt") jobs.push({ kind: "belt", at: pid(s, k) }); });
  const t = (j: Job) => minerTime(e.galaxy, from, j.at);
  return jobs.sort((a, b) => t(a) - t(b)).slice(0, 8);
}

/** The picked mining ship, opened under its row: its hold and income, its jobs (nearest first, one line each), the
 *  main verbs (auto, unload, stop), and where it unloads under ⋯. */
function minerBody(m: Miner): string {
  const e = ui.empire, w = minerShip(e, m.id);
  if (!w) return "";
  const at = headedFor(w), depot = depotOf(e.galaxy, playerSide(e), m, at);
  const inc = minerIncome(e.galaxy, [m], e.debris ?? []);
  let html = `<div class="row ptitle"><span class="fstats"><span title="What it carries: full (${BELT.hold}), it flies home to unload at ${depot ? esc(pname(depot.planet)) : "?"}">⛏${Math.round(goodsIn(m.hold))}/${BELT.hold}</span>`
    + `<span title="Hull left of full. No guns: pick a fleet and right-click this ship to escort it">✚${w.hp}/${maxHp(w)}</span>`
    + `${m.job ? `<span title="Roughly, over its trips">${goodsText(inc, "+")}/mo</span>` : ""}</span>${moreBtn(`miner:${m.id}`)}${ZOOM_BTN(`miner:${m.id}`)}</div>`;
  // jobs: a button each, nearest first (what it pays and how far in the tip)
  const jobs = jobsFor(at);
  if (jobs.length) {
    html += `<div class="minejobs">`;
    for (const j of jobs) {
      const why = checkMinerJob(e, j, m.id), on = m.job?.kind === j.kind && m.job.at === j.at;
      const t = minerTime(e.galaxy, at, j.at);
      const what = j.kind === "belt" ? `${goodsText(beltYield(planetOf(e.galaxy, j.at)!), "+")}/mo dug` : `${Math.round(goodsIn(debrisOf(j.at)?.goods ?? {}))} goods of wreckage`;
      html += `<button class="${on ? "on" : ""}" data-minerjob="${m.id}" data-kind="${j.kind}" data-at="${j.at}" ${why ? `disabled title="${why}"` : `title="Work here: ${what}, ${t ? `${months(t)} away` : "right here"}"`}>`
        + `${jobText(j)} <small>${t ? months(t) : "here"}</small></button>`;
    }
    html += `</div>`;
  }
  const homes = e.colonies.filter(landed);
  html += `<div class="row fverbs"><button data-minerauto="${m.id}" class="${m.auto ? "on" : ""}" title="${m.auto ? "Auto: it picks its own job every trip (fresh debris first). Click to stop that" : "Auto: let it pick its own job every trip, the best paying belt or debris field near your colonies"}">⟳ Auto</button>`
    + `<button data-minerhomego="${m.id}" ${goodsIn(m.hold) > 0 && depot && depot.planet !== at ? `title="Unload now: take what it carries home"` : `disabled title="Nothing to take home, or it is home"`}>⇣</button>`
    + `<button data-minerstop="${m.id}" ${m.job || m.auto ? `title="Stop: drop its job, it waits where it ends up"` : `disabled title="Nothing to stop"`}>■</button>`
    + jumpBtn(w)
    + `</div>`
    + moreRow(`miner:${m.id}`, `<span class="zero">Unload at</span><select id="mh-${m.id}" data-minerhome="${m.id}" title="Where it unloads"><option value="-1" ${m.home === undefined ? "selected" : ""}>Nearest colony</option>`
      + homes.map((c) => `<option value="${c.planet}" ${m.home === c.planet ? "selected" : ""}>${esc(pname(c.planet))}</option>`).join("") + `</select>`);
  return html;
}

/** A mining ship drawn small: its pixel sprite (sprites.ts) in its side's colour, the hold heaped with ore when loaded.
 *  Heading in degrees (0: pointing right). */
export function minerArt(color: string, heading: number, loaded: boolean, sel: boolean, attrs: string, title: string, scale = 1.4): string {
  const art = minerRows(loaded), w = art[0].length * scale, h = art.length * scale;
  return `<g class="minership ${sel ? "sel" : ""}" ${attrs} transform="rotate(${heading.toFixed(0)})">`
    + (sel ? `<rect x="${f1(-w / 2 - 3)}" y="${f1(-h / 2 - 3)}" width="${f1(w + 6)}" height="${f1(h + 6)}" class="msel"/>` : "")
    + `<image class="osprite" href="${spriteUrl(art, color)}" x="${f1(-w / 2)}" y="${f1(-h / 2)}" width="${f1(w)}" height="${f1(h)}"/>`
    + `<rect x="${f1(-w / 2 - 4)}" y="${f1(-h / 2 - 4)}" width="${f1(w + 8)}" height="${f1(h + 8)}" fill="transparent"/><title>${title}</title></g>`;
}
const f1 = (v: number) => v.toFixed(1);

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

const hash = (k: number) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
/** The debris field's clumps over a planet (ring angle, radius), where the battle's wrecks drifted together: a few,
 *  more for a bigger field. The salvaging ships work at them. */
function clumpsOf(planet: number, goods: number): [number, number][] {
  const k = Math.min(6, 2 + Math.floor(goods / 70)), R = orbitRadius(1);
  return Array.from({ length: k }, (_, c) => [hash(planet * 7 + c * 3.1) * 2 * Math.PI, R + 4 + (hash(planet + c * 5.3) - 0.5) * 24] as [number, number]);
}

/** A debris field on the planet view (Tijmen 2026-12-18): pixel scrap and broken hulls strewn through high orbit in a
 *  few clumps, drifting slowly round the planet, thinner and paler as it is salvaged or drifts apart. The mining ships
 *  salvaging it sit among the wrecks with a tractor beam on a piece. */
export function debrisOrbit(planet: number): string {
  const d = debrisOf(planet), e = ui.empire;
  if (!d) return "";
  const goods = goodsIn(d.goods), P = 4.5, clumps = clumpsOf(planet, goods);
  const n = Math.min(90, 16 + Math.round(goods / 4)), hulks = Math.min(clumps.length, 1 + Math.floor(goods / 40));
  const fade = 0.5 + 0.5 * Math.min(1, goods / 150);
  const who = minersOver(planet);
  const working = who.filter(({ m }) => m.job?.kind === "salvage" && m.job.at === planet);
  const tip = `♻ Debris field in high orbit: ${goodsText(d.goods)} to salvage · ${e.month - d.since} mo old, drifting apart`
    + (working.length ? ` · ${working.length} mining ship${working.length > 1 ? "s" : ""} salvaging` : " · send a mining ship to salvage it");
  // one slow turn round the planet, carried on where it was: the view is rebuilt every month
  const period = 720, delay = ((performance.now() / 1000) % period).toFixed(1);
  let out = `<g class="debris-orbit"><title>${tip}</title><g class="drift" style="animation-delay:-${delay}s"><g opacity="${fade.toFixed(2)}">`;
  for (const [a, r] of clumps) { const [x, y] = xy(r, a); out += `<circle class="dhit" cx="${f1(x)}" cy="${f1(y)}" r="30"/>`; }
  for (let i = 0; i < n; i++) {
    const [ca, cr] = clumps[i % clumps.length], u = hash(i * 1.37 + planet), v = hash(i * 2.71 + planet * 3);
    // most scrap hugs its clump; every fifth piece has strayed further along the orbit
    const a = ca + (u - 0.5) * (i % 5 === 0 ? 0.7 : 0.22), r = cr + (v - 0.5) * (i % 5 === 0 ? 50 : 34);
    const [x, y] = xy(r, a), big = i % 3 === 0, s = big ? 2 * P : P, plate = i % 2 === 1;
    const c = i % 4 === 0 ? "#c8703a" : i % 4 === 1 ? "#a4aabb" : i % 4 === 2 ? "#6e7488" : "#e0905a";
    out += `<rect x="${f1(x - s / 2)}" y="${f1(y - s / 2)}" width="${s}" height="${plate ? s / 2 : s}" fill="${c}" transform="rotate(${Math.round(u * 90)} ${f1(x)} ${f1(y)})"/>`;
    if (i % 7 === 0) out += `<rect class="glint" x="${f1(x + s / 2)}" y="${f1(y - s / 2 - P)}" width="${P}" height="${P}" fill="#ffe6a0" style="animation-delay:-${(u * 1.6).toFixed(2)}s"/>`;
  }
  for (let j = 0; j < hulks; j++) {
    const art = WRECK_ART[(planet + j) % WRECK_ART.length], [ca, cr] = clumps[j], [x, y] = xy(cr - 6, ca + 0.06), w = art[0].length * P * 1.3, h = art.length * P * 1.3;
    out += `<image class="osprite" href="${spriteUrl(art)}" x="${f1(x - w / 2)}" y="${f1(y - h / 2)}" width="${f1(w)}" height="${f1(h)}" transform="rotate(${Math.round(hash(j + planet) * 360)} ${f1(x)} ${f1(y)})"/>`;
  }
  out += `</g>`;
  // the salvagers, among the wrecks and drifting with them, a beam pulling at a piece
  working.forEach(({ id, m }, k) => {
    const [ca, cr] = clumps[k % clumps.length], a = ca - 0.11 - Math.floor(k / clumps.length) * 0.08, [x, y] = xy(cr + 16, a), [tx, ty] = xy(cr, ca);
    const mine = id === "player", heading = (Math.atan2(ty - y, tx - x) * 180) / Math.PI;
    out += `<path class="tractor" d="M${f1(x)} ${f1(y)} L${f1(tx)} ${f1(ty)}" stroke="${holderColor(id)}"/>`
      + `<g transform="translate(${f1(x)} ${f1(y)})">${minerArt(holderColor(id), heading, goodsIn(m.hold) > 0, mine && ui.miner === m.id, mine ? `data-miner="${m.id}"` : "",
        `${mine ? `Your ${minerName(m)}` : `${RIVAL_BY_ID[id].name}'s mining ship`}: salvaging, hold ${Math.round(goodsIn(m.hold))}/${BELT.hold}${mine ? ". Click to pick" : ""}`, 2.2)}</g>`;
  });
  return out + `</g></g>`;
}

/** Every side's mining ships in orbit over this body, that you can see. */
export const minersOver = (planet: number) => [{ id: "player", f: ui.empire as Pick<typeof ui.empire, "miners" | "warships"> }, ...ui.empire.rivals.filter(() => ui.empire.known.includes(sysOf(planet))).map((r) => ({ id: r.id, f: r }))]
  .flatMap(({ id, f }) => minersWithShips(f).filter(({ w }) => !flying(w) && overPlanet(w) === planet).map((x) => ({ id, ...x })));

/** Mining ships at rest over a planet of `n` blocks on the planet view (home to unload, idle, or between jobs), in the
 *  slot they hold; the ones salvaging here are drawn with the debris. */
export function orbitMiners(n: number, planet: number): string {
  const R = orbitRadius(1) + 26, seen = new Map<number, number>();
  const here = minersOver(planet).filter(({ m }) => !(m.job?.kind === "salvage" && m.job.at === planet && debrisOf(planet)));
  return here.map(({ id, m, w }) => {
    // over the slot it holds; those sharing one side by side
    const s = w.slot ?? 0, k = seen.get(s) ?? 0;
    seen.set(s, k + 1);
    const a = ang(n, s) + k * 0.07, [x, y] = xy(R + (k % 2) * 14, a), mine = id === "player", st = mine ? minerStatus(m) : null;
    return `<g transform="translate(${f1(x)} ${f1(y)})">${minerArt(holderColor(id), (a * 180) / Math.PI + 90, goodsIn(m.hold) > 0, mine && ui.miner === m.id, mine ? `data-miner="${m.id}"` : "",
      mine ? `Your ${minerName(m)}: ${st!.label} ${st!.where}, hold ${Math.round(goodsIn(m.hold))}/${BELT.hold}. Click to pick` : `${RIVAL_BY_ID[id].name}'s mining ship`, 2.2)}</g>`;
  }).join("");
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
