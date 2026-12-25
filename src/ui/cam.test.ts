import { test } from "node:test";
import assert from "node:assert/strict";
import { between, clampPan, cropTo, inView, NO_PUSH, push, pushed, PUSH, REST, wheelFactor, zoomAt } from "./cam.ts";

test("zooming keeps the point under the cursor in place", () => {
  const c = zoomAt({ z: 1.5, x: 20, y: -10 }, 2, 100, 50, 10);
  // a point at screen offset (100, 50) maps to the same view point before and after
  const before = [(100 - 20) / 1.5, (50 + 10) / 1.5], after = [(100 - c.x) / c.z, (50 - c.y) / c.z];
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9);
  assert.equal(c.z, 3);
});

test("zoom stops at rest and at the view's limit", () => {
  assert.equal(zoomAt(REST, 0.5, 0, 0, 4).z, 1);
  assert.equal(zoomAt({ z: 3, x: 0, y: 0 }, 2, 0, 0, 4).z, 4);
});

test("panning stays within reach, more of it when zoomed in", () => {
  assert.deepEqual(clampPan({ z: 1, x: 1000, y: -1000 }, 800), { z: 1, x: 160, y: -160 });
  assert.equal(clampPan({ z: 4, x: 5000, y: 0 }, 800).x, 1360);
});

test("easing goes from one camera to the other", () => {
  const a = { z: 0.1, x: 300, y: -100 };
  assert.deepEqual(between(a, REST, 0), a);
  assert.deepEqual(between(a, REST, 1), REST);
  const mid = between(a, REST, 0.5);
  assert.ok(mid.z > 0.1 && mid.z < 1 && mid.x < 300 && mid.x > 0);
});

test("a push fills with steps the same way, and a pause or a turn empties it", () => {
  let p = NO_PUSH;
  p = push(p, -1, 0.4, 0); p = push(p, -1, 0.4, 100);
  assert.ok(!pushed(p));
  p = push(p, -1, 0.4, 200);
  assert.ok(pushed(p));
  assert.ok(!pushed(push(push(p, 1, 0.4, 300), 1, 0.4, 400)));
  assert.equal(push(p, -1, 0.4, 200 + PUSH.hold + 1).amount, 0.4);
});

test("a wheel notch zooms in by about a fifth, out by the same", () => {
  assert.ok(Math.abs(wheelFactor(-100) - 1.197) < 0.01);
  assert.ok(Math.abs(wheelFactor(100) * wheelFactor(-100) - 1) < 1e-9);
});

test("only the part of the ring on screen is drawn, and a short pan keeps it", () => {
  // 4x in on an 800 view in an 800 x 600 window: a quarter across and less down, with some room round it
  const size = 2000, at = (x: number) => inView({ z: 4, x, y: 0 }, 4, 800, 800, 600), v = at(0), c = cropTo(v, size, null);
  assert.ok(Math.abs(v.x0 - 0.375) < 1e-9 && Math.abs(v.x1 - 0.625) < 1e-9);
  assert.ok(c.x <= v.x0 * size && c.x + c.w >= v.x1 * size && c.y <= v.y0 * size && c.y + c.h >= v.y1 * size);
  assert.ok(c.w * c.h < (size * size) / 6);
  assert.equal(cropTo(at(40), size, c), c);
  // panned far: a new part, never outside the picture
  const far = cropTo(at(1360), size, c);
  assert.notEqual(far, c);
  assert.ok(far.x >= 0 && far.x <= 0 && far.x + far.w <= size);
  // the whole view on screen: the whole picture
  assert.deepEqual(cropTo(inView(REST, 1, 800, 1200, 800), size, null), { x: 0, y: 0, w: size, h: size });
});
