import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_FILTER, passes, readFilter, topicOf } from "./notes.ts";

const battle = { kind: "bad", topic: "war" as const, at: { planet: 101 } }, grew = { kind: "good", at: { planet: 102 } };
const here = { sys: 1 };

test("a line's topic: its own, else from its place", () => {
  assert.equal(topicOf(battle), "war");
  assert.equal(topicOf(grew), "worlds");
  assert.equal(topicOf({ kind: "good", at: { research: true } }), "research");
  assert.equal(topicOf({ kind: "bad", at: { side: "veyl" } }), "factions");
});

test("filters: topics add up, problems and here narrow", () => {
  assert.ok(passes(NO_FILTER, grew, here));
  assert.ok(!passes({ ...NO_FILTER, topics: ["war"] }, grew, here));
  assert.ok(passes({ ...NO_FILTER, topics: ["war", "worlds"] }, grew, here));
  assert.ok(!passes({ ...NO_FILTER, problems: true }, grew, here));
  assert.ok(passes({ ...NO_FILTER, problems: true }, battle, here));
  assert.ok(passes({ ...NO_FILTER, here: true }, battle, here), "its system");
  assert.ok(!passes({ ...NO_FILTER, here: true }, battle, { planet: 102, sys: 1 }), "another planet of the system");
  assert.ok(!passes({ ...NO_FILTER, here: true }, { kind: "bad", at: { side: "veyl" } }, here), "no place");
});

test("a stored filter that is broken or from another version falls back", () => {
  assert.deepEqual(readFilter("{nope"), NO_FILTER);
  assert.deepEqual(readFilter(null), NO_FILTER);
  assert.deepEqual(readFilter('{"topics":["war","gone"],"here":true}'), { topics: ["war"], problems: false, here: true });
});
