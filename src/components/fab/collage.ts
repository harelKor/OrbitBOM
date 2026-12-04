import { uiScale } from "@/components/shell/boot-scripts";

// The collage's grid: one part fills it, two sit side by side, up to four in a 2×2, then 3×3.
export function collageGrid(count: number): React.CSSProperties {
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const rows = count <= 2 ? 1 : count <= 4 ? 2 : 3;
  return { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` };
}

export type Place = { row: number; column: string | null }; // column set: the strip sits beside the card
export function placeOf(el: HTMLElement | null, parts: number): Place | null {
  const grid = el?.parentElement;
  if (!el || !grid) return null;
  const items = [...grid.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.dataset.batchPanel === undefined);
  const top = Math.round(el.offsetTop);
  const row = [...new Set(items.map((c) => Math.round(c.offsetTop)))].sort((a, b) => a - b).indexOf(top) + 1;
  const sameRow = items.filter((c) => Math.round(c.offsetTop) === top);
  // The columns as auto-fill makes them, from the grid's width and its smallest card. Not its
  // computed tracks: an open strip's own column adds a track there.
  const style = getComputedStyle(grid);
  const gap = parseFloat(style.columnGap) || 0;
  // × uiScale(): the grids' px sizes shrink on a small PC screen (globals.css).
  const ui = uiScale();
  const min = grid.classList.contains("list-stack")
    ? 360 * ui
    : Math.max((parseFloat(style.getPropertyValue("--card-min")) || 220) * (parseFloat(style.getPropertyValue("--card-scale")) || 1), 110) * ui;
  const total = parseFloat(style.width) || grid.clientWidth;
  // A list's rows stretch to fill; cards are exactly `min` wide, or the full width when not even two fit.
  const list = grid.classList.contains("list-stack");
  const one = !list && total < 2 * min + gap;
  const cols = one ? 1 : Math.max(1, Math.floor((total + gap) / (min + gap)));
  const track = list ? (total - (cols - 1) * gap) / cols : one ? total : min;
  const col = sameRow.filter((c) => c.offsetLeft < el.offsetLeft).length;
  const free = cols - col - 1;
  const last = !sameRow.some((c) => c.offsetLeft > el.offsetLeft);
  // The strip's own grid (same column rule) must hold every part in one row: its width less the
  // strip's border and padding (2px and 12px a side).
  if (last && free > 0 && parts > 0 && parts * min + (parts - 1) * gap <= free * track + (free - 1) * gap - 28) return { row, column: `${col + 2} / -1` };
  return { row: row + 1, column: null };
}
