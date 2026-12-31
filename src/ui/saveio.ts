// Export and import saves from the options popover: download a .lcsave file, copy a save code, load a file or a pasted
// code. A loaded save replaces the game in play, so that game is kept aside once and can be gone back to.
import { packSave, readSave, saveCode, saveName, FILE_EXT, TEXT_EXT } from "./savefile.ts";
import { importSave, save, SAVE_KEY, SAVE_VERSION, ui } from "./state.ts";
import type { Save } from "./state.ts";
import { render } from "./render.ts";
import { resetNotes, sfx, toast } from "./fx.ts";
import { $ } from "./util.ts";

/** The game that was in play before the last import. */
const BEFORE_KEY = `${SAVE_KEY}-before-import`;
export const hasBefore = () => { try { return !!localStorage.getItem(BEFORE_KEY); } catch { return false; } };

/** The popover's save rows (render.ts puts them under the options). */
export const saveRows = () => `<h3>Save file</h3><div class="optrow">`
  + `<button data-save-down title="A file to keep, or to send for a bug report">⬇ Download save</button>`
  + `<button data-save-copy title="The save as one line of text, to paste in a message">Copy save code</button>`
  + `<button data-save-up title="Load a downloaded save (${FILE_EXT}, ${TEXT_EXT} or .json)">⬆ Load save file</button>`
  + `<input id="save-code" placeholder="…or paste a save code here" autocomplete="off" spellcheck="false">`
  + (hasBefore() ? `<button data-save-undo title="The game you had before the last load">↩ Back to the game before loading</button>` : "")
  + `</div><small class="dim">Save v${SAVE_VERSION}, month ${ui.empire.month ?? 0}</small>`;

const packed = () => packSave(ui.empire, ui.colony, new Date().toISOString());

/** Saving a file from a published artifact: its viewer blocks plain downloads and offers this instead (its page must
 *  declare the `downloads` capability). Null where the viewer can't, or when it doesn't answer. */
type Downloads = { save(file: { filename: string; data: string }): Promise<unknown> };
const claude = (window as { claude?: { use?(name: "downloads"): Promise<Downloads | null> } }).claude;
const inViewer = !!claude || window.parent !== window;
/** Asked for at the start, because the answer can take a while. */
const viewerDownloads: Promise<Downloads | null> = Promise.resolve(claude?.use?.("downloads") ?? null).catch(() => null);
const soon = <T>(p: Promise<T | null>) => Promise.race([p, new Promise<null>((done) => setTimeout(() => done(null), 4000))]);

async function download() {
  save();
  const month = ui.empire.month ?? 0, bytes = await packed();
  if (inViewer) return downloadInViewer(saveName(month, TEXT_EXT), saveCode(bytes));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/gzip" }));
  a.download = saveName(month);
  a.click(); // (not put in the page: a click there would close the popover)
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  sfx.good(); toast(`⬇ Saved ${a.download} (${kb(bytes.length)})`, "good");
}

/** The viewer only lets known file types through, so the save goes out as its code in a text file. */
async function downloadInViewer(filename: string, code: string) {
  const downloads = await soon(viewerDownloads);
  if (!downloads) return giveCode(code, "Downloads don't work here. ");
  try {
    await downloads.save({ filename, data: code });
    sfx.good(); toast(`⬇ Saved ${filename} (${kb(code.length)})`, "good");
  } catch (err) {
    const why = (err as { code?: string } | null)?.code;
    if (why === "declined") toast("Download cancelled", "info");
    else if (why === "rate_limited") toast("A download is already waiting: answer that one, or try again in a moment", "info", { ms: 6000 });
    else await giveCode(code, "The download failed. ");
  }
}

async function copy() {
  save();
  await giveCode(saveCode(await packed()));
}

/** The save code on the clipboard (`why`: what didn't work before it came to this). */
async function giveCode(code: string, why = "") {
  try {
    await navigator.clipboard.writeText(code);
    sfx.good(); toast(`${why}Save code copied (${kb(code.length)}): paste it anywhere`, "good", { ms: why ? 6000 : undefined });
  } catch {
    // no clipboard here (a sandboxed page): leave the code in the box, picked, for Ctrl+C
    const box = $("save-code") as HTMLInputElement;
    box.value = code; box.focus(); box.select();
    toast(`${why}Copying was blocked: the code is in the box, press Ctrl+C`, "info", { ms: 6000 });
  }
}

function pickFile() {
  const input = document.createElement("input");
  input.type = "file"; input.accept = `${FILE_EXT},.json,.gz,.txt`;
  input.onchange = async () => {
    const f = input.files?.[0];
    if (f) await load(new Uint8Array(await f.arrayBuffer()), f.name);
  };
  input.click();
}

/** Load a save over the game in play (kept aside first), paused. */
async function load(input: Uint8Array | string, from: string) {
  let s: Save;
  try { s = await readSave(input); } catch (err) { sfx.error(); toast(`⚠ ${err instanceof Error ? err.message : err}`, "bad", { ms: 6000 }); return; }
  try { localStorage.setItem(BEFORE_KEY, JSON.stringify({ version: SAVE_VERSION, empire: ui.empire, colony: ui.colony } satisfies Save)); } catch { /* storage full or blocked */ }
  importSave(s); resetNotes(s.empire.news);
  ui.opts = false;
  sfx.orbit(); toast(`Loaded ${from}: month ${s.empire.month ?? 0}. Paused: press ▶ when ready`, "good", { ms: 6000 });
  render();
}

async function undo() {
  let raw: string | null = null;
  try { raw = localStorage.getItem(BEFORE_KEY); } catch { /* blocked */ }
  if (!raw) return;
  await load(raw, "the game before");
  try { localStorage.removeItem(BEFORE_KEY); } catch { /* blocked */ }
  render();
}

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

document.addEventListener("click", (e) => {
  const el = (e.target as Element).closest("button");
  if (!el) return;
  if (el.dataset.saveDown !== undefined) void download();
  else if (el.dataset.saveCopy !== undefined) void copy();
  else if (el.dataset.saveUp !== undefined) pickFile();
  else if (el.dataset.saveUndo !== undefined) void undo();
});
// a pasted code loads at once (typing one in by hand: Enter)
document.addEventListener("paste", (e) => {
  if ((e.target as Element).id !== "save-code") return;
  const text = e.clipboardData?.getData("text") ?? "";
  if (!text.trim()) return;
  e.preventDefault();
  void load(text, "the pasted save");
});
document.addEventListener("keydown", (e) => {
  const box = e.target as HTMLInputElement;
  if (box.id !== "save-code" || e.key !== "Enter" || !box.value.trim()) return;
  e.stopPropagation();
  void load(box.value, "the pasted save");
});
