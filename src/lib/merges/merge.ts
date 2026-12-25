// Merged listings (ref §3 "Merge parts"): several BOM rows shown as one row with the summed
// quantity and a chosen name. The merged row is built from its members on read, and an edit to
// it is fanned out to the members, so statuses, counts and history stay per part and a sync
// keeps working on each member as usual.

import type { PartChanges, PartRow } from "@/lib/parts/changes";
import { computeStatus, isDone, releasedQuantityOf, type Lockable } from "@/lib/status";
import { READY_FOR_QA } from "@/config/statuses";

export const MERGE_PREFIX = "merge:";
export const isMergeId = (id: string) => id.startsWith(MERGE_PREFIX);

const COUNTERS = ["doneProcess1", "stockCount"] as const;

type Member = PartRow & { id: string } & Pick<Lockable, "releasedQuantity" | "releasedSnapshot" | "fabLock">;

// How many pieces a member is counted against: what it was released at, else its CAD quantity.
type Counted = { id: string; quantity: number } & Partial<Lockable>;
const countOf = (m: Counted) => releasedQuantityOf(m as Lockable) ?? m.quantity;

// The row the BOM shows for a merge: the first member's fields, the merge's name, the summed
// quantity and counters. Finished only once every member is (Harel, 2026-12-25): it's counted against
// what the members were released at together, and its picked status is one still being made, if any.
export function mergedRow<T extends Member>(merge: { id: string; name: string }, members: T[]): T & { memberIds: string[]; releasedQuantity: number | null } {
  const [first] = members;
  const sum = (f: "quantity" | (typeof COUNTERS)[number]) => members.reduce((n, m) => n + m[f], 0);
  const rank = (m: T) => (computeStatus(m) === READY_FOR_QA ? 1 : isDone(m) ? 2 : 0);
  const behind = members.reduce((a, m) => (rank(m) < rank(a) ? m : a), first);
  return {
    ...first,
    designState: behind.designState,
    qaHeld: behind.qaHeld,
    cotsQa: behind.cotsQa,
    releasedQuantity: members.some((m) => releasedQuantityOf(m) !== null) ? members.reduce((n, m) => n + countOf(m), 0) : null,
    id: `${MERGE_PREFIX}${merge.id}`,
    displayName: merge.name,
    partNumber: first.partNumber,
    quantity: sum("quantity"),
    doneProcess1: sum("doneProcess1"),
    // The first member's added processes, each with the members' counts summed.
    addedProcesses: first.addedProcesses.map((p, i) => ({ ...p, done: members.reduce((n, m) => n + (m.addedProcesses[i]?.done ?? 0), 0) })),
    stockCount: sum("stockCount"),
    memberIds: members.map((m) => m.id),
  };
}

// Turns an edit of the merged row into per-member edits. A counter is spread over the members
// in order, each up to the quantity it's counted against (any excess goes to the last). The name belongs to the
// merge itself and quantity comes from CAD, so neither reaches the members.
export function fanOutChanges(
  members: Counted[],
  changes: PartChanges,
): { rename?: string | null; perMember: { id: string; changes: PartChanges }[] } {
  const { displayName, quantity: _quantity, ...rest } = changes;
  void _quantity;
  const perMember = members.map((m) => ({ id: m.id, changes: { ...rest } as PartChanges }));
  for (const field of COUNTERS) {
    const total = rest[field];
    if (total === undefined) continue;
    let left = total;
    perMember.forEach((pm, i) => {
      const take = i === members.length - 1 ? Math.max(left, 0) : Math.min(countOf(members[i]), Math.max(left, 0));
      pm.changes[field] = take;
      left -= take;
    });
  }
  // The added processes' counts spread the same way, one process at a time.
  if (rest.addedDone) {
    const lefts = [...rest.addedDone];
    perMember.forEach((pm, i) => {
      pm.changes.addedDone = lefts.map((left, j) => {
        const take = i === members.length - 1 ? Math.max(left, 0) : Math.min(countOf(members[i]), Math.max(left, 0));
        lefts[j] -= take;
        return take;
      });
    });
  }
  return {
    ...(displayName !== undefined ? { rename: displayName } : {}),
    perMember: perMember.filter((pm) => Object.keys(pm.changes).length),
  };
}
