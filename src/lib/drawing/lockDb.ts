import "server-only";
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DrawingEdits } from "@/db/schema";
import { processMachines } from "@/lib/status";
import { addedViews } from "./addedViews";
import { checksLeft } from "./checks";
import { keepNewer, revWithViews } from "./remake";
import { canEditDrawing, drawingState, isReleased, relocked, savedWhileOpen, seen, unlocked } from "./lock";

// Drawings locked at release (plan/drawing-lock.md): every write to a part's drawing goes through
// here or checks `drawingWriteDenied`. The part row is locked before the drawing row, as a release
// does (applyPartChanges → lockRelease), so a save can't slip past a release happening at once.

const { parts, partDrawings } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;
type Who = { id: string; name: string | null };

export const LOCKED_MESSAGE = "This part is released, so its drawing is locked. Unlock it to edit (admins and CAD).";

async function rowsFor(tx: Tx, partId: string) {
  const [part] = await tx.select().from(parts).where(eq(parts.id, partId)).for("update");
  if (!part) return null;
  const [drawing] = await tx.select().from(partDrawings).where(eq(partDrawings.partId, partId)).for("update");
  const released = isReleased(part);
  return { part, drawing: drawing ?? null, released, state: drawingState(released, drawing?.lock) };
}

export const MADE_AGAIN = "This drawing was made again from the changed part while you had it open, so your changes would land in the wrong places. Close it, open it again and redo them.";

// What the drawing shows of its part, as a short name: edits are kept against it, so a save made on
// another one is refused. Where the part stands in its Part Studio, which reader read it and what only its checklist reads don't count.
export function madeOf(part: typeof partDrawings.$inferSelect.part): string {
  const said = JSON.stringify(part, (k, v) => (k === "reader" || k === "sizesOff" || k === "axes" || k === "sharp" ? undefined : v));
  return createHash("sha256").update(said).digest("hex").slice(0, 16);
}

// Two people with one drawing open: the second Save would wipe the first one's edits (Harel, 2026-12-31).
export const CHANGED_MEANWHILE = "This drawing changed meanwhile. Reload to see it.";

// The editor's Save and MCP edit_drawing. Refused while locked; after an unlock, flags the change.
// `made`: the drawing the edits were made on (`madeOf`). `at`: when the row was saved as the editor
// loaded it (`savedAt`), checked under the row's lock; MCP sends none, as it reads the drawing first.
// `savedAt` back: what the editor sends with its next save.
export async function saveDrawingEdits(partId: string, sent: DrawingEdits, memberId: string | null, made?: string | null, at?: string | null): Promise<{ error?: string; status?: number; savedAt?: string }> {
  return db.transaction(async (tx) => {
    const r = await rowsFor(tx, partId);
    if (!r?.drawing) return { error: "This part has no drawing yet.", status: 404 };
    if (!canEditDrawing(r.state)) return { error: LOCKED_MESSAGE, status: 409 };
    if (made && made !== madeOf(r.drawing.part)) return { error: MADE_AGAIN, status: 409 };
    if (at && savedSince(r.drawing.updatedAt, at)) return { error: CHANGED_MEANWHILE, status: 409 };
    const edits = keepNewer(r.drawing.rev, r.drawing.edits.extra, sent);
    // Always later than the save it follows, or one in the same millisecond would pass for it.
    const now = new Date(Math.max(Date.now(), r.drawing.updatedAt.getTime() + 1));
    const lock = r.state === "open" ? savedWhileOpen(r.drawing.lock, !!r.drawing.released, now.toISOString()) : r.drawing.lock;
    await tx.update(partDrawings).set({ edits, rev: revWithViews(r.drawing.rev, edits.extra), lock, checksLeft: checksLeft(r.drawing.part, edits, processMachines(r.part), await addedViews(partId, edits)), updatedBy: memberId, updatedAt: now }).where(eq(partDrawings.partId, partId));
    return { savedAt: now.toISOString() };
  });
}

// Saved after `at` (an ISO time): to the millisecond, as JavaScript reads the row both times.
export const savedSince = (updatedAt: Date, at: string) => updatedAt.getTime() !== Date.parse(at);

// Regenerate, Delete, an added view's picture: refused while the drawing is locked.
export async function drawingWriteDenied(partId: string, exec: Exec = db): Promise<string | null> {
  const [row] = await exec
    .select({ part: parts, lock: partDrawings.lock })
    .from(parts)
    .leftJoin(partDrawings, eq(partDrawings.partId, parts.id))
    .where(eq(parts.id, partId));
  if (!row) return null;
  return drawingState(isReleased(row.part), row.lock) === "locked" ? LOCKED_MESSAGE : null;
}

// Unlock to edit (admins and CAD, with a reason): the drawing as it is stays the shop's.
export async function unlockDrawing(partId: string, who: Who, reason: string): Promise<{ error?: string }> {
  const why = reason.trim().slice(0, 300);
  if (!why) return { error: "Say why it's being unlocked." };
  return db.transaction(async (tx) => {
    const r = await rowsFor(tx, partId);
    if (!r?.drawing) return { error: "This part has no drawing yet." };
    if (r.state !== "locked") return {};
    const next = unlocked(r.drawing, who, why, new Date().toISOString());
    await tx.update(partDrawings).set(next).where(eq(partDrawings.partId, partId));
    return {};
  });
}

// Lock again: the drawing as it is now is the one the shop prints.
export async function relockDrawing(partId: string): Promise<{ error?: string }> {
  return db.transaction(async (tx) => {
    const r = await rowsFor(tx, partId);
    if (!r?.drawing) return { error: "This part has no drawing yet." };
    if (r.state !== "open") return {};
    await tx.update(partDrawings).set({ released: null, lock: relocked(r.drawing.lock) }).where(eq(partDrawings.partId, partId));
    return {};
  });
}

// Got it: the shop has seen the change made at `changedAt`.
export async function seeDrawingChange(partId: string, memberId: string, changedAt?: string): Promise<{ error?: string }> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({ lock: partDrawings.lock }).from(partDrawings).where(eq(partDrawings.partId, partId)).for("update");
    if (!row) return { error: "This part has no drawing yet." };
    await tx.update(partDrawings).set({ lock: seen(row.lock, memberId, new Date().toISOString(), changedAt) }).where(eq(partDrawings.partId, partId));
    return {};
  });
}

// A release (lockRelease): the drawing as it is now is the released one, locked, nothing flagged.
export async function resetDrawingLock(tx: Tx, partId: string) {
  await tx.update(partDrawings).set({ released: null, lock: null }).where(eq(partDrawings.partId, partId));
}

// Make drawings / Regenerate: which of these parts' drawings are locked. A drawing first made for a
// part already released starts unlocked ("Made after release"), so CAD can tidy it.
export function lockedDrawings(rows: { part: typeof parts.$inferSelect; lock: typeof partDrawings.$inferSelect.lock | null; hasDrawing: boolean }[]) {
  return new Set(rows.filter((r) => r.hasDrawing && drawingState(isReleased(r.part), r.lock) === "locked").map((r) => r.part.id));
}
