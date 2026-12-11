// The canvas + HUD pair a show (drop pods: arcade.ts, space battles: battle.ts) plays in, with its Skip button and keys.
import { $ } from "./util.ts";

/** Make the show's canvas (under the fx layer) and HUD; a click on a HUD button, Escape or Space while it runs skips it. */
export function makeOverlay(id: string, running: () => boolean, skip: () => void) {
  const canvas = document.createElement("canvas"); canvas.id = id;
  $("stage").insertBefore(canvas, $("fx"));
  const hud = document.createElement("div"); hud.id = `${id}-hud`;
  $("stage").appendChild(hud);
  hud.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("button")) skip(); });
  document.addEventListener("keydown", (e) => { if (running() && (e.key === "Escape" || e.key === " ")) { e.preventDefault(); e.stopImmediatePropagation(); skip(); } }, true);
  return { canvas, hud };
}

/** Hide a show's canvas and HUD. */
export function hideOverlay(o: { canvas: HTMLElement | null; hud: HTMLElement | null }) {
  if (o.canvas) o.canvas.style.display = "none";
  if (o.hud) o.hud.style.display = "none";
}
