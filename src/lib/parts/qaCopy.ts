import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

// A part's own QA lines go to the same part on the pair's other robot (Harel, 2026-12-29): the lines a
// member or Claude wrote for it, and the ones taken off it. Only onto a part that has none of its own, so
// copying twice adds nothing. Approving the part there confirms Claude's lines, as on any part.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const { parts, partQaItems, partQaOff } = schema;

// Which parts of these systems have lines of their own.
export async function partsWithQa(systemIds: string[]): Promise<Set<string>> {
  const [items, off] = await Promise.all(
    [partQaItems, partQaOff].map((t) => db.selectDistinct({ id: t.partId }).from(t).innerJoin(parts, eq(parts.id, t.partId)).where(inArray(parts.systemId, systemIds))),
  );
  return new Set([...items, ...off].map((r) => r.id));
}

// What each part takes from its twin, under new ids (so the copy's Undo can name them).
export type QaCopy = { items: (typeof partQaItems.$inferSelect)[]; off: (typeof partQaOff.$inferSelect)[] };
export async function readQaLines(exec: Tx | typeof db, pairs: readonly { partId: string; twinId: string }[], memberId: string): Promise<Map<string, QaCopy>> {
  const made = new Map<string, QaCopy>();
  if (!pairs.length) return made;
  const twins = pairs.map((p) => p.twinId);
  const items = await exec.select().from(partQaItems).where(inArray(partQaItems.partId, twins)).orderBy(asc(partQaItems.createdAt));
  const off = await exec.select().from(partQaOff).where(inArray(partQaOff.partId, twins)); // one by one: `exec` may be a transaction
  for (const { partId, twinId } of pairs) {
    // The time stays: it is the lines' order.
    const over = <T extends { partId: string }>(rows: T[]) => rows.filter((r) => r.partId === twinId).map((r) => ({ ...r, id: randomUUID(), partId, confirmedAt: null, createdBy: memberId }));
    const copy = { items: over(items), off: over(off) };
    if (copy.items.length || copy.off.length) made.set(partId, copy);
  }
  return made;
}

// The caller holds the parts' rows locked. Returns how many parts took lines.
export async function writeQaLines(tx: Tx, copies: ReadonlyMap<string, QaCopy>): Promise<number> {
  const ids = [...copies.keys()];
  if (!ids.length) return 0;
  const has = new Set<string>();
  for (const t of [partQaItems, partQaOff]) for (const r of await tx.selectDistinct({ id: t.partId }).from(t).where(inArray(t.partId, ids))) has.add(r.id);
  const left = ids.filter((id) => !has.has(id)).map((id) => copies.get(id)!);
  const [items, off] = [left.flatMap((c) => c.items), left.flatMap((c) => c.off)];
  if (items.length) await tx.insert(partQaItems).values(items);
  if (off.length) await tx.insert(partQaOff).values(off);
  return left.length;
}

// Undo of a copy.
export async function dropQaLines(tx: Tx, partId: string, ids: string[]) {
  for (const t of [partQaItems, partQaOff]) await tx.delete(t).where(and(eq(t.partId, partId), inArray(t.id, ids)));
}
