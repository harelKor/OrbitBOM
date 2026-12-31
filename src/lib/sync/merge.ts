// Update BOM merge rules (plan §4, "Sync merge rules"):
// - a BOM row matches an existing part by identity (Part Studio + partId + Onshape name);
// - Onshape fields refresh unless the part has them in overridden_fields;
// - app-only fields (status, counters, people, notes, files, groups…) are never touched;
// - a part missing from the BOM is hidden (removed_from_cad_at), keeping its data;
// - a part still in the BOM whose identity changed is re-linked by name, keeping its data; one that left
//   CAD only comes back for the same identity or shape: a new part may reuse a deleted one's name;
// - with shape fingerprints (src/lib/versions/shape.ts), a part goes to the same-named part with
//   the same shape first, so regenerated partIds and same-named mirror parts pair up correctly;
// - a part renamed in Onshape (same Part Studio and partId, a new name) stays the same part when
//   the new name is the one OrbitParts wrote there (`pushedName`, plan/part-naming.md) or its
//   shape is the same (or unknown): a rename done by hand in Onshape. A bought part whose size or
//   part number changed is another part.

import { COTS_IN_STOCK } from "@/config/cots";
import { partKey, type BomRow } from "@/lib/onshape/bom";
import { ONSHAPE_FIELDS, type PartChanges } from "@/lib/parts/changes";
import { hasProgress, isDone, orderStatus, releasedQuantityOf, type AddedProcess, type StatusInput } from "@/lib/status";

export type ExistingPart = {
  id: string;
  isManual: boolean;
  sourceDid: string | null;
  sourceEid: string | null;
  onshapePartId: string | null;
  onshapeName: string | null;
  removedFromCadAt: Date | null;
  dismissedAt?: Date | null; // in CAD but not used (lib/parts/dismiss.ts): never brought back
  overriddenFields: string[];
  description: string | null;
  material: string | null;
  quantity: number;
  process1: string | null;
  addedProcesses: AddedProcess[];
  shapeSig?: string | null;
  pushedName?: string | null;
  classification?: string | null;
};

export type IdentityUpdate = {
  sourceDid: string;
  sourceWid: string | null;
  sourceWvm: string | null;
  sourceEid: string;
  onshapePartId: string;
  onshapeName: string;
};

export type MergePlan = {
  insert: BomRow[];
  update: {
    id: string;
    changes: PartChanges; // Onshape fields, applied with via "sync"
    identity: IdentityUpdate; // always refreshed (workspace/version id may change)
    onshapeMaterial: string | null;
    restore: boolean; // was removed from CAD, now back
    relinked: boolean;
    // Renamed in Onshape: "pushed" when the new name is the one OrbitParts wrote, "hand" otherwise.
    renamed?: "pushed" | "hand";
  }[];
  remove: string[]; // part ids to mark removed_from_cad_at
};

function identity(row: BomRow): IdentityUpdate {
  return {
    sourceDid: row.sourceDid,
    sourceWid: row.sourceWid,
    sourceWvm: row.sourceWvm,
    sourceEid: row.sourceEid,
    onshapePartId: row.onshapePartId,
    onshapeName: row.onshapeName,
  };
}

// The numbers in a bought part's name, without what isn't a size or a part number: a revision
// ("rev 2", "v3") and a copy's "(2)".
function numbersIn(name: string | null): string[] {
  const text = (name ?? "").replace(/\b(?:rev(?:ision)?|ver(?:sion)?)[\s.:_-]*\d+(?:\.\d+)*\b|\bv\d+(?:\.\d+)*\b|\(\d+\)|<\d+>/gi, " ");
  return (text.match(/\d+\/\d+|\d*\.\d+|\d+/g) ?? []).map((n) => {
    const [a, b] = n.split("/").map(Number);
    return String(b ? a / b : a);
  });
}

// Whether a bought part's new name is another thing to buy. Every length of an Onshape standard screw is
// one part of one Part Studio, with one partId, and its shape is asked without its length: only the
// name says it changed. So it's another part once one number took another's place ("M5 x 12" → "M5 x 45").
// A number only added or left out, or other words, is a rename.
export function otherItem(before: string | null, after: string | null): boolean {
  const [a, b] = [numbersIn(before), numbersIn(after)];
  const within = (x: string[], y: string[]) => {
    const left = [...y];
    return x.every((n) => {
      const i = left.indexOf(n);
      if (i >= 0) left.splice(i, 1);
      return i >= 0;
    });
  };
  return !within(a, b) && !within(b, a);
}

