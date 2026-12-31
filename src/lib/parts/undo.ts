import "server-only";
import { randomUUID } from "node:crypto";
import { SQL, and, asc, eq, getTableColumns, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { lockBatches } from "@/lib/fab/batchTimes";
import { undoMoves } from "@/lib/inventory/moves";
import { deleteObjects, fileKeysFor } from "@/lib/storage/cleanup";
import { deleteToTrash } from "@/lib/trash";
import { applyEachPartChanges } from "./apply";
import { orderStatus } from "@/lib/status";
import { COTS_IN_ROUTE, COTS_IN_STOCK } from "@/config/cots";
import { LOCK_FIELDS, diffPlan, type Plan } from "./changes";
import { dropQaLines } from "./qaCopy";

const { parts, partHistory, partDrawings, partFiles, inventoryMoves, systemVersions } = schema;

type Revert = { partId: string; field: string; to: unknown; from: unknown };

// The history row a manual part is added with (addManualPart): not a column.
export const CREATED = "created";

// The history row Copy setup from Robot B writes on each part it set up (twinSetup.ts): not a
// column. It names the drawing, files and QA lines it copied, so undoing the batch takes those away too.
export const COPIED_SETUP = "copiedSetup";
export type CopiedSetup = { from: string; robot: string; drawingAt?: string; files?: string[]; qa?: string[] };

// undo_batch (plan §6): put every field a batch changed back to its old value. A field that
// was changed again after the batch is left alone and reported, so an undo never overwrites
// someone's later edit. The undo is itself a new batch.
export async function planUndo(batchId: string | string[]) {
  return planUndoRows(await db.select().from(partHistory).where(inArray(partHistory.batchId, [batchId].flat())).orderBy(asc(partHistory.at)));
}

// The same for every change made in one page visit (Recent actions' Revert).
export async function planUndoVisit(visitId: string) {
  return planUndoRows(await db.select().from(partHistory).where(eq(partHistory.visitId, visitId)).orderBy(asc(partHistory.at)));
}

// A field changed several times goes back to its value before the first change, and only
// when it still holds the value of the last one.
async function planUndoRows(rows: (typeof partHistory.$inferSelect)[]) {
  if (!rows.length) return null;
  const current = await db
    .select()
    .from(parts)
    .where(inArray(parts.id, [...new Set(rows.map((r) => r.partId))]));
  const span = new Map<string, { first: (typeof rows)[number]; last: (typeof rows)[number] }>();
  for (const r of rows) {
    const k = `${r.partId}|${r.field}`;
    const s = span.get(k);
    span.set(k, { first: s?.first ?? r, last: r });
  }
  const reverts: Revert[] = [];
  const skipped: Revert[] = [];
  for (const { first, last } of span.values()) {
    const part = current.find((p) => p.id === first.partId) as Record<string, unknown> | undefined;
    // A part added by hand in the batch: undoing it moves it to Recently deleted.
    if (first.field === CREATED) {
      if (part?.isManual) reverts.push({ partId: first.partId, field: CREATED, to: null, from: null });
      continue;
    }
    if (first.field === COPIED_SETUP) {
      if (part) reverts.push({ partId: first.partId, field: COPIED_SETUP, to: null, from: first.newValue });
      continue;
    }
    if (!part || !(first.field in part)) continue;
    // What a part CAD removed still has on order (keptAmounts.ts) stays: undoing doesn't bring the part back.
    if (first.via === "sync" && first.field === "orderQty" && first.oldValue == null && part.removedFromCadAt) continue;
    if (same(first.oldValue, last.newValue)) continue;
    const entry = { partId: first.partId, field: first.field, to: first.oldValue, from: part[first.field] };
    (sameValue(first.field, part[first.field], last.newValue) ? reverts : skipped).push(entry);
  }
  // A release's fab lock goes back whole and with its status: not when the part was released or updated
  // again since, or its status is left as it is.
  const has = (list: Revert[], partId: string, field: string) => list.some((r) => r.partId === partId && r.field === field);
  const stays = (r: Revert) => LOCK_FIELDS.includes(r.field) && (has(skipped, r.partId, "releasedSnapshot") || has(skipped, r.partId, "designState"));
  return { reverts: reverts.filter((r) => !stays(r)), skipped: skipped.filter((r) => !LOCK_FIELDS.includes(r.field)), batches: [...new Set(rows.map((r) => r.batchId))] };
}

// The value an undo writes back: a field recorded as empty that can't be empty gets its default
// (no links, no fabricators, 0) instead of breaking the whole undo.
const columns = getTableColumns(parts) as Record<string, { notNull: boolean; hasDefault: boolean; default: unknown }>;
export function restorable(field: string, to: unknown) {
  // History keeps a time as its JSON text; a timestamp column takes it back as a Date.
  if (typeof to === "string" && (columns[field] as { columnType?: string } | undefined)?.columnType === "PgTimestamp") return new Date(to);
  if (to !== null && to !== undefined) return to;
  if (field === "classification") return "undefined"; // nobody has said yet, not In-house
  const col = columns[field];
  return col?.notNull && col.hasDefault && !(col.default instanceof SQL) ? col.default : null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// The locked picture's name may be renewed for the same lock (the pictures route): its time tells.
const sameValue = (field: string, a: unknown, b: unknown) =>
  field === "releasedSnapshot" ? (a as { at?: string } | null)?.at === (b as { at?: string } | null)?.at : same(a, b);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// `batches`: the batches being undone. Their stock moves (an order arriving on the shelf) go back
// with the status that made them, in the same transaction.
export async function applyUndo(reverts: Revert[], memberId: string, via: "ui" | "mcp", batches: string[] = []) {
  const batchId = randomUUID();
  const fileKeys = await db.transaction(async (tx) => {
    // Part of a delivery (its amount changed, its status never moved): what came goes back too.
    const boxes = new Set(reverts.filter((r) => r.field === "orderQty").map((r) => r.partId));
    if (boxes.size && batches.length) {
      const steps = await tx.select({ partId: partHistory.partId, was: partHistory.oldValue, now: partHistory.newValue }).from(partHistory).where(and(inArray(partHistory.batchId, batches), inArray(partHistory.partId, [...boxes]), eq(partHistory.field, "designState")));
      // One that arrived and went back to the Order List for the rest in the same change never moved either.
      const moved = steps.filter((s) => !steps.some((o) => o.partId === s.partId && o !== s && same(o.now, s.was) && same(o.was, s.now)));
      const came = await tx.select({ partId: inventoryMoves.partId }).from(inventoryMoves).where(and(inArray(inventoryMoves.batchId, batches), inArray(inventoryMoves.partId, [...boxes])));
      for (const id of [...boxes]) if (moved.some((m) => m.partId === id) || !came.some((m) => m.partId === id)) boxes.delete(id);
    } else boxes.clear();
    const { applied, fileKeys } = await applyUndoIn(tx, reverts, { memberId, via, batchId, boxes });
    // Only for parts whose status went back: a status changed again since keeps its stock too.
    const back = new Set(applied.filter((r) => r.field === "designState" || (r.field === "orderQty" && boxes.has(r.partId))).map((r) => r.partId));
    if (back.size && batches.length) await undoMoves(tx, batches, { memberId, via, batchId }, (m) => !!m.partId && back.has(m.partId));
    return fileKeys;
  });
  await deleteObjects(fileKeys);
  return batchId;
}

// The undo inside a caller's transaction, through applyEachPartChanges so it keeps what a normal
// edit keeps up (a release lock, finished / arrived dates, the arrival glow, the linked item's
// links and price, the COTS Order History card). Each part is locked first and a field is put back
// only if it still holds the value the plan saw: an edit that landed after planning is kept
// (counted in `kept`), never overwritten. Stock isn't moved here (receive: false): the caller
// reverses the undone batch's moves. `keepOrder`: the undone batch left Order History alone, so this does too.
export async function applyUndoIn(tx: Tx, reverts: Revert[], { memberId, via, batchId, boxes, keepOrder }: { memberId: string; via: "ui" | "mcp"; batchId: string; boxes?: Set<string>; keepOrder?: boolean }) {
  let kept = 0;
  const applied: Revert[] = [];
  await lockBatches(tx, [...new Set(reverts.map((r) => r.partId))]); // before any part, as every part edit does
  const byPart = new Map<string, Revert[]>();
  const created = new Set(reverts.filter((r) => r.field === CREATED).map((r) => r.partId));
  for (const r of reverts) if (!created.has(r.partId) && r.field !== COPIED_SETUP) byPart.set(r.partId, [...(byPart.get(r.partId) ?? []), r]);
  // Copied setup: its files go (their objects once the caller's transaction is in, `fileKeys`), and
  // its drawing unless someone edited it since.
  const fileKeys: string[] = [];
  for (const r of reverts) {
    if (r.field !== COPIED_SETUP || created.has(r.partId)) continue;
    const copied = r.from as CopiedSetup | null;
    if (copied?.files?.length) {
      const gone = await tx.delete(partFiles).where(and(eq(partFiles.partId, r.partId), inArray(partFiles.id, copied.files))).returning({ key: partFiles.r2Key });
      fileKeys.push(...gone.map((f) => f.key));
    }
    if (copied?.qa?.length) await dropQaLines(tx, r.partId, copied.qa);
    if (copied?.drawingAt) await tx.delete(partDrawings).where(and(eq(partDrawings.partId, r.partId), eq(partDrawings.updatedAt, new Date(copied.drawingAt))));
    applied.push(r);
  }
  // Parts the batch added go to Recently deleted (30 days), whatever was edited on them since.
  for (const partId of created) {
    const where = and(eq(parts.id, partId), eq(parts.isManual, true))!;
    const [part] = await tx.select({ name: parts.displayName, onshapeName: parts.onshapeName }).from(parts).where(where).for("update");
    if (!part) continue;
    const fileKeys = await fileKeysFor({ partId });
    if (await deleteToTrash(tx, { kind: "part", label: part.name ?? part.onshapeName ?? "Manual part", root: parts, where, memberId, fileKeys })) applied.push(...reverts.filter((r) => r.partId === partId));
  }
  // A version deleted since can't be pointed at again.
  const versionIds = reverts.flatMap((r) => (r.field === "releasedVersionId" && r.to ? [r.to as string] : []));
  const versions = new Set(versionIds.length ? (await tx.select({ id: systemVersions.id }).from(systemVersions).where(inArray(systemVersions.id, versionIds))).map((v) => v.id) : []);
  await applyEachPartChanges(
    [...byPart.keys()].map((id) => ({ id, changes: {} })),
    {
      memberId,
      via,
      batchId,
      tx,
      receive: false,
      undo: true,
      keepOrder,
      plan: (row) => {
        const now = row as unknown as Record<string, unknown>;
        const all = byPart.get(row.id) ?? [];
        const fits = all.filter((r) => sameValue(r.field, now[r.field], r.from));
        // The fab lock and the status it came with go back together or not at all.
        const missed = (f: string) => all.some((r) => r.field === f) && !fits.some((r) => r.field === f);
        const mine = missed("designState") || missed("releasedSnapshot") ? fits.filter((r) => !LOCK_FIELDS.includes(r.field)) : fits;
        kept += all.length - mine.length;
        applied.push(...mine);
        const set = Object.fromEntries(mine.map((r) => [r.field, restorable(r.field, r.field === "releasedVersionId" && !versions.has(r.to as string) ? null : r.to)]));
        // A box taken back after the rest came too: that box is what is still on its way.
        const box = boxes?.has(row.id) && row.classification === "cots" && orderStatus(row) === COTS_IN_STOCK ? mine.find((r) => r.field === "orderQty") : undefined;
        const missing = box ? Number(box.to ?? 0) - Number(box.from ?? 0) : 0;
        if (missing > 0) {
          const { set: fixed, history } = diffPlan(row, { ...(set as Plan["set"]), designState: COTS_IN_ROUTE, orderQty: missing, cotsQa: false });
          return { set: fixed, history };
        }
        return { set: set as Plan["set"], history: mine.map((r) => ({ field: r.field, oldValue: now[r.field] ?? null, newValue: set[r.field] ?? null })) };
      },
    },
  );
  return { kept, applied, fileKeys };
}
