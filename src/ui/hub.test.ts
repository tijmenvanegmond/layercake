// The jump gate in a ring's middle: arms where the struts stand, legs down to the ground, a tesseract that turns and folds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FOLD, FOLD_AT, foldAt, HUB_FRAMES, hubPixels, legPixels } from "./hub.ts";
import type { Hub, HubLook } from "./hub.ts";

const N = 200, LOOKS: HubLook[] = ["cross", "cube", "plates"];
const hub = (h: Partial<Hub> = {}): Hub => ({ arms: [{ a: 0, on: true }], from: 90, to: 50, core: 44, f: 0, fold: 0, look: "cross", ...h });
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

test("the gate folds: the arms draw back, the tesseract is gone when shut, and open again it is as it was", () => {
  for (const look of LOOKS) {
    const open = hubPixels(N, hub({ look, arms: [] })), shut = hubPixels(N, hub({ look, fold: 1 }));
    assert.ok(all(open) > 1500, look);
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

test("a strut's legs reach from its orbit down to the ground, either side of the segment below", () => {
  const px = legPixels(N, [{ a: 0, on: true }], 50, 94, 0.2), foot = Math.round(94 * Math.sin(0.2));
  assert.ok(count(px, 88, foot - 5, 97, foot + 5) > 20 && count(px, 88, -foot - 5, 97, -foot + 5) > 20, "two feet on the ground");
  assert.equal(count(px, 84, -8, 97, 8), 0, "room for the buildings between them");
});
