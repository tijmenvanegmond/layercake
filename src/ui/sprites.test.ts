import { test } from "node:test";
import assert from "node:assert/strict";
import { FREIGHT, HULLS } from "../rules/data.ts";
import { freighterRows } from "./sprites.ts";

/** Containers drawn in food's colours (each is two rows of two pixels). */
const green = (rows: string[]) => rows.join("").replace(/[^vV]/g, "").length / 4;

test("a freighter shows one container per 25 goods, up to its hold", () => {
  assert.deepEqual(HULLS.map((h) => h.hold / FREIGHT.container), [4, 6, 8, 12]);
  for (const h of HULLS) {
    assert.equal(green(freighterRows(h.id, "food", h.hold)), h.hold / FREIGHT.container, h.id);
    assert.equal(green(freighterRows(h.id, "food", 26)), 2);
    assert.equal(green(freighterRows(h.id, "food", 1)), 1);
    assert.equal(green(freighterRows(h.id)), 0);
  }
});
