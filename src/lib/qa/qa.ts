import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { DIM_LABELS, qaMarks } from "@/lib/drawing/checks";
import { lockBatches } from "@/lib/fab/batchTimes";
import { applyEdits, dimLabel, layoutFor, noteLabel } from "@/lib/drawing/layout";
import { partKind, type PartKind } from "@/lib/parts/kind";
import { applyEachPartChanges, applyPartChanges } from "@/lib/parts/apply";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { moveStock } from "@/lib/inventory/moves";
import { listCategories } from "@/lib/data/categories";
import { areaOf, computeStatus, isDone, type StatusInput } from "@/lib/status";
import { approveBlocker, checkedItems, checkedMachines, checklist, qaStage, type DrawingLine, type QaAnswer, type QaLine, type QaOutcome } from "./checklist";
import { piecesToMake, planQaFail, qaFailDenied, qaFailReason, qaPieces, type QaPieces } from "./fail";

// Reading a part's QA checklist and saving a QA (src/lib/qa/checklist.ts has the rules).

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;
type Part = typeof schema.parts.$inferSelect;
const { parts, partFiles, qaChecklistItems, partQaItems, qaChecks, partDrawings, inventoryItems, inventoryCategories, inventoryMoves, groupMembers, partGroups, members } = schema;

export type LastQa = { at: string; outcome: QaOutcome; by: string | null; note: string | null; failed: string[]; pieces: QaFailed | null };
// "3 of 10 failed"; null when every piece failed together (and on QAs from before 2026-12-24).
export type QaFailed = { failed: number; of: number };
const failedPieces = (r: { failedCount: number | null; checkedCount: number | null }): QaFailed | null =>
  r.failedCount != null && r.checkedCount != null && r.failedCount < r.checkedCount ? { failed: r.failedCount, of: r.checkedCount } : null;
export type PartQa = {
  waiting: boolean; // Ready for QA now
  stage: string;
  pieces: QaPieces; // how many it checks, and what happens to the ones that fail
  kind: PartKind | null; // the part's type, naming its own section of the list
  drawing: { app: boolean; file: { id: string; filename: string } | null }; // what View drawing opens
  lines: QaLine[];
  own: { id: string; text: string; measure: boolean }[];
  marked: number; // drawing lines marked, whether or not this QA checks them
  last: LastQa[];
};

// A spare copy is checked against its part's own lines and drawing.
const sourceOf = (p: Part) => p.spareOf ?? p.id;

// The words the drawing shows at each marked dimension or note, as the editor lays it out.
async function drawingLines(exec: Exec, partId: string): Promise<{ app: boolean; lines: DrawingLine[] }> {
  const [found] = await exec.select({ part: partDrawings.part, edits: partDrawings.edits, released: partDrawings.released }).from(partDrawings).where(eq(partDrawings.partId, partId));
  // The drawing the shop works from: while it's unlocked after release, the copy kept at unlock
  // (plan/drawing-lock.md).
  const row = found?.released ?? found;
  if (!row) return { app: false, lines: [] };
  let shown: ReturnType<typeof applyEdits> | null = null;
  try {
    shown = applyEdits(layoutFor(row.part, { name: "" }, row.edits), row.edits);
  } catch (err) {
    console.error("qa: drawing layout failed", partId, err);
  }
  const texts = new Map<string, string>();
  for (const d of shown?.dims ?? []) texts.set(d.id, dimLabel(d));
  for (const n of shown?.notes ?? []) texts.set(n.id, noteLabel(n).replace(/\s*\n\s*/g, " "));
  // Marked by hand or by itself (overall sizes, tolerances, fits). A mark on something the drawing
  // no longer has (an added view taken away) is left out.
  const marked = shown ? qaMarks(shown, row.edits) : [];
  return { app: true, lines: marked.filter((id) => texts.get(id)?.trim()).map((id) => ({ id, text: texts.get(id)!.trim(), name: DIM_LABELS[id] })) };
}

