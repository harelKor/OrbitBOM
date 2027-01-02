// The drawing checklist (Harel, 2026-12-22): what a fabrication drawing must show, by part type,
// from the season CAD briefing. The app ticks what it can see on the drawing; the rest are ticked
// by hand and kept with the drawing's edits (`edits.checks`). A line the app can't see (its size
// written as a note, say) can be ticked by hand too. Pure: the editor and the server share it.

import { COTS_PROCESS } from "@/config/machines";
import type { DrawingEdits } from "@/db/schema";
import type { ExtraView } from "./extra";
import type { PartKind } from "@/lib/parts/kind";
import { applyEdits, fmt, layoutFor, overallDrawn } from "./layout";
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
  "dim:depth": "Depth",
};

export type DrawingCheck = { id: string; text: string; hint?: string; every?: boolean; seen: boolean; done: boolean };

// The part type its drawing is checked as: how it's made first, then what was read. "other": a
// milled block, a cut gear, a bent sheet.
export type DrawingKind = Extract<PartKind, "plate" | "tube" | "turned"> | "other";
export function drawingKind(part: Pick<Part, "kind">, machines: string[]): DrawingKind {
  if (machines.includes("lathe") || part.kind === "hex-shaft") return "turned";
  return part.kind === "plate" ? "plate" : part.kind === "block" ? "other" : "tube";
}

// The line that stands for every item in `edits.look`: ticking it confirms them all (confirmLook).
export const LOOK = "look";

export const COUNTERSINK = /c.?sink|countersunk|countersink|csk|שיקוע/i;

// `extras`: the drawing's added views (section, back, side), whose dimensions and notes count as the
// main views' do. Without them those are left out, as they can't be placed.
export function drawingChecks(part: Part, edits: DrawingEdits, machines: string[], extras?: ExtraView[]): DrawingCheck[] {
  const base = layoutFor(part, { name: "" }, edits, extras);
  const shown = applyEdits(base, edits);
  const dim = (...ids: string[]) => ids.every((id) => shown.dims.some((d) => d.id === id && d.text.trim()));
  const note = (id: string) => shown.notes.some((n) => n.id === id && n.text.trim());
  const ticked = new Set(edits.checks ?? []);
  const line = (id: string, text: string, seen = false, more: { hint?: string; every?: boolean } = {}): DrawingCheck => ({ id, text, ...more, seen, done: seen || ticked.has(id) });

  // Every hole of a tap's size still has its note, and a countersunk part says so somewhere.
  const holes =
    base.notes.filter((n) => n.kind === "tap" || n.id.startsWith("hole:")).every((n) => note(n.id)) &&
    (!machines.includes("countersunk") || [...shown.notes.map((n) => n.text), ...shown.dims.map((d) => d.after ?? "")].some((t) => COUNTERSINK.test(t)));
  // A square inside corner has no radius to note and no bit fits it, so on a router a person has to say
  // it's fine. A laser cuts it as it is.
  const sharp = "sharp" in part && machines.includes("cnc") ? (part.sharp ?? 0) : 0;
  const tool = !sharp && (!("minInnerRadius" in part && part.minInnerRadius) || note("tool"));

  const drilled = turnedHoles(part, base, shown);
  const kind = drawingKind(part, machines);
  const own =
    kind === "plate"
      ? [
          line("thickness", "Thickness", dim("dim:thickness")),
          line("overall", "Overall X and Y", (["x", "y"] as const).every((a) => dim(`dim:overall-${a}`) || overallDrawn(base, edits, a))),
          line("holes", "Taps and countersinks noted", holes),
          line("tool", "Smallest endmill", tool, sharp ? { hint: sharp === 1 ? "1 square inside corner: a round bit can't make it" : `${sharp} square inside corners: a round bit can't make them` } : {}),
        ]
      : kind === "tube"
        ? [
            line("size", "Outside size and wall thickness", tubeSize(part, shown, dim, note)),
            line("length", "Length", dim("dim:length")),
            line("holes", "Taps and countersinks noted", holes),
            line("tool", "Smallest endmill", tool),
          ]
        : kind === "other"
        ? [line("size", "Every size that was cut", false, { hint: "Such as a bore or a new length" }), line("holes", "Taps and countersinks noted", holes)]
        : [
            // The app reads a shaft's or round part's steps and draws them (Harel, 2026-12-23).
            line("step-diameters", "Diameter of every step", stepsShown(part, dim, "d"), { hint: "Front view" }),
            line("step-lengths", "Length of every step", stepsShown(part, dim, "l"), { hint: "Right or top view" }),
            ...(drilled ? [line("bores", "Holes and taps noted", drilled === "noted", drilled === "unread" ? { hint: "It has a hole or cut the app can't size: a hex bore, a slot" } : {})] : []),
            line("caliper", "Each size can be measured with a caliper"),
          ];
  return [
    // What a changed part put in doubt (carry.ts): done only by confirming each, never by a tick kept
    // from before.
    ...(edits.look?.length ? [{ id: LOOK, text: "Sizes and notes to check since the part changed", hint: "Marked amber on the sheet", every: true, seen: false, done: false }] : []),
    ...(part.sizesOff ? [line("sizes", "Sizes don't match the model", false, { every: true, hint: "The overall sizes differ from the 3D model's. Tick it when you've checked them" })] : []),
    ...own,
    line("tolerances", "Tolerance beside each important size", false, { every: true, hint: "Such as ±0.1" }),
    line("fits", "Each fit names its part or bearing", false, { every: true, hint: "Such as bearing 8-16" }),
    ...(machines[0] === COTS_PROCESS ? [line("original", "The bought part's name and the sizes to cut", false, { every: true, hint: "Such as 80T gear" })] : []),
  ];
}

