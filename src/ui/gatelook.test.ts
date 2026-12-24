import assert from "node:assert/strict";
import { test } from "node:test";
import { CORE, gatePixels, INSIDE, OUTSIDE, outside, through } from "./gatelook.ts";

const r = ([x, y]: [number, number]) => Math.hypot(x, y), near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;

test("through a gate: outside orbit, the opening, the inside, the light; and out the same way back", () => {
  for (const angle of [0, 1, -2.5]) {
    assert.ok(Math.abs(r(through(angle, "in", 0)) - OUTSIDE) < 1e-9);
    assert.ok(r(through(angle, "in", 1)) < 1e-9 && r(through(angle, "out", 0)) < 1e-9);
    assert.ok(Math.abs(r(through(angle, "in", 0.6)) - INSIDE) < 1e-9);
    assert.ok(near(outside(angle, "in", 1), through(angle, "in", 0)), "the way there ends where the way through starts");
    assert.ok(near(outside(angle, "out", 0), through(angle, "out", 1)));
    for (let f = 0; f < 1; f += 0.01) assert.ok(Math.hypot(through(angle, "in", f)[0] - through(angle, "in", f + 0.01)[0], through(angle, "in", f)[1] - through(angle, "in", f + 0.01)[1]) < 0.08, "no leaps");
  }
});

test("ships never fly through the ring itself, only its opening, in every look", () => {
  const R = 60, n = 2 * (R + 2);
  for (const look of ["habitat", "crown", "twin"] as const) for (const angle of [0, 0.7, -2]) {
    const px = gatePixels(n, R, angle, "#ffd36b", 0, "ring", 1, look);
    for (const way of ["in", "out"] as const) for (let f = 0; f <= 1; f += 0.005) {
      const p = through(angle, way, f);
      if (r(p) < CORE || r(p) > 1.02) continue;
      const i = Math.floor(p[0] * R + n / 2), j = Math.floor(p[1] * R + n / 2);
      assert.equal(px[(j * n + i) * 4 + 3], 0, `${look} ${angle} ${way} ${f}`);
    }
  }
});
