import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { inIds } from "@/db/ids";
import { batchChangedSince, movedSince, type LockState } from "./stale";

const { groupMembers, parts, partReleases, partVersions, qaChecks } = schema;

// Per batch, the parts that changed for the shop after its file was made (`since`): a part's shape or
// amount, a part sent back by QA since, and with `kept` (the batch's parts when the file came in) a
// part that joined or left it. Batches with no file aren't asked about.
export async function partsMovedSince(files: { groupId: string; since: Date; kept?: readonly string[] | null }[]): Promise<(groupId: string, since: Date, kept?: readonly string[] | null) => string[]> {
  const ids = [...new Set(files.map((f) => f.groupId))];
  const rows = ids.length
    ? await db
        .select({ groupId: groupMembers.groupId, id: parts.id, name: parts.displayName, onshapeName: parts.onshapeName, rowId: parts.releasedRowId, lock: parts.releasedSnapshot })
        .from(groupMembers)
        .innerJoin(parts, eq(parts.id, groupMembers.partId))
        .where(and(inArray(groupMembers.groupId, ids), isNull(parts.removedFromCadAt)))
    : [];
  const oldest = new Map(ids.map((id) => [id, Math.min(...files.filter((f) => f.groupId === id).map((f) => f.since.getTime()))]));
  // Usually none: only parts locked after the file are looked up.
  const later = [...new Set(rows.filter((r) => r.lock && new Date(r.lock.at).getTime() > oldest.get(r.groupId)!).map((r) => r.id))];
  const memberIds = [...new Set(rows.map((r) => r.id))];
  // Parts that left a batch since its file: their names, looked up only when there are some.
  const leftIds = [...new Set(files.flatMap((f) => (f.kept ?? []).filter((id) => !rows.some((r) => r.groupId === f.groupId && r.id === id))))];
  const [releases, newestQa, leftRows] = await Promise.all([
    later.length
      ? db
          .select({ partId: partReleases.partId, at: partReleases.at, rowId: partReleases.rowId, snapshot: partVersions.snapshot })
          .from(partReleases)
          .leftJoin(partVersions, eq(partVersions.id, partReleases.rowId))
          .where(inArray(partReleases.partId, later))
      : [],
    // Each part's newest QA: a failed one is a part sent back to be made again, until it's approved.
    memberIds.length
      ? db.selectDistinctOn([qaChecks.partId], { partId: qaChecks.partId, at: qaChecks.createdAt, outcome: qaChecks.outcome }).from(qaChecks).where(inIds(qaChecks.partId, memberIds)).orderBy(qaChecks.partId, desc(qaChecks.createdAt))
      : [],
    leftIds.length ? db.select({ id: parts.id, name: parts.displayName, onshapeName: parts.onshapeName }).from(parts).where(inIds(parts.id, leftIds)) : [],
  ]);
  const byPart = new Map<string, (LockState & { at: Date })[]>();
  for (const r of releases) byPart.set(r.partId, [...(byPart.get(r.partId) ?? []), { at: r.at, rowId: r.rowId, sig: r.snapshot?.sig ?? null, quantity: r.snapshot?.quantity ?? null }]);
  const sentBackAt = new Map(newestQa.filter((q) => q.outcome !== "approved").map((q) => [q.partId, q.at]));
  const nameOf = new Map([...leftRows, ...rows].map((r) => [r.id, r.name ?? r.onshapeName ?? "a part"]));
  return (groupId, since, kept = null) => {
    const mine = rows.filter((r) => r.groupId === groupId);
    const moved = mine.filter((r) => movedSince(r.lock && { at: r.lock.at, rowId: r.rowId, sig: r.lock.shapeSig, quantity: r.lock.quantity }, byPart.get(r.id) ?? [], since)).map((r) => r.id);
    const changed = batchChangedSince(since, mine.map((r) => r.id), kept, sentBackAt);
    return [...new Set([...moved, ...changed])].map((id) => nameOf.get(id) ?? "a part");
  };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// The batch's parts when its G-code came in, kept in its `layout_data` beside the file's key (so an
// older record is never read for a newer file): a part that joins or leaves later makes it out of date.
export type GcodeParts = { key: string; parts: string[] };
export async function keepGcodeParts(tx: Tx, groupId: string, key: string) {
  const now = await tx.select({ id: parts.id }).from(groupMembers).innerJoin(parts, eq(parts.id, groupMembers.partId)).where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
  const gcode: GcodeParts = { key, parts: now.map((p) => p.id) };
  await tx
    .update(schema.partGroups)
    .set({ layoutData: sql`coalesce(${schema.partGroups.layoutData}, '{}'::jsonb) || jsonb_build_object('gcode', ${JSON.stringify(gcode)}::jsonb)` })
    .where(eq(schema.partGroups.id, groupId));
}
// The G-code removed: so is what it was made for (an empty layout_data goes back to none).
export async function forgetGcodeParts(groupId: string) {
  await db
    .update(schema.partGroups)
    .set({ layoutData: sql`nullif(coalesce(${schema.partGroups.layoutData}, '{}'::jsonb) - 'gcode', '{}'::jsonb)` })
    .where(eq(schema.partGroups.id, groupId));
}
// Read in SQL: `layout_data` can hold thousands of placements.
export const gcodePartsOf = sql<GcodeParts | null>`${schema.partGroups.layoutData} -> 'gcode'`;
