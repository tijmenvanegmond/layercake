// What an event happened on, as an element. Pure (no DOM globals), so node --test can check it.

/** The element an event target stands for: itself if it is an element, the element holding it if it is a text node,
 *  or null for the document, the window or nothing. (Firefox can hand mouse events a text node or the document.) */
export function elementOf(t: unknown): Element | null {
  if (!t || typeof t !== "object") return null;
  if (typeof (t as Element).closest === "function") return t as Element;
  const up = (t as Node).parentElement;
  return up && typeof up.closest === "function" ? up : null;
}