// Whether a part checked as turned says every hole it has: a shop turning a bar has nothing else to
// find a blind bore or a cross hole from. Null when it has none, or its reader didn't look (7 and older).
function turnedHoles(part: Part, base: Drawing, shown: Drawing): "noted" | "open" | "unread" | null {
  if ((part.reader ?? 0) < 8) return null;
  if (part.kind === "hex-shaft" || part.kind === "round-tube") {
    if (part.unread) return "unread";
    if (!part.bores?.length && !part.drilled?.length) return null;
    const auto = [...base.notes.filter((n) => /^(bore|hole):/.test(n.id)), ...base.dims.filter((d) => d.id === "dim:id")];
    return auto.length && auto.every((n) => [...shown.notes, ...shown.dims].some((s) => s.id === n.id && s.text.trim())) ? "noted" : "open";
  }
  // A plate's holes come from its DXF, so only its taps and fits are written; on a lathe each needs its size.
  const holes = [...new Set(base.holes.filter((h) => !h.circle).map((h) => fmt(h.d)))];
  if (!holes.length) return null;
  const said = (d: string) =>
    base.notes.some((n) => n.points?.some((p) => base.holes.some((h) => h.id === p.hole && fmt(h.d) === d)) && shown.notes.some((s) => s.id === n.id && s.text.trim())) ||
    [...shown.notes, ...shown.dims].some((s) => new RegExp(`Ø\\s?${d.replace(".", "\\.")}(?![\\d.])`).test(s.text));
  return holes.every(said) ? "noted" : "open";
}

// Every step's size on the drawing: only for drawings whose reader knew steps (6 on).
function stepsShown(part: Part, dim: (...ids: string[]) => boolean, which: "d" | "l"): boolean {
  if ((part.kind !== "hex-shaft" && part.kind !== "round-tube") || (part.reader ?? 0) < 6) return false;
  return dim(which === "l" ? "dim:length" : part.kind === "hex-shaft" ? "dim:flats" : "dim:od", ...(part.steps ?? []).map((_, i) => `dim:step-${which}:${i}`));
}

function tubeSize(part: Part, shown: Drawing, dim: (...ids: string[]) => boolean, note: (id: string) => boolean) {
  if (part.kind === "square-tube") return dim("dim:width", "dim:height") && (!part.wall || dim("dim:wall"));
  if (part.kind === "round-tube") return dim("dim:od") && (!part.id || dim("dim:id") || note("wall") || shown.notes.some((n) => (n.kind === "bore" || n.id.startsWith("bore:")) && n.text.trim()));
  return false;
}

export const checksLeft = (part: Part, edits: DrawingEdits, machines: string[], extras?: ExtraView[]) => drawingChecks(part, edits, machines, extras).filter((c) => !c.done).length;

// What goes to the part's QA without anyone marking it: the thickness, a length or diameter cut by
// hand, any size with a tolerance and every fit. Not the overall X and Y: "we dont check stuff that
// are transfered directly from CAD to cnc" (Harel, 2026-12-27). The editor's QA button takes one off
// (`edits.qaOff`) or adds another (`edits.qa`).
const BY_HAND = ["dim:thickness", "dim:length", "dim:od"];
export function autoQa(shown: Pick<Drawing, "dims" | "notes">): string[] {
  return [
    ...shown.dims.filter((d) => BY_HAND.includes(d.id) || d.tol).map((d) => d.id),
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
