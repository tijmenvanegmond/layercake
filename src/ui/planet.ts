// The planet view: the ring as SVG wedges, cliffs, synergy arcs and the orbit stacks.
import { armyOnRing, groundSvg, holderColor, holderName } from "./war.ts";
import { idxOf, pid } from "../rules/galaxy.ts";
import { DRONE, FLIGHT, LAYERS } from "../rules/data.ts";
import { ORBITAL_ART, SHIP_ART, spriteUrl } from "./sprites.ts";
import { debrisOrbit, orbitMiners } from "./mining.ts";
import { dockSlot, inOrbit, haulerArt, haulers, haulerTitle, heavyFirst } from "./haulers.ts";
import type { Hauler } from "./haulers.ts";
import { domesSvg } from "./siege.ts";
import { colonyOn, dropTargets, landersOf, over, RIVAL_BY_ID, rivalOn, scoutAt, strutReach, strutsAt } from "../rules/empire.ts";
import { glide, glideAttrs } from "./glide.ts";
import { aboard, classOf, layerOf, maxHp, overPlanet } from "../rules/war.ts";
import { chargeGlow } from "./fleetart.ts";
import { coverMask, highPosts, incoming, sightMask } from "../rules/formations.ts";
import type { Role } from "../rules/formations.ts";
import { sysOf } from "../rules/galaxy.ts";
import { LIGHT, pixelRing } from "./pixel.ts";
import type { Sites } from "./pixel.ts";
import { planetR } from "./system.ts";
import { reduced } from "./fx.ts";
import { foldAt, HUB_FRAMES, hubUrl, legUrl } from "./hub.ts";
import type { Arm, Hub, HubLook } from "./hub.ts";
import { lightStep, orbUrl } from "./orbs.ts";
import { baseOf } from "./camera.ts";
import { cityPops } from "../rules/pops.ts";
import { pickedScout } from "./fleet.ts";
import { STARS } from "../rules/data.ts";
import { buildingsOn, districtName, activeSynergies, linkKey, orbitSynergies, siteOf, heatOf, bodyOf, bodyOfClass, apply, isOrbital, queueEta, queuedOn, ruinFind, BUILDING_BY_ID, check, CLASS_BY_ID, DEPOSIT_BY_ID, DISTRICT_BY_ID, FOCUS_BY_ID, isCliff, levelOf, mateOf, ORBITAL_BY_ID, slotsOf, ringDist, scanOf, descended, speedOf, sweepOf, TERRAIN_BY_ID, territory, economy, wayRound } from "../rules/engine.ts";
import type { Scan } from "../rules/engine.ts";
import type { Economy } from "../rules/engine.ts";
import { glowsOf, glowSvg, orbitGlowSvg } from "./links.ts";
import type { ColonyShip, GameState } from "../rules/types.ts";
import { actionFor, clock, clockRuns, hoverBlock, ui } from "./state.ts";
import { ang, bands, CX, CY, DEPOSIT_BAND, geo, hubR, labelClass, layerDesc, layerName, ORBIT_R0, orbitRadius, pt, rad, ringFace, svg, T0, upright, wedge, xy } from "./util.ts";