export function planMerge(existing: ExistingPart[], bom: BomRow[], sigOf: (row: BomRow) => string | undefined = () => undefined): MergePlan {
  const synced = existing.filter((p) => !p.isManual);
  // A part that left CAD keeps its key, so two rows can share one: the one still on the board has it.
  const standing = (p: ExistingPart) => (p.removedFromCadAt === null ? 2 : p.dismissedAt ? 1 : 0);
  const byKey = new Map([...synced].sort((a, b) => standing(a) - standing(b)).map((p) => [partKey(p), p]));
  const matched = new Set<string>();
  const plan: MergePlan = { insert: [], update: [], remove: [] };

  const queueUpdate = (part: ExistingPart, row: BomRow, relinked: boolean, renamed?: "pushed" | "hand") => {
    matched.add(part.id);
    const changes: PartChanges = {};
    for (const field of ONSHAPE_FIELDS) {
      if (part.overriddenFields.includes(field)) continue;
      // Onshape's Process 2 fills the first added process (Harel, 2026-11-20).
      const now = field === "process2" ? (part.addedProcesses[0]?.machine ?? null) : part[field];
      if (now !== row[field]) Object.assign(changes, { [field]: row[field] });
    }
    plan.update.push({
      id: part.id,
      changes,
      identity: identity(row),
      onshapeMaterial: row.onshapeMaterial,
      restore: part.removedFromCadAt !== null && !part.dismissedAt,
      relinked,
      ...(renamed ? { renamed } : {}),
    });
  };
  const sameShape = (part: ExistingPart, row: BomRow) => {
    const sig = sigOf(row);
    return !!sig && part.shapeSig === sig;
  };
  const shapeUnknown = (part: ExistingPart, row: BomRow) => !part.shapeSig || !sigOf(row);
  // Same-named parts not matched yet, those still on the board first.
  const candidates = (row: BomRow) =>
    synced
      .filter((p) => !matched.has(p.id) && p.onshapeName === row.onshapeName)
      .sort((a, b) => Number(a.removedFromCadAt !== null) - Number(b.removedFromCadAt !== null));

  // 1. Same identity, same (or unknown) shape.
  let left: BomRow[] = [];
  for (const row of bom) {
    const part = byKey.get(partKey(row));
    if (part && !matched.has(part.id) && (sameShape(part, row) || shapeUnknown(part, row))) queueUpdate(part, row, false);
    else left.push(row);
  }
  // 2. Re-keyed parts with the same name and shape.
  let next: BomRow[] = [];
  for (const row of left) {
    const part = candidates(row).find((p) => sameShape(p, row));
    if (part) queueUpdate(part, row, partKey(part) !== partKey(row));
    else next.push(row);
  }
  // 3. Same identity whose shape changed.
  left = next;
  next = [];
  for (const row of left) {
    const part = byKey.get(partKey(row));
    if (part && !matched.has(part.id)) queueUpdate(part, row, false);
    else next.push(row);
  }
  // 4. Renamed in Onshape: the same Part Studio and partId under another name.
  const placeOf = (p: { sourceDid: string | null; sourceEid: string | null; onshapePartId: string | null }) => [p.sourceDid, p.sourceEid, p.onshapePartId].join("|");
  left = next;
  next = [];
  for (const row of left) {
    const part = synced
      .filter((p) => !matched.has(p.id) && placeOf(p) === placeOf(row) && p.onshapeName !== row.onshapeName)
      .filter((p) => p.pushedName === row.onshapeName || p.classification !== "cots" || !otherItem(p.onshapeName, row.onshapeName))
      .sort((a, b) => standing(b) - standing(a))[0];
    const pushed = !!part?.pushedName && part.pushedName === row.onshapeName;
    if (part && (pushed || sameShape(part, row) || shapeUnknown(part, row))) queueUpdate(part, row, false, pushed ? "pushed" : "hand");
    else next.push(row);
  }
  // 5. Re-keyed parts: same Onshape name, identity changed. Not one that left CAD (step 2 took those
  // with this shape): a new part starts as new, without a deleted one's status and counts (Harel,
  // 2026-12-25). A dismissed part is still in CAD.
  for (const row of next) {
    const part = candidates(row).find((p) => p.removedFromCadAt === null || p.dismissedAt);
    if (part) queueUpdate(part, row, true);
    else plan.insert.push(row);
  }

  for (const p of synced) {
    if (!matched.has(p.id) && p.removedFromCadAt === null) plan.remove.push(p.id);
  }
  return plan;
}

// CAD raised the quantity of an in-house part the shop had already finished (2 → 4): the part
// must not stay In Stock as if all 4 were made. Returns the extra changes for the sync to apply:
// the old quantity as made on each of its machines (so the status derives to the first process
// with 2/4 done), or Secondary Production when it has no machine, and a note on the card saying
// how many more to make. A part finished through its counters needs no counter change: with the
// new quantity they already read as unfinished. A part released to fab is counted against the
// quantity it was released at until it is released again, so it stays finished and only gets the
// note (Harel, 2026-12-16). A bought part that is In Stock gets the note; one whose item can't cover the
// rest goes back to the Order List for it (parts/orderRest.ts, Harel 2026-12-29). One still on its way
// gets nothing here: its rest is ordered when it arrives (parts/apply.ts, Harel 2026-12-31).
// Null when nothing needs protecting.
export function moreToMake(
  part: StatusInput & { note: string | null },
  changes: PartChanges,
): PartChanges | null {
  const newQty = changes.quantity;
  if (part.classification === "cots") {
    // Still waiting for its QA it has arrived all the same.
    if (newQty === undefined || newQty <= part.quantity || orderStatus(part) !== COTS_IN_STOCK) return null;
    const more = `CAD quantity ${part.quantity} → ${newQty}: ${newQty - part.quantity} more needed.`;
    return { note: part.note ? `${part.note}\n${more}` : more };
  }
  const lock = releasedQuantityOf(part);
  const made = lock ?? part.quantity;
  if (part.classification !== "inhouse" || newQty === undefined || newQty <= part.quantity || newQty <= made || !isDone(part)) return null;
  const extra = newQty - made;
  const line = `CAD quantity ${part.quantity} → ${newQty}: ${extra} more to make (${made} already made${lock !== null ? "; release it again to count them" : ""}).`;
  const out: PartChanges = { note: part.note ? `${part.note}\n${line}` : line };
  if (hasProgress(part) || lock !== null) return out;
  const process1 = changes.process1 !== undefined ? changes.process1 : part.process1;
  const added = part.addedProcesses.length ? part.addedProcesses.length : changes.process2 ? 1 : 0;
  if (!process1 && !added) return { ...out, status: "Secondary Production" };
  if (process1) out.doneProcess1 = part.quantity;
  if (added) out.addedDone = Array.from({ length: added }, () => part.quantity);
  return out;
}
