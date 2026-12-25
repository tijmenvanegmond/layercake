// The jump point in a ring's middle: arms where the struts stand, a tesseract that loops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { armPixels, corePixels, HUB_FRAMES } from "./hub.ts";

const N = 80, solid = (px: Uint8ClampedArray, x: number, y: number) => px[(Math.floor(y) * N + Math.floor(x)) * 4 + 3] > 0;

test("each strut's arm reaches in from where it stands, and only there", () => {
  const px = armPixels(N, [{ a: 0, on: true }, { a: Math.PI / 2, on: true }], 38, 16, false);
  assert.ok(solid(px, 40 + 30, 40) && solid(px, 40, 40 + 30), "right and bottom");
  assert.ok(!solid(px, 40 - 30, 40) && !solid(px, 40, 40 - 30), "nothing opposite");
  assert.ok(!solid(px, 40 + 10, 40), "it stops short of the middle");
});

test("only an open way has beams, and only from struts that work", () => {
  const at = (open: boolean, on: boolean) => solid(armPixels(N, [{ a: 0, on }], 38, 16, open), 40 + 12, 40);
  assert.deepEqual([at(true, true), at(false, true), at(true, false)], [true, false, false]);
});

test("the tesseract moves, and after its last frame it is back where it began", () => {
  const first = corePixels(N, 0), differ = (b: Uint8ClampedArray) => first.reduce((n, v, i) => n + (i % 4 === 3 && (v > 0) !== (b[i] > 0) ? 1 : 0), 0);
  assert.ok(differ(corePixels(N, HUB_FRAMES / 2)) > 50);
  assert.ok(differ(corePixels(N, HUB_FRAMES)) < 5);
});
