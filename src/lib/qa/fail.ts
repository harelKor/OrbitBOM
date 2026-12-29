// What a failed QA does to the part (Harel, 2026-12-24: "it should be possible to fail only a
// certain amount of pieces"). Pure.
// - A made part, some pieces failed: they are made again through every process, the good ones stay
//   counted (7/10), under Reproduction (a factory's part: Released, so it is sent there again).
// - A made part, all failed: Reproduction from zero, or Secondary Production (CAD changes it first;
//   that is a new design, so it can't be for some of the pieces only).
// - A bought part goes back on the Order List for the pieces that failed, with the reason in its
//   note. A part bought as its Process 1 does so at its arrival QA; past it, its material is here,
//   so only the processes after it are done again.

import { COTS_ORDERED } from "@/config/cots";
import { diffPlan, planPartUpdate, type Plan, type Saved } from "@/lib/parts/changes";
import { hasProgress, isBoughtQa, isCotsProcess, isDone, processesOf, stageOf, statusQuantity, type StatusInput } from "@/lib/status";
import type { QaFailOutcome } from "./checklist";

export type QaPieces = { count: number; failed: number; again: "order" | "make" };

// How many pieces this QA checks, how many "failed" starts at (all of them) and what happens to them.
export function qaPieces(part: Saved): QaPieces {
  const again = isBoughtQa(part) ? "order" : "make";
  if (part.classification === "cots") {
    // The shelf may have covered some: what arrived is what was ordered.
    return { count: Math.max(part.quantity, part.orderQty ?? 0, 1), failed: Math.max(part.orderQty || part.quantity, 1), again };
  }
  const count = statusQuantity(part);
  // A part waiting for its material orders none itself (parts/buyFirst.ts): one piece of it, until
  // the checker says more.
  return { count, failed: again === "order" && part.orderQty === 0 ? 1 : count, again };
}

// Why this failed QA can't be saved, or null.
export function qaFailDenied(part: Saved, outcome: QaFailOutcome, failed: number): string | null {
  const { count, again } = qaPieces(part);
  if (!Number.isInteger(failed) || failed < 1 || failed > count) return `Say how many failed, from 1 to ${count}.`;
  if ((again === "order") !== (outcome === COTS_ORDERED)) return again === "order" ? "A bought part that failed is ordered again." : "A made part that failed is made again, not ordered.";
  if (outcome === "Secondary Production" && failed < count) return "Secondary Production is for all the pieces. The ones that failed can be made again.";
  return null;
}

// How many pieces to make: all of them, or after a QA that failed only some, those (a zip's _qty and
// a layout's copies). The number stays the same while they're counted in, so a saved layout still
// fits; a part started over, or released at a bigger quantity, asks for what is missing.
export function piecesToMake(part: StatusInput, last: { failed: number } | null | undefined): number {
  const needed = statusQuantity(part);
  // More of a finished part (madeBefore in versions/release.ts): the rest, like pieces to make again.
  const before = part.releasedSnapshot?.madeBefore;
  last ??= before ? { failed: Math.max(needed - before, 1) } : null;
  if (!last) return needed;
  if (!hasProgress(part)) return isDone(part) ? Math.min(last.failed, needed) : needed;
  const procs = processesOf(part).filter((p) => p.machine);
  const at = procs.find((p) => p.done < needed);
  return Math.min(needed, Math.max(last.failed, at ? needed - at.done : 0));
}

export function planQaFail(part: Saved, outcome: QaFailOutcome, failed: number, reason: string): Plan {
  if (outcome === COTS_ORDERED) {
    const note = [part.note?.trim(), reason].filter(Boolean).join("\n\n").slice(-2000);
    return planPartUpdate(part, { status: COTS_ORDERED, orderQty: failed, cotsSentBack: null, cotsDeliveryDate: null, note }, "ui");
  }
  const plan = planPartUpdate(part, { status: outcome }, "ui");
  if (outcome === "Secondary Production") return plan;
  const good = Math.max(statusQuantity(part) - failed, 0);
  const procs = processesOf(part);
  const stage = stageOf(part);
  // No machine to count at: the whole part waits in Reproduction, the QA says how many.
  if (!procs.some((p) => p.machine)) return plan;
  const passed = stage.midQa ? stage.index : procs.length; // the processes this QA checked
  const bought = isCotsProcess(part);
  const done = procs.map((p, i) => (i === 0 && bought ? p.done : i < passed ? good : 0));
  return diffPlan(part, {
    ...plan.set,
    designState: outcome,
    qaHeld: false,
    postDone: Math.min(part.postDone, good),
    doneProcess1: done[0],
    // A QA already passed stays passed for the good pieces; with none left the new ones need it.
    addedProcesses: part.addedProcesses.map((p, i) => ({ ...p, done: done[i + 1], qaDone: (good > 0 && i + 1 < passed) || (i === 0 && bought) })),
  });
}

// The reason a bought part's note gets, where the order pages show it.
export function qaFailReason(failed: number, count: number, lines: string[], note: string | null) {
  const why = [lines.join(", "), note?.trim()].filter(Boolean).join(". ");
  return `QA: ${failed} of ${count} failed${why ? `: ${why}` : ""}`;
}