export function renderPlanet(eco: Economy) {
  const n = ui.state.blocks.length;
  const pixel = ui.art.pixel;
  svg.classList.toggle("px", pixel);
  const act = ui.preview ?? actionFor(ui.tool, ui.hover);
  // an action that scans (a sweep, a satellite, a city landing, founded or grown) shows its footprint, never what it
  // would see: that would lift the fog for free, so the ghost keeps today's vision
  const ok = act !== null && !check(ui.state, act);
  const foot = ok ? scanOf(ui.state, act!) : null;
  const raw = ok ? apply(ui.state, act!) : null;
  const ghost = raw && (act!.kind === "scan" || act!.kind === "extend" ? null
    : { ...raw, blocks: raw.blocks.map((b, i) => (b.vision > ui.state.blocks[i].vision ? { ...b, vision: ui.state.blocks[i].vision } : b)) });
  const shown = ghost ?? ui.state;
  const hb = ui.preview && "block" in ui.preview ? ui.preview.block : hoverBlock();
  const focus = hb ?? (ui.hover ? ui.hover.block : ui.pinned ? ui.pinned.block : null);
  const nb = focus !== null ? [(focus - 1 + n) % n, (focus + 1) % n] : [];
  const scanWin = (i: number) => aimed && ringDist(n, i, foot!.block) <= foot!.radius;
  const scanNew = (i: number) => scanWin(i) && ui.state.blocks[i].vision < foot!.depth;
  const cls = CLASS_BY_ID[ui.state.planetClass];
  const growingInto = territory(shown.blocks, true);
  const sites = sitesOf(ui.state);

  const glow = cls.color, body = bodyOfClass(ui.state.planetClass);
  let out = `<defs><radialGradient id="core" cx="40%" cy="35%"><stop offset="0" stop-color="#3a4a7a"/><stop offset="1" stop-color="#121732"/></radialGradient>`
    + `<radialGradient id="atmos"><stop offset=".3" stop-color="${glow}" stop-opacity=".22"/><stop offset=".62" stop-color="${glow}" stop-opacity=".07"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient>`
    + `<radialGradient id="magma"><stop offset=".55" stop-color="#ff6a2a" stop-opacity="0"/><stop offset="1" stop-color="#ff8a32" stop-opacity=".9"/></radialGradient>`
    + `<radialGradient id="starglow"><stop offset="0" stop-color="#fff8e0"/><stop offset=".25" stop-color="${starColor()}"/><stop offset="1" stop-color="${starColor()}" stop-opacity="0"/></radialGradient></defs>`;
  // the context behind keeps its size on screen however big the ring draws (the stage scales with the block count)
  const q = (1 / baseOf("planet")).toFixed(3);
  out += `<g transform="translate(${CX} ${CY}) scale(${q}) translate(${-CX} ${-CY})">${backdrop(body)}</g>`;
  // moons and belts have no air to glow
  if (body === "planet") out += `<circle class="atmos" cx="${CX}" cy="${CY}" r="470" fill="url(#atmos)"/>`;
  out += core(body, n, pixel);
  // the molten core shows through the middle, dimming as it is drawn down (core.ts); the pixel ring draws its own core
  const heat = heatOf(ui.state);
  if (!pixel && heat > 0 && body !== "ring") out += `<circle cx="${CX}" cy="${CY}" r="146" fill="url(#magma)" opacity="${(0.15 + 0.4 * heat).toFixed(2)}" pointer-events="none"/>`;
  // the middle carries no text (Tijmen 2026-12-11): the planet's name, size, synergies and its core are on its tooltip
  if (body !== "ring") out += `<circle class="core-hit" cx="${CX}" cy="${CY}" r="146" fill="transparent" data-tipk="core"/>`;

  // a picked city (clicked, or its menu open) shows its range: the blocks it claims, outlined faintly, and its scan
  const pick = ui.menu?.target ?? ui.pinned;
  const city = ui.state.phase === "colony" && pick && pick.level === undefined && ui.state.blocks[pick.block]?.district === "city"
    && ui.state.blocks[pick.block].owned ? pick.block : null;
  const range = city === null ? null : territory(ui.state.blocks.map((b, i) => (i !== city && b.district === "city" ? { ...b, district: null } : b)), true);
  // only a scan you aim (a sweep or a satellite) marks the blocks it would scan; a city's scan is just its arc
  const aimed = !!foot && (act!.kind === "scan" || act!.kind === "orbital");

  for (let i = 0; i < n; i++) {
    const b = shown.blocks[i];
    const real = ui.state.blocks[i];
    const a = actionFor(ui.tool, { block: i });
    const valid = a && ui.tool?.kind !== "scan" ? check(ui.state, a) === null : null; // scan is allowed everywhere: no outline noise
    const classes = ["wedge", valid === true ? "valid" : valid === false ? "invalid" : "", i === focus ? "hover" : "",
      nb.includes(i) ? "nb" : "", scanWin(i) ? "scanwin" : "", scanNew(i) ? "scannew" : "", b.owned ? "owned" : "wild", b.owned && !real.owned ? "gain" : "", !b.owned && growingInto[i] ? "pending" : "", range?.[i] ? "range" : "", eco.power.dark.includes(i) ? "dark" : "",
      sites.open.includes(i) ? "open" : sites.closed.includes(i) ? "closed" : ""].join(" ");
    const seen = b.vision >= 1;
    const bb = bands(seen ? b.height : 1);
    const a0 = ang(n, i);
    const fs = n > 44 ? 7 : n > 32 ? 9 : n > 20 ? 11 : n > 14 ? 13 : 15;
    const lbl = (r0: number, r1: number, text: string, col: string) => {
      const [x, y] = xy((r0 + r1) / 2, a0);
      return `<text class="${labelClass(col)}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${fs}">${text}</text>`;
    };
    const isGhost = ghost && i === hb && JSON.stringify(b) !== JSON.stringify(real);
    out += `<g class="${classes}" data-i="${i}" ${isGhost ? 'opacity=".8"' : ""}>`;
    const d = b.district ? DISTRICT_BY_ID[b.district] : null;
    const bds = buildingsOn(b).map((id) => BUILDING_BY_ID[id]).filter(Boolean);
    const fo = b.district === "city" && b.focus ? FOCUS_BY_ID[b.focus] : null;
    const t = TERRAIN_BY_ID[b.terrain];
    const ruin = b.terrain === "ruins" && b.vision >= 2 ? ` · excavating finds ${ruinFind(ui.state.seed, i).text}` : "";
    const terrTip = seen ? `${t.name}, height ${b.height}${t.blocker ? `. ${t.blocker}` : ""}${ruin}` : "Unknown: a city, colony ship or satellite scanning here shows it";
    const what = [d ? `${fo ? fo.name : districtName(b)} (level ${levelOf(b)})` : "", ...bds.map((x) => x.name)].filter(Boolean).join(" · ");
    if (pixel) {
      // the pixel canvas draws the block; this is just its hit area and outline
      const dep = b.vision >= 2 ? DEPOSIT_BY_ID[b.deposit].name : "Deposit not surveyed";
      out += `<path class="hit${seen ? "" : " fog"}" d="${wedge(n, i, [DEPOSIT_BAND[0], bb.building[1]])}"><title>${[what, terrTip, dep].filter(Boolean).join("\n")}</title></path>`;
      if (!seen) out += lbl(...bb.terrain, "?", "#20243a");
    } else {
      // deposit (innermost): known only once surveyed
      if (b.vision >= 2) {
        const dep = DEPOSIT_BY_ID[b.deposit];
        out += `<path class="hit deposit" d="${wedge(n, i, DEPOSIT_BAND)}" fill="${dep.color}"><title>${dep.name}</title></path>`;
        if (b.deposit !== "none") out += lbl(...DEPOSIT_BAND, b.deposit === "crystals" ? "✦" : "◆", dep.color);
      } else {
        out += `<path class="hit deposit fog" d="${wedge(n, i, DEPOSIT_BAND)}"><title>Not surveyed</title></path>` + lbl(...DEPOSIT_BAND, "?", "#20243a");
      }
      if (seen) out += `<path class="hit" d="${wedge(n, i, bb.terrain)}" fill="${t.color}"><title>${terrTip}</title></path>` + lbl(...bb.terrain, `${t.name.slice(0, 2)}${"ʼ".repeat(b.height)}`, t.color);
      else out += `<path class="hit fog" d="${wedge(n, i, bb.terrain)}"><title>${terrTip}</title></path>` + lbl(...bb.terrain, "?", "#20243a");
      const dl = d ? `${d.id === "city" && fo ? fo.short : d.short}${levelOf(b)}` : "";
      out += d ? `<path class="hit" d="${wedge(n, i, bb.district)}" fill="${fo ? fo.color : d.color}"><title>${what}</title></path>` + lbl(...bb.district, dl, fo ? fo.color : d.color)
        : `<path class="hit empty" d="${wedge(n, i, bb.district)}"/>`;
      const bl = bds.map((x) => x.short).join("/") + (slotsOf(b) > 1 && bds.length < slotsOf(b) ? "/·" : "");
      out += bds.length ? `<path class="hit" d="${wedge(n, i, bb.building)}" fill="#8fb0ff"/>` + lbl(...bb.building, bl, "#8fb0ff")
        : `<path class="hit empty" d="${wedge(n, i, bb.building)}"/>`;
    }
    // ground war: a block another faction's troops hold is hatched in its colour
    if (b.holder) out += `<path class="enemy-held" d="${wedge(n, i, [bb.district[0], bb.building[1]])}" fill="${holderColor(b.holder)}" style="color:${holderColor(b.holder)}"><title>Held by ${holderName(b.holder)}: no yield for you, and nothing can be built here</title></path>`;
    out += `</g>`;
  }

  // an arc just outside the ring (just past the tallest building: the pixel art sits lower than the classic bands): the
  // picked city's build range (the land it claims at full reach; Tijmen 2026-12-12: not its sight), and the hovered
  // action's scan, dashed
  if (body !== "ring") {
    const r = pixel ? 346 : 392;
    if (city !== null && range && !foot) out += rangeArc(n, city, range, r);
    if (foot) out += scanArc(n, foot, r, `scan-arc${foot.depth > 1 ? " deep" : ""}`);
    // the colony ship's sweep: the ground it scans where it is now
    const sh = ui.state.phase === "orbit" && !ui.foreign ? ui.state.ship : undefined;
    if (sh && !foot) { const sw = sweepOf(ui.state.techs, sh); out += scanArc(n, { block: sh.at, ...sw, by: "satellite" }, r, `scan-arc ship-sweep${sw.depth > 1 ? " deep" : ""}`); }
  }

  // construction: scaffolding over blocks with a queued order, with months left
  ui.state.queue.forEach((o, k) => {
    if (o.action.kind === "orbital" || o.action.kind === "extend" || !("block" in o.action)) return;
    const i = o.action.block, bb = bands(ui.state.blocks[i].height);
    const [x, y] = xy((bb.district[0] + bb.building[1]) / 2, ang(n, i));
    out += `<g class="scaffold ${k === 0 ? "active" : ""}" data-i="${i}"><path d="${wedge(n, i, [bb.district[0], bb.building[1]])}"/>`
      + `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 40 ? 8 : n > 20 ? 11 : 14}">⚒${queueEta(ui.state, k)}</text></g>`;
  });

  // cliffs: a rock face along the shared edge where neighbours are 2+ levels apart (only where both are seen)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (!isCliff(shown.blocks, i) || shown.blocks[i].vision < 1 || shown.blocks[j].vision < 1) continue;
    const a = ang(n, i) + Math.PI / n;
    const top = Math.max(bands(shown.blocks[i].height).terrain[1], bands(shown.blocks[j].height).terrain[1]);
    out += `<path class="cliff" d="M${pt(T0 - 2, a)} L${pt(top + 2, a)}"><title>Cliff: no synergies across it, and city reach costs an extra step to cross it</title></path>`;
  }

  // growing a ring: where the two new segments go in, after the picked block and after its lane partner (the hovered
  // pick bright, an ordered one dashed with its months left)
  const seams = (block: number, cls: string, label = "") => [block, mateOf(n, block)].map((i) => {
    const a = ang(n, i) + Math.PI / n, [x, y] = xy(bands(1).building[1] + 22, a);
    return `<path class="${cls}" d="M${pt(DEPOSIT_BAND[0], a)} L${pt(bands(1).building[1] + 8, a)}"/>`
      + (label ? `<text class="seam-eta" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${label}</text>` : "");
  }).join("");
  ui.state.queue.forEach((o, k) => { if (o.action.kind === "extend") out += seams(o.action.block, "seam-new queued", `⚒${queueEta(ui.state, k)}`); });
  if (ok && act!.kind === "extend") out += seams(act!.block, "seam-new");

  // neighbour links: a glow rising from each shared edge; the hovered order's new links dashed, the ones it breaks grey
  const after = ghost ? activeSynergies(ghost.blocks, ghost.techs) : eco.synergies;
  const glows = ui.state.phase === "colony" ? glowsOf(n, eco.synergies, after, focus, linkKey) : [];
  out += glowSvg(n, shown.blocks, glows, pixel);

  // pops: a small count inside the ring under each of your cities (the colony's pops shared out by housing)
  if (ui.state.phase === "colony") cityPops(ui.state).forEach((p, i) => {
    if (p === null) return;
    const [x, y] = xy(body === "ring" ? bands(ui.state.blocks[i].height).building[1] + 18 : DEPOSIT_BAND[0] - 14, ang(n, i)); // inside the ring on a ring habitat
    out += `<text class="pop-badge" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 40 ? 7 : n > 20 ? 10 : 12}"><title>Block ${i + 1} houses about ${p.toFixed(1)} of your pops</title>👥${Math.floor(p)}</text>`;
  });
  if (ui.colony !== null) out += groundSvg(ui.colony, shown);
  out += domesSvg(ui.state);
  out += renderOrbit(shown, eco);
  svg.innerHTML = out;
  glide(svg, `${ui.colony}`);
  pixelRing(shown.blocks, ui.state.phase === "colony", ui.colony !== null ? armyOnRing(ui.colony, ui.state) : [], drownedToo(shown, eco.power.dark),
    shown.orbit.map((o, i) => (isOrbital(o[0], "elevator") ? i : -1)).filter((i) => i >= 0), body, heatOf(ui.state), glows, sites, ui.state.climate);
}
/** Blocks with their lights out: no power, or drowned under a risen sea (climate.ts). */
function drownedToo(s: GameState, dark: number[]): number[] {
  const wet = s.blocks.flatMap((b, i) => (b.drowned ? [i] : []));
  return wet.length ? [...new Set([...dark, ...wet])] : dark;
}
/** Your empty land, open or closed (siteOf): a hatch on the pixel ring when closed, a class on the wedge; and the blocks
 *  being repaired. */
