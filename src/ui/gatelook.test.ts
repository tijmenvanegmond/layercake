import assert from "node:assert/strict";
import { test } from "node:test";
import { gatePixels, INSIDE, OUTSIDE, outside, spotOf, through } from "./gatelook.ts";

type P = [number, number];
const r = ([x, y]: P) => Math.hypot(x, y), gap = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test("into a gate: from any spot on the outside orbit over the ring to the middle orbit, through the accelerator toward the next system; and out the same way back", () => {
  for (const angle of [0, 1, -2.5]) for (const spot of [-2.5, -0.4, 0, 1, 2.5]) {
    assert.ok(Math.abs(r(through(angle, "in", 0, spot)) - OUTSIDE) < 1e-9);
    assert.ok(Math.abs(r(through(angle, "in", 0.6, spot)) - INSIDE) < 1e-9);
    const end = through(angle, "in", 1, spot), before = through(angle, "in", 0.95, spot);
    assert.ok(r(end) <= INSIDE + 1e-9 && gap(end, through(angle, "out", 0, spot)) < 1e-9);
    assert.ok(Math.abs(Math.sin(Math.atan2(end[1] - before[1], end[0] - before[0]) - angle)) < 1e-6 && end[0] * Math.cos(angle) + end[1] * Math.sin(angle) > 0.5, "shot toward the next system");
    assert.ok(gap(outside(angle, "in", 1, spot), through(angle, "in", 0, spot)) < 1e-9, "the way there ends where the way over starts");
    assert.ok(gap(outside(angle, "out", 0, spot), through(angle, "out", 1, spot)) < 1e-9);
    for (let f = 0; f < 0.995; f += 0.01) {
      assert.ok(gap(through(angle, "in", f, spot), through(angle, "in", f + 0.01, spot)) < 0.08, "no leaps");
      assert.ok(r(outside(angle, "in", f, spot)) >= OUTSIDE - 1e-9, "round the ring, not across it");
    }
  }
});

test("trips cross the ring all the way round", () => {
  const spots = Array.from({ length: 60 }, (_, i) => spotOf(100 + i, 110 + i, 9));
  assert.ok(Math.min(...spots) < -2 && Math.max(...spots) > 2 && spots.every((s) => Math.abs(s) <= 2.5));
});

test("the ring is closed once built, and only partly there before", () => {
  const R = 100, n = 204, solid = (built: number) => {
    const px = gatePixels(n, R, 0, "#ffd36b", 0, "ring", built);
    let k = 0;
    for (let a = 0; a < 360; a++) { const t = (a * Math.PI) / 180, i = Math.floor(Math.cos(t) * 91 + n / 2), j = Math.floor(Math.sin(t) * 91 + n / 2); if (px[(j * n + i) * 4 + 3] === 255) k++; }
    return k;
  };
  assert.equal(solid(1), 360);
  assert.ok(solid(0.5) > 160 && solid(0.5) < 200);
});
