// Whether a drawing is out of date (what the printed sheet says about it: printed.ts). Pure.
//
// A drawing is judged against the shape the shop makes (Harel, 2026-12-31): a released part whose fab
// lock is still at an older shape than CAD's newest is cut at the lock (versions/madeFrom.ts), so its
// drawing is right while it shows the lock's shape, and out of date once it shows another. With no
// lock, or a lock at CAD's own shape, it's the part's picture as before: a picture renamed for the same
// shape takes its drawing along (rev.ts) but not the lock's copy of the name.

import type { ReleasedSnapshot } from "@/db/schema";
import type { StatusInput } from "@/lib/status";
import { lockMoved } from "@/lib/versions/madeFrom";
import { isReleased } from "./lock";

type ShopPart = StatusInput & {
  thumbnailRev: string | null;
  releasedSnapshot: ReleasedSnapshot | null;
  releasedRowId: string | null;
  versionRowId: string | null;
  shapeSig: string | null;
};

// The picture (parts.thumbnailRev) of the shape the shop makes; null: nothing to tell by.
export function shopPicture(part: ShopPart): string | null {
  const lock = part.releasedSnapshot;
  return isReleased(part) && lock?.thumbnailRev && lockMoved(part) ? lock.thumbnailRev : part.thumbnailRev;
}

// `rev`: the drawing's, with remake.ts's mark for an older view on it (which is out of date too).
export function outdatedDrawing(rev: string | null, part: ShopPart): boolean {
  const at = shopPicture(part);
  return !!at && rev !== at;
}
