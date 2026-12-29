import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ReleasedSnapshot } from "@/db/schema";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { deleteObject } from "@/lib/storage/r2";
import { isCotsProcess, isDone, processesOf, statusQuantity } from "@/lib/status";
import { versionLabel } from "./label";
import { shapeChanged } from "./shapeChanged";
import { frozenStudio } from "./studio";
import { resetDrawingLock } from "@/lib/drawing/lockDb";

const { parts, partHistory, partReleases, partVersions, systems, systemVersions } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof parts.$inferSelect;

// The statuses that send a made part to fab (plan/fab-version-lock.md §2): moving into one locks
// the part's state for To Fab.
export const RELEASE_STATUSES = ["Released", "Reproduction", "Secondary Production"];

export const isReleaseMove = (before: Part, after: Part) =>
  after.classification !== "cots" && !!after.designState && RELEASE_STATUSES.includes(after.designState) && after.designState !== before.designState;

// Locks the part's current state (`after`, already saved) as the one To Fab shows, and records
// the release on its version history. Returns what it set: with a `batchId` the caller keeps it in
// part_history, so undoing the release brings the lock before it back.
export async function lockRelease(tx: Tx, after: Part, ctx: { memberId: string | null; batchId?: string; status?: string; via?: FabUpdateVia; madeBefore?: number }) {
  const status = ctx.status ?? after.designState ?? "Released";
  const [row] = after.versionRowId
    ? await tx
        .select({ versionId: partVersions.versionId, snapshot: partVersions.snapshot, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, name: systemVersions.name })
        .from(partVersions)
        .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
        .where(eq(partVersions.id, after.versionRowId))
    : [];
  const [system] = after.systemId ? await tx.select({ docMicroversions: systems.docMicroversions }).from(systems).where(eq(systems.id, after.systemId)) : [];
  const snapshot: ReleasedSnapshot = {
    name: after.displayName ?? after.onshapeName,
    quantity: after.quantity,
    material: after.material,
    thumbnailRev: after.thumbnailRev,
    shapeSig: after.shapeSig,
    studio: row?.snapshot.studio ?? frozenStudio(after, system?.docMicroversions ?? {}),
    onshapePartId: after.onshapePartId,
    flatPartId: after.geometry?.sheetMetal?.flatPartId ?? null,
    versionLabel: row ? versionLabel(row) : null,
    versionName: row?.name ?? null,
    status,
    at: new Date().toISOString(),
    ...(ctx.madeBefore && { madeBefore: ctx.madeBefore }),
  };
  const lock = { releasedVersionId: row?.versionId ?? null, releasedRowId: after.versionRowId, releasedSnapshot: snapshot };
  await tx.update(parts).set(lock).where(eq(parts.id, after.id));
  // The picture of the state it was locked at before is only for To Fab. An undo may bring that lock
  // back, so it goes at the release after this one.
  const was = after.releasedSnapshot?.thumbnailRev;
  const [last] = await tx
    .select({ old: partHistory.oldValue })
    .from(partHistory)
    .where(and(eq(partHistory.partId, after.id), eq(partHistory.field, "releasedSnapshot")))
    .orderBy(desc(partHistory.at))
    .limit(1);
  const older = (last?.old as ReleasedSnapshot | null | undefined)?.thumbnailRev;
  const kept = [after.thumbnailRev, ctx.batchId ? was : null];
  for (const rev of new Set([older, was])) if (rev && !kept.includes(rev)) await deleteObject(thumbKey(after.id, rev)).catch(() => {});
  // The drawing as it is now is the one the shop prints: locked, any unlock and flag cleared.
  await resetDrawingLock(tx, after.id);
  await tx.insert(partReleases).values({ partId: after.id, versionId: row?.versionId ?? null, rowId: after.versionRowId, status, memberId: ctx.memberId, batchId: ctx.batchId, via: ctx.via ?? null });
  return lock;
}

// A finished part CAD wants more of, released again: how many pieces are made and stay counted, so
// only the rest is made (4 of 6, still Released). 0: it starts over. `good`: a member said the pieces
// of the old shape are still good; otherwise a new shape starts over.
export function madeBefore(part: Part, good = false): number {
  if (part.classification === "cots" || part.classification === "external" || !part.releasedSnapshot || !isDone(part)) return 0;
  // A bought Process 1 has its order to go through first; a process with no machine counts nothing.
  if (isCotsProcess(part) || processesOf(part).some((p) => !p.machine)) return 0;
  if (!good && shapeChanged(part.releasedSnapshot.shapeSig, part.shapeSig)) return 0;
  const made = statusQuantity(part);
  return part.quantity > made ? made : 0;
}

// Where an "Update fab version" was pressed: on Shop Fab itself, or anywhere else (a BOM card or
// part window). Shop Fab tells its members about the second kind (Harel, 2026-12-22).
export type FabUpdateVia = "shop_fab" | "bom";

// To Fab's red Changed tag: the BOM's latest committed state differs from what was released, in
// shape or quantity.
export function fabChanged(p: Pick<Part, "releasedSnapshot" | "shapeSig" | "quantity">): boolean {
  const s = p.releasedSnapshot;
  if (!s) return false;
  return s.quantity !== p.quantity || shapeChanged(s.shapeSig, p.shapeSig);
}
