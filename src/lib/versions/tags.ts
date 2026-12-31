import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { VersionRef } from "@/db/schema";
import { cached, cachedQuery } from "@/lib/data/cache";
import { leftOnOrder } from "@/lib/parts/onOrder";
import { SAME_SHAPE } from "./detect";
import { heldParts } from "./history";
import { versionLabel } from "./label";

const { members, parts, partVersions, systemVersions } = schema;

export type PartVersionTag = { seq: number; label: string; name: string | null; at: string | null; by: string | null };

// Why a part is Outdated and the update it missed: a change in a draft whose other parts were
// committed one at a time (`key`, committed from the draft), or a newer committed state a
// Revert held it back from.
export type OutdatedTag = { key?: string; missed: PartVersionTag | null };

// What the part cards' Up to date / Outdated tags show (plan/system-versioning.md §7). A
// database read only.
export type VersionTags = {
  systemId: string;
  parts: Record<string, PartVersionTag>;
  outdated: Record<string, OutdatedTag>;
  draft: { id: string; detectedAt: string } | null;
  // The system's version, which every Up to date part shows, and its latest one when a Revert
  // put it behind (Back to latest).
  current: PartVersionTag | null;
  latest: (PartVersionTag & { id: string }) | null;
  // What the newest update added or changed, for "This update left…" (Harel, 2026-12-31). Null on a
  // system's first version, where that is every part.
  // `onOrder`: bought parts it removed that are still on their way, to receive or cancel in Orders.
  update: { label: string; partIds: string[]; onOrder: number } | null;
};

type VersionRow = { seq: number | null; onshapeRef: VersionRef | null; name: string | null; at: Date | null; by: string | null };
const tag = (r: VersionRow): PartVersionTag => ({
  seq: r.seq ?? 0,
  label: versionLabel(r),
  name: r.name,
  at: r.at?.toISOString() ?? null,
  by: r.by,
});
const versionCols = { id: systemVersions.id, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, name: systemVersions.name, at: systemVersions.committedAt, by: members.name };

// Every read is kept until a version, or for the parts' own places a part, changes: every system page
// view and save shows these, and they were most of Supabase's traffic (43% of 21 Dec 2026's
// 967 MB). Every write of a part_versions row also writes its system_versions row in the same
// transaction (commit, deleteVersion), so that table's counter covers both.
export async function loadVersionTags(systemId: string): Promise<VersionTags> {
  const [versions, places, [draft], held, [system]] = await Promise.all([
    // The committed versions, newest first.
    cachedQuery(
      db
        .select(versionCols)
        .from(systemVersions)
        .leftJoin(members, eq(members.id, systemVersions.committedBy))
        .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
        .orderBy(desc(systemVersions.seq)),
      ["system_versions", "members"],
    ),
    // Which version each part is at, as one row per version: a version's own columns repeated on
    // every part's row were the biggest part of this read.
    cachedQuery(
      db
        .select({ versionId: partVersions.versionId, partIds: sql<string[]>`array_agg(${parts.id})` })
        .from(parts)
        .innerJoin(partVersions, eq(partVersions.id, parts.versionRowId))
        .where(eq(parts.systemId, systemId))
        .groupBy(partVersions.versionId),
      ["parts", "system_versions"],
    ),
    cachedQuery(
      db
        .select({ id: systemVersions.id, detectedAt: systemVersions.detectedAt, partialVersionId: systemVersions.partialVersionId, changes: systemVersions.changes })
        .from(systemVersions)
        .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "draft"))),
      ["system_versions"],
    ),
    cached(`held-parts:${systemId}`, ["parts", "system_versions"], async () => [...(await heldParts(db, systemId))].map(([partId, row]) => ({ partId, versionId: row.versionId }))),
    cachedQuery(db.select({ currentVersionId: schema.systems.currentVersionId }).from(schema.systems).where(eq(schema.systems.id, systemId)), ["systems"]),
  ]);
  const latest = versions[0];
  // Not the versions a check commits by itself, where no part changed.
  const last = versions.find((v) => v.name !== SAME_SHAPE);
  const first = versions.findLast((v) => v.seq !== 0);
  const [touched] = last && last !== first && last.seq !== 0 ? await cachedQuery(db.select({ changes: systemVersions.changes }).from(systemVersions).where(eq(systemVersions.id, last.id)), ["system_versions"]) : [];
  const updated = (touched?.changes ?? []).flatMap((c) => (c.partId && c.change !== "removed" ? [c.partId] : []));
  const removed = (touched?.changes ?? []).flatMap((c) => (c.partId && c.change === "removed" ? [c.partId] : []));
  const onOrder = removed.length ? (await cachedQuery(db.select({ id: parts.id }).from(parts).where(and(inArray(parts.id, removed), leftOnOrder())), ["parts"])).length : 0;
  const currentId = system?.currentVersionId ?? latest?.id ?? null;
  const byId = new Map(versions.map((v) => [v.id, tag(v)]));

  const outdated: Record<string, OutdatedTag> = {};
  for (const { partId, versionId } of held) outdated[partId] = { missed: byId.get(versionId) ?? null };
  if (draft?.partialVersionId) {
    for (const c of draft.changes) if (c.partId) outdated[c.partId] = { key: c.key, missed: byId.get(draft.partialVersionId) ?? null };
  }
  return {
    systemId,
    parts: Object.fromEntries(
      places.flatMap((p) => {
        const at = byId.get(p.versionId);
        return at ? p.partIds.map((id) => [id, at] as const) : [];
      }),
    ),
    outdated,
    draft: draft ? { id: draft.id, detectedAt: draft.detectedAt.toISOString() } : null,
    current: currentId ? (byId.get(currentId) ?? null) : null,
    latest: latest && latest.id !== currentId ? { ...tag(latest), id: latest.id } : null,
    update: last && (updated.length || onOrder) ? { label: versionLabel(last), partIds: updated, onOrder } : null,
  };
}