function sitesOf(s: GameState): Sites {
  const open: number[] = [], closed: number[] = [];
  s.blocks.forEach((_, i) => { const x = siteOf(s, i); if (x) (x.open.length ? open : closed).push(i); });
  // blocks auto repair is mending this month: scaffolding on the pixel ring
  const mending = s.phase === "colony" ? Object.keys(economy(s).repair.points).map(Number) : [];
  return { open, closed, mending };
}

/** The star's colour in the viewed system (a belt circles it: it sits in the middle of the belt's view). */
const starColor = () => STARS.find((x) => x.id === ui.sys.star)?.color ?? "#ffe27a";
/** What is in the middle of the ring: a planet's core, the star inside a belt, a ring habitat's hub and spokes or, once it
 *  has the Jump Struts for it (jump.ts), its jump point. */
function core(body: string, n: number, pixel: boolean): string {
  if (body === "ring") {
    const arms = strutArms(n), reach = arms.length ? strutReach(ui.state) : 0;
    if (reach) return strutLegs(arms, n) + `<image class="osprite" id="jump-gate" ${hubBox()} href="${hubUrl(hubN(), gate(arms, true, 0, 0))}"/>`
      + `<circle cx="${CX}" cy="${CY}" r="${coreR()}" fill="transparent"><title>Jump point: ships over this ring jump up to ${reach} lanes from here without fuel (${strutsAt(ui.state).length} struts)</title></circle>`;
    // the hub: a docking drum on spokes out to the rim (they end where the hull starts)
    let o = "";
    // spokes meet the rim on the seams between segments, spaced evenly round the ring
    const d = [8, 7, 6, 5, 4, 3, 2].find((x) => n % x === 0 && n / x >= 2) ?? 2;
    const h = hubR(), rim = geo.inv - 182;
    for (let k = 0; k < d; k++) { const a = ang(n, (k * n) / d) - Math.PI / n; o += `<path class="spoke" d="M${CX + (h - 2) * Math.cos(a)},${CY + (h - 2) * Math.sin(a)} L${CX + rim * Math.cos(a)},${CY + rim * Math.sin(a)}"/>`; }
    return o + (arms.length ? strutLegs(arms, n) + `<image class="osprite" ${hubBox()} href="${hubUrl(hubN(), gate(arms, false, 0, 0))}"/>` : "") + `<circle class="hub" cx="${CX}" cy="${CY}" r="${h.toFixed(1)}"/><circle class="hub-in" cx="${CX}" cy="${CY}" r="${(h * 0.55).toFixed(1)}"/>`;
  }
  return pixel ? "" : `<circle cx="${CX}" cy="${CY}" r="146" fill="url(#core)" stroke="#2a3050" stroke-width="2"/>`; // pixel: drawn by pixel.ts
}
/** The jump point in a ring's middle: its radius on screen, the size of an art pixel, and the look. */
const coreR = () => Math.round(Math.min(120, rad(layerR(0)) * 0.55)), ART = 2.5, LOOK: HubLook = "cross";
/** The struts of the ring in view, as arms at the angle they stand at. */
function strutArms(n: number): Arm[] {
  const works = new Set(strutsAt(ui.state));
  return ui.state.orbit.flatMap((o, i) => (o[0] === "strut" ? [{ a: ang(n, i), on: works.has(i) }] : []));
}
const box = (n: number) => `x="${CX - (n * ART) / 2}" y="${CY - (n * ART) / 2}" width="${n * ART}" height="${n * ART}"`;
const hubN = () => 2 * Math.ceil(rad(layerR(0)) / ART + 6), hubBox = () => box(hubN());
const gate = (arms: Arm[], open: boolean, f: number, fold: number): Hub => ({ arms, from: rad(layerR(0)) / ART, to: (open ? coreR() + 14 : hubR()) / ART, core: open ? coreR() / ART : 0, f, fold, look: LOOK });
/** The struts stand on the ground, on the seams either side of the segment under them. */
function strutLegs(arms: Arm[], n: number): string {
  const ground = rad(bands(1).terrain[1]) / ART, w = 2 * Math.ceil(ground + 6);
  return `<image class="osprite" ${box(w)} href="${legUrl(w, arms, rad(layerR(0)) / ART, ground, Math.PI / n)}"/>`;
}
let folding = -Infinity, drawn = 0;
/** Ships jump from the middle of the ring in view: its gate folds up round them, and opens again. */
export function foldGate() { folding = performance.now(); }
/** Every frame: the gate in a ring's middle turns, and folds when ships jump. */
export function turnGate() {
  const el = ui.view === "planet" && !reduced ? document.getElementById("jump-gate") : null, now = performance.now(), fold = foldAt(now - folding);
  if (!el || now - drawn < (fold ? 33 : 110)) return;
  drawn = now;
  const url = hubUrl(hubN(), gate(strutArms(ui.state.blocks.length), true, Math.floor(now / 110) % HUB_FRAMES, fold));
  if (el.getAttribute("href") !== url) el.setAttribute("href", url);
}
/** Behind the ring, faint, what this world goes round and what goes round with it; click one to go there.
 *  The star sits where the sunlight comes from; a moon's (or ring habitat's) planet hangs big in its sky; its moons and
 *  habitats (or, for a moon, the others round the same planet) sit on an arc in the far corner. */
