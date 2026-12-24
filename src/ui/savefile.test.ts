import { test } from "node:test";
import assert from "node:assert/strict";
import { newEmpire, sendShip } from "../rules/empire.ts";
import { fly, landFirst, rockyPlanets } from "../rules/testkit.ts";
import { packSave, readSave, saveCode, saveName, CODE_PREFIX } from "./savefile.ts";
import { SAVE_VERSION } from "./state.ts";

const game = () => {
  let e = newEmpire(7);
  const [a] = rockyPlanets(e);
  e = landFirst(fly(sendShip(e, a)), a);
  return { e, a };
};

test("an exported save reads back the same, as a file and as a pasted code", async () => {
  const { e, a } = game();
  const bytes = await packSave(e, a, "2026-12-14T00:00:00.000Z");
  assert.deepEqual([bytes[0], bytes[1]], [0x1f, 0x8b]); // gzip
  assert.ok(bytes.length < JSON.stringify(e).length / 3, "compressed well");
  const plain = JSON.parse(JSON.stringify(e));
  for (const input of [bytes, saveCode(bytes), `  ${saveCode(bytes)}\n`]) {
    const s = await readSave(input);
    assert.equal(s.version, SAVE_VERSION);
    assert.equal(s.colony, a);
    assert.deepEqual(s.empire, plain);
    assert.deepEqual(s.meta, { game: "layercake", month: e.month, exported: "2026-12-14T00:00:00.000Z" });
  }
  assert.ok(saveCode(bytes).startsWith(CODE_PREFIX));
  assert.equal(saveName(1677), `layercake-m1677-v${SAVE_VERSION}.lcsave`);
});

test("a save straight out of localStorage loads, and an old version migrates on import", async () => {
  const { e, a } = game();
  assert.deepEqual((await readSave(JSON.stringify({ version: SAVE_VERSION, empire: e, colony: a }))).colony, a);
  const { research: _gone, ...old } = e;
  const s = await readSave(JSON.stringify({ version: 11, empire: old, colony: a }));
  assert.equal(s.version, SAVE_VERSION);
  assert.deepEqual(s.empire.research, { queue: [], progress: {} });
});

test("what isn't a save says why", async () => {
  await assert.rejects(readSave("hello there"), /Not a Layercake save/);
  await assert.rejects(readSave(JSON.stringify({ version: SAVE_VERSION + 1, empire: {} })), /newer game/);
  const bytes = await packSave(game().e, null, "");
  await assert.rejects(readSave(bytes.subarray(0, 40)), /cut off or damaged/);
});

test("a save code is only letters and digits, and says so when it was damaged", async () => {
  const { e, a } = game();
  const bytes = await packSave(e, a, "");
  const code = saveCode(bytes);
  assert.match(code, /^LC2[0-9A-Za-z]+$/);
  const month = async (input: string | Uint8Array) => (await readSave(input)).empire.month;
  // wrapped and quoted by a mail client, or as a downloaded text file
  assert.equal(await month(code.replace(/.{70}/g, "$&\n> ")), e.month);
  assert.equal(await month(new TextEncoder().encode(`${code}\n`)), e.month);
  await assert.rejects(readSave(code.slice(0, -20)), /cut off/);
  await assert.rejects(readSave("LC2"), /cut off/);
  await assert.rejects(readSave(`${code}x`), /damaged/);
  const at = code.length >> 1;
  await assert.rejects(readSave(code.slice(0, at) + (code[at] === "a" ? "b" : "a") + code.slice(at + 1)), /damaged/);
  await assert.rejects(readSave(code.toUpperCase()), /damaged|cut off/);
});

test("codes from before (LC1: + base64) still load", async () => {
  const { e, a } = game();
  const old = `LC1:${Buffer.from(await packSave(e, a, "")).toString("base64")}`;
  assert.equal((await readSave(old)).colony, a);
  assert.equal((await readSave(new TextEncoder().encode(old))).colony, a);
  // what a chat did to one: every / and the : gone
  await assert.rejects(readSave(old.replace(/[/:]/g, "")), /cut off or damaged/);
});
