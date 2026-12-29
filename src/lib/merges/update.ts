import "server-only";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { lockBatches } from "@/lib/fab/batchTimes";
import { applyEachPartChanges } from "@/lib/parts/apply";
import type { PartChanges } from "@/lib/parts/changes";
import { applyMemberChanges } from "@/lib/parts/runOut";
import { isUuid } from "@/lib/uuid";
import { fanOutEdit } from "./merge";

const { mergeMembers: members, merges, parts } = schema;
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// A merged row's parts, in the order its edits are spread over them.
export async function mergeMembers(mergeId: string, exec: Exec = db) {
  if (!isUuid(mergeId)) return [];
  const rows = await exec
    .select({ part: parts })
    .from(members)
    .innerJoin(parts, eq(parts.id, members.partId))
    .where(eq(members.mergeId, mergeId))
    .orderBy(asc(parts.onshapeName), asc(parts.id));
  return rows.map((r) => r.part);
}

// Saves an edit of a merged row on its members.
export async function updateMerged(mergeId: string, changes: PartChanges, memberId: string): Promise<{ error?: string; message?: string }> {
  const merge = { id: mergeId, name: "" };
  // A counted piece (Process 1 or an added process) goes to one of the members, not to each (BOM-5).
  // Read with the members locked, or of two people counting at once one lost their piece.
  if (changes.add || changes.addAt) {
    return db.transaction(async (tx) => {
      const ids = (await mergeMembers(mergeId, tx)).map((m) => m.id);
      if (!ids.length) return { error: "Unknown merged part." };
      await lockBatches(tx, ids); // before the parts, as every part edit does
      await tx.select({ id: parts.id }).from(parts).where(inArray(parts.id, ids)).orderBy(asc(parts.id)).for("update");
      const rows = await mergeMembers(mergeId, tx);
      const { perMember } = fanOutEdit(merge, rows, changes);
      await applyEachPartChanges(perMember, { memberId, via: "ui", tx });
      return {};
    });
  }
  const rows = await mergeMembers(mergeId);
  if (!rows.length) return { error: "Unknown merged part." };
  const { rename, perMember } = fanOutEdit(merge, rows, changes);
  if (rename !== undefined) {
    if (!rename) return { error: "A merged part needs a name." };
    await db.update(merges).set({ name: rename }).where(eq(merges.id, mergeId));
  }
  return applyMemberChanges(perMember, memberId);
}
