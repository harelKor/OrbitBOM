// A drawing read one place at a time, for a phone (Harel, 2027-01-01): a whole A4 sheet is 295 px wide there,
// so a size is 4 px tall. The stops go view by view (the view itself, then its sizes and notes from the top
// left), then whatever belongs to no view. Pure, in sheet mm, on the sheet as it is shown.

import { placeOf, type Box } from "@/lib/qa/places";
import { dimLabel, dimRect, noteBox, noteLabel, oneLine, tolWidth } from "./layout";
import type { Drawing, PlacedView } from "./types";

// `label` null: a view, with `n` its number.
export type Stop = { id: string | null; label: string | null; n: number; near: Box };

const ROOM = 4; // mm kept round a view

// A view's box on the sheet, turned as it is drawn.
function viewBox(v: PlacedView): Box {
  const [w, h, turn] = [v.w * v.s, v.h * v.s, ((v.r ?? 0) * Math.PI) / 180];
  const [cx, cy] = [v.x + w / 2, v.y + h / 2];
  const hw = (Math.abs(Math.cos(turn)) * w + Math.abs(Math.sin(turn)) * h) / 2;
  const hh = (Math.abs(Math.sin(turn)) * w + Math.abs(Math.cos(turn)) * h) / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
}

export function walk(d: Pick<Drawing, "dims" | "notes" | "holes" | "views" | "sheet">): Stop[] {
  const words = [
    ...d.dims.map((x) => ({ id: x.id, view: x.view, label: dimLabel(x), r: dimRect(x) })),
    ...d.notes.map((x) => ({ id: x.id, view: x.view, label: oneLine(noteLabel(x)), r: noteBox(x.text, x.at, undefined, tolWidth(x.tol)).rect })),
  ].filter((x) => x.label.trim());
  // Top to bottom, and across where two stand on one row.
  const row = (r: Box) => Math.round((r.y0 + r.y1) / 2 / 8);
  words.sort((a, b) => row(a.r) - row(b.r) || a.r.x0 - b.r.x0);
  const stop = (w: (typeof words)[number], n: number): Stop[] => {
    const at = placeOf(d, [w.id]);
    return at ? [{ id: w.id, label: w.label, n, near: at.near }] : [];
  };
  const out: Stop[] = [];
  let n = 0;
  for (const v of d.views) {
    const mine = words.filter((w) => w.view === v.key);
    if (!mine.length) continue;
    n++;
    const all = [viewBox(v), ...mine.map((w) => w.r)];
    out.push({
      id: null,
      label: null,
      n,
      near: {
        x0: Math.max(0, Math.min(...all.map((b) => b.x0)) - ROOM),
        y0: Math.max(0, Math.min(...all.map((b) => b.y0)) - ROOM),
        x1: Math.min(d.sheet.w, Math.max(...all.map((b) => b.x1)) + ROOM),
        y1: Math.min(d.sheet.h, Math.max(...all.map((b) => b.y1)) + ROOM),
      },
    });
    for (const w of mine) out.push(...stop(w, n));
  }
  const keys = new Set(d.views.map((v) => v.key));
  for (const w of words) if (!w.view || !keys.has(w.view)) out.push(...stop(w, 0));
  return out;
}
