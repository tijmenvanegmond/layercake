// The planet view: the ring as SVG wedges, cliffs, synergy arcs and the orbit stacks.
import { groundSvg, holderColor, holderName } from "./war.ts";
import { planetOf } from "../rules/galaxy.ts";
import { LAYERS, SCAN_RADIUS, WARSHIP } from "../rules/data.ts";
import { over, RIVAL_BY_ID } from "../rules/empire.ts";
import { layerOf } from "../rules/war.ts";
import { sysOf } from "../rules/galaxy.ts";
import { artScale, buildingArt, districtArt, frame, smallArt, terrainArt } from "./art.ts";
import { activeSynergies, apply, queueEta, queuedOn, ruinFind, SMALL_BY_ID, BUILDING_BY_ID, check, CLASS_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, isCliff, mateOf, ORBITAL_BY_ID, ringDist, TERRAIN_BY_ID, territory } from "../rules/engine.ts";
import type { ActiveSynergy, Economy } from "../rules/engine.ts";
import type { GameState } from "../rules/types.ts";
import { actionFor, hoverBlock, ui } from "./state.ts";
import { ang, bands, CX, CY, DEPOSIT_BAND, labelClass, layerOf as bandOf, link, ORBIT_R0, ORBIT_STEP, pt, svg, T0, wedge, xy } from "./util.ts";

/** The art clock: seconds of unpaused play, so animations hold still while paused and never restart on a re-render. */
let artT = 0, artLast = 0;
function artClock() {
  const now = performance.now(), paused = ui.speed === 0 || ui.state.phase !== "colony";
  if (artLast && !paused) artT += Math.min(1, (now - artLast) / 1000);
  artLast = now;
  svg.style.setProperty("--t", `${artT.toFixed(2)}s`);
  svg.classList.toggle("paused", paused);
  svg.classList.toggle("thin", ui.art.thin);
}