function backdrop(body: string): string {
  if (ui.colony === null) return "";
  const ps = ui.sys.planets, me = idxOf(ui.colony), p = ps[me];
  if (!p) return "";
  const star = STARS.find((x) => x.id === ui.sys.star);
  const [sx, sy] = [CX + Math.cos(LIGHT) * 600, CY + Math.sin(LIGHT) * 600];
  let out = `<g class="backdrop ctx star" data-ctx="star"><circle cx="${f1(sx)}" cy="${f1(sy)}" r="150" fill="url(#starglow)" opacity=".5"/>`
    + `<circle cx="${f1(sx)}" cy="${f1(sy)}" r="30" fill="${starColor()}"/>`
    + `<text class="ctx-name" x="${f1(sx + 40)}" y="${f1(sy + 70)}">☀ ${ui.sys.name}</text>`
    + `<title>${ui.sys.name}${star ? `, a ${star.name.toLowerCase()}` : ""}: click for the system map</title></g>`;
  const host = p.parent !== undefined ? ps[p.parent] : null;
  if (host && (body === "moon" || body === "ring")) {
    const col = host.kind === "gas" ? "#d9a066" : CLASS_BY_ID[host.planetClass]?.color ?? "#888";
    const bands = host.kind === "gas" ? [0, 1, 2, 3, 4, 5].map((k) => `<rect x="-60" y="${-60 + k * 210}" width="1300" height="90" fill="#b77a45" opacity=".35"/>`).join("") : "";
    // a moon sees its giant close; a ring habitat sees its planet further off
    const [cx, cy, r] = body === "moon" ? [960, 40, 330] : [1010, -10, 230];
    out += `<g class="backdrop ctx host ${body}" data-ctx="body:${p.parent}"><clipPath id="hostclip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath><g clip-path="url(#hostclip)"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${col}"/>`
      + `<g transform="rotate(-18 ${cx} ${cy})">${bands}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#hostshade)"/></g>`
      + `<radialGradient id="hostshade" cx=".25" cy=".7" r=".9"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient>`
      + `<text class="ctx-name" x="${cx - r * 0.55}" y="${cy + r * 0.62}">${host.name}</text>`
      + `<title>${host.name}, which this ${body === "moon" ? "moon" : "ring"} circles: click to go there</title></g>`;
  }
  // what goes round with it: its own moons and habitats, or its fellow moons
  const kin = ps.map((q, j) => [q, j] as const).filter(([q, j]) => j !== me && q.kind !== "belt" && (host ? q.parent === p.parent : q.parent === me));
  if (kin.length) {
    const R = 200, a0 = Math.PI * 1.06, a1 = Math.PI * 1.44, at = (t: number) => [1000 + Math.cos(t) * R, 1000 + Math.sin(t) * R];
    const [ax, ay] = at(a0 - 0.08), [bx, by] = at(a1 + 0.08);
    out += `<g class="backdrop kin"><path class="kin-path" d="M${f1(ax)},${f1(ay)} A${R},${R} 0 0 1 ${f1(bx)},${f1(by)}"/>`
      + `<text class="ctx-name dim" x="${f1(1000 - R * 0.72)}" y="${f1(1000 - R * 0.86)}">${host ? `Also round ${host.name}` : `Round ${p.name}`}</text></g>`;
    kin.forEach(([q, j], m) => {
      const t = kin.length === 1 ? (a0 + a1) / 2 : a0 + ((a1 - a0) * m) / (kin.length - 1), [x, y] = at(t);
      const r = Math.max(10, Math.min(24, planetR(q) * 1.8)), id = pid(ui.at, j);
      const mine = !!colonyOn(ui.empire, id), theirs = rivalOn(ui.empire, id);
      out += `<g class="backdrop ctx kin-body" data-ctx="body:${j}">`
        + (mine || theirs ? `<circle class="claim" cx="${f1(x)}" cy="${f1(y)}" r="${r + 5}" stroke="${mine ? "#ffd36b" : RIVAL_BY_ID[theirs!.id].color}"/>` : "")
        + `<image class="orb" href="${orbUrl(q, planetR(q), lightStep(LIGHT), mine || !!theirs)}" x="${f1(x - r)}" y="${f1(y - r)}" width="${f1(2 * r)}" height="${f1(2 * r)}"/>` // the system map's pixel picture
        + `<text class="ctx-name" x="${f1(x)}" y="${f1(y + r + 22)}">${q.name}</text>`
        + `<title>${q.name}: ${q.kind === "ring" ? "ring habitat" : q.kind === "moon" ? "moon" : "world"}${mine ? ", your colony" : theirs ? ", held by a rival" : ""}: click to go there</title></g>`;
    });
  }
  return out;
}
const f1 = (v: number) => v.toFixed(1);

/** Radius of an orbit layer's ring. */
/** (Ring habitats: low is the inner orbit in the hollow, high the outer one past the rim; see util orbitRadius.) */
export const layerR = (layer: number) => orbitRadius(layer);
const onHull = () => ui.view === "planet" && !!bodyOf(ui.state).hull;
/** The angle to draw a sprite in this orbit layer at so it stands up off what is below it: past a ring's rim that is
 *  outward (off the hull); in its hollow, inward like the buildings. */
const spriteA = (a: number, layer: number) => (onHull() && layer > 0 ? a + Math.PI : a);

/** Can you build over block i at all (yours, or opposite yours and nobody else's)? */
const openOver = (s: GameState, i: number) => {
  const n = s.blocks.length, b = s.blocks[i];
  return s.phase === "colony" && (b.owned || (!b.holder && s.blocks[mateOf(n, i)].owned));
};

/** An arc over the blocks a scan covers (a full circle once it wraps the ring). */
/** An arc over the run of blocks round `city` that it claims at full reach (a full circle once that is the whole ring). */
function rangeArc(n: number, city: number, range: boolean[], r: number): string {
  let lo = 0, hi = 0;
  while (lo < n - 1 && range[(city - lo - 1 + n) % n]) lo++;
  while (hi < n - 1 - lo && range[(city + hi + 1) % n]) hi++;
  const what = `City range: ${lo + hi + 1} blocks it can claim and build on as it grows`;
  if (lo + hi + 1 >= n) return `<circle class="range-arc" cx="${CX}" cy="${CY}" r="${rad(r)}"><title>${what}</title></circle>`;
  const a0 = ang(n, city - lo) - Math.PI / n, a1 = ang(n, city + hi) + Math.PI / n;
  return `<path class="range-arc" d="M${pt(r, a0)} A${rad(r)},${rad(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(r, a1)}"><title>${what}</title></path>`;
}
function scanArc(n: number, sc: Scan, r: number, cls: string): string {
  const what = `${sc.by === "city" ? "City" : sc.depth > 1 ? "Deep" : "Survey"} scan: radius ${sc.radius}, ${sc.depth > 1 ? "deep" : "surface"}`;
  if (2 * sc.radius + 1 >= n) return `<circle class="${cls}" cx="${CX}" cy="${CY}" r="${rad(r)}"><title>${what}</title></circle>`;
  const a = ang(n, sc.block), half = (Math.PI / n) * (2 * sc.radius + 1);
  return `<path class="${cls}" d="M${pt(r, a - half)} A${rad(r)},${rad(r)} 0 ${2 * half > Math.PI ? 1 : 0} 1 ${pt(r, a + half)}"><title>${what}</title></path>`;
}

