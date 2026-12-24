import type { PartChanges } from "@/lib/parts/changes";
import { countAt, fabCounts, fabStage } from "@/lib/fab";
import { computeStatus, statusQuantity, type StatusInput } from "@/lib/status";

// Where a machine's finished parts go: on to their next machine or QA, or to Post Processing first.
export type FinishTo = "next" | "post";

// Work's "Finish" on one part (plan/shop-fab-work.md): every piece is made at `machine`. Its count
// there goes to the full amount, so its status moves on by the usual rules (the next machine, CAD's
// QA between machines, or Ready for QA), or it goes to Post Processing. Null when the part isn't at
// that machine any more, so a finish pressed twice, or on a stale page, changes nothing.
export function finishChanges(part: StatusInput, machine: string, to: FinishTo): PartChanges | null {
  if (!fabStage(part) || computeStatus(part) === "Post Processing") return null;
  const { current, counted, gate } = fabCounts(part);
  const at = current ?? counted;
  if (at?.machine !== machine) return null;
  // Counted in full and already waiting for CAD's QA between machines: this machine is done with it.
  if (!current && gate && !part.qaHeld) return null;
  if (to === "post") return { status: "Post Processing" };
  // Added to the saved count and stopped at the amount there, so a tap on another phone is safe.
  return { ...(current && countAt(current.n, statusQuantity(part))), qaHeld: false };
}
