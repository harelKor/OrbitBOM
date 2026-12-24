// A part whose material the shop doesn't have and orders (Harel, 2026-12-24): its Process 1 becomes
// COTS and its own processes move one place later, so it waits for the material before anyone
// machines it. The material's own card on Released does the buying, so the part's card there orders
// 0; once the material is on the shelf its "In Stock?" moves the part on to its next process.
// Null when it's left alone: already COTS first, made at a factory, or already being made.

import { COTS_PROCESS } from "@/config/machines";
import { hasProgress, isDone, type StatusInput } from "@/lib/status";
import { MAX_ADDED_PROCESSES, type PartChanges } from "./changes";

export function buyMaterialFirst(part: StatusInput): PartChanges | null {
  if (part.classification === "external" || part.process1 === COTS_PROCESS || hasProgress(part) || isDone(part)) return null;
  const added = part.addedProcesses ?? [];
  if (part.process1 && added.length >= MAX_ADDED_PROCESSES) return null;
  const list = added.map((p, i) => ({ machine: p.machine, qa: !!p.qa, from: i }));
  return {
    process1: COTS_PROCESS,
    ...(part.process1 ? { addedProcesses: [{ machine: part.process1, qa: false }, ...list] } : {}),
    orderQty: 0,
  };
}