export function renderOrbit(shown: GameState, eco: Economy): string {
  const n = shown.blocks.length;
  const synPos = new Set([...eco.orbitSynergies.filter((x) => !x.synergy.bad).flatMap((x) => [x.a, x.b]), ...eco.skyLinks.filter((x) => !x.link.bad)].map((p) => `${p.block}-${p.level}`));
  const badPos = new Set([...eco.orbitSynergies.filter((x) => x.synergy.bad).flatMap((x) => [x.a, x.b]), ...eco.skyLinks.filter((x) => x.link.bad)].map((p) => `${p.block}-${p.level}`));
  const hull = onHull(), layers = [0, 1] as const;
  const scale = hull ? 2.5 : orbitScale(n), band = hull ? 22 : 24; // half the radial depth of a slot's hover area
  // the orbits are clear lines (Tijmen 2026-12-16: no bands): a slot's hover area is invisible, an open slot a faint
  // dot on the line, and the focused or hovered one lights up as a short arc along its orbit
  const hit = (i: number, layer: number) => { const R = layerR(layer); return `<path class="seg" d="${wedge(n, i, [R - band, R + band])}"/>`; };
  const arc = (i: number, layer: number) => {
    const R = layerR(layer), a = ang(n, i), h = Math.PI / n - 3 / rad(R);
    return `<path class="slot-arc" d="M${pt(R, a - h)} A${rad(R).toFixed(1)},${rad(R).toFixed(1)} 0 0 1 ${pt(R, a + h)}"/>`;
  };
  const focus = ui.menu?.target.block ?? ui.hover?.block ?? null;
  // warships parked in front of orbitals (berths.ts lets them share the slot): named in the orbital's tooltip
  const inFront = new Map<string, number>();
  if (ui.colony !== null) for (const ws of [ui.empire.warships, ...(ui.empire.known.includes(sysOf(ui.colony)) ? ui.empire.rivals.map((r) => r.warships) : [])])
    for (const w of over(ws, ui.colony)) if (w.slot !== undefined) inFront.set(`${w.slot}-${layerOf(w)}`, (inFront.get(`${w.slot}-${layerOf(w)}`) ?? 0) + 1);
  let out = "";
  // the two orbits: thin lines, named in the gap left of the top
  const la = ang(n, Math.floor((3 * n) / 4) - 1) + Math.PI / n;
  for (const l of LAYERS) {
    out += `<circle class="layer-ring l${l.id}" cx="${CX}" cy="${CY}" r="${rad(layerR(l.id))}"><title>${layerName(l.id)}: ${layerDesc(l.id)}</title></circle>`;
    const [x, y] = xy(layerR(l.id), la);
    out += `<text class="layer-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}">${layerName(l.id, true).toUpperCase()}</text>`;
  }
  // orbit links between neighbouring orbitals, under the sprites; the hovered order's new ones dashed, lost ones grey
  const links = shown === ui.state ? eco.orbitSynergies : orbitSynergies(shown.orbit);
  if (ui.state.phase === "colony") out += orbitGlowSvg(n, eco.orbitSynergies, links, focus);
  // a battle's wreckage drifting in high orbit, under the orbitals (their slots stay clickable)
  if (ui.colony !== null) out += debrisOrbit(ui.colony);
  for (let i = 0; i < n; i++) {
    const a = ang(n, i), open = openOver(ui.state, i);
    for (const layer of layers) {
      const id = shown.orbit[i][layer], [x, y] = xy(layerR(layer), a);
      const hov = ui.hover?.block === i && ui.hover.level === layer;
      if (id) {
        const isNew = !ui.state.orbit[i][layer];
        const dmg = ui.state.orbitDamage?.[`${i}-${layer}`], occ = ui.state.occupied?.includes(`${i}-${layer}`);
        const cls = ["pip", `o-${id}`, occ ? "occupied" : "", synPos.has(`${i}-${layer}`) ? "syn" : "", badPos.has(`${i}-${layer}`) ? "badlink" : "", isNew ? "ghost" : "", hov ? "hover" : "", dmg ? "hurt" : ""].join(" ");
        const def = ORBITAL_BY_ID[id], q = ui.state.phase === "colony" ? queuedOn(ui.state, i, layer) : undefined;
        const up = q ? ` (upgrading: ${queueEta(ui.state, ui.state.queue.indexOf(q))} months)` : "";
        out += `<g class="${cls}" data-pip="${i}-${layer}">${hit(i, layer)}${hov ? arc(i, layer) : ""}${id === "strut" ? "" : orbitalSprite(id, x, y, scale, spriteA(a, layer))}`
          + `<title>${def.name}${def.level > 1 ? ` (level ${def.level})` : ""}, ${layerName(layer).toLowerCase()} over ${hull ? "segment" : "block"} ${i + 1}${dmg ? `, damaged: ${dmg}` : ""}${occ ? ", occupied by enemy warships beside it: switched off" : ""}${up}${inFront.has(`${i}-${layer}`) ? `, ${inFront.get(`${i}-${layer}`)} warship${inFront.get(`${i}-${layer}`)! > 1 ? "s" : ""} in front` : ""}</title>`
          + (q ? `<text class="pip-lbl up" x="${(x + 8 * scale).toFixed(1)}" y="${(y - 7 * scale).toFixed(1)}" font-size="11">⚒</text>` : "") + `</g>`;
        continue;
      }
      // an empty slot: under construction, or open to build (a faint dot, a ＋ on the focused block)
      const q = ui.state.phase === "colony" ? queuedOn(ui.state, i, layer) : undefined;
      if (!q && !open) continue;
      const on = focus === i || hov;
      const eta = q ? queueEta(ui.state, ui.state.queue.indexOf(q)) : 0;
      const qid = q ? (q.action as { id: string }).id : null;
      const lit = hov || (ui.menu?.target.block === i && ui.menu.target.level === layer);
      out += `<g class="pip ${q ? "queued" : "slot"} ${lit ? "hover" : ""}" data-pip="${i}-${layer}">${hit(i, layer)}${lit || on || q ? arc(i, layer) : `<circle class="slot-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2"/>`}`
        + (qid ? `<g opacity=".45">${orbitalSprite(qid, x, y, scale, spriteA(a, layer))}</g>` : "")
        + `<title>${q ? `Building ${ORBITAL_BY_ID[(q.action as { id: string }).id].name}: ${eta} months` : `Build in ${layerName(layer).toLowerCase()} here`}</title>`
        + (q || on ? `<text class="pip-lbl" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${n > 40 ? 7 : n > 20 ? 9 : 11}">${q ? `⚒${eta}` : "+"}</text>` : "") + `</g>`;
    }
    if (!ui.art.pixel && isOrbital(shown.orbit[i][0], "elevator")) { // classic bands: a line down to the block (the pixel ring draws its own cable)
      const top = bands(shown.blocks[i].height).building[1];
      out += `<path class="tether" d="M${pt(top, a)} L${pt(ORBIT_R0 + 2 * scale, a)}"/>`;
    }
  }
  return out + orbitFleets(n, shown) + (ui.colony !== null ? orbitMiners(ui.colony) + orbitHaulers(n, ui.colony) : "") + colonyShipSvg(n);
}

/** Freighters over this planet (haulers.ts): docked at the depot, or charging a jump beside it; each
 *  side's in a little row just inside the depot's orbit, the busy ones a step further along. */
