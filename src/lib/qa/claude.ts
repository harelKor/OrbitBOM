import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { machineName } from "@/config/machines";
import { db, schema } from "@/db";
import { dimLabel, noteLabel, oneLine } from "@/lib/drawing/layout";
import { computeStatus, statusQuantity } from "@/lib/status";
import { linesFor, qaShape } from "./qa";

// Claude's lines on a part's QA checklist (plan/qa-beside-drawing.md, Harel 2026-12-27): written by
// Claude in a session or by a member's own through MCP (mcp/toolsets/qa.ts), never by the server.
// It adds lines and takes off ones the part doesn't need. They count at once, marked Claude, and
// approving the part confirms them (qa.ts submitQa).

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof schema.parts.$inferSelect;
const { parts, partQaItems, partQaOff, qaChecks } = schema;

export const MAX_ADDED = 8; // a checklist nobody finishes checks nothing
export type ClaudeLines = { partId: string; add: { text: string; why: string; place?: string[] }[]; takeOff: { key: string; why: string }[] };

const nameOf = (p: Part) => p.displayName ?? p.onshapeName ?? "Unnamed part";

// A size the machine takes straight from the CAD: not checked (Harel, 2026-12-27).
const FROM_CAD = ["dim:overall-x", "dim:overall-y"];

export async function qaForClaude(part: Part) {
  const [{ kind, lines, off, shown, shows }, fails] = await Promise.all([
    linesFor(db, part, { last: true }),
    db
      .select({ at: qaChecks.createdAt, note: qaChecks.note, items: qaChecks.items, failed: qaChecks.failedCount, of: qaChecks.checkedCount })
      .from(qaChecks)
      .where(and(eq(qaChecks.partId, part.id), ne(qaChecks.outcome, "approved")))
      .orderBy(desc(qaChecks.createdAt))
      .limit(3),
  ]);
  // Holes of one size in one view, together.
  const holes = new Map<string, { ids: string[]; diameter_mm: number; view: string }>();
  for (const h of shown?.holes ?? []) {
    if (h.circle) continue;
    const d = Math.round(h.d * 100) / 100;
    const row = holes.get(`${h.view} ${d}`) ?? { ids: [], diameter_mm: d, view: h.view };
    row.ids.push(h.id);
    holes.set(`${h.view} ${d}`, row);
  }
  return {
    part_id: part.id,
    name: nameOf(part),
    status: computeStatus(part),
    quantity: statusQuantity(part),
    type: kind ?? "other",
    material: part.material,
    processes: [part.process1, ...part.addedProcesses.map((p) => p.machine)].filter((m): m is string => !!m).map(machineName),
    note: part.note?.trim() || undefined,
    lines: lines.map((l) => ({ key: l.key, text: l.text, ...(l.nominal && l.nominal !== l.text ? { size: l.nominal } : {}), from: l.ai ? l.ai.name : l.from, ...(l.ai?.old ? { for_an_older_shape: true } : {}) })),
    taken_off: off.map((o) => ({ key: o.key, text: o.text, why: o.why })),
    drawing: shown
      ? {
          dimensions: shown.dims.map((d) => ({ id: d.id, text: dimLabel(d) })),
          notes: shown.notes.map((n) => ({ id: n.id, text: oneLine(noteLabel(n)) })),
          holes: [...holes.values()],
        }
      : shows.file
        ? "Only an uploaded file: lines can't point at a place on it."
        : null,
    failed_before: fails.map((f) => ({ on: f.at.toISOString().slice(0, 10), ...(f.failed != null ? { pieces: `${f.failed} of ${f.of}` } : {}), lines: f.items.filter((i) => !i.pass).map((i) => i.text), ...(f.note ? { note: f.note } : {}) })),
  };
}

