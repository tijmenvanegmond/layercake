import { test } from "node:test";
import assert from "node:assert/strict";
import { order, settle } from "./engine.ts";
import { holders, syncRing } from "./shared.ts";
import type { View } from "./shared.ts";
import { flatRing } from "./testkit.ts";
import type { GameState } from "./types.ts";

const views = (a: GameState, b: GameState): View[] => [{ by: "player", state: a }, { by: "veyl", state: b }];
const map = (s: GameState, me: string, them: string) => s.blocks.map((b) => (b.holder ? them : b.owned ? me : ".")).join("");

test("a planet nobody shares is left alone, and a sync that changes nothing keeps the same objects", () => {
  const a = flatRing([0]);
  assert.equal(syncRing([{ by: "player", state: a }])[0], a);
  const [x, y] = syncRing(views(a, flatRing([5])));
  const [x2, y2] = syncRing(views(x, y));
  assert.equal(x2, x);
  assert.equal(y2, y);
});

test("holders: a block taken in war beats a district, which beats bare reach; on a tie the first view wins", () => {
  const a = flatRing([0]), b = flatRing([2]); // both reach block 1 (and others)
  assert.equal(holders(views(a, b))[1], 0, "tie: the first view");
  const farm = (s: GameState, i: number) => settle({ ...s, blocks: s.blocks.map((x, k) => (k === i ? { ...x, district: "farm" } : x)) });
  assert.equal(holders(views(a, farm(b, 1)))[1], 1, "a district beats reach");
  const took = { ...a, blocks: a.blocks.map((x, k) => (k === 1 ? { ...x, taken: true } : x)) };
  assert.equal(holders(views(took, farm(b, 1)))[1], 0, "taken in war beats a district");
  assert.equal(holders(views(a, b))[6], -1, "land out of everyone's reach is free");
});

test("land another side holds shows their structure; land that goes free again is cleared", () => {
  const [you, them] = syncRing(views(flatRing([0]), flatRing([5])));
  assert.equal(map(you, "Y", "V"), "YYYVVVVVYY");
  assert.equal(you.blocks[5].holder, "veyl");
  assert.equal(you.blocks[5].district, "city", "their city shows on your ring");
  assert.equal(you.blocks[5].owned, false);
  // their city is gone (a deserted colony, say): its land goes free in your view, and nothing of theirs stays on it
  const empty = settle({ ...them, blocks: them.blocks.map((b) => (b.holder ? b : { ...b, owned: false, district: null, level: 0, border: 0 })) });
  const [after] = syncRing(views(you, empty));
  assert.ok(after.blocks.slice(3, 8).every((b) => !b.holder && b.district === null), map(after, "Y", "V"));
});

test("an order on land that another side now holds is cancelled and refunded", () => {
  const solo = flatRing([0]);
  const queued = order(solo, { kind: "district", id: "farm", block: 2 });
  assert.equal(queued.queue.length, 1);
  assert.notDeepEqual(queued.stock, solo.stock, "the order is paid for");
  // a Veyl district on block 2 beats your bare reach there
  const theirs = settle({ ...flatRing([4]), blocks: flatRing([4]).blocks.map((b, k) => (k === 2 ? { ...b, district: "farm" } : b)) });
  const [you] = syncRing(views(queued, theirs));
  assert.equal(you.blocks[2].holder, "veyl");
  assert.equal(you.queue.length, 0);
  assert.deepEqual(you.stock, solo.stock, "what the order cost came back");
});
