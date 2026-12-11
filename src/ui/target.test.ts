import { test } from "node:test";
import assert from "node:assert/strict";
import { elementOf } from "./target.ts";

test("regression: tooltips only ever look at elements (a text node, the document or the window has no closest)", () => {
  const el = { closest: () => null, parentElement: null };
  assert.equal(elementOf(el), el, "an element is itself");
  assert.equal(elementOf({ nodeType: 3, parentElement: el }), el, "a text node stands for the element holding it");
  assert.equal(elementOf({ nodeType: 9, parentElement: null }), null, "the document is no element");
  assert.equal(elementOf({ addEventListener: () => {} }), null, "nor is the window");
  assert.equal(elementOf(null), null);
});
