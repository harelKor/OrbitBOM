// The drawing checklist (Harel, 2026-12-22): what a fabrication drawing must show, by part type,
// from the season CAD briefing. The app ticks what it can see on the drawing; the rest are ticked
// by hand and kept with the drawing's edits (`edits.checks`). A line the app can't see (its size
// written as a note, say) can be ticked by hand too. Pure: the editor and the server share it.

import { COTS_PROCESS } from "@/config/machines";
import type { DrawingEdits } from "@/db/schema";
import type { PartKind } from "@/lib/parts/kind";
import { applyEdits, overallDrawn, partDrawing } from "./layout";
import type { Part } from "./read";
import type { Drawing } from "./types";

// The automatic dimensions' names, in the editor's list and on the QA checklist.
export const DIM_LABELS: Record<string, string> = {
  "dim:thickness": "Thickness",
  "dim:length": "Length",
  "dim:overall-x": "Overall X",
  "dim:overall-y": "Overall Y",
  "dim:width": "Width",
  "dim:height": "Height",
  "dim:wall": "Wall",
  "dim:flats": "Across flats",
  "dim:od": "Outer Ø",
  "dim:id": "Inner Ø",
};

export type DrawingCheck = { id: string; text: string; hint?: string; every?: boolean; seen: boolean; done: boolean };

// The part type its drawing is checked as: how it's made first, then what was read.
export function drawingKind(part: Pick<Part, "kind">, machines: string[]): Extract<PartKind, "plate" | "tube" | "turned"> {
  if (machines.includes("lathe") || part.kind === "hex-shaft") return "turned";
  return part.kind === "plate" ? "plate" : "tube";
}

const COUNTERSINK = /c.?sink|countersunk|countersink|csk|שיקוע/i;

export function drawingChecks(part: Part, edits: DrawingEdits, machines: string[]): DrawingCheck[] {
  const base = partDrawing(part, { name: "" }, edits.views);
  const shown = applyEdits(base, edits);
  const dim = (...ids: string[]) => ids.every((id) => shown.dims.some((d) => d.id === id && d.text.trim()));
  const note = (id: string) => shown.notes.some((n) => n.id === id && n.text.trim());
  const ticked = new Set(edits.checks ?? []);
  const line = (id: string, text: string, seen = false, more: { hint?: string; every?: boolean } = {}): DrawingCheck => ({ id, text, ...more, seen, done: seen || ticked.has(id) });

  // Every hole of a tap's size still has its note, and a countersunk part says so somewhere.
  const holes =
    base.notes.filter((n) => n.kind === "tap").every((n) => note(n.id)) &&
    (!machines.includes("countersunk") || [...shown.notes.map((n) => n.text), ...shown.dims.map((d) => d.after ?? "")].some((t) => COUNTERSINK.test(t)));
  const tool = !("minInnerRadius" in part && part.minInnerRadius) || note("tool");

  const kind = drawingKind(part, machines);
  const own =
    kind === "plate"
      ? [
          line("thickness", "Thickness", dim("dim:thickness")),
          line("overall", "Overall X and Y", (["x", "y"] as const).every((a) => dim(`dim:overall-${a}`) || overallDrawn(base, edits, a))),
          line("holes", "Taps and countersinks noted", holes),
          line("tool", "Smallest endmill", tool),
        ]
      : kind === "tube"
        ? [
            line("size", "Outside size and wall thickness", tubeSize(part, shown, dim, note)),
            line("length", "Length", dim("dim:length")),
            line("holes", "Taps and countersinks noted", holes),
            line("tool", "Smallest endmill", tool),
          ]
        : [
            line("step-diameters", "Diameter of every step", false, { hint: "Front view" }),
            line("step-lengths", "Length of every step", false, { hint: "Right or top view" }),
            line("caliper", "Each size can be measured with a caliper"),
          ];
  return [
    ...own,
    line("tolerances", "Tolerance beside each important size", false, { every: true, hint: "Such as ±0.1" }),
    line("fits", "Each fit names its part or bearing", false, { every: true, hint: "Such as bearing 8-16" }),
    ...(machines[0] === COTS_PROCESS ? [line("original", "The bought part's name and the sizes to cut", false, { every: true, hint: "Such as 80T gear" })] : []),
  ];
}

function tubeSize(part: Part, shown: Drawing, dim: (...ids: string[]) => boolean, note: (id: string) => boolean) {
  if (part.kind === "square-tube") return dim("dim:width", "dim:height") && (!part.wall || dim("dim:wall"));
  if (part.kind === "round-tube") return dim("dim:od") && (!part.id || dim("dim:id") || note("wall"));
  return false;
}

export const checksLeft = (part: Part, edits: DrawingEdits, machines: string[]) => drawingChecks(part, edits, machines).filter((c) => !c.done).length;

// What goes to the part's QA without anyone marking it (Harel, 2026-12-22): the overall sizes, any
// size with a tolerance and every fit. The editor's QA button takes one off (`edits.qaOff`) or
// adds another (`edits.qa`).
const OVERALL = ["dim:thickness", "dim:overall-x", "dim:overall-y", "dim:length", "dim:od"];
export function autoQa(shown: Pick<Drawing, "dims" | "notes">): string[] {
  return [
    ...shown.dims.filter((d) => OVERALL.includes(d.id) || d.tol).map((d) => d.id),
    ...shown.notes.filter((n) => n.kind === "fit" || n.link || n.tol).map((n) => n.id),
  ];
}
export function qaMarks(shown: Pick<Drawing, "dims" | "notes">, edits: Pick<DrawingEdits, "qa" | "qaOff">): string[] {
  const off = new Set(edits.qaOff ?? []);
  return [...new Set([...autoQa(shown), ...(edits.qa ?? [])])].filter((id) => !off.has(id));
}
// The edits after the QA button is pressed on one of them.
export function toggleQaMark(shown: Pick<Drawing, "dims" | "notes">, edits: DrawingEdits, id: string): DrawingEdits {
  const on = qaMarks(shown, edits).includes(id);
  const without = (list?: string[]) => (list ?? []).filter((x) => x !== id);
  if (on) return { ...edits, qa: without(edits.qa), qaOff: [...without(edits.qaOff), id] };
  return { ...edits, qa: [...without(edits.qa), id], qaOff: without(edits.qaOff) };
}
