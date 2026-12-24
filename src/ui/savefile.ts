// Save files you can hand around: a gzipped save (.lcsave) to download, or the same bytes as text to copy and paste.
// No DOM here (CompressionStream, atob exist in browsers and Node alike), so scripts/save.ts and the tests
// read files exactly as the game does. Reading also takes plain JSON (a save straight out of localStorage).
import { migrate, SAVE_VERSION } from "./state.ts";
import type { Save } from "./state.ts";
import type { Empire } from "../rules/empire.ts";

/** Save codes start with this, then a checksum, the byte count and the bytes, all in letters and digits: chats and
 *  forms drop or change other characters. (Older codes are `LC1:` + base64; they still load.) */
export const CODE_PREFIX = "LC2";
export const FILE_EXT = ".lcsave";
/** The same save as its code in a text file, for places that only let known file types through. */
export const TEXT_EXT = ".txt";

/** What an exported save carries next to the game: for a reader, never needed to load it. */
export type SaveMeta = { game: "layercake"; month: number; exported: string };
export type SaveFile = Save & { meta?: SaveMeta };

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const gzip = (b: Uint8Array) => pipe(b, new CompressionStream("gzip"));
const gunzip = (b: Uint8Array) => pipe(b, new DecompressionStream("gzip"));

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** A number below 2^64 fits 11 base-62 digits, one below 2^32 fits 6. */
const BYTES = 8, CHARS = 11, FIELD = 6;
function toDigits(n: bigint, width: number): string {
  let s = "";
  for (let i = 0; i < width; i++) { s = DIGITS[Number(n % 62n)] + s; n /= 62n; }
  return s;
}
const fromDigits = (s: string) => [...s].reduce((n, c) => n * 62n + BigInt(DIGITS.indexOf(c)), 0n);

/** FNV-1a, 32 bits: enough to tell that a code changed on the way. */
function checksum(b: Uint8Array): number {
  let h = 0x811c9dc5;
  for (const x of b) h = Math.imul(h ^ x, 0x01000193);
  return h >>> 0;
}

/** Any bytes as letters and digits, 8 bytes to 11 characters. */
function encode(b: Uint8Array): string {
  const padded = new Uint8Array(Math.ceil(b.length / BYTES) * BYTES);
  padded.set(b);
  const view = new DataView(padded.buffer);
  const out = [toDigits(BigInt(checksum(b)), FIELD), toDigits(BigInt(b.length), FIELD)];
  for (let i = 0; i < padded.length; i += BYTES) out.push(toDigits(view.getBigUint64(i), CHARS));
  return out.join("");
}
/** The bytes back, or an error that says what happened to the code on the way. */
function decode(s: string): Uint8Array {
  const length = Number(fromDigits(s.slice(FIELD, 2 * FIELD))), body = s.slice(2 * FIELD);
  const want = Math.ceil(length / BYTES) * CHARS;
  if (s.length < 2 * FIELD || body.length < want) throw new Error("The save code is cut off: part of it is missing");
  const damaged = new Error("The save code got damaged on the way: copy it again, or send the file");
  if (body.length > want) throw damaged;
  const view = new DataView(new ArrayBuffer((want / CHARS) * BYTES));
  for (let i = 0; i < want / CHARS; i++) view.setBigUint64(i * BYTES, fromDigits(body.slice(i * CHARS, (i + 1) * CHARS)));
  const bytes = new Uint8Array(view.buffer, 0, length);
  if (checksum(bytes) !== Number(fromDigits(s.slice(0, FIELD)))) throw damaged;
  return bytes;
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The save as gzipped JSON bytes (`exported`: when, as ISO text; the caller gives it, so this stays testable). */
export async function packSave(empire: Empire, colony: number | null, exported: string): Promise<Uint8Array> {
  const file: SaveFile = { version: SAVE_VERSION, empire, colony, meta: { game: "layercake", month: empire.month ?? 0, exported } };
  return gzip(new TextEncoder().encode(JSON.stringify(file)));
}
/** The same bytes as one line of text to paste. */
export const saveCode = (bytes: Uint8Array) => CODE_PREFIX + encode(bytes);

/** A save from a file's bytes or pasted text: gzip, a save code (also in a text file), or plain JSON, of any version
 *  that migrates. Throws with a short reason a player can read. */
export async function readSave(input: Uint8Array | string): Promise<SaveFile> {
  if (typeof input !== "string") {
    const gzipped = input[0] === 0x1f && input[1] === 0x8b;
    return gzipped ? unpack(input) : readSave(new TextDecoder().decode(input));
  }
  const text = input.trim();
  if (text.startsWith("{")) return parsed(text);
  if (text.startsWith(CODE_PREFIX)) return unpack(decode(text.slice(CODE_PREFIX.length).replace(/[^0-9A-Za-z]/g, "")));
  const old = /^LC1:?/.exec(text)?.[0] ?? "";
  let bytes: Uint8Array;
  try { bytes = fromBase64(text.slice(old.length).replace(/\s+/g, "")); } catch { bytes = new Uint8Array(); }
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error(old ? DAMAGED : "Not a Layercake save");
  return unpack(bytes);
}

const DAMAGED = "The save is cut off or damaged";
async function unpack(bytes: Uint8Array): Promise<SaveFile> {
  let json: Uint8Array;
  try { json = await gunzip(bytes); } catch { throw new Error(DAMAGED); }
  return parsed(new TextDecoder().decode(json));
}

function parsed(text: string): SaveFile {
  let raw: any;
  try { raw = JSON.parse(text); } catch { throw new Error("Not a Layercake save"); }
  const version = raw?.version;
  if (typeof version === "number" && version > SAVE_VERSION) throw new Error(`The save is from a newer game (v${version}, this is v${SAVE_VERSION})`);
  const s = migrate(raw);
  if (!s) throw new Error(typeof version === "number" ? `A v${version} save that doesn't load` : "Not a Layercake save");
  return { ...s, meta: raw.meta };
}

/** A file name that says what is in it: layercake-m1677-v27.lcsave */
export const saveName = (month: number, ext = FILE_EXT) => `layercake-m${month}-v${SAVE_VERSION}${ext}`;