async function linesFor(exec: Exec, part: Part) {
  const source = sourceOf(part);
  const [item, team, own, { app, lines: drawing }, [file]] = await Promise.all([
    part.inventoryItemId
      ? exec
          .select({ category: inventoryItems.category, group: inventoryCategories.group })
          .from(inventoryItems)
          .leftJoin(inventoryCategories, eq(inventoryCategories.id, inventoryItems.category))
          .where(eq(inventoryItems.id, part.inventoryItemId))
          .then((r) => r[0])
      : undefined,
    exec.select().from(qaChecklistItems).orderBy(asc(qaChecklistItems.position), asc(qaChecklistItems.createdAt)),
    exec.select({ id: partQaItems.id, text: partQaItems.text, measure: partQaItems.measure }).from(partQaItems).where(eq(partQaItems.partId, source)).orderBy(asc(partQaItems.createdAt)),
    drawingLines(exec, source),
    exec.select({ id: partFiles.id, filename: partFiles.filename }).from(partFiles).where(and(eq(partFiles.partId, source), eq(partFiles.type, "drawing"))).limit(1),
  ]);
  const stage = qaStage(part);
  const cots = part.classification === "cots";
  const machines = checkedMachines(part);
  const category = item?.category ?? null;
  const kind = partKind({ cots, machines, category });
  const ctx = { cots, machines, category, group: item?.group ?? null, kind, final: stage !== "bought" && !stage.startsWith("before"), drawing: app || !!file };
  return { stage, kind, own, drawing, shows: { app, file: file ?? null }, lines: checklist({ ctx, stage, team, own, drawing }) };
}

export async function loadPartQa(partId: string): Promise<PartQa | null> {
  const [part] = await db.select().from(parts).where(eq(parts.id, partId));
  if (!part) return null;
  const [{ stage, kind, own, drawing, shows, lines }, history] = await Promise.all([
    linesFor(db, part),
    db
      .select({ at: qaChecks.createdAt, outcome: qaChecks.outcome, note: qaChecks.note, items: qaChecks.items, failedCount: qaChecks.failedCount, checkedCount: qaChecks.checkedCount, by: members.name })
      .from(qaChecks)
      .leftJoin(members, eq(members.id, qaChecks.memberId))
      .where(eq(qaChecks.partId, partId))
      .orderBy(desc(qaChecks.createdAt))
      .limit(5),
  ]);
  return {
    waiting: computeStatus(part) === "Ready for QA",
    stage,
    pieces: qaPieces(part),
    kind,
    drawing: shows,
    lines,
    own,
    marked: drawing.length,
    last: history.map((h) => ({ at: h.at.toISOString(), outcome: h.outcome as QaOutcome, by: h.by, note: h.note, failed: h.items.filter((i) => !i.pass).map((i) => i.text), pieces: failedPieces(h) })),
  };
}

// Each part's newest QA when it failed (the box on Shop Fab, Factory Fab and 3D Printing cards, Harel
// 2026-12-22): how many pieces, who failed it and when, the checker's note and the lines that failed, with the size found.
export type QaFailNote = { at: string; by: string | null; note: string | null; failed: { text: string; value?: string; nominal?: string }[]; pieces: QaFailed | null };
export async function lastQaFails(partIds: string[]): Promise<Map<string, QaFailNote>> {
  const out = new Map<string, QaFailNote>();
  if (!partIds.length) return out;
  const rows = await db
    .selectDistinctOn([qaChecks.partId], { partId: qaChecks.partId, at: qaChecks.createdAt, outcome: qaChecks.outcome, note: qaChecks.note, items: qaChecks.items, failedCount: qaChecks.failedCount, checkedCount: qaChecks.checkedCount, by: members.name })
    .from(qaChecks)
    .leftJoin(members, eq(members.id, qaChecks.memberId))
    .where(inArray(qaChecks.partId, partIds))
    .orderBy(qaChecks.partId, desc(qaChecks.createdAt));
  for (const r of rows) {
    if (r.outcome === "approved") continue;
    const failed = r.items.filter((i) => !i.pass).map((i) => ({ text: i.text, ...(i.value && { value: i.value }), ...(i.nominal && { nominal: i.nominal }) }));
    out.set(r.partId, { at: r.at.toISOString(), by: r.by, note: r.note, failed, pieces: failedPieces(r) });
  }
  return out;
}

// How many of each part to make now, for a batch's files and layouts: only the pieces that failed
// while some are made again (piecesToMake).
export async function amountsToMake(list: (StatusInput & { id: string })[]): Promise<Map<string, number>> {
  const fails = await lastQaFails(list.map((p) => p.id));
  return new Map(list.map((p) => [p.id, piecesToMake(p, fails.get(p.id)?.pieces)]));
}

// The made parts being made again after a failed QA carry it (`qaFail`): released or in work, not
// waiting for QA, done or taken back to Not Started.
export async function withQaFails<T extends StatusInput & { id: string }>(list: T[]): Promise<(T & { qaFail?: QaFailNote })[]> {
  const making = list.filter((p) => p.classification !== "cots" && !isDone(p) && !["Not Started", "Ready for QA"].includes(computeStatus(p)));
  const fails = await lastQaFails(making.map((p) => p.id));
  return fails.size ? list.map((p) => (fails.has(p.id) ? { ...p, qaFail: fails.get(p.id) } : p)) : list;
}

