import "server-only";
import { and, count, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DrawingEdits } from "@/db/schema";
import { revWithViews, STALE } from "./remake";

const { partDrawings, partVersions } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A part's picture got a new name for the same shape: its drawing (and the views on it) follow, or
// it would say "the part changed in Onshape". `old` null: the part's first picture. A first sync
// makes the drawings before anyone's browser has drawn the pictures, so the drawing has no name to
// compare either; it follows only while the part has had no other version (a later one may be a new
// shape the drawing never saw).
export async function drawingFollowsPicture(tx: Tx, partId: string, old: string | null, rev: string) {
  if (old === null) {
    const [{ n }] = await tx.select({ n: count() }).from(partVersions).where(eq(partVersions.partId, partId));
    if (n > 1) return;
  }
  // (Also one with an older view on it, remake.ts STALE.)
  const at = and(eq(partDrawings.partId, partId), old === null ? isNull(partDrawings.rev) : inArray(partDrawings.rev, [old, old + STALE]));
  const [row] = await tx.select({ edits: partDrawings.edits }).from(partDrawings).where(at).for("update");
  if (!row) return;
  const edits = renamed(row.edits, old, rev);
  await tx.update(partDrawings).set({ rev: revWithViews(rev, edits.extra), edits }).where(at);
}

function renamed(edits: DrawingEdits, old: string | null, rev: string): DrawingEdits {
  if (!edits.extra?.length) return edits;
  const move = <T extends { rev?: string | null }>(v: T | undefined) => (v && (v.rev ?? null) === old ? { ...v, rev } : v);
  return { ...edits, extra: edits.extra.map((x) => ({ ...x, ...(x.pic ? { pic: move(x.pic) } : {}), ...(x.sec ? { sec: move(x.sec) } : {}), ...(x.out ? { out: move(x.out) } : {}) })) };
}