export function renderPlanet(eco: Economy) {
  artClock();
  const n = ui.state.blocks.length;
  const thin = ui.art.thin;
  let lights = "";
  const act = ui.preview ?? actionFor(ui.tool, ui.hover);
  // scans never preview their result (that would reveal the fog for free); they show their footprint instead
  const reveals = act !== null && (act.kind === "scan" || act.kind === "survey" || act.kind === "deep");
  const ghost = act && !reveals && !check(ui.state, act) ? apply(ui.state, act) : null;
  const shown = ghost ?? ui.state;
  const hb = ui.preview && "block" in ui.preview ? ui.preview.block : hoverBlock();
  const focus = hb ?? (ui.hover ? ui.hover.block : ui.pinned ? ui.pinned.block : null);
  const mate = focus !== null ? mateOf(n, focus) : null;
  const nb = focus !== null ? [(focus - 1 + n) % n, (focus + 1) % n] : [];
  const scanWin = (i: number) => (hb === null || !reveals ? false : act!.kind === "scan" ? ringDist(n, i, hb) <= SCAN_RADIUS : i === hb);
  const scanNew = (i: number) => scanWin(i) && ui.state.blocks[i].vision < (act!.kind === "deep" ? 2 : 1);
  const cls = CLASS_BY_ID[ui.state.planetClass];
  const growingInto = territory(shown.blocks, true);

  const glow = cls.color;
  const clips = ui.state.blocks.map((b, i) => `<clipPath id="tc${i}"><path d="${wedge(n, i, bands(shown.blocks[i].vision >= 1 ? shown.blocks[i].height : 1).terrain)}"/></clipPath>`).join("")
    + `<clipPath id="nightclip"><path class="daynight" d="M${CX},${CY} L${CX},${CY - 700} A700,700 0 0 0 ${CX},${CY + 700} Z"/></clipPath>`;
  let out = `<defs>${clips}<radialGradient id="core" cx="40%" cy="35%"><stop offset="0" stop-color="#3a4a7a"/><stop offset="1" stop-color="#121732"/></radialGradient>`
    + `<radialGradient id="atmos"><stop offset=".3" stop-color="${glow}" stop-opacity=".22"/><stop offset=".62" stop-color="${glow}" stop-opacity=".07"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs>`;
  out += `<circle class="atmos" cx="${CX}" cy="${CY}" r="470" fill="url(#atmos)"/>`;
  // the focused block's orbit lane: it runs across the planet to the opposite block
  if (focus !== null && mate !== null) out += `<path class="lane" d="M${pt(ORBIT_R0 + 2 * ORBIT_STEP, ang(n, focus))} L${pt(ORBIT_R0 + 2 * ORBIT_STEP, ang(n, mate))}"/>`;
  out += `<circle cx="${CX}" cy="${CY}" r="146" fill="url(#core)" stroke="#2a3050" stroke-width="2"/>`;
  out += `<text class="core-text" x="${CX}" y="${CY - 18}" font-size="24" font-weight="700">${ui.colony !== null ? planetOf(ui.empire.galaxy, ui.colony)!.name : cls.name}</text>`;
  out += `<text class="core-text" x="${CX}" y="${CY + 8}" font-size="14" fill-opacity=".7">${cls.name} · ${n} blocks</text>`;
  out += ui.state.phase === "orbit"
    ? `<text class="core-text" x="${CX}" y="${CY + 30}" font-size="13" fill-opacity=".6">${ui.state.scansLeft} scan sweep${ui.state.scansLeft === 1 ? "" : "s"} left</text>`
    : `<text class="core-text" x="${CX}" y="${CY + 30}" font-size="13" fill-opacity=".6">${eco.synergies.length + eco.orbitSynergies.length} synergies active</text>`;

  for (let i = 0; i < n; i++) {
    const b = shown.blocks[i];
    const real = ui.state.blocks[i];
    const a = actionFor(ui.tool, { block: i });
    const valid = a && ui.tool?.kind !== "scan" ? check(ui.state, a) === null : null; // scan is allowed everywhere: no outline noise
    const classes = ["wedge", valid === true ? "valid" : valid === false ? "invalid" : "", i === focus ? "hover" : "",
      nb.includes(i) ? "nb" : "", i === mate && ui.state.phase === "colony" ? "mate" : "", scanWin(i) ? "scanwin" : "", scanNew(i) ? "scannew" : "", b.owned ? "owned" : "wild", b.owned && !real.owned ? "gain" : "", !b.owned && growingInto[i] ? "pending" : ""].join(" ");
    const seen = b.vision >= 1;
    const bb = bands(seen ? b.height : 1);
    const a0 = ang(n, i);
    const fs = n > 20 ? 11 : n > 14 ? 13 : 15;
    const lbl = (r0: number, r1: number, text: string, col: string) => {
      const [x, y] = xy((r0 + r1) / 2, a0);
      return `<text class="${labelClass(col)}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${fs}">${text}</text>`;
    };
    const isGhost = ghost && i === hb && JSON.stringify(b) !== JSON.stringify(real);
    out += `<g class="${classes}" data-i="${i}" ${isGhost ? 'opacity=".8"' : ""}>`;
    // deposit (innermost): known only once surveyed
    if (b.vision >= 2) {
      const dep = DEPOSIT_BY_ID[b.deposit];
      out += `<path class="hit deposit" d="${wedge(n, i, DEPOSIT_BAND)}" fill="${dep.color}"><title>${dep.name}</title></path>`;
      if (b.deposit !== "none") out += lbl(...DEPOSIT_BAND, b.deposit === "crystals" ? "✦" : "◆", dep.color);
    } else {
      out += `<path class="hit deposit fog" d="${wedge(n, i, DEPOSIT_BAND)}"><title>Not surveyed</title></path>` + lbl(...DEPOSIT_BAND, "?", "#20243a");
    }
    // terrain, with its texture (and what a feature raises above the ground: trees, a cone, columns)
    const surfW = (2 * Math.PI * bb.terrain[1]) / n - 4, sc = artScale(surfW) * (thin ? 2.1 : 1), wl = surfW / sc;
    const at = (r: number, k = sc) => `transform="${frame(CX, CY, r, a0)} scale(${k.toFixed(3)})"`;
    const d = b.district ? DISTRICT_BY_ID[b.district] : null;
    const bd = b.building ? BUILDING_BY_ID[b.building] : null;
    const sm = b.small ? SMALL_BY_ID[b.small] : null;
    if (seen) {
      const t = TERRAIN_BY_ID[b.terrain];
      const ruin = b.terrain === "ruins" && b.vision >= 2 ? ` · excavating finds ${ruinFind(ui.state.seed, i).text}` : "";
      const tip = `${t.name}, height ${b.height}${t.blocker ? `. ${t.blocker}` : ""}${ruin}`;
      out += `<path class="hit" d="${wedge(n, i, bb.terrain)}" fill="${t.color}"><title>${tip}</title></path>`;
      const art = terrainArt(t.id, wl, (bb.terrain[1] - bb.terrain[0]) / sc, i);
      out += `<g class="art" clip-path="url(#tc${i})" ${at(bb.terrain[1])}>${art.below}</g>`;
      if (thin) out += `<g class="art" ${at(bb.terrain[1])}>${art.above}</g>`;
      else out += lbl(...bb.terrain, `${t.name.slice(0, 2)}${"ʼ".repeat(b.height)}`, t.color);
    } else {
      out += `<path class="hit fog" d="${wedge(n, i, bb.terrain)}"><title>Unknown: scan it from orbit</title></path>` + lbl(...bb.terrain, "?", "#20243a");
    }
    const what = [d ? `${d.name}${d.id === "city" ? ` (level ${b.level})` : ""}` : "", bd?.name ?? "", sm?.name ?? ""].filter(Boolean).join(" · ");
    if (thin) {
      // thin districts: a strip of the district's colour on the ground, and everything standing on it
      out += `<path class="hit empty air" d="${wedge(n, i, [bb.terrain[1] + 1, bb.building[1]])}"><title>${what || "Free ground"}</title></path>`;
      if (d) out += `<path class="strip" d="${wedge(n, i, [bb.terrain[1], bb.terrain[1] + 5])}" fill="${d.color}"/>`;
      const ground = bb.terrain[1] + (d ? 5 : 0);
      const art = (d ? districtArt(d.id, b.level, wl, i) : "") + (bd ? buildingArt(bd.id, wl) : "") + (sm ? smallArt(sm.id, d ? -wl * 0.38 : 0) : "");
      if (art) out += `<g class="art" ${at(ground)}>${art}</g>`;
      if (d?.id === "city" && ui.art.night) lights += `<g class="art" ${at(ground)}>${districtArt("city", b.level, wl, i).replace(/<rect class="tower"[^>]*>/g, "").replace(/class="win"/g, 'class="win lit"')}</g>`;
    } else {
      out += d ? `<path class="hit" d="${wedge(n, i, bb.district)}" fill="${d.color}"/>` + lbl(...bb.district, d.id === "city" ? `${d.short}${b.level}` : d.short, d.color)
        : `<path class="hit empty" d="${wedge(n, i, bb.district)}"/>`;
      out += bd ? `<path class="hit" d="${wedge(n, i, bb.building)}" fill="#8fb0ff"/>` + lbl(...bb.building, bd.short, "#8fb0ff")
        : `<path class="hit empty" d="${wedge(n, i, bb.building)}"/>`;
      if (sm) out += `<g class="art" ${at(bb.district[1] + 1, sc * 1.5)}>${smallArt(sm.id, (surfW / (sc * 1.5)) * 0.3)}</g>`;
    }
    // ground war: a block another faction's troops hold is hatched in its colour
    if (b.holder) out += `<path class="enemy-held" d="${wedge(n, i, [bb.district[0], bb.building[1]])}" fill="${holderColor(b.holder)}"><title>Held by ${holderName(b.holder)}: no yield for you, and nothing can be built here</title></path>`;
    out += `</g>`;
  }

  // construction: scaffolding over blocks with a queued order, with months left
  ui.state.queue.forEach((o, k) => {
    if (o.action.kind === "orbital" || !("block" in o.action)) return;
    const i = o.action.block, bb = bands(ui.state.blocks[i].height);
    const [x, y] = xy((bb.district[0] + bb.building[1]) / 2, ang(n, i));
    out += `<g class="scaffold ${k === 0 ? "active" : ""}" data-i="${i}"><path d="${wedge(n, i, [bb.district[0], bb.building[1]])}"/>`
      + `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 20 ? 11 : 14}">⚒${queueEta(ui.state, k)}</text></g>`;
  });

  // cliffs: a rock face along the shared edge where neighbours are 2+ levels apart (only where both are seen)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!isCliff(shown.blocks, i) || shown.blocks[i].vision < 1 || shown.blocks[j].vision < 1) continue;
    const a = ang(n, i) + Math.PI / n;
    const top = Math.max(bands(shown.blocks[i].height).terrain[1], bands(shown.blocks[j].height).terrain[1]);
    out += `<path class="cliff" d="M${pt(T0 - 2, a)} L${pt(top + 2, a)}"><title>Cliff: no synergies across it, and city reach costs an extra step to cross it</title></path>`;
  }

  // synergy links: current ones, plus new ones the hovered action would create (dashed)
  const key = (s: ActiveSynergy) => `${s.synergy.id}:${Math.min(s.a, s.b)}:${Math.max(s.a, s.b)}`;
  const now = new Set(eco.synergies.map(key));
  const after = ghost ? activeSynergies(ghost.blocks) : eco.synergies;
  const afterKeys = new Set(after.map(key));
  const slot = new Map<string, number>();
  const nextSlot = (s: ActiveSynergy) => { const p = `${Math.min(s.a, s.b)}-${bandOf(s.synergy.b)}`; const k = slot.get(p) ?? 0; slot.set(p, k + 1); return k; };
  for (const s of after) {
    const involved = focus === null || s.a === focus || s.b === focus;
    out += link(n, shown.blocks, s, nextSlot(s), `${now.has(key(s)) ? "" : "new"} ${involved ? "" : "dim"}`);
  }
  for (const s of eco.synergies) if (!afterKeys.has(key(s))) out += link(n, ui.state.blocks, s, nextSlot(s), "dim");

  // night: a slow shadow sweeps round the planet; city windows light up under it
  if (ui.art.night && ui.state.phase === "colony") out += `<g class="night" clip-path="url(#nightclip)"><circle cx="${CX}" cy="${CY}" r="${ORBIT_R0 - 4}" fill="#050816" opacity=".42"/>${lights}</g>`;
  if (ui.colony !== null) out += groundSvg(ui.colony, shown);
  out += renderOrbit(shown, eco);
  svg.innerHTML = out;
}

