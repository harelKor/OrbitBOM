import { uiScale } from "@/components/shell/boot-scripts";

// The collage's grid: one part fills it, two sit side by side, up to four in a 2×2, then 3×3.
export function collageGrid(count: number): React.CSSProperties {
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const rows = count <= 2 ? 1 : count <= 4 ? 2 : 3;
  return { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` };
}

export type Place = { row: number; column: string | null }; // column set: the strip sits beside the card
// `beside`: it may open to the right of its card. `own`: its strip, when it has one already.
export function placeOf(el: HTMLElement | null, parts: number, beside = true, own: HTMLElement | null = null): Place | null {
  const grid = el?.parentElement;
  if (!el || !grid) return null;
  const items = [...grid.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.batchPanel === undefined);
  const top = Math.round(el.offsetTop);
  // Another batch's strip above it (still folding shut) has a grid row of its own.
  const stripsAbove = [...grid.children].filter((c) => c instanceof HTMLElement && c !== own && c.dataset.batchPanel === "" && c.offsetTop < top).length;
  const row = [...new Set(items.map((c) => Math.round(c.offsetTop)))].sort((a, b) => a - b).indexOf(top) + 1 + stripsAbove;
  const sameRow = items.filter((c) => Math.round(c.offsetTop) === top);
  // The columns as auto-fill makes them, from the grid's width and its smallest card. Not its
  // computed tracks: an open strip's own column adds a track there.
  const style = getComputedStyle(grid);
  const gap = parseFloat(style.columnGap) || 0;
  // × uiScale(): the grids' px sizes shrink on a small PC screen (globals.css).
  const ui = uiScale();
  // Cards: as many columns as fit at 85% of the slider's width, stretched to fill (globals.css).
  const min = grid.classList.contains("list-stack")
    ? 360 * ui
    : Math.max((parseFloat(style.getPropertyValue("--card-min")) || 220) * (parseFloat(style.getPropertyValue("--card-scale")) || 1), 110) * ui * 0.85;
  const total = parseFloat(style.width) || grid.clientWidth;
  const cols = Math.max(1, Math.floor((total + gap) / (Math.min(min, total) + gap)));
  const track = (total - (cols - 1) * gap) / cols;
  const col = sameRow.filter((c) => c.offsetLeft < el.offsetLeft).length;
  const free = cols - col - 1;
  const last = !sameRow.some((c) => c.offsetLeft > el.offsetLeft);
  // The strip's own grid (same column rule) must hold every part in one row: its width less the
  // strip's border and padding (2px and 12px a side).
  if (beside && last && free > 0 && parts > 0 && parts * min + (parts - 1) * gap <= free * track + (free - 1) * gap - 28) return { row, column: `${col + 2} / -1` };
  return { row: row + 1, column: null };
}
