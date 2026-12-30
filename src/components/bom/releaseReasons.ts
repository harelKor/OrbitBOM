// Why a part can't be released yet, or what to look at first (pure: the Release window and the
// system page's Release line share it, and the tests read it without React).
import { missingFabSetup } from "@/lib/parts/fabSetup";
import { getsDrawing, mustHaveDrawing } from "@/lib/parts/kind";
import { isUnreleased } from "@/lib/status";
import type { CardPart } from "./types";

type Part = CardPart;

// A COTS part Release can't send to the COTS page: it has no inventory item yet.
export const unlinkedCots = (p: Part) => p.classification === "cots" && !p.inventoryItemId;

// A machined part with no fabrication drawing yet (made on the system page's Drawings, or
// uploaded). Prints and bought parts don't get one (Harel, 2026-12-21).
const hasDrawingFile = (p: Part) => p.files.some((f) => f.type === "drawing");
const noDrawing = (p: Part) => !p.hasDrawing && !hasDrawingFile(p);
export const missingDrawing = (p: Part) => getsDrawing(p) && noDrawing(p);
export const latheWithoutDrawing = (p: Part) => mustHaveDrawing(p) && noDrawing(p);
// The app's drawing with its checklist (lib/drawing/checks.ts) open or never looked at. A drawing
// file has none: the shop gets that one.
export const uncheckedDrawing = (p: Part) => getsDrawing(p) && !!p.hasDrawing && p.drawingChecksLeft !== 0 && !hasDrawingFile(p);
// Its drawing was made before the part changed: the shop would print old sizes (Harel, 2026-12-24).
export const staleDrawing = (p: Part) => getsDrawing(p) && !!p.drawingOutdated && !hasDrawingFile(p);

// Why a selected part is left out of the release, or null. A part released already (in process,
// finished, ordered) keeps its status and counts: Select all → Release used to send it back to
// Released (audit 2026-11-25, BOM-4). A status menu's own Released (one part, picked on purpose:
// `bar` false) isn't held back as already released.
export const ALREADY = "Already released";
export const heldBack = (p: Part, bar = true) =>
  bar && !isUnreleased(p) ? ALREADY : unlinkedCots(p) ? "Not linked" : missingFabSetup(p) ? "No machine or material" : isUnreleased(p) && latheWithoutDrawing(p) ? "Lathe: needs a drawing" : null;

// The system page's Release line (Harel, 2026-12-30): each part still to release under its most
// pressing reason, so the counts add up to the parts left. The first three stop a release; the
// drawing ones only warn (a lathe part with no drawing stops it, the rest go with a warning).
export const RELEASE_REASONS = ["notLinked", "noSetup", "noDrawing", "oldDrawing", "ready"] as const;
export type ReleaseReason = (typeof RELEASE_REASONS)[number];

export function releaseReason(p: Part): ReleaseReason {
  if (unlinkedCots(p)) return "notLinked";
  if (missingFabSetup(p)) return "noSetup";
  if (missingDrawing(p)) return "noDrawing";
  if (staleDrawing(p)) return "oldDrawing";
  return "ready";
}

// Whether a reason keeps the part from being released at all.
export const stopsRelease = (r: ReleaseReason, p: Part) => r === "notLinked" || r === "noSetup" || (r === "noDrawing" && latheWithoutDrawing(p));

// The parts still to release (spare copies go with their part), by reason, each list in page order.
export function releaseBlockers<P extends Part>(parts: readonly P[]): Record<ReleaseReason, P[]> {
  const out = Object.fromEntries(RELEASE_REASONS.map((r) => [r, [] as P[]])) as Record<ReleaseReason, P[]>;
  for (const p of parts) if (!p.spareOf && isUnreleased(p)) out[releaseReason(p)].push(p);
  return out;
}
