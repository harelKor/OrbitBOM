import "server-only";
import { applyEachPartChanges } from "./apply";
import type { Plan } from "./changes";

// Dismiss (Harel, 2026-12-23): of two parts with one part number, the one that isn't used. It is
// hidden the way a part gone from CAD is (removed_from_cad_at), so no list, count, need or batch
// takes it, and dismissed_at keeps Update BOM from bringing it back (sync/merge.ts). Its status,
// notes and counts stay for "Use again". Both fields go in part_history, so it can be undone.
export async function dismissPart(partId: string, on: boolean, memberId: string): Promise<boolean> {
  const now = new Date();
  const { changed } = await applyEachPartChanges([{ id: partId, changes: {} }], {
    memberId,
    via: "ui",
    receive: false,
    onlyIf: (row) => !row.isManual && (on ? !row.removedFromCadAt : !!row.dismissedAt),
    plan: (row) => {
      const set = { dismissedAt: on ? now : null, removedFromCadAt: on ? now : null };
      return {
        set: set as Plan["set"],
        history: (["dismissedAt", "removedFromCadAt"] as const).map((field) => ({ field, oldValue: row[field], newValue: set[field] })),
      };
    },
  });
  return changed > 0;
}
