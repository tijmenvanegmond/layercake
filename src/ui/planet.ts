// The planet view: the ring as SVG wedges, cliffs, synergy arcs and the orbit stacks.
import { groundSvg, holderColor, holderName } from "./war.ts";
import { planetOf } from "../rules/galaxy.ts";
import { SCAN_RADIUS } from "../rules/data.ts";
import { activeSynergies, apply, queueEta, queuedOn, BUILDING_BY_ID, check, CLASS_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, isCliff, mateOf, ORBITAL_BY_ID, ringDist, TERRAIN_BY_ID, territory } from "../rules/engine.ts";
import type { ActiveSynergy, Economy } from "../rules/engine.ts";
import type { GameState } from "../rules/types.ts";
import { actionFor, hoverBlock, ui } from "./state.ts";
import { ang, bands, CX, CY, DEPOSIT_BAND, labelClass, layerOf, link, ORBIT_R0, ORBIT_SHOWN, ORBIT_STEP, pt, svg, T0, wedge, xy } from "./util.ts";

export function renderPlanet(eco: Economy) {
  const n = ui.state.blocks.length;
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
  let out = `<defs><radialGradient id="core" cx="40%" cy="35%"><stop offset="0" stop-color="#3a4a7a"/><stop offset="1" stop-color="#121732"/></radialGradient>`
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
    // terrain
    if (seen) {
      const t = TERRAIN_BY_ID[b.terrain];
      out += `<path class="hit" d="${wedge(n, i, bb.terrain)}" fill="${t.color}"><title>${t.name}, height ${b.height}</title></path>`;
      out += lbl(...bb.terrain, `${t.name.slice(0, 2)}${"ʼ".repeat(b.height)}`, t.color);
    } else {
      out += `<path class="hit fog" d="${wedge(n, i, bb.terrain)}"><title>Unknown: scan it from orbit</title></path>` + lbl(...bb.terrain, "?", "#20243a");
    }
    // district + building
    const d = b.district ? DISTRICT_BY_ID[b.district] : null;
    const bd = b.building ? BUILDING_BY_ID[b.building] : null;
    out += d ? `<path class="hit" d="${wedge(n, i, bb.district)}" fill="${d.color}"/>` + lbl(...bb.district, d.id === "city" ? `${d.short}${b.level}` : d.short, d.color)
      : `<path class="hit empty" d="${wedge(n, i, bb.district)}"/>`;
    out += bd ? `<path class="hit" d="${wedge(n, i, bb.building)}" fill="#8fb0ff"/>` + lbl(...bb.building, bd.short, "#8fb0ff")
      : `<path class="hit empty" d="${wedge(n, i, bb.building)}"/>`;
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
  const nextSlot = (s: ActiveSynergy) => { const p = `${Math.min(s.a, s.b)}-${layerOf(s.synergy.b)}`; const k = slot.get(p) ?? 0; slot.set(p, k + 1); return k; };
  for (const s of after) {
    const involved = focus === null || s.a === focus || s.b === focus;
    out += link(n, shown.blocks, s, nextSlot(s), `${now.has(key(s)) ? "" : "new"} ${involved ? "" : "dim"}`);
  }
  for (const s of eco.synergies) if (!afterKeys.has(key(s))) out += link(n, ui.state.blocks, s, nextSlot(s), "dim");

  if (ui.colony !== null) out += groundSvg(ui.colony, shown);
  out += renderOrbit(shown, eco);
  svg.innerHTML = out;
}

export function renderOrbit(shown: GameState, eco: Economy): string {
  const n = shown.blocks.length;
  const synPos = new Set(eco.orbitSynergies.flatMap((x) => [x.a, x.b]).map((p) => `${p.block}-${p.level}`));
  const pr = Math.min(11, (Math.PI * ORBIT_R0) / n - 3);
  let out = "";
  for (let i = 0; i < n; i++) {
    const stack = shown.orbit[i], a = ang(n, i);
    const shownLevels = Math.min(stack.length, ORBIT_SHOWN);
    for (let level = 0; level < shownLevels; level++) {
      const more = level === ORBIT_SHOWN - 1 && stack.length > ORBIT_SHOWN;
      const id = stack[level];
      const [x, y] = xy(ORBIT_R0 + level * ORBIT_STEP, a);
      const isNew = level >= ui.state.orbit[i].length;
      const cls = ["pip", synPos.has(`${i}-${level}`) ? "syn" : "", isNew ? "ghost" : "", ui.hover?.block === i && ui.hover.level === level ? "hover" : ""].join(" ");
      const label = more ? `+${stack.length - ORBIT_SHOWN + 1}` : ORBITAL_BY_ID[id].short.slice(0, n > 20 ? 1 : 3);
      out += `<g class="${cls}" data-pip="${i}-${level}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${pr}"/><title>${ORBITAL_BY_ID[id].name}${more ? ` and ${stack.length - ORBIT_SHOWN} more` : ""}</title>`;
      out += `<text class="pip-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 20 ? 9 : 10}">${label}</text></g>`;
    }
    // the next slot up: a queued orbital under construction, or a ＋ to open the build menu
    const q = ui.state.phase === "colony" ? queuedOn(ui.state, i, true) : undefined;
    const open = ui.state.phase === "colony" && (shown.blocks[i].owned || shown.blocks[mateOf(n, i)].owned);
    if ((q || open) && stack.length < ORBIT_SHOWN && stack.length === ui.state.orbit[i].length) {
      const level = stack.length, [x, y] = xy(ORBIT_R0 + level * ORBIT_STEP, a);
      const on = ui.menu?.target.block === i && ui.menu.target.level !== undefined;
      out += `<g class="pip ${q ? "queued" : "slot"} ${on || (ui.hover?.block === i && ui.hover.level === level) ? "hover" : ""}" data-pip="${i}-${level}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${q ? pr : pr * 0.7}"/>`
        + `<title>${q ? `Building ${ORBITAL_BY_ID[(q.action as { id: string }).id].name}: ${queueEta(ui.state, ui.state.queue.indexOf(q))} months` : "Build in orbit here"}</title>`
        + `<text class="pip-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 20 ? 9 : 11}">${q ? `⚒${queueEta(ui.state, ui.state.queue.indexOf(q))}` : "+"}</text></g>`;
    }
    if (stack[0] === "elevator") { // tether from the elevator down to the block
      const top = bands(shown.blocks[i].height).building[1];
      out += `<path class="tether" d="M${pt(top, a)} L${pt(ORBIT_R0 - pr, a)}"/>`;
    }
  }
  return out;
}

/** Keyboard shortcuts for tools; the key shows on the button. */
