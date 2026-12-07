import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_BLOCKS, MIN_BLOCKS, PLANET_CLASSES, STARS, SYSTEM } from "./data.ts";
import { newGame } from "./engine.ts";
import { generateSystem, zoneAt } from "./system.ts";

test("same seed, same system", () => {
  assert.deepEqual(generateSystem(42), generateSystem(42));
  assert.notDeepEqual(generateSystem(42), generateSystem(43));
});

test("systems are well formed and always have a temperate rocky planet", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const s = generateSystem(seed);
    assert.ok(STARS.some((x) => x.id === s.star));
    assert.ok(s.planets.length >= SYSTEM.planets.min && s.planets.length <= SYSTEM.planets.max);
    assert.ok(s.planets.some((p) => p.kind === "rocky" && p.zone === "temperate"), `seed ${seed}`);
    for (let k = 0; k < s.planets.length; k++) {
      const p = s.planets[k];
      if (k) assert.ok(p.orbit >= s.planets[k - 1].orbit, "sorted outward");
      assert.ok(p.size >= MIN_BLOCKS && p.size <= MAX_BLOCKS && p.size % 2 === 0);
      if (p.kind === "rocky") {
        const cls = PLANET_CLASSES.find((c) => c.id === p.planetClass)!;
        assert.equal(cls.zone, p.zone);
        assert.doesNotThrow(() => newGame(p.seed, p.size, p.planetClass));
      }
    }
  }
});

test("zones follow star brightness", () => {
  assert.equal(zoneAt(1, 1), "temperate");
  assert.equal(zoneAt(0.3, 1), "hot");
  assert.equal(zoneAt(1, 0.15), "cold");
  assert.equal(zoneAt(3, 10), "temperate");
});

test("every class lives somewhere", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 300; seed++) for (const p of generateSystem(seed).planets) seen.add(p.planetClass);
  for (const c of PLANET_CLASSES) assert.ok(seen.has(c.id), c.id);
  assert.ok(seen.has("gas"));
});
