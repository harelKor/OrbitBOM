import "server-only";
import { and, count, countDistinct, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { SHOP_MACHINES } from "@/config/machines";
import { db, schema } from "@/db";
import { statsOf, type MemberBatch, type MemberStats } from "@/lib/members/stats";
import { releasedQuantity } from "@/lib/parts/released";

const { assemblyTicks, fabTimes, groupMembers, partGroups, partHistory, parts, qaChecks } = schema;

// What each member did, for Members (Harel, 2027-01-02). `only`: one member's own, for someone who may
// not see the others'. Read when the page opens, from the tables that record the work anyway.
export async function memberStats(people: { id: string; name: string }[], only?: string): Promise<Map<string, MemberStats>> {
  const who = only ? people.filter((p) => p.id === only) : people;
  if (!who.length) return new Map();
  const ids = who.map((p) => p.id);
  const mine = and(isNotNull(partGroups.madeBy), inArray(partGroups.madeBy, who.map((p) => p.name)), inArray(partGroups.machine, SHOP_MACHINES.map((m) => m.id)));
  const [groups, rows, steps, qa, released] = await Promise.all([
    db
      .select({ id: partGroups.id, robotId: partGroups.robotId, madeBy: partGroups.madeBy, machine: partGroups.machine, at: partGroups.createdAt, stock: fabTimes.stock, finishedAt: fabTimes.finishedAt, pieces: fabTimes.pieces })
      .from(partGroups)
      .leftJoin(fabTimes, eq(fabTimes.groupId, partGroups.id))
      .where(mine),
    db
      .select({
        groupId: groupMembers.groupId,
        material: parts.material,
        part: {
          classification: parts.classification,
          quantity: parts.quantity,
          releasedQuantity,
          designState: parts.designState,
          process1: parts.process1,
          doneProcess1: parts.doneProcess1,
          addedProcesses: parts.addedProcesses,
          qaHeld: parts.qaHeld,
          cotsQa: parts.cotsQa,
        },
      })
      .from(groupMembers)
      .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(mine),
    db.select({ id: assemblyTicks.memberId, n: count() }).from(assemblyTicks).where(inArray(assemblyTicks.memberId, ids)).groupBy(assemblyTicks.memberId),
    db.select({ id: qaChecks.memberId, n: count() }).from(qaChecks).where(inArray(qaChecks.memberId, ids)).groupBy(qaChecks.memberId),
    db
      .select({ id: partHistory.memberId, n: countDistinct(partHistory.partId) })
      .from(partHistory)
      .where(and(inArray(partHistory.memberId, ids), eq(partHistory.field, "designState"), sql`${partHistory.newValue} #>> '{}' = 'Released'`))
      .groupBy(partHistory.memberId),
  ]);
  const held = new Map<string, typeof rows>();
  for (const r of rows) held.set(r.groupId, [...(held.get(r.groupId) ?? []), r]);
  const batches = new Map<string, MemberBatch[]>();
  for (const g of groups) {
    const list = held.get(g.id) ?? [];
    const b: MemberBatch = { id: g.id, robotId: g.robotId, madeBy: g.madeBy!, machine: g.machine!, stock: g.stock ?? list.find((r) => r.material)?.material ?? null, at: g.at, finished: g.finishedAt ? { at: g.finishedAt, pieces: g.pieces ?? 0 } : null, parts: list.map((r) => r.part) };
    batches.set(b.madeBy, [...(batches.get(b.madeBy) ?? []), b]);
  }
  const nOf = (list: { id: string | null; n: number }[], id: string) => list.find((r) => r.id === id)?.n ?? 0;
  const now = new Date();
  return new Map(who.map((p) => [p.id, statsOf(batches.get(p.name) ?? [], { steps: nOf(steps, p.id), qa: nOf(qa, p.id), released: nOf(released, p.id) }, now)]));
}