function orbitHaulers(n: number, planet: number): string {
  const here = haulers().filter((x) => x.at.planet === planet && inOrbit(x));
  if (!here.length) return "";
  const { slot, layer } = dockSlot(ui.state), a0 = ang(n, slot), R = layerR(layer) - 18;
  const sides = new Map<string, Hauler[]>();
  for (const x of here) sides.set(`${x.side}|${x.at.jump ? 1 : 0}`, [...(sides.get(`${x.side}|${x.at.jump ? 1 : 0}`) ?? []), x]);
  let out = "", k = 0;
  for (const list of sides.values()) {
    const a = a0 + (k++ - (sides.size - 1) / 2) * (10 / rad(R)), [x, y] = xy(R, a), c = list[0].color;
    out += `<g class="ohauler${list[0].at.jump ? "" : " idle"}">` + (list[0].at.jump ? chargeGlow(x, y, 13, c, Math.min(...list.map((h) => h.at.left))) : "");
    heavyFirst(list).slice(0, 3).forEach((s, j) => { const [hx, hy] = xy(R - j * 15, a + j * 0.01); out += shipSprite(haulerArt(s), c, hx, hy, HAULER_PX, spriteA(a, layer), list[0].side !== "player"); });
    if (list.length > 1) out += `<text class="ostack" x="${(x + 10).toFixed(1)}" y="${(y - 8).toFixed(1)}" fill="${c}">${list.length}</text>`;
    out += `<title>${haulerTitle(list)}</title></g>`;
  }
  return out;
}

/** What flies round the planet in view (flight.ts, probes.ts): your colony ship before it lands and your survey drones,
 *  each with what picks it (the ship's fleet, or a drone's ui.civ key) and the sprite it flies as. `jump`: the months until
 *  the ship jumps off, while it charges. */
interface Orbiter { key: string; civ?: string; fleet?: number; picked: boolean; jump?: number; sh: ColonyShip; art: string; name: string }
function orbiters(): Orbiter[] {
  if (ui.colony === null || ui.view !== "planet") return [];
  const out: Orbiter[] = [], p = ui.colony;
  for (const d of ui.empire.probes) if (d.planet === p && !d.trip) out.push({ key: `probe${d.id}`, civ: `probe:${d.id}`, picked: ui.civ === `probe:${d.id}`, sh: d.ship, art: "probe", name: `Survey drone ${d.id}` });
  // last, so it is drawn (and clicked) over a drone in the same spot
  const w = scoutAt(ui.empire, p);
  if (ui.state.phase === "orbit" && ui.state.ship && !ui.foreign && w)
    out.push({ key: "colship", fleet: w.fleet, picked: pickedScout() === p, sh: ui.state.ship, art: "colony", name: `Your colony ship (hull ${w.hp}/${maxHp(w)})`, ...(w.jump ? { jump: (w.arrive ?? 0) - ui.empire.month } : {}) });
  return out;
}
/** Where a ship round the ring is drawn now (in blocks, fractional) and which way it flies: it glides between months
 *  toward where the rules will have it next month. */
function shipPos(n: number, sh: ColonyShip): { f: number; dir: number } {
  if (sh.to === null || sh.to === sh.at) return { f: sh.at, dir: 1 };
  const dir = wayRound(n, sh.at, sh.to), left = ringDist(n, sh.at, sh.to);
  return { f: sh.at + dir * Math.min(speedOf(sh), left) * (clockRuns() && ui.speed ? clock.phase : 0), dir };
}
/** How far the colony ship has come down toward its landing block (flight.ts descent), eased, 0 to 1, now. */
const downNow = (sh: ColonyShip) => { const d = descended(sh, clockRuns() && ui.speed ? clock.phase : 0); return d * d * (3 - 2 * d); };
/** Where a ship is drawn now: along its orbit, or partway down to the ground when it is coming in to land. */
function shipXY(n: number, o: Orbiter): [number, number] {
  const layer = o.sh.low ? 0 : 1, top = layerR(layer);
  if (o.sh.descent === undefined) return xy(top, ang(n, shipPos(n, o.sh).f));
  const len = SHIP_ART[o.art][0].length * orbitScale(n), ground = bands(ui.state.blocks[o.sh.at].height).district[0] + len / 2;
  return xy(top + (ground - top) * downNow(o.sh), ang(n, o.sh.at));
}
function orbiterSprite(n: number, o: Orbiter): string {
  const p = shipPos(n, o.sh), layer = o.sh.low ? 0 : 1, a = ang(n, p.f), [x, y] = shipXY(n, o), sc = o.art === "probe" ? orbitScale(n) * 0.8 : orbitScale(n);
  if (o.sh.descent === undefined) return shipSprite(o.art, holderColor("player"), x, y, sc, spriteA(a, layer), p.dir < 0);
  // coming down (Tijmen 2026-12-19: "make the landing sequence real time"): the ship itself turns tail to the ground
  // and lowers onto its block on its engine as the months pass; it is a Landing Site only once the rules land it
  const art = SHIP_ART[o.art], w = art[0].length * sc, h = art.length * sc;
  return `<image class="osprite descending" href="${spriteUrl(art, holderColor("player"))}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" transform="rotate(${(Number(upright(a)) - 90).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
}
/** The colony ship and your drones in orbit: the colony ship's (or the picked drone's) course, dashed along its orbit
 *  with a mark where it stops (gold where it will land), and the ships, moved every frame by glideColonyShip. */
function colonyShipSvg(n: number): string {
  let out = "";
  // the ship right-click flies (the picked drone, else the colony ship): its orbit lit, and the orbit spot under the
  // mouse it can fly to (Tijmen 2026-12-19: "a little highlight for orbits when selected and hovering over a reachable orbit")
  const list = orbiters(), active = list.find((o) => o.picked && o.art === "probe") ?? list.find((o) => o.art === "colony");
  if (active && !onHull()) {
    const own = active.sh.low ? 0 : 1, hov = ui.orbitHover;
    out += `<circle class="orbit-hi" cx="${CX}" cy="${CY}" r="${rad(layerR(own)).toFixed(1)}"/>`;
    if (hov) {
      const [x, y] = xy(layerR(hov.layer), ang(n, hov.block));
      out += (hov.layer !== own ? `<circle class="orbit-hi hover" cx="${CX}" cy="${CY}" r="${rad(layerR(hov.layer)).toFixed(1)}"/>` : "")
        + `<circle class="orbit-spot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7"/>`;
    }
  }
  for (const o of list) {
    const sh = o.sh, layer = sh.low ? 0 : 1, R = layerR(layer), picked = o.picked;
    if ((o.art === "colony" || picked) && sh.to !== null && sh.to !== sh.at) {
      const dir = wayRound(n, sh.at, sh.to), a0 = ang(n, sh.at), a1 = ang(n, sh.at + dir * ringDist(n, sh.at, sh.to));
      out += `<path class="ship-path${sh.land ? " land" : ""}" d="M${pt(R, a0)} A${rad(R).toFixed(1)},${rad(R).toFixed(1)} 0 ${Math.abs(a1 - a0) > Math.PI ? 1 : 0} ${dir > 0 ? 1 : 0} ${pt(R, a1)}"/>`;
    }
    if ((o.art === "colony" || picked) && sh.to !== null) { const [x, y] = xy(R, ang(n, sh.to)); out += `<circle class="ship-goal${sh.land ? " land" : ""}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"/>`; }
    const mo = (m: number) => `${m} month${m === 1 ? "" : "s"}`, full = o.art === "colony" ? FLIGHT.battery : DRONE.battery;
    const months = sh.to === null ? 0 : Math.ceil(ringDist(n, sh.at, sh.to) / speedOf(sh)) + (sh.land ? FLIGHT.descent[layer] : 0);
    const going = sh.descent !== undefined ? `, coming down on block ${sh.at + 1}: lands in ${mo(sh.descent)}`
      : sh.to !== null ? `, ${sh.land ? "landing on" : "flying to"} block ${sh.to + 1} in ${mo(months)}` : "";
    const leaving = o.jump === undefined ? "" : `, jumps in ${mo(o.jump)}`;
    const tip = `${o.name} in ${layerName(layer).toLowerCase()}, battery ${Math.floor(sh.battery)}/${full}${going}${leaving} · click to pick`;
    const [x, y] = shipXY(n, o);
    out += `<g class="oship mine orbiter${picked ? " picked" : ""}" data-orbiter="${o.key}" ${o.civ ? `data-civ="${o.civ}"` : `data-scout="${o.fleet}"`}>`
      + `<circle class="${picked ? "oship-sel" : "oship-hit"}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="14"/>${o.jump === undefined ? "" : chargeGlow(x, y, 19, holderColor("player"), o.jump)}${orbiterSprite(n, o)}<title>${tip}</title></g>`;
  }
  return out;
}
/** Every frame: the colony ship and the drones glide on along their orbits. */
export function glideColonyShip() {
  if (ui.view !== "planet") return;
  const n = ui.state.blocks.length;
  for (const o of orbiters()) {
    const g = svg.querySelector(`[data-orbiter="${o.key}"]`), img = g?.querySelector("image"), ring = g?.querySelector("circle");
    if (!g || !img) continue;
    const tmp = document.createElementNS("http://www.w3.org/2000/svg", "g");
    tmp.innerHTML = orbiterSprite(n, o);
    const next = tmp.firstElementChild;
    if (next) for (const k of ["x", "y", "transform", "href"]) { const v = next.getAttribute(k); if (v !== null && img.getAttribute(k) !== v) img.setAttribute(k, v); }
    if (ring) { const [x, y] = shipXY(n, o); ring.setAttribute("cx", x.toFixed(1)); ring.setAttribute("cy", y.toFixed(1)); }
  }
}