/** Radius of an orbit layer's ring. */
export const layerR = (layer: number) => ORBIT_R0 + layer * ORBIT_STEP;

/** Can you build over block i at all (yours, or opposite yours and nobody else's)? */
const openOver = (s: GameState, i: number) => {
  const n = s.blocks.length, b = s.blocks[i];
  return s.phase === "colony" && (b.owned || (!b.holder && s.blocks[mateOf(n, i)].owned));
};

export function renderOrbit(shown: GameState, eco: Economy): string {
  const n = shown.blocks.length;
  const synPos = new Set(eco.orbitSynergies.flatMap((x) => [x.a, x.b]).map((p) => `${p.block}-${p.level}`));
  const pr = Math.min(11, (Math.PI * ORBIT_R0) / n - 3);
  const focus = ui.menu?.target.block ?? ui.hover?.block ?? null;
  let out = "";
  // the three layers: faint rings, named in the gap left of the top
  const la = ang(n, Math.floor((3 * n) / 4) - 1) + Math.PI / n;
  for (const l of LAYERS) {
    out += `<circle class="layer-ring l${l.id}" cx="${CX}" cy="${CY}" r="${layerR(l.id)}"><title>${l.name}: ${l.desc}</title></circle>`;
    const [x, y] = xy(layerR(l.id), la);
    out += `<text class="layer-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${l.short.toUpperCase()}</text>`;
  }
  for (let i = 0; i < n; i++) {
    const a = ang(n, i), open = openOver(ui.state, i);
    for (const layer of [0, 1, 2] as const) {
      const id = shown.orbit[i][layer], [x, y] = xy(layerR(layer), a);
      const hov = ui.hover?.block === i && ui.hover.level === layer;
      if (id) {
        const isNew = !ui.state.orbit[i][layer];
        const dmg = ui.state.orbitDamage?.[`${i}-${layer}`];
        const cls = ["pip", `o-${id}`, synPos.has(`${i}-${layer}`) ? "syn" : "", isNew ? "ghost" : "", hov ? "hover" : "", dmg ? "hurt" : ""].join(" ");
        out += `<g class="${cls}" data-pip="${i}-${layer}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${pr}"/><title>${ORBITAL_BY_ID[id].name}, ${LAYERS[layer].name.toLowerCase()} over block ${i + 1}${dmg ? ` (damaged: ${dmg})` : ""}</title>`;
        out += `<text class="pip-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 20 ? 9 : 10}">${ORBITAL_BY_ID[id].short.slice(0, n > 20 ? 1 : 3)}</text></g>`;
        continue;
      }
      // an empty slot: under construction, or open to build (a faint dot, a ＋ on the focused block)
      const q = ui.state.phase === "colony" ? queuedOn(ui.state, i, layer) : undefined;
      if (!q && !open) continue;
      const on = focus === i || hov;
      const eta = q ? queueEta(ui.state, ui.state.queue.indexOf(q)) : 0;
      out += `<g class="pip ${q ? "queued" : "slot"} ${hov || (ui.menu?.target.block === i && ui.menu.target.level === layer) ? "hover" : ""}" data-pip="${i}-${layer}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${q ? pr : on ? pr * 0.7 : pr * 0.35}"/>`
        + `<title>${q ? `Building ${ORBITAL_BY_ID[(q.action as { id: string }).id].name}: ${eta} months` : `Build in ${LAYERS[layer].name.toLowerCase()} here`}</title>`
        + (q || on ? `<text class="pip-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 20 ? 9 : 11}">${q ? `⚒${eta}` : "+"}</text>` : "") + `</g>`;
    }
    if (shown.orbit[i][0] === "elevator") { // tether from the elevator down to the block
      const top = bands(shown.blocks[i].height).building[1];
      out += `<path class="tether" d="M${pt(top, a)} L${pt(ORBIT_R0 - pr, a)}"/>`;
    }
  }
  return out + orbitFleets(n);
}

