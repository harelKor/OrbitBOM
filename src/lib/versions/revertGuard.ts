import { isUnreleased, type StatusInput } from "@/lib/status";

// Delete version on the version the BOM is on puts the BOM back to the version before it (a
// Revert). That must never take away a part the team is already making or buying, or change how
// many of it there are: those parts are what this finds. Pure.
export type GuardPart = StatusInput & { quantity: number; removedFromCadAt: Date | null; overriddenFields: string[]; displayName: string | null; onshapeName: string | null; partNumber: string | null };
export type GuardMove = { part: GuardPart; row: { change: string; snapshot: { quantity: number } } | null };

export function revertHarms(moves: GuardMove[]): string[] {
  const hit: string[] = [];
  for (const { part, row } of moves) {
    if (isUnreleased(part)) continue;
    const removed = !row || row.change === "removed";
    const goes = removed && !part.removedFromCadAt;
    const recount = !removed && !part.overriddenFields.includes("quantity") && row.snapshot.quantity !== part.quantity;
    if (goes || recount) hit.push(part.displayName ?? part.onshapeName ?? part.partNumber ?? "a part");
  }
  return hit;
}

// The refusal, in words.
export function harmText(on: string, to: string, names: string[]): string {
  const n = names.length;
  const list = `${names.slice(0, 3).join(", ")}${n > 3 ? "…" : ""}`;
  return n === 1 ? `The BOM is on ${on}. Going back to ${to} would remove or change the quantity of a released part: ${list}.` : `The BOM is on ${on}. Going back to ${to} would remove or change the quantity of ${n} released parts: ${list}.`;
}