/** Art scale of orbit sprites (16 art pixels across): as big as the slots allow. */
export const orbitScale = (n: number) => (n <= 24 ? 3 : 2.5);
/** An orbital's pixel sprite centred on (x, y). */
/** Degrees to turn a sprite at ring angle `a` so its top faces outward (it stands on the surface below). */

/** An orbital's pixel sprite centred on (x, y) at ring angle `a`, parallel to the surface. */
export function orbitalSprite(id: string, x: number, y: number, scale: number, a: number): string {
  const art = ORBITAL_ART[id] ?? ORBITAL_ART[ORBITAL_BY_ID[id]?.kind ?? ""];
  if (!art) return "";
  const w = art[0].length * scale, h = art.length * scale;
  return `<image class="osprite" href="${spriteUrl(art)}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" transform="rotate(${upright(a)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
}
/** Where the k-th warship of a layer parks: in the gaps between slots, from the upper right round the ring. */
export function shipSpot(n: number, layer: number, k: number): { x: number; y: number; a: number } {
  const a = ang(n, (Math.floor((3 * n) / 8) + k) % n) + Math.PI / n, [x, y] = xy(layerR(layer), a);
  return { x, y, a };
}
/** Ships on the planet view are all one size (Tijmen 2026-12-18 "ships should all be of 1 class in planet view"):
 *  every hull drawn this many pixels long, whatever its class; the art tells them apart. */
export const SHIP_LEN = 30;
/** Freighters keep one pixel size instead, so each class is longer than the last. */
const HAULER_PX = 1.7;
/** The art scale that draws ship art `cls` SHIP_LEN long. */
export const oneSize = (cls: string) => SHIP_LEN / Math.max(...(SHIP_ART[cls] ?? SHIP_ART.frigate).map((r) => r.length));
/** A ship's pixel sprite (a class, or its art) centred on (x, y) at ring angle `a`, flying clockwise along its orbit (`flip`: the other way). */
export function shipSprite(cls: string | string[], color: string, x: number, y: number, scale: number, a: number, flip = false): string {
  const art = typeof cls === "string" ? SHIP_ART[cls] ?? SHIP_ART.frigate : cls, w = art[0].length * scale, h = art.length * scale;
  return `<image class="osprite" href="${spriteUrl(art, color, flip)}" x="${(x - w / 2).toFixed(1)}" y="${(y - h / 2).toFixed(1)}" width="${w}" height="${h}" transform="rotate(${upright(a)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`;
}

/** Where ships wait in the middle of a ring before they jump, as an orbit radius. */
export const midR = () => geo.inv - 1;
/** Warships over this planet, as pixel ships on their layer's ring (in the gaps between slots), yours first. */
function orbitFleets(n: number, shown: GameState): string {
  if (ui.colony === null) return "";
  const planet = ui.colony, scout = scoutAt(ui.empire, planet); // (drawn where it flies: colonyShipSvg)
  const sides = [{ ws: over(ui.empire.warships, planet).filter((w) => w !== scout), color: holderColor("player"), who: "Your" },
    ...ui.empire.rivals.filter((r) => ui.empire.known.includes(sysOf(planet))).map((r) => ({ ws: over(r.warships, planet), color: holderColor(r.id), who: `${RIVAL_BY_ID[r.id].name}${r.war ? " (at war)" : ""}` }))];
  // what you see (Tijmen 2026-12-19): everything over a world of yours; elsewhere only what your ships there see
  const seen = colonyOn(ui.empire, planet) ? null : sightMask(sides[0].ws, n);
  let out = "";
  for (const layer of [0, 1] as const) {
    let k = 0;
    for (const side of sides) {
      const ws = side.ws.filter((w) => layerOf(w) === layer && (side.who === "Your" || !seen || (w.slot !== undefined && w.slot < n && seen[w.slot])));
      // ships with a slot (berths.ts) sit right over their block: one a slot in low orbit, a fleet's stack in high
      const bySlot = new Map<number, typeof ws>();
      for (const w of ws) if (w.slot !== undefined && w.slot < n) bySlot.set(w.slot, [...(bySlot.get(w.slot) ?? []), w]);
      for (const [slot, stack] of bySlot) {
        // a ship may share its slot with an orbital (Tijmen 2026-12-12): it parks in front, a little further out so the station still shows
        const a = ang(n, slot), out2 = shown.orbit[slot]?.[layer] ? 12 : 0, top = [...stack].sort((x, y) => classOf(y).hp - classOf(x).hp).slice(0, 3);
        const tip = `${side.who} ${stack.length === 1 ? classOf(stack[0]).name.toLowerCase() : `fleet of ${stack.length}`} in ${layerName(layer).toLowerCase()} over block ${slot + 1}${out2 ? `, in front of the ${ORBITAL_BY_ID[shown.orbit[slot][layer]!]?.name ?? "orbital"}` : ""}, hull ${stack.reduce((t, w) => t + w.hp, 0)}/${stack.reduce((t, w) => t + classOf(w).hp, 0)}${stack.some((w) => aboard(w) > 0) ? `, ${Math.round(stack.reduce((t, w) => t + aboard(w), 0))} troops aboard` : ""}`;
        const mine = side.who === "Your", picked = mine && stack.some((w) => w.id === ui.ship);
        // keyed by its first ship, so the planet view can glide it from where it was drawn last (glide.ts)
        const lead = Math.min(...stack.map((w) => w.id));
        // charging a jump from the middle of the ring (jump.ts): it waits there, off its slot
        const spool = stack.find((w) => w.jump), R = spool?.mid ? midR() : layerR(layer) + out2;
        out += `<g class="oship${mine ? " mine" : ""}"${mine ? ` data-ship="${stack.map((w) => w.id).join(",")}"` : ""} ${glideAttrs(`${side.who}:${lead}`, R, a)}>`;
        if (mine) { const [x, y] = xy(R, a); out += `<circle class="${picked ? "oship-sel" : "oship-hit"}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="16"/>`; }
        if (spool) { const [x, y] = xy(R, a); out += chargeGlow(x, y, 19, side.color, (spool.arrive ?? 0) - ui.empire.month); }
        top.forEach((w, j) => {
          const [x, y] = xy(R + (j - (top.length - 1) / 2) * 9, a + (j - (top.length - 1) / 2) * 0.012);
          out += shipSprite(classOf(w).id, side.color, x, y, oneSize(classOf(w).id), spriteA(a, layer), side.who !== "Your");
        });
        if (stack.length > 1) { const [x, y] = xy(R + 22, a); out += `<text class="ostack" x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${side.color}">${stack.length}</text>`; }
        out += `<title>${tip}${mine ? " · click for its menu (again: the next ship)" : ""}</title></g>`;
      }
      for (const w of ws.filter((w) => w.slot === undefined || w.slot >= n)) {
        const p = shipSpot(n, layer, k++), c = classOf(w);
        const mine = side.who === "Your";
        out += `<g class="oship${mine ? ` mine" data-ship="${w.id}` : ""}">${mine ? `<circle class="${ui.ship === w.id ? "oship-sel" : "oship-hit"}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14"/>` : ""}${shipSprite(c.id, side.color, p.x, p.y, oneSize(c.id), spriteA(p.a, layer), side.who !== "Your")}<title>${side.who} ${c.name.toLowerCase()} in ${layerName(layer).toLowerCase()}, hull ${w.hp}/${c.hp}${aboard(w) > 0 ? `, ${Math.round(aboard(w))} troops aboard` : ""}${mine ? " · click for its menu" : ""}</title></g>`;
      }
    }
  }
  return out + dropMarks(n, planet) + fleetMarks(n, planet);
}

