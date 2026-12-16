import { test } from "node:test";
import assert from "node:assert/strict";
import { lightStep, LIGHTS, orbPixels, orbSize } from "./orbs.ts";
import type { SystemPlanet } from "../rules/types.ts";

const world: SystemPlanet = { name: "T", orbit: 1, zone: "temperate", kind: "rocky", planetClass: "rock_moon", size: 20, seed: 5 };
const lum = (px: Uint8ClampedArray, d: number, x: number, y: number) => { const i = (y * d + x) * 4; return px[i] + px[i + 1] + px[i + 2]; };

test("a body is lit on the side toward the star and has city lights only on its night side when lived on", () => {
  const d = orbSize(18), px = orbPixels(world, d, 0, false), mid = Math.floor(d / 2); // star to the right
  assert.equal(px[3], 0, "corners stay see-through");
  let right = 0, left = 0;
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) if (x > mid + 2) right += lum(px, d, x, y); else if (x < mid - 2) left += lum(px, d, x, y);
  assert.ok(right > left * 1.5, "the star's side is brighter");
  const lit = orbPixels(world, d, 0, true), gold = (a: Uint8ClampedArray, x: number, y: number) => a[(y * d + x) * 4] === 255 && a[(y * d + x) * 4 + 1] === 211;
  let night = 0, day = 0;
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) if (gold(lit, x, y)) { if (x < mid) night++; else day++; }
  assert.ok(night > 0 && day === 0);
});

test("light directions wrap round", () => {
  assert.equal(lightStep(0), 0);
  assert.equal(lightStep(2 * Math.PI), 0);
  assert.equal(lightStep(-Math.PI / 2), (LIGHTS * 3) / 4);
});
