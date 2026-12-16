// Save files you can hand around: a gzipped save (.lcsave) to download, or the same bytes as text to copy and paste.
// No DOM here (CompressionStream, btoa and atob exist in browsers and Node alike), so scripts/save.ts and the tests
// read files exactly as the game does. Reading also takes plain JSON (a save straight out of localStorage).
import { migrate, SAVE_VERSION } from "./state.ts";
import type { Save } from "./state.ts";
import type { Empire } from "../rules/empire.ts";

/** Pasted save codes start with this, so a stray clipboard text is told apart from a save. */
export const CODE_PREFIX = "LC1:";
export const FILE_EXT = ".lcsave";

/** What an exported save carries next to the game: for a reader, never needed to load it. */
export type SaveMeta = { game: "layercake"; month: number; exported: string };
export type SaveFile = Save & { meta?: SaveMeta };

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}
const gzip = (b: Uint8Array) => pipe(b, new CompressionStream("gzip"));
const gunzip = (b: Uint8Array) => pipe(b, new DecompressionStream("gzip"));

function toBase64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The save as gzipped JSON bytes (`exported`: when, as ISO text; the caller gives it, so this stays testable). */
export async function packSave(empire: Empire, colony: number | null, exported: string): Promise<Uint8Array> {
  const file: SaveFile = { version: SAVE_VERSION, empire, colony, meta: { game: "layercake", month: empire.month ?? 0, exported } };
  return gzip(new TextEncoder().encode(JSON.stringify(file)));
}
/** The same bytes as one line of text to paste. */
export const saveCode = (bytes: Uint8Array) => CODE_PREFIX + toBase64(bytes);

/** A save from a file's bytes or pasted text: gzip, a save code, or plain JSON, of any version that migrates.
 *  Throws with a short reason a player can read. */
export async function readSave(input: Uint8Array | string): Promise<SaveFile> {
  let bytes: Uint8Array;
  if (typeof input === "string") {
    const t = input.trim();
    if (t.startsWith("{")) return parsed(t);
    const code = t.startsWith(CODE_PREFIX) ? t.slice(CODE_PREFIX.length) : t;
    try { bytes = fromBase64(code.replace(/\s+/g, "")); } catch { throw new Error("Not a Layercake save code"); }
  } else bytes = input;
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    try { bytes = await gunzip(bytes); } catch { throw new Error("The save is cut off or damaged"); }
  }
  return parsed(new TextDecoder().decode(bytes));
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
export const saveName = (month: number) => `layercake-m${month}-v${SAVE_VERSION}${FILE_EXT}`;