// Bought pieces that failed come off the shelf they arrived on ("broke"), off the variant they
// arrived as. A sheet item is counted in shares of a sheet, not in this part's pieces: left alone.
async function takeFailedOff(tx: Tx, itemId: string, partId: string, failed: number, ctx: Parameters<typeof moveStock>[2]) {
  const [item] = await tx.select({ category: inventoryItems.category, name: inventoryItems.name }).from(inventoryItems).where(eq(inventoryItems.id, itemId));
  const cats = await listCategories(tx);
  if (!item || getCategory(cats, categoryOf(item, cats))?.sheet) return;
  const [arrived] = await tx
    .select({ variantId: inventoryMoves.variantId })
    .from(inventoryMoves)
    .where(and(eq(inventoryMoves.partId, partId), eq(inventoryMoves.itemId, itemId), eq(inventoryMoves.reason, "received")))
    .orderBy(desc(inventoryMoves.at))
    .limit(1);
  await moveStock(tx, { itemId, delta: -failed, reason: "broke", partId, variantId: arrived?.variantId }, ctx);
}

// Saves one QA: the answers against the checklist as it is now (re-read under the part's lock, so
// a line added meanwhile can't be skipped), then approves the part or sends it back. One history
// batch, so Undo takes the status back; the QA record stays as what happened.
export async function submitQa(
  partId: string,
  answers: Record<string, QaAnswer>,
  outcome: QaOutcome,
  note: string | null,
  memberId: string,
  failedCount?: number, // how many pieces failed; all of them by default
): Promise<{ error: string } | { batchId: string }> {
  return db.transaction(async (tx) => {
    await lockBatches(tx, [partId]); // before the part, as every part edit does
    const [part] = await tx.select().from(parts).where(eq(parts.id, partId)).for("update");
    if (!part) return { error: "Unknown part." };
    if (computeStatus(part) !== "Ready for QA") return { error: "This part isn't waiting for QA any more." };
    const { stage, lines } = await linesFor(tx, part);
    const pieces = qaPieces(part);
    const failed = failedCount ?? pieces.failed;
    if (outcome === "approved") {
      const blocker = approveBlocker(lines, answers);
      if (blocker) return { error: blocker };
    } else if (!note?.trim() && !lines.some((l) => answers[l.key] && !answers[l.key]!.pass)) {
      return { error: "Say what's wrong: mark the line that failed or write a note." };
    } else {
      const denied = qaFailDenied(part, outcome, failed);
      if (denied) return { error: denied };
    }
    const batchId = randomUUID();
    const items = checkedItems(lines, answers);
    const text = note?.trim().slice(0, 500) || null;
    await tx.insert(qaChecks).values({ partId, stage, items, outcome, note: text, memberId, ...(outcome !== "approved" && { failedCount: failed, checkedCount: pieces.count }) });
    if (outcome === "approved") {
      await applyPartChanges([partId], { qa: "approve" }, { memberId, via: "ui", tx, batchId });
      return { batchId };
    }
    // The lines the checker failed, not the ones left unanswered.
    const wrong = lines.filter((l) => answers[l.key] && !answers[l.key]!.pass).map((l) => l.text);
    const reason = qaFailReason(failed, pieces.count, wrong, text);
    // `receive: false`: what arrived stays on the shelf, only the failed pieces come off it below.
    await applyEachPartChanges([{ id: partId, changes: {} }], {
      memberId,
      via: "ui",
      tx,
      batchId,
      receive: false,
      keepOrder: outcome === "In Order List",
      keepRelease: outcome === "Reproduction" && failed < pieces.count,
      plan: (row) => planQaFail(row, outcome, failed, reason),
    });
    if (part.classification === "cots" && part.inventoryItemId) await takeFailedOff(tx, part.inventoryItemId, partId, failed, { memberId, via: "ui", batchId });
    // A factory's or printer's part goes there again in a new pack, not in the one that came back.
    // Where it goes now, not where it was checked: a remake starts at its first process again.
    const [again] = await tx.select().from(parts).where(eq(parts.id, partId));
    if (outcome !== "In Order List" && (areaOf(part) || areaOf(again))) {
      const packs = tx.select({ id: partGroups.id }).from(partGroups).where(isNotNull(partGroups.machine));
      await tx.delete(groupMembers).where(and(eq(groupMembers.partId, partId), inArray(groupMembers.groupId, packs)));
    }
    return { batchId };
  });
}
