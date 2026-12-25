// The jump gate in a ring's middle: arms where the struts stand, all the way down to the ground, a shape that turns and folds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLD, FOLD_AT, foldAt, HUB_FRAMES, hubPixels, legPixels } from "./hub.ts";
import type { Hub, HubLook } from "./hub.ts";

const N = 200, LOOKS: HubLook[] = ["gem", "crystal", "portal"];
const hub = (h: Partial<Hub> = {}): Hub => ({ arms: [{ a: 0, on: true }], from: 90, to: 50, core: 44, f: 0, fold: 0, look: "gem", ...h });
/** Drawn pixels in a box from (x0,y0) to (x1,y1), round the middle. */
const count = (px: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number) => {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (px[((y + N / 2) * N + x + N / 2) * 4 + 3]) n++;
  return n;
};
const all = (px: Uint8ClampedArray) => count(px, -N / 2, -N / 2, N / 2, N / 2);

test("each look has its arm where the strut stands, and none elsewhere", () => {
  for (const look of LOOKS) {
    const px = hubPixels(N, hub({ look, core: 0 }));
    assert.ok(count(px, 50, -20, 95, 20) > 100, look);
    assert.equal(count(px, -100, -100, 40, 100), 0, look);
  }
});

test("the gate folds: the arms draw back, the shape is gone when shut, and open again it is as it was", () => {
  for (const look of LOOKS) {
    const open = hubPixels(N, hub({ look, arms: [] })), shut = hubPixels(N, hub({ look, fold: 1 }));
    assert.ok(all(open) > 1000, look);
    assert.equal(count(shut, -45, -45, 45, 45) < 120, true, look);
    assert.equal(count(shut, 50, -30, 60, 30), 0, `${look}: the arm drew back`);
  }
  assert.deepEqual([foldAt(-5), foldAt(0), foldAt(FOLD.shut + 10), foldAt(FOLD.shut + FOLD.hold + FOLD.open)], [0, 0, 1, 0]);
  assert.ok(foldAt(FOLD_AT) > 0.3 && foldAt(FOLD_AT) < 1, "ships go while it closes");
});

test("the turn loops", () => {
  for (const look of LOOKS) {
    const at = (f: number) => all(hubPixels(N, hub({ look, arms: [], f })));
    assert.ok(Math.abs(at(0) - at(HUB_FRAMES)) < 40, look);
  }
});

test("a strut reaches from its orbit down to a foot on the ground", () => {
  const px = legPixels(N, [{ a: 0, on: true }], 50, 94);
  for (let x = 50; x < 92; x += 6) assert.ok(count(px, x, -3, x + 6, 3) > 6, `unbroken at ${x}`);
  assert.ok(count(px, 90, -8, 97, 8) > 20, "its foot");
  assert.equal(count(px, 50, 5, 85, 30), 0, "and nothing beside it");
});
