import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { movedSince, type LockState } from "./stale";

const { groupMembers, parts, partReleases, partVersions } = schema;

// Per batch, the parts that changed for the shop after its file was made (`since`). Batches with no
// file aren't asked about.
export async function partsMovedSince(files: { groupId: string; since: Date }[]): Promise<(groupId: string, since: Date) => string[]> {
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
  const releases = later.length
    ? await db
        .select({ partId: partReleases.partId, at: partReleases.at, rowId: partReleases.rowId, snapshot: partVersions.snapshot })
        .from(partReleases)
        .leftJoin(partVersions, eq(partVersions.id, partReleases.rowId))
        .where(inArray(partReleases.partId, later))
    : [];
  const byPart = new Map<string, (LockState & { at: Date })[]>();
  for (const r of releases) byPart.set(r.partId, [...(byPart.get(r.partId) ?? []), { at: r.at, rowId: r.rowId, sig: r.snapshot?.sig ?? null, quantity: r.snapshot?.quantity ?? null }]);
  return (groupId, since) =>
    rows
      .filter((r) => r.groupId === groupId && movedSince(r.lock && { at: r.lock.at, rowId: r.rowId, sig: r.lock.shapeSig, quantity: r.lock.quantity }, byPart.get(r.id) ?? [], since))
      .map((r) => r.name ?? r.onshapeName ?? "a part");
}
