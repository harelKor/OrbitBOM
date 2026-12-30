import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { areaOfMachine } from "@/config/machines";
import { db, schema } from "@/db";
import { gather } from "./gather";

const { batchStock, fabTimes, groupFiles, groupMembers, partGroups, parts, robots } = schema;

// Puts the batches a member is making of one material on one machine together (rules: gather.ts).
// Statuses and counts stay as they are; the batch's clock starts with the first of them. Says whether
// anything moved.
export async function gatherMine(robotId: string, maker: string): Promise<boolean> {
  // Most often there is nothing to do: seen without a lock.
  const mine = and(eq(partGroups.robotId, robotId), eq(partGroups.madeBy, maker), isNotNull(partGroups.machine));
  if ((await db.select({ id: partGroups.id }).from(partGroups).where(mine).limit(2)).length < 2) return false;
  return db.transaction(async (tx) => {
    // The robot, then the batches, then the parts, as every fab move locks them.
    await tx.select({ id: robots.id }).from(robots).where(eq(robots.id, robotId)).for("update");
    const groups = (await tx.select().from(partGroups).where(mine).orderBy(asc(partGroups.id)).for("update")).filter((g) => !areaOfMachine(g.machine!));
    if (groups.length < 2) return false;
    const ids = groups.map((g) => g.id);
    const memberIds = await tx.select({ id: groupMembers.partId }).from(groupMembers).where(inArray(groupMembers.groupId, ids));
    if (memberIds.length) await tx.select({ id: parts.id }).from(parts).where(inArray(parts.id, memberIds.map((m) => m.id))).orderBy(asc(parts.id)).for("update");
    const members = await tx
      .select({ groupId: groupMembers.groupId, part: parts })
      .from(groupMembers)
      .innerJoin(parts, eq(parts.id, groupMembers.partId))
      .where(and(inArray(groupMembers.groupId, ids), isNull(parts.removedFromCadAt)));
    const files = new Set((await tx.select({ id: groupFiles.groupId }).from(groupFiles).where(inArray(groupFiles.groupId, ids))).map((f) => f.id));
    const sheets = new Set((await tx.select({ id: batchStock.groupId }).from(batchStock).where(inArray(batchStock.groupId, ids))).map((s) => s.id));
    const runs = new Map((await tx.select().from(fabTimes).where(inArray(fabTimes.groupId, ids))).map((r) => [r.groupId, r]));
    const found = gather(
      groups.map((g) => {
        const run = runs.get(g.id);
        return {
          id: g.id,
          machine: g.machine!,
          createdAt: g.createdAt.toISOString(),
          priority: g.priority,
          parts: members.filter((m) => m.groupId === g.id).map((m) => m.part),
          planned: files.has(g.id) || !!g.layoutData,
          kept: sheets.has(g.id) || !!g.description || (!!run && (run.minutes != null || run.leftOut || !!run.note)),
        };
      }),
    );
    for (const { into, from, priority } of found) {
      await tx.update(groupMembers).set({ groupId: into }).where(inArray(groupMembers.groupId, from));
      await tx.update(partGroups).set({ priority }).where(eq(partGroups.id, into));
      const run = runs.get(into);
      const starts = from.flatMap((id) => runs.get(id)?.startedAt ?? []);
      const first = Math.min(...starts.map((d) => d.getTime()));
      if (run?.startedAt && starts.length && first < run.startedAt.getTime()) await tx.update(fabTimes).set({ startedAt: new Date(first) }).where(eq(fabTimes.id, run.id));
      await tx.delete(fabTimes).where(inArray(fabTimes.groupId, from));
      await tx.delete(partGroups).where(inArray(partGroups.id, from));
    }
    return found.length > 0;
  });
}