// What this would write on a part, or why it can't.
export async function planClaudeLines(part: Part, input: Pick<ClaudeLines, "add" | "takeOff">): Promise<{ error: string } | { takeOff: { key: string; text: string; why: string }[]; add: ClaudeLines["add"]; replaces: string[] }> {
  if (part.spareOf) return { error: "It's a spare copy: it is checked by its part's lines. Write them on the part." };
  const { quick, lines, off, own, shown } = await linesFor(db, part, { last: true });
  if (quick) return { error: "It's a prototype's part: its QA is one button, with no lines to add or take off." };
  const known = new Set([...(shown?.dims ?? []), ...(shown?.notes ?? []), ...(shown?.holes ?? [])].map((x) => x.id));
  for (const a of input.add) {
    const bad = a.place?.find((id) => !known.has(id));
    if (bad) return { error: `"${a.text}": the drawing has no ${bad}.` };
    const cad = a.place?.find((id) => FROM_CAD.includes(id) && !lines.some((l) => l.key === `d:${id}`));
    if (cad) return { error: `"${a.text}": the overall X and Y are cut straight from the CAD, so they aren't checked.` };
  }
  const offered = new Map([...lines.filter((l) => l.from !== "part"), ...off].map((l) => [l.key, l.text]));
  const putBack = new Set((await db.select({ key: partQaOff.lineKey }).from(partQaOff).where(and(eq(partQaOff.partId, part.id), isNotNull(partQaOff.putBackAt)))).map((r) => r.key));
  for (const t of input.takeOff) {
    if (putBack.has(t.key)) return { error: `"${offered.get(t.key) ?? t.key}" was put back by a member: leave it on.` };
    if (!offered.has(t.key)) return { error: `${t.key} isn't one of this part's team or drawing lines.` };
  }
  return { add: input.add, takeOff: input.takeOff.map((t) => ({ ...t, text: offered.get(t.key)! })), replaces: own.filter((o) => o.ai).map((o) => o.text) };
}

// Replaces what Claude wrote before and nobody confirmed, or wrote for another shape; never a
// member's line. What a part's approval confirmed stays.
export async function saveClaudeLines(tx: Tx, list: ClaudeLines[], by: { memberId: string; aiName: string }) {
  const rows = await tx.select().from(parts).where(inArray(parts.id, list.map((l) => l.partId))).orderBy(parts.id).for("update");
  const now = Date.now();
  for (const part of rows) {
    const { add, takeOff } = list.find((l) => l.partId === part.id)!;
    const shapeSig = qaShape(part);
    const stale = (confirmed: typeof partQaItems.confirmedAt | typeof partQaOff.confirmedAt, sig: typeof partQaItems.shapeSig | typeof partQaOff.shapeSig) =>
      or(isNull(confirmed), shapeSig ? sql`${sig} is not null and ${sig} <> ${shapeSig}` : sql`false`);
    await tx.delete(partQaItems).where(and(eq(partQaItems.partId, part.id), isNotNull(partQaItems.aiName), stale(partQaItems.confirmedAt, partQaItems.shapeSig)));
    await tx.delete(partQaOff).where(and(eq(partQaOff.partId, part.id), isNull(partQaOff.putBackAt), stale(partQaOff.confirmedAt, partQaOff.shapeSig)));
    const has = new Set((await tx.select({ text: partQaItems.text }).from(partQaItems).where(eq(partQaItems.partId, part.id))).map((r) => r.text.toLowerCase()));
    const fresh = add.filter((a) => !has.has(a.text.toLowerCase()));
    const mark = { partId: part.id, aiName: by.aiName, shapeSig, createdBy: by.memberId };
    // A millisecond apart: they are listed in the order they were given.
    if (fresh.length) await tx.insert(partQaItems).values(fresh.map((a, i) => ({ ...mark, text: a.text, why: a.why, place: a.place?.length ? a.place : null, createdAt: new Date(now + i) })));
    if (takeOff.length) await tx.insert(partQaOff).values(takeOff.map((t) => ({ ...mark, lineKey: t.key, why: t.why }))).onConflictDoNothing();
  }
}