/** An arc along radius R from block-angle a0 to a1, the short way round. */
const arcBetween = (R: number, a0: number, a1: number) => {
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return `M${pt(R, a0)} A${rad(R).toFixed(1)},${rad(R).toFixed(1)} 0 0 ${d > 0 ? 1 : 0} ${pt(R, a0 + d)}`;
};
const ROLE_TEXT: Record<Role, string> = { engage: "closing on the enemy stack", intercept: "going to meet an enemy fleet coming in", hold: "holding", blockade: "spreading out to blockade" };
/** The fight in orbit, readable at a glance (formations.ts): with one of your fleets picked, the stretches of each orbit
 *  your ships there cover light up on the orbit line itself (a blockade holds and drop pods meet your guns there; the
 *  plain rest is open); every high-orbit stack's move (closing on the enemy, going to meet a fleet coming in); and enemy
 *  fleets about to come in. */
function fleetMarks(n: number, planet: number): string {
  let out = "";
  const picked = ui.fleet !== null && ui.empire.warships.some((w) => w.fleet === ui.fleet && overPlanet(w) === planet);
  if (picked) for (const layer of [0, 1] as const) {
    const mine = over(ui.empire.warships, planet, layer);
    if (!mine.length) continue;
    const m = coverMask(mine, n), R = layerR(layer), h = Math.PI / n;
    // runs of covered blocks, each one arc along the orbit line (walked from an open block so no run is split)
    const open = m.indexOf(false), R2 = rad(R).toFixed(1);
    if (open < 0) { out += `<circle class="fcover" cx="${CX}" cy="${CY}" r="${R2}" stroke="${holderColor("player")}"><title>${layerName(layer)}: your ships cover every block</title></circle>`; continue; }
    for (let k = 1; k <= n; k++) {
      const i = (open + k) % n;
      if (!m[i] || m[(i - 1 + n) % n]) continue;
      let len = 0;
      while (m[(i + len) % n]) len++;
      const a0 = ang(n, i) - h, a1 = ang(n, i + len - 1) + h;
      out += `<path class="fcover" d="M${pt(R, a0)} A${R2},${R2} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${pt(R, a1)}" stroke="${holderColor("player")}"><title>${layerName(layer)}: your ships cover blocks ${i + 1}${len > 1 ? `-${((i + len - 1) % n) + 1}` : ""} (a blockade holds here, drop pods meet your guns); the rest of this orbit is open</title></path>`;
    }
  }
  const posts = highPosts(ui.empire, planet).filter((p) => p.to !== p.from && (p.side === "player" || ui.empire.known.includes(sysOf(planet))));
  // one arrow per group heading the same way
  const seen = new Set<string>();
  for (const p of posts) {
    const k = `${p.side}:${p.from}:${p.to}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const R = layerR(1) + 30, a0 = ang(n, p.from), a1 = ang(n, p.to), color = holderColor(p.side);
    const count = posts.filter((q) => `${q.side}:${q.from}:${q.to}` === k).length;
    const [x, y] = xy(R, a1);
    out += `<g class="fpost ${p.role}"><path d="${arcBetween(R, a0, a1)}" stroke="${color}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="${color}"/>`
      + `<title>${p.side === "player" ? "Your" : RIVAL_BY_ID[p.side]?.name ?? "Enemy"} ${count > 1 ? `stack of ${count}` : "ship"} ${ROLE_TEXT[p.role]}: block ${p.from + 1} → ${p.to + 1}</title></g>`;
  }
  // enemy fleets about to arrive: where they will come in
  for (const g of incoming(ui.empire, "player", planet)) {
    const a = ang(n, g.slot), [x, y] = xy(layerR(1) + 58, a), [x1, y1] = xy(layerR(1) + 78, a + 0.06), [x2, y2] = xy(layerR(1) + 78, a - 0.06);
    const when = Math.max(0, g.arrive - ui.empire.month);
    out += `<g class="fincoming"><path d="M${x.toFixed(1)},${y.toFixed(1)} L${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} Z" fill="${holderColor(g.side)}"/>`
      + `<title>⚠ ${g.ships.length} ${RIVAL_BY_ID[g.side]?.name ?? "enemy"} warship${g.ships.length > 1 ? "s" : ""} coming in over block ${g.slot + 1} ${when ? `in ${when} month${when > 1 ? "s" : ""}` : "now"}</title></g>`;
  }
  return out;
}

/** Where your waiting troops can come down (while picking), and the block they are ordered onto: arrows over the ring. */
function dropMarks(n: number, planet: number): string {
  const l = landersOf(ui.empire).find((x) => x.planet === planet);
  if (!l) return "";
  const picking = ui.drop === planet, shown = ui.state;
  const blocks = picking ? dropTargets(ui.empire, planet) : [];
  if (l.drop !== undefined && l.drop >= 0 && !blocks.includes(l.drop)) blocks.push(l.drop);
  let out = "";
  for (const i of blocks) {
    const a = ang(n, i), r = bands(shown.blocks[i]?.height ?? 0).building[1] + (geo.inv ? 12 : 26), set = l.drop === i;
    const hov = picking && ui.hover?.block === i && ui.hover.level === undefined;
    const [x, y] = xy(r, a), [x1, y1] = xy(r + 16, a + 0.05), [x2, y2] = xy(r + 16, a - 0.05);
    out += `<path class="dropmark ${set ? "set" : ""} ${hov ? "hover" : ""}" d="M${x.toFixed(1)},${y.toFixed(1)} L${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} Z"/>`;
    if (set) {
      // on a ring habitat the pods come in over the rim a little to one side, turn in the open middle, and come down
      // onto the inner face; on a planet they fall straight down
      const [ox, oy] = xy(layerR(1), geo.inv ? a + 1.6 * Math.PI / n : a), [cx, cy] = xy(geo.inv - ringFace() * 0.5, a + 0.6 * Math.PI / n);
      out += `<path class="dropline" d="M${ox.toFixed(1)},${oy.toFixed(1)} ${geo.inv ? `Q${cx.toFixed(1)},${cy.toFixed(1)} ` : "L"}${x.toFixed(1)},${y.toFixed(1)}"/>`;
    }
  }
  return out;
}

/** Keyboard shortcuts for tools; the key shows on the button. */
