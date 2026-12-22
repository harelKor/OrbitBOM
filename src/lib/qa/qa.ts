import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { DIM_LABELS, qaMarks } from "@/lib/drawing/checks";
import { applyEdits, dimLabel, noteLabel, partDrawing } from "@/lib/drawing/layout";
import { partKind, type PartKind } from "@/lib/parts/kind";
import { applyPartChanges } from "@/lib/parts/apply";
import { computeStatus } from "@/lib/status";
import { approveBlocker, checkedItems, checkedMachines, checklist, qaStage, type DrawingLine, type QaAnswer, type QaLine, type QaOutcome } from "./checklist";

// Reading a part's QA checklist and saving a QA (src/lib/qa/checklist.ts has the rules).

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;
type Part = typeof schema.parts.$inferSelect;
const { parts, partFiles, qaChecklistItems, partQaItems, qaChecks, partDrawings, inventoryItems, inventoryCategories, members } = schema;

export type LastQa = { at: string; outcome: QaOutcome; by: string | null; note: string | null; failed: string[] };
export type PartQa = {
  waiting: boolean; // Ready for QA now
  stage: string;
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
    shown = applyEdits(partDrawing(row.part, { name: "" }, row.edits.views), row.edits);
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
      .select({ at: qaChecks.createdAt, outcome: qaChecks.outcome, note: qaChecks.note, items: qaChecks.items, by: members.name })
      .from(qaChecks)
      .leftJoin(members, eq(members.id, qaChecks.memberId))
      .where(eq(qaChecks.partId, partId))
      .orderBy(desc(qaChecks.createdAt))
      .limit(5),
  ]);
  return {
    waiting: computeStatus(part) === "Ready for QA",
    stage,
    kind,
    drawing: shows,
    lines,
    own,
    marked: drawing.length,
    last: history.map((h) => ({ at: h.at.toISOString(), outcome: h.outcome as QaOutcome, by: h.by, note: h.note, failed: h.items.filter((i) => !i.pass).map((i) => i.text) })),
  };
}

// Each part's newest QA when it failed (Shop Fab's Secondary Production notes, Harel 2026-12-22):
// who failed it and when, the checker's note and the lines that failed, with the size found.
export type QaFailNote = { at: string; by: string | null; note: string | null; failed: { text: string; value?: string; nominal?: string }[] };
export async function lastQaFails(partIds: string[]): Promise<Map<string, QaFailNote>> {
  const out = new Map<string, QaFailNote>();
  if (!partIds.length) return out;
  const rows = await db
    .selectDistinctOn([qaChecks.partId], { partId: qaChecks.partId, at: qaChecks.createdAt, outcome: qaChecks.outcome, note: qaChecks.note, items: qaChecks.items, by: members.name })
    .from(qaChecks)
    .leftJoin(members, eq(members.id, qaChecks.memberId))
    .where(inArray(qaChecks.partId, partIds))
    .orderBy(qaChecks.partId, desc(qaChecks.createdAt));
  for (const r of rows) {
    if (r.outcome === "approved") continue;
    const failed = r.items.filter((i) => !i.pass).map((i) => ({ text: i.text, ...(i.value && { value: i.value }), ...(i.nominal && { nominal: i.nominal }) }));
    out.set(r.partId, { at: r.at.toISOString(), by: r.by, note: r.note, failed });
  }
  return out;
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
): Promise<{ error: string } | { batchId: string }> {
  return db.transaction(async (tx) => {
    const [part] = await tx.select().from(parts).where(eq(parts.id, partId)).for("update");
    if (!part) return { error: "Unknown part." };
    if (computeStatus(part) !== "Ready for QA") return { error: "This part isn't waiting for QA any more." };
    const { stage, lines } = await linesFor(tx, part);
    if (outcome === "approved") {
      const blocker = approveBlocker(lines, answers);
      if (blocker) return { error: blocker };
    } else if (!note?.trim() && !lines.some((l) => answers[l.key] && !answers[l.key]!.pass)) {
      return { error: "Say what's wrong: mark the line that failed or write a note." };
    }
    const batchId = randomUUID();
    await tx.insert(qaChecks).values({ partId, stage, items: checkedItems(lines, answers), outcome, note: note?.trim().slice(0, 500) || null, memberId });
    await applyPartChanges([partId], outcome === "approved" ? { qa: "approve" } : { status: outcome }, { memberId, via: "ui", tx, batchId });
    return { batchId };
  });
}