/** Warships over this planet, as small ships on their layer's ring (in the gaps between slots), yours first. */
function orbitFleets(n: number): string {
  if (ui.colony === null) return "";
  const planet = ui.colony;
  const sides = [{ ws: over(ui.empire.warships ?? [], planet), color: holderColor("player"), who: "Your" },
    ...ui.empire.rivals.filter((r) => ui.empire.known.includes(sysOf(planet))).map((r) => ({ ws: over(r.warships ?? [], planet), color: holderColor(r.id), who: `${RIVAL_BY_ID[r.id].name}${r.war ? " (at war)" : ""}` }))];
  let out = "";
  for (const layer of [0, 1, 2] as const) {
    let k = 0;
    for (const side of sides) {
      const ws = side.ws.filter((w) => layerOf(w) === layer);
      for (const w of ws) {
        const a = ang(n, (Math.floor(n / 4) + k++) % n) + Math.PI / n, [x, y] = xy(layerR(layer), a);
        const t = a + Math.PI / 2, s = 7; // a little arrowhead flying along the ring
        const p = (r: number, d: number) => `${(x + r * Math.cos(t + d)).toFixed(1)},${(y + r * Math.sin(t + d)).toFixed(1)}`;
        out += `<path class="oship" d="M${p(s, 0)} L${p(s, 2.5)} L${p(s * 0.4, Math.PI)} L${p(s, -2.5)} Z" fill="${side.color}"><title>${side.who} warship in ${LAYERS[layer].name.toLowerCase()}, hull ${w.hp}/${WARSHIP.hp}</title></path>`;
      }
    }
  }
  return out;
}

/** Keyboard shortcuts for tools; the key shows on the button. */
