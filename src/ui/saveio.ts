// Export and import saves from the options popover: download a .lcsave file, copy a save code, load a file or a pasted
// code. A loaded save replaces the game in play, so that game is kept aside once and can be gone back to.
import { packSave, readSave, saveCode, saveName, FILE_EXT } from "./savefile.ts";
import { importSave, save, SAVE_KEY, SAVE_VERSION, ui } from "./state.ts";
import type { Save } from "./state.ts";
import { render } from "./render.ts";
import { sfx, toast } from "./fx.ts";
import { $ } from "./util.ts";

/** The game that was in play before the last import. */
const BEFORE_KEY = `${SAVE_KEY}-before-import`;
export const hasBefore = () => { try { return !!localStorage.getItem(BEFORE_KEY); } catch { return false; } };

/** The popover's save rows (render.ts puts them under the options). */
export const saveRows = () => `<h3>Save file</h3><div class="optrow">`
  + `<button data-save-down title="A file to keep, or to send for a bug report">⬇ Download save</button>`
  + `<button data-save-copy title="The save as one line of text, to paste in a message">Copy save code</button>`
  + `<button data-save-up title="Load a ${FILE_EXT} file (or a saved .json)">⬆ Load save file</button>`
  + `<input id="save-code" placeholder="…or paste a save code here" autocomplete="off" spellcheck="false">`
  + (hasBefore() ? `<button data-save-undo title="The game you had before the last load">↩ Back to the game before loading</button>` : "")
  + `</div><small class="dim">Save v${SAVE_VERSION}, month ${ui.empire.month ?? 0}</small>`;

const packed = () => packSave(ui.empire, ui.colony, new Date().toISOString());

async function download() {
  save();
  const bytes = await packed();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/gzip" }));
  a.download = saveName(ui.empire.month ?? 0);
  a.click(); // (not put in the page: a click there would close the popover)
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  sfx.good(); toast(`⬇ Saved ${a.download} (${kb(bytes.length)})`, "good");
}

async function copy() {
  save();
  const code = saveCode(await packed());
  try {
    await navigator.clipboard.writeText(code);
    sfx.good(); toast(`Save code copied (${kb(code.length)}): paste it anywhere`, "good");
  } catch {
    // no clipboard here (a sandboxed page): leave the code in the box, picked, for Ctrl+C
    const box = $("save-code") as HTMLInputElement;
    box.value = code; box.focus(); box.select();
    toast("Copying was blocked: the code is in the box, press Ctrl+C", "info", 6000);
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
  try { s = await readSave(input); } catch (err) { sfx.error(); toast(`⚠ ${err instanceof Error ? err.message : err}`, "bad", 6000); return; }
  try { localStorage.setItem(BEFORE_KEY, JSON.stringify({ version: SAVE_VERSION, empire: ui.empire, colony: ui.colony } satisfies Save)); } catch { /* storage full or blocked */ }
  importSave(s);
  ui.opts = false;
  sfx.orbit(); toast(`Loaded ${from}: month ${s.empire.month ?? 0}. Paused: press ▶ when ready`, "good", 6000);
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
