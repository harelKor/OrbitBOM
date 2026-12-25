import { createHash } from "node:crypto";
import type { schema } from "@/db";
import { studioPath } from "@/lib/onshape/parts";
import { shapeChanged } from "./shapeChanged";

type Part = typeof schema.parts.$inferSelect;

// What a part's files are made from: with `fab`, the state it was released to fab at when it is
// locked there (plan/fab-version-lock.md), else the part as the BOM has it.
export function madeFrom(part: Part, fab: boolean) {
  const lock = fab && part.releasedSnapshot?.studio && part.releasedSnapshot.onshapePartId ? part.releasedSnapshot : null;
  const studio = lock ? lock.studio! : studioPath(part);
  if (!studio) return null;
  const onshapePartId = lock ? lock.onshapePartId! : part.onshapePartId!;
  const flatPartId = lock ? lock.flatPartId : (part.geometry?.sheetMetal?.flatPartId ?? null);
  // The name its files are stored under. A version or microversion never changes, so the Part
  // Studio and the part in it name the exact shape. The part's picture doesn't: it is redrawn a
  // while after a BOM update, or not at all, and the shop was handed the old file until then
  // (2026-12-25). A workspace does change: there, everything known about the part's state.
  const frozen = !/^d\/[^/]+\/w\//.test(studio);
  const picture = lock ? lock.thumbnailRev : part.thumbnailRev;
  const sig = lock ? lock.shapeSig : part.shapeSig;
  const named = frozen || !!picture || !!sig;
  const state = [studio, onshapePartId, flatPartId ?? "", ...(frozen ? [] : [picture ?? "", sig ?? "", part.versionRowId ?? ""])].join("|");
  return { lock, studio, onshapePartId, flatPartId, rev: named ? `s${createHash("sha1").update(state).digest("hex").slice(0, 20)}` : null };
}

// Whether the part the shop makes is another shape than the BOM's now. Without both fingerprints,
// any newer state counts as one.
export function lockMoved(part: Pick<Part, "releasedSnapshot" | "releasedRowId" | "versionRowId" | "shapeSig">): boolean {
  const was = part.releasedSnapshot;
  if (!was?.studio) return false;
  return was.shapeSig && part.shapeSig ? shapeChanged(was.shapeSig, part.shapeSig) : part.releasedRowId !== part.versionRowId;
}
