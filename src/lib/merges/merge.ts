// Merged listings (ref §3 "Merge parts"): several BOM rows shown as one row with the summed
// quantity and a chosen name. The merged row is built from its members on read, and an edit to
// it is fanned out to the members, so statuses, counts and history stay per part and a sync
// keeps working on each member as usual.

import type { PartChanges, PartRow } from "@/lib/parts/changes";
import { computeStatus, isDone, processesOf, qaGate, releasedQuantityOf, type Lockable } from "@/lib/status";
import { resolveCounterAdds } from "@/lib/parts/changes";
import { DONE_STATUSES, READY_FOR_QA } from "@/config/statuses";

export const MERGE_PREFIX = "merge:";
export const isMergeId = (id: string) => id.startsWith(MERGE_PREFIX);

const COUNTERS = ["doneProcess1", "stockCount"] as const;

type Member = PartRow & { id: string } & Pick<Lockable, "releasedQuantity" | "releasedSnapshot" | "fabLock">;

// How many pieces a member is counted against: what it was released at, else its CAD quantity.
type Counted = { id: string; quantity: number } & Partial<Lockable>;
const countOf = (m: Counted) => releasedQuantityOf(m as Lockable) ?? m.quantity;

// How far a member is: still to make, waiting for the final QA, on the shelf.
const TO_MAKE = 0, IN_QA = 1, ON_SHELF = 2;
const rank = (m: Member) => (computeStatus(m) === READY_FOR_QA ? IN_QA : isDone(m) ? ON_SHELF : TO_MAKE);
const rankOfStatus = (s: string) => (s === READY_FOR_QA ? IN_QA : (DONE_STATUSES as string[]).includes(s) ? ON_SHELF : TO_MAKE);

// The row the BOM shows for a merge: the first member's fields, the merge's name, the summed
// quantity and counters. Finished only once every member is (Harel, 2026-12-25): it's counted against
// what the members were released at together, and its picked status is one still being made, if any.
export function mergedRow<T extends Member>(merge: { id: string; name: string }, members: T[]): T & { memberIds: string[]; releasedQuantity: number | null } {
  const [first] = members;
  const sum = (f: "quantity" | (typeof COUNTERS)[number]) => members.reduce((n, m) => n + m[f], 0);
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
    takenQty: members.reduce((n, m) => n + (m.takenQty ?? 0), 0),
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

// An edit of the merged row, per member, for the page and the server alike: fanOutChanges, but a
// counted piece and a status go only to the members they are about.
// - A piece counted (+ / −) steps the members' own counts, so what the shop already counted on one
//   of them stays there (spreading the row's total again would move it).
// - A status picked for the row is for the members that are behind. A finished one isn't sent back
//   to the machine with them.
export function fanOutEdit(merge: { id: string; name: string }, members: Member[], changes: PartChanges): ReturnType<typeof fanOutChanges> {
  if (!members.length) return { perMember: [] };
  const { add, addAt, ...rest } = changes;
  const { doneProcess1 = 0, ...others } = add ?? {};
  const sent: PartChanges = Object.keys(others).length ? resolveCounterAdds(mergedRow(merge, members), { ...rest, add: others }) : rest;
  const behind = Math.min(...members.map(rank));
  const to = changes.status === undefined ? null : rankOfStatus(changes.status);
  const { rename, perMember } = fanOutChanges(to === null ? members : members.filter((m) => rank(m) === behind || rank(m) < to), sent);
  const out = new Map(perMember.map((pm) => [pm.id, pm.changes]));
  const step = (id: string, more: PartChanges) => out.set(id, { ...out.get(id), ...more });
  // A total sent along wins, as in resolveCounterAdds.
  if (rest.doneProcess1 === undefined) for (const [id, d] of stepOnMembers(members, 1, doneProcess1)) step(id, { add: { ...out.get(id)?.add, doneProcess1: d } });
  if (addAt && rest.addedDone === undefined) for (const [id, d] of stepOnMembers(members, addAt.process, addAt.delta)) step(id, { addAt: { process: addAt.process, delta: d } });
  return { ...(rename !== undefined && { rename }), perMember: members.flatMap((m) => (out.has(m.id) ? [{ id: m.id, changes: out.get(m.id)! }] : [])) };
}

// `delta` pieces at a process (1 = Process 1): added to the first members with some left to make
// there, taken off the last ones that have any.
function stepOnMembers(members: Member[], process: number, delta: number): [string, number][] {
  const at = (m: Member) => processesOf(m)[process - 1]?.done ?? 0;
  const room = (m: Member) => (delta < 0 ? at(m) : isDone(m) || qaGate(m) === process || process > processesOf(m).length ? 0 : countOf(m) - at(m));
  let left = Math.abs(delta);
  const out: [string, number][] = [];
  for (const m of delta > 0 ? members : [...members].reverse()) {
    const n = Math.min(left, Math.max(room(m), 0));
    if (n) out.push([m.id, n * Math.sign(delta)]);
    left -= n;
  }
  return out;
}
