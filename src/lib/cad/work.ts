// The CAD work page, without React (plan/cad-work.md): what each part of the robot still needs from
// the CAD Team, one step at a time, from a new part in the BOM to its release, and what comes back
// from the shop (QA, parts changed after their release). Read from the parts; nothing is saved.
import type { CardPart } from "@/components/bom/types";
import { missingFabSetup } from "@/lib/parts/fabSetup";
import { getsDrawing, mustHaveDrawing } from "@/lib/parts/kind";
import { fabStage } from "@/lib/fab";
import { computeStatus, isUnreleased } from "@/lib/status";

export const CAD_STEPS = ["comments", "qa", "changed", "setup", "draw", "release"] as const;
export type CadStep = (typeof CAD_STEPS)[number];

// What a part's setup misses, in the order it's filled in. "suggested": Suggest or a member's
// Claude filled it and it waits for ✓ / ✕.
export type Missing = "type" | "item" | "machine" | "material" | "suggested";
export function setupMissing(p: CardPart): Missing[] {
  const out: Missing[] = [];
  if (p.classification === "undefined") out.push("type");
  else if (p.classification === "cots") {
    if (!p.inventoryItemId) out.push("item");
  } else if (missingFabSetup(p)) {
    if (!p.process1 && !p.addedProcesses?.length) out.push("machine");
    if (!p.material) out.push("material");
  }
  if (p.review) out.push("suggested");
  return out;
}

// What its drawing misses: none made, older than the part, or its checklist not done. A drawing
// file has no checklist: the shop gets that one.
export type DrawingNeed = "none" | "old" | "check";
export function drawingNeed(p: CardPart): DrawingNeed | null {
  if (!getsDrawing(p)) return null;
  const file = p.files.some((f) => f.type === "drawing");
  if (!p.hasDrawing) return file ? null : "none";
  if (p.drawingOutdated) return "old";
  return !file && p.drawingChecksLeft !== 0 ? "check" : null;
}

// The one step a part waits at. Null: nothing for the CAD Team to do on it now.
export function stepOfPart(p: CardPart): Exclude<CadStep, "comments"> | null {
  if (computeStatus(p) === "Ready for QA") return "qa";
  // A spare copy is its part's; it's made from the part's own drawing.
  if (p.spareOf) return null;
  if (!isUnreleased(p)) return p.fabLock?.outdated && p.classification !== "cots" && fabStage(p) !== null ? "changed" : null;
  if (setupMissing(p).length) return "setup";
  return drawingNeed(p) ? "draw" : "release";
}

// A lathe part can't be released without its drawing; the rest may, if CAD decides so.
export const canSkipDrawing = (p: CardPart) => !mustHaveDrawing(p);

const time = (p: CardPart) => (p.stageAt ? new Date(p.stageAt).getTime() : 0);
export function partsByStep(parts: CardPart[]) {
  const by = { qa: [] as CardPart[], changed: [] as CardPart[], setup: [] as CardPart[], draw: [] as CardPart[], release: [] as CardPart[] };
  for (const p of parts) {
    const s = stepOfPart(p);
    if (s) by[s].push(p);
  }
  // Whoever has waited longest for QA goes first: the shop can't go on without it.
  by.qa.sort((a, b) => time(a) - time(b));
  return by;
}

export const waitedDays = (p: CardPart, now: number) => (p.stageAt ? Math.floor((now - time(p)) / 86_400_000) : 0);
