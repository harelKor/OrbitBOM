import type { FabLock } from "@/lib/data/parts";
import { fabPlace } from "@/lib/fab";
import { computeStatus, isDone, isCotsProcess, processesOf, statusQuantity, type StatusInput } from "@/lib/status";

// How many pieces of a made part are cut already: all of them once it's done or waiting for its
// last QA, else what its first machine counted.
export function piecesMade(part: StatusInput): number {
  if (part.classification === "cots") return 0;
  const cut = processesOf(part).filter((p, i) => p.machine && !(i === 0 && isCotsProcess(part)))[0]?.done ?? 0;
  return isDone(part) || (computeStatus(part) === "Ready for QA" && !cut) ? statusQuantity(part) : cut;
}

// A part nobody is making any more whose shape changed since: its pieces are of the old shape, and
// a member says whether they're still good or made again (Harel, 2026-12-25). 0: nothing to ask.
export function oldPieces(part: StatusInput & { fabLock?: Pick<FabLock, "shape" | "quantity"> | null }): number {
  return part.fabLock?.shape && fabPlace(part) === null ? piecesMade(part) : 0;
}
