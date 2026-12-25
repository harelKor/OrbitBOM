// Drawings locked at release (plan/drawing-lock.md, DRW-1): the rules, no database. While a part
// is released its drawing is what the shop prints, so it is read-only until CAD unlocks it; once
// unlocked, the shop keeps the copy as released until CAD locks it again or the part is released
// again, and sees "Drawing changed after release" until someone at the shop presses Got it.

import type { DrawingLock, ReleasedDrawing } from "@/db/schema";
import { computeStatus, type StatusInput } from "@/lib/status";

// Released: it has a fab lock (set at Released / Reproduction / Secondary Production and by
// Update fab version, lib/versions/release.ts) and hasn't been moved back to Not Started.
export function isReleased(part: StatusInput & { releasedSnapshot?: unknown }): boolean {
  return part.classification !== "cots" && !!part.releasedSnapshot && computeStatus(part) !== "Not Started";
}

// free: not released, edit at will. locked: released, read-only. open: released and unlocked.
export type DrawingState = "free" | "locked" | "open";
export const drawingState = (released: boolean, lock: DrawingLock | null | undefined): DrawingState =>
  !released ? "free" : lock?.unlockedAt ? "open" : "locked";

export const canEditDrawing = (state: DrawingState) => state !== "locked";

// The drawing the shop prints, downloads and checks at QA: the copy kept at unlock while the
// part is released and unlocked, else the drawing itself. `kept` says it is the kept copy.
type Copy = { rev: string | null; part: ReleasedDrawing["part"]; edits: ReleasedDrawing["edits"]; updatedAt: Date };
export function shopCopy(row: Copy & { released: ReleasedDrawing | null }, released: boolean): Copy & { kept: boolean } {
  const r = released ? row.released : null;
  return r ? { rev: r.rev, part: r.part, edits: r.edits, updatedAt: new Date(r.updatedAt), kept: true } : { rev: row.rev, part: row.part, edits: row.edits, updatedAt: row.updatedAt, kept: false };
}

// The shop's "Drawing changed after release": saved since unlocking, not yet seen, part released.
export function changeFlag(released: boolean, lock: DrawingLock | null | undefined): boolean {
  if (!released || !lock?.changedAt) return false;
  return !lock.seenAt || lock.seenAt < lock.changedAt;
}

// What the drawing's windows show of its lock.
export type LockInfo = { state: DrawingState; reason?: string; by?: string | null; at?: string; changed: boolean; changedAt?: string };
export function lockInfo(released: boolean, lock: DrawingLock | null | undefined): LockInfo {
  return {
    state: drawingState(released, lock),
    ...(lock?.reason ? { reason: lock.reason, by: lock.unlockedByName ?? null, at: lock.unlockedAt } : {}),
    changed: changeFlag(released, lock),
    ...(lock?.changedAt ? { changedAt: lock.changedAt } : {}),
  };
}

// The lock after each step. `now` is an ISO time (compared as strings: same format throughout).
export const MADE_AFTER_RELEASE = "Made after release";

// Unlock: keeps the drawing as it is for the shop (a drawing unlocked before keeps its first copy).
export function unlocked(
  row: { rev: string | null; part: ReleasedDrawing["part"]; edits: ReleasedDrawing["edits"]; updatedAt: Date; released: ReleasedDrawing | null; lock: DrawingLock | null },
  by: { id: string | null; name: string | null },
  reason: string,
  now: string,
): { released: ReleasedDrawing; lock: DrawingLock } {
  return {
    released: row.released ?? { rev: row.rev, part: row.part, edits: row.edits, updatedAt: row.updatedAt.toISOString() },
    lock: { ...dropUnlock(row.lock), unlockedAt: now, unlockedBy: by.id, unlockedByName: by.name, reason },
  };
}

// A save while unlocked: flagged for the shop only when there is a released copy it differs from
// (a drawing made after release has none: the shop already sees it as it is).
export const savedWhileOpen = (lock: DrawingLock | null, hasCopy: boolean, now: string): DrawingLock | null => (hasCopy ? { ...lock, changedAt: now } : lock);

// Lock again: the drawing as it is now becomes the one the shop prints; a change stays flagged
// until the shop has seen it, with who changed it and why.
export function relocked(lock: DrawingLock | null): DrawingLock | null {
  if (!lock || !changeFlag(true, lock)) return null;
  const { unlockedByName, reason } = lock;
  return { ...dropUnlock(lock), ...(reason ? { reason, unlockedByName } : {}) };
}

// Got it at the shop, for the change they were looking at (`changedAt`): one saved since then, while
// their window was open, stays flagged.
export function seen(lock: DrawingLock | null, by: string | null, now: string, changedAt?: string): DrawingLock | null {
  if (!lock) return lock;
  const next = { ...lock, seenAt: changedAt && changedAt < now ? changedAt : now, seenBy: by };
  return lock.unlockedAt || changeFlag(true, next) ? next : { ...dropUnlock(next) };
}

function dropUnlock(lock: DrawingLock | null | undefined): DrawingLock {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- taking the unlock fields out
  const { unlockedAt, unlockedBy, unlockedByName, reason, ...rest } = lock ?? {};
  return rest;
}
