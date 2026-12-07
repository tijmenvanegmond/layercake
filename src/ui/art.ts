// Procedural art for the planet ring: terrain textures, district silhouettes, buildings and small structures.
// Pure string builders (no DOM), drawn in a block's local frame: x runs along the surface (-w/2 .. w/2),
// y = 0 is the surface and negative y points out into space. The caller places the frame with `frame()`.
// Animations are CSS classes (see style.css, "ring art"); they all share one clock so re-renders never restart them.

/** SVG transform that puts the local frame on the ring at radius r, angle a (radians). */
export function frame(cx: number, cy: number, r: number, a: number): string {
  const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
  return `translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${((a * 180) / Math.PI + 90).toFixed(2)})`;
}

/** Small deterministic hash -> 0..1, so the same block always gets the same trees and windows. */
const hash = (k: number) => { const x = Math.sin(k * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const f = (x: number) => x.toFixed(1);
/** Path for a polygon. */
const poly = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" L")} Z`;

// ------------------------------------------------------------------ terrain
/** Texture inside the terrain band (`below`, y from 0 down to h: clip it to the wedge), and what a feature raises
 *  above the surface (`above`: trees, cones, columns). */
export function terrainArt(id: string, w: number, h: number, seed: number): { below: string; above: string } {
  const r = (k: number) => hash(seed * 31 + k);
  const hw = w / 2;
  let o = "", up = "";
  switch (id) {
    case "plains":
      for (let k = 0; k < 5; k++) { const x = -hw + w * (0.1 + 0.8 * r(k)), y = 4 + (h - 8) * r(k + 9); o += `<path class="tx" d="M${f(x)},${f(y)} l2,-4 M${f(x + 3)},${f(y)} l1,-3"/>`; }
      break;
    case "fertile":
      for (let k = 1; k < 4; k++) o += `<path class="tx dark" d="M${f(-hw * 0.9)},${f((h * k) / 4)} Q0,${f((h * k) / 4 - 3)} ${f(hw * 0.9)},${f((h * k) / 4)}"/>`;
      break;
    case "mountain":
      o += `<path class="tx light" d="M${f(-hw * 0.7)},${f(h * 0.8)} L${f(-hw * 0.25)},${f(h * 0.25)} L${f(hw * 0.1)},${f(h * 0.7)} L${f(hw * 0.4)},${f(h * 0.15)} L${f(hw * 0.8)},${f(h * 0.8)}"/>`;
      break;
    case "ore":
      o += `<path class="tx vein" d="M${f(-hw * 0.8)},${f(h * 0.3)} l${f(w * 0.2)},${f(h * 0.3)} l${f(w * 0.2)},${f(-h * 0.2)} l${f(w * 0.3)},${f(h * 0.35)}"/>`;
      break;
    case "geothermal":
      o += `<circle class="tx glow" cx="0" cy="${f(h * 0.25)}" r="3"/>`;
      up += `<g class="anim steam"><circle cx="0" cy="-4" r="3"/><circle cx="2" cy="-10" r="4"/></g>`;
      break;
    case "water":
      for (let k = 1; k < 3; k++) o += `<path class="tx wave anim" d="M${f(-hw)},${f((h * k) / 3)} q${f(w / 8)},-3 ${f(w / 4)},0 t${f(w / 4)},0 t${f(w / 4)},0 t${f(w / 4)},0"/>`;
      break;
    case "jungle": {
      // a canopy of round crowns standing on the surface, swaying
      const n = Math.max(3, Math.round(w / 16));
      for (let k = 0; k < n; k++) {
        const x = -hw + (w * (k + 0.5)) / n + (r(k) - 0.5) * 4, s = 7 + r(k + 5) * 6;
        up += `<g class="anim sway" style="animation-duration:${(3 + r(k + 2) * 2).toFixed(1)}s"><path class="trunk" d="M${f(x)},0 v${f(-s)}"/>`
          + `<circle class="crown" cx="${f(x)}" cy="${f(-s - s * 0.5)}" r="${f(s * 0.75)}" style="fill:hsl(${130 + Math.round(r(k + 7) * 30)},45%,${28 + Math.round(r(k + 8) * 12)}%)"/></g>`;
      }
      break;
    }
    case "volcano": {
      const cw = Math.min(w * 0.42, 40), ch = cw * 0.9;
      up += `<path class="cone" d="${poly([[-cw, 0], [-cw * 0.22, -ch], [cw * 0.22, -ch], [cw, 0]])}"/>`
        + `<path class="lava anim" d="M${f(-cw * 0.2)},${f(-ch)} q${f(cw * 0.05)},${f(ch * 0.4)} ${f(-cw * 0.25)},${f(ch * 0.8)} M${f(cw * 0.1)},${f(-ch)} q${f(cw * 0.1)},${f(ch * 0.3)} ${f(cw * 0.3)},${f(ch * 0.6)}"/>`
        + `<ellipse class="lava-pool anim" cx="0" cy="${f(-ch)}" rx="${f(cw * 0.22)}" ry="2.5"/>`
        + `<g class="anim plume"><circle cx="0" cy="${f(-ch - 6)}" r="4"/><circle cx="3" cy="${f(-ch - 13)}" r="5.5"/></g>`;
      o += `<path class="tx glow" d="M${f(-hw * 0.5)},${f(h * 0.5)} Q0,${f(h * 0.2)} ${f(hw * 0.5)},${f(h * 0.6)}"/>`;
      break;
    }
    case "ice":
      o += `<path class="tx crack" d="M${f(-hw * 0.6)},${f(h * 0.2)} l${f(w * 0.15)},${f(h * 0.3)} l${f(w * 0.2)},${f(-h * 0.1)} l${f(w * 0.1)},${f(h * 0.4)}"/>`;
      up += `<path class="shard" d="${poly([[-hw * 0.5, 0], [-hw * 0.38, -9], [-hw * 0.25, 0]])}"/><path class="shard" d="${poly([[hw * 0.2, 0], [hw * 0.3, -13], [hw * 0.45, 0]])}"/>`;
      break;
    case "swamp":
      o += `<ellipse class="pool" cx="${f(-hw * 0.3)}" cy="${f(h * 0.3)}" rx="${f(w * 0.18)}" ry="3"/><ellipse class="pool" cx="${f(hw * 0.35)}" cy="${f(h * 0.6)}" rx="${f(w * 0.14)}" ry="2.5"/>`;
      for (let k = 0; k < 6; k++) { const x = -hw * 0.8 + w * 0.8 * r(k); up += `<path class="reed anim sway" d="M${f(x)},0 q1,-6 ${f((r(k + 3) - 0.5) * 4)},${f(-8 - r(k + 4) * 6)}"/>`; }
      break;
    case "crater":
      o += `<path class="bowl" d="M${f(-hw * 0.75)},0 Q0,${f(Math.min(h * 0.8, 22))} ${f(hw * 0.75)},0 Z"/>`;
      up += `<path class="rim" d="M${f(-hw * 0.85)},0 q${f(w * 0.05)},-4 ${f(w * 0.1)},0 M${f(hw * 0.65)},0 q${f(w * 0.05)},-4 ${f(w * 0.1)},0"/>`;
      break;
    case "ruins": {
      // broken columns and half an arch
      const cols = [-0.55, -0.25, 0.3].map((p, k) => [p * hw, 8 + r(k) * 12] as const);
      for (const [x, ch] of cols) up += `<rect class="stone" x="${f(x - 2.5)}" y="${f(-ch)}" width="5" height="${f(ch)}"/><rect class="stone" x="${f(x - 3.5)}" y="${f(-ch - 2)}" width="7" height="2"/>`;
      up += `<path class="arch" d="M${f(hw * 0.05)},0 v-10 a7,7 0 0 1 9,-6"/><rect class="stone" x="${f(hw * 0.55)}" y="-3" width="6" height="3" transform="rotate(12 ${f(hw * 0.55)} 0)"/>`;
      break;
    }
  }
  return { below: o, above: up };
}

// ------------------------------------------------------------------ districts
/** A district standing on the surface: a silhouette in the left part of the block, up to ~44 tall (at scale 1). */
export function districtArt(id: string, level: number, w: number, seed: number): string {
  const r = (k: number) => hash(seed * 17 + k);
  const span = w * 0.5, x0 = -w / 2 + w * 0.2;
  let o = "";
  switch (id) {
    case "city": {
      const n = 3 + level;
      for (let k = 0; k < n; k++) {
        const bw = span / n - 1.5, x = x0 + (k * span) / n, bh = 12 + r(k) * (10 + level * 7);
        o += `<rect class="tower" x="${f(x)}" y="${f(-bh)}" width="${f(bw)}" height="${f(bh)}"/>`;
        // windows: a grid, some lit (the lit ones glow at night)
        for (let wy = -bh + 3; wy < -3; wy += 5) for (let wx = x + 1.5; wx < x + bw - 2; wx += 3.5)
          if (r(Math.round(wx * 7 + wy * 13)) > 0.45) o += `<rect class="win" x="${f(wx)}" y="${f(wy)}" width="1.6" height="2"/>`;
      }
      if (level >= 3) { const x = x0 + span * 0.5; o += `<path class="spire" d="M${f(x)},${f(-34 - level * 4)} v-8"/><circle class="anim blink red" cx="${f(x)}" cy="${f(-42 - level * 4)}" r="1.4"/>`; }
      break;
    }
    case "farm": {
      o += `<rect class="field" x="${f(x0)}" y="-4" width="${f(span)}" height="4"/>`;
      for (let k = 0; k < 4; k++) o += `<path class="crop" d="M${f(x0 + (span * (k + 0.5)) / 4 - 3)},-4 l3,-5 l3,5"/>`;
      const sx = x0 + span * 0.78;
      o += `<rect class="silo" x="${f(sx)}" y="-22" width="7" height="18" rx="1"/><path class="silo-top" d="M${f(sx)},-22 a3.5,3.5 0 0 1 7,0"/>`
        + `<path class="barn" d="${poly([[x0 + span * 0.45, -4], [x0 + span * 0.45, -12], [x0 + span * 0.55, -17], [x0 + span * 0.65, -12], [x0 + span * 0.65, -4]])}"/>`;
      break;
    }
    case "mine": {
      const cx = x0 + span * 0.38;
      o += `<path class="frame-leg" d="M${f(cx - 9)},0 L${f(cx)},-26 L${f(cx + 9)},0 M${f(cx - 5)},-12 h10"/>`
        + `<g class="anim spin" style="transform-origin:${f(cx)}px -26px"><circle class="wheel" cx="${f(cx)}" cy="-26" r="6"/><path class="wheel" d="M${f(cx - 6)},-26 h12 M${f(cx)},-32 v12"/></g>`
        + `<path class="heap" d="M${f(x0 + span * 0.6)},0 q${f(span * 0.2)},-16 ${f(span * 0.4)},0 Z"/>`;
      break;
    }
    case "energy": {
      const tx = x0 + span * 0.3;
      o += `<path class="cooling" d="M${f(tx - 8)},0 q4,-12 1,-24 h14 q-3,12 1,24 Z"/><g class="anim steam slow"><circle cx="${f(tx)}" cy="-28" r="4"/><circle cx="${f(tx + 3)}" cy="-35" r="5"/></g>`;
      const wx = x0 + span * 0.78;
      o += `<path class="mast-pole" d="M${f(wx)},0 V-30"/><g class="anim spin fast" style="transform-origin:${f(wx)}px -30px"><path class="blade" d="M${f(wx)},-30 l0,-12 M${f(wx)},-30 l10.4,6 M${f(wx)},-30 l-10.4,6"/></g>`;
      break;
    }
    case "industry": {
      o += `<path class="factory" d="${poly([[x0, 0], [x0, -14], [x0 + span * 0.2, -20], [x0 + span * 0.2, -14], [x0 + span * 0.4, -20], [x0 + span * 0.4, -14], [x0 + span * 0.6, -20], [x0 + span * 0.6, -14], [x0 + span * 0.7, -14], [x0 + span * 0.7, 0]])}"/>`;
      for (const [k, px] of [0.78, 0.9].entries()) {
        const cx = x0 + span * px, top = -26 - k * 6;
        o += `<rect class="chimney" x="${f(cx - 2)}" y="${top}" width="4" height="${-top}"/><g class="anim smoke" style="animation-delay:calc(${k * -1.3}s - var(--t, 0s))"><circle cx="${f(cx)}" cy="${top - 4}" r="3"/><circle cx="${f(cx + 3)}" cy="${top - 10}" r="4.5"/><circle cx="${f(cx + 6)}" cy="${top - 17}" r="6"/></g>`;
      }
      o += `<rect class="furnace anim" x="${f(x0 + span * 0.08)}" y="-8" width="${f(span * 0.12)}" height="4"/>`;
      break;
    }
  }
  return o;
}

// ------------------------------------------------------------------ buildings
/** Which shape each building gets. */
const BUILDING_SHAPE: Record<string, string> = {
  arcology: "spire", vertical_farm: "greentower", observatory: "dish", lab: "dome", spaceport: "pad", park: "grove",
  foundry: "furnace", smelter: "furnace", recycler: "drum", purifier: "tank", battery: "cells", hydroponics: "greenhouse",
  refinery: "tank", power_plant: "cooling", core_tap: "rig",
};
/** A district's building, standing in the right part of the block (x from about w/2 - 30 to w/2). */
export function buildingArt(id: string, w: number): string {
  const x = w / 2 - w * 0.2;
  switch (BUILDING_SHAPE[id] ?? "dome") {
    case "spire": return `<path class="bld" d="${poly([[x - 7, 0], [x - 3, -44], [x, -52], [x + 3, -44], [x + 7, 0]])}"/><path class="bld-lit" d="M${f(x)},-46 V-4"/><circle class="anim blink" cx="${f(x)}" cy="-53" r="1.5"/>`;
    case "greentower": return `<rect class="bld" x="${f(x - 6)}" y="-40" width="12" height="40"/>${[-34, -26, -18, -10].map((y) => `<rect class="leaf" x="${f(x - 6)}" y="${y}" width="12" height="3"/>`).join("")}`;
    case "dish": return `<rect class="bld" x="${f(x - 5)}" y="-14" width="10" height="14"/><g class="anim scan" style="transform-origin:${f(x)}px -16px"><path class="dish" d="M${f(x - 10)},-22 a10,6 0 0 0 20,0 Z"/><path class="bld-lit" d="M${f(x)},-19 v-9"/></g>`;
    case "dome": return `<path class="bld glass" d="M${f(x - 11)},0 a11,11 0 0 1 22,0 Z"/><circle class="anim pulse" cx="${f(x)}" cy="-5" r="3"/>`;
    case "pad": return `<rect class="bld" x="${f(x - 12)}" y="-4" width="24" height="4"/><path class="bld" d="M${f(x - 3)},-4 v-18 l3,-6 l3,6 v18"/><circle class="anim blink" cx="${f(x - 11)}" cy="-6" r="1.4"/><circle class="anim blink alt" cx="${f(x + 11)}" cy="-6" r="1.4"/>`;
    case "grove": return [-7, 0, 7].map((d, k) => `<g class="anim sway"><path class="trunk" d="M${f(x + d)},0 v-8"/><circle class="crown" cx="${f(x + d)}" cy="${-12 - k * 2}" r="5"/></g>`).join("");
    case "furnace": return `<rect class="bld" x="${f(x - 9)}" y="-18" width="18" height="18"/><rect class="furnace anim" x="${f(x - 5)}" y="-9" width="10" height="5"/><rect class="chimney" x="${f(x + 4)}" y="-28" width="4" height="10"/>`;
    case "drum": return `<rect class="bld" x="${f(x - 9)}" y="-16" width="18" height="16" rx="4"/><g class="anim spin" style="transform-origin:${f(x)}px -8px"><path class="wheel" d="M${f(x - 5)},-8 h10 M${f(x)},-13 v10"/></g>`;
    case "tank": return `<rect class="bld" x="${f(x - 10)}" y="-20" width="9" height="20" rx="4"/><rect class="bld" x="${f(x + 1)}" y="-14" width="9" height="14" rx="4"/><path class="pipe" d="M${f(x - 1)},-10 h2"/>`;
    case "cells": return [0, 1, 2].map((k) => `<rect class="bld" x="${f(x - 10 + k * 7)}" y="-12" width="6" height="12"/><circle class="anim blink ${k % 2 ? "alt" : ""} green" cx="${f(x - 7 + k * 7)}" cy="-9" r="1.2"/>`).join("");
    case "greenhouse": return `<path class="bld glass green" d="M${f(x - 12)},0 v-8 a12,8 0 0 1 24,0 v8 Z"/>`;
    case "cooling": return `<path class="cooling" d="M${f(x - 9)},0 q4,-13 1,-26 h16 q-3,13 1,26 Z"/><g class="anim steam slow"><circle cx="${f(x)}" cy="-30" r="5"/><circle cx="${f(x + 4)}" cy="-38" r="6"/></g>`;
    case "rig": return `<path class="frame-leg" d="M${f(x - 8)},0 L${f(x)},-34 L${f(x + 8)},0 M${f(x - 5)},-12 h10 M${f(x - 3)},-22 h6"/><g class="anim bob"><rect class="bld" x="${f(x - 3)}" y="-30" width="6" height="8"/></g><circle class="lava-pool anim" cx="${f(x)}" cy="-1" r="3"/>`;
  }
  return "";
}

// ------------------------------------------------------------------ small structures
/** A small structure on the surface, about 16 wide and up to 22 tall, centred on x. */
export function smallArt(id: string, x: number): string {
  switch (id) {
    case "watchtower": return `<path class="sm" d="M${f(x - 4)},0 L${f(x - 2)},-16 h4 L${f(x + 4)},0"/><rect class="sm" x="${f(x - 4)}" y="-20" width="8" height="4"/><circle class="anim blink warm" cx="${f(x)}" cy="-22" r="1.6"/>`;
    case "shrine": return `<rect class="sm" x="${f(x - 4)}" y="-8" width="8" height="8"/><path class="sm roof" d="${poly([[x - 7, -8], [x, -15], [x + 7, -8]])}"/><circle class="anim pulse warm" cx="${f(x)}" cy="-4" r="1.8"/>`;
    case "mast": return `<path class="sm lattice" d="M${f(x - 3)},0 L${f(x)},-22 L${f(x + 3)},0 M${f(x - 2)},-6 L${f(x + 2)},-11 M${f(x + 2)},-6 L${f(x - 2)},-11"/><circle class="anim blink red" cx="${f(x)}" cy="-23" r="1.6"/>`;
    case "minehead": return `<path class="frame-leg" d="M${f(x - 5)},0 L${f(x)},-14 L${f(x + 5)},0"/><g class="anim spin" style="transform-origin:${f(x)}px -14px"><circle class="wheel" cx="${f(x)}" cy="-14" r="3.5"/><path class="wheel" d="M${f(x - 3.5)},-14 h7"/></g>`;
    case "plot": return `<rect class="field" x="${f(x - 8)}" y="-3" width="16" height="3"/><path class="crop" d="M${f(x - 6)},-3 l2,-4 l2,4 M${f(x)},-3 l2,-4 l2,4"/><path class="sm" d="M${f(x + 6)},-3 v-5"/>`;
    case "panels": return `<path class="panel" d="M${f(x - 9)},-3 l7,-5 v3 l-7,5 Z M${f(x)},-3 l7,-5 v3 l-7,5 Z"/>`;
    case "magma_tap": return `<path class="pipe" d="M${f(x - 6)},0 v-10 h12 v10"/><rect class="sm" x="${f(x - 3)}" y="-15" width="6" height="5"/><circle class="lava-pool anim" cx="${f(x)}" cy="-12" r="2"/>`;
    case "crystal_drill": return `<path class="frame-leg" d="M${f(x - 6)},0 L${f(x)},-20 L${f(x + 6)},0"/><path class="crystal anim pulse" d="${poly([[x, -14], [x + 3, -9], [x, -4], [x - 3, -9]])}"/>`;
    case "field_station": return `<path class="sm glass" d="M${f(x - 7)},0 a7,7 0 0 1 14,0 Z"/><path class="sm" d="M${f(x + 5)},-5 v-12"/><circle class="anim blink green" cx="${f(x + 5)}" cy="-18" r="1.4"/>`;
    case "forage": return `<path class="tent" d="${poly([[x - 7, 0], [x, -10], [x + 7, 0]])}"/><circle class="anim flicker warm" cx="${f(x + 9)}" cy="-2" r="1.6"/>`;
    case "gas_well": return `<path class="sm" d="M${f(x)},0 v-14"/><path class="flame anim flicker" d="M${f(x - 2)},-14 q2,-7 4,0 Z"/>`;
    case "ice_well": return `<rect class="sm" x="${f(x - 5)}" y="-8" width="10" height="8"/><path class="sm" d="M${f(x)},-8 v-6 h5"/><circle class="anim pulse cold" cx="${f(x)}" cy="-4" r="1.8"/>`;
  }
  return "";
}

/** Glyph scale for a block of this surface width: art is drawn for ~110px and shrinks on big rings. */
export const artScale = (w: number) => Math.max(0.45, Math.min(1.15, w / 110));
