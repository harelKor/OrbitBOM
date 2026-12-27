// Where a checklist line is on the drawing (Harel, 2026-12-27: "pressing the checklist line
// highlights it"): the text to light up, the holes it is about, and the part of the sheet a phone
// comes closer to. Pure, in sheet mm, on the sheet as it is shown (turnViews applied).

import { dimRect, noteBox, tolWidth } from "@/lib/drawing/layout";
import type { Drawing, Note, Pt } from "@/lib/drawing/types";

export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Place = { boxes: Box[]; holes: { at: Pt; r: number }[]; near: Box };

const PAD = 7; // mm of sheet kept around what a phone comes closer to
const MIN = { w: 95, h: 66 }; // never closer than this: the view around it still says where it is

const tipsOf = (n: Note): Pt[] => [...(n.leader ? [n.leader] : []), ...(n.more ?? [])];

export function placeOf(d: Pick<Drawing, "dims" | "notes" | "holes" | "sheet">, ids: string[] | undefined): Place | null {
  const boxes: Box[] = [];
  const holes: Place["holes"] = [];
  const see: Box[] = [];
  const addHole = (h: Drawing["holes"][number]) => {
    if (holes.some((o) => o.at[0] === h.at[0] && o.at[1] === h.at[1] && o.r === h.r)) return;
    holes.push({ at: h.at, r: h.r });
    see.push({ x0: h.at[0] - h.r, y0: h.at[1] - h.r, x1: h.at[0] + h.r, y1: h.at[1] + h.r });
  };
  for (const id of ids ?? []) {
    const dim = d.dims.find((x) => x.id === id);
    if (dim) {
      boxes.push(dimRect(dim));
      see.push(dimRect(dim), around([dim.a, dim.b]));
      continue;
    }
    const note = d.notes.find((x) => x.id === id);
    if (note) {
      const { rect } = noteBox(note.text, note.at, undefined, tolWidth(note.tol));
      boxes.push(rect);
      see.push(rect);
      // An arrow ends on its hole's edge or centre.
      for (const tip of tipsOf(note)) {
        const at = d.holes.find((h) => Math.hypot(h.at[0] - tip[0], h.at[1] - tip[1]) <= h.r + 0.6);
        if (at) addHole(at);
        else see.push(around([tip]));
      }
      continue;
    }
    for (const h of d.holes) if (h.id === id) addHole(h);
  }
  if (!see.length) return null;
  return { boxes, holes, near: closeUp(see, d.sheet) };
}

const around = (pts: Pt[]): Box => ({ x0: Math.min(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), x1: Math.max(...pts.map((p) => p[0])), y1: Math.max(...pts.map((p) => p[1])) });

// All of them with some room, kept on the sheet.
function closeUp(list: Box[], sheet: { w: number; h: number }): Box {
  const all = around(list.flatMap((b): Pt[] => [[b.x0, b.y0], [b.x1, b.y1]]));
  const side = (lo: number, hi: number, min: number, max: number): [number, number] => {
    const size = Math.min(Math.max(hi - lo + 2 * PAD, min), max);
    const from = Math.min(Math.max((lo + hi) / 2 - size / 2, 0), max - size);
    return [from, from + size];
  };
  const [x0, x1] = side(all.x0, all.x1, MIN.w, sheet.w);
  const [y0, y1] = side(all.y0, all.y1, MIN.h, sheet.h);
  return { x0, y0, x1, y1 };
}
