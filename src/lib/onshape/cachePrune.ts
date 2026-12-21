import "server-only";
import { and, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const { onshapeCache } = schema;

// onshape_cache rows that answer for one fixed Part Studio revision: its parts list
// (partsList.ts), its parts' shape fingerprints (versions/shape.ts) and its element revisions
// (studioRevs.ts). A newer revision gets new rows, so the old ones only pile up all season; one
// still in use after the prune costs a single call to read again (audit 2026-12-20 Q6).
// Everything else (robot-model:, cad-draft:, doc-versions:, version-name:, pictures:,
// default-workspace:, metadata:...) is the current state of something and is never pruned here.
export const PRUNED_PREFIXES = ["parts-list:", "shape-sigs:", "element-revs:"] as const;
export const PRUNE_AFTER_DAYS = 90;

// The daily keep-alive's prune: how many rows went.
export async function pruneOnshapeCache(days = PRUNE_AFTER_DAYS) {
  const res = await db
    .delete(onshapeCache)
    .where(
      and(
        // starts_with, not LIKE: the keys hold no wildcards to escape, and it says what it means.
        or(...PRUNED_PREFIXES.map((p) => sql`starts_with(${onshapeCache.key}, ${p})`)),
        lt(onshapeCache.fetchedAt, sql`now() - make_interval(days => ${days})`),
      ),
    );
  return res.rowCount ?? 0;
}
