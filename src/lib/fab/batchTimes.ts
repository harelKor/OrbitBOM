import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { areaOfMachine } from "@/config/machines";
import { schema, type db } from "@/db";
import type { PartChanges } from "@/lib/parts/changes";
import { statusQuantity } from "@/lib/status";
import { atMachine, runStep } from "./batchRun";

const { fabTimes, groupMembers, partGroups, parts } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = typeof parts.$inferSelect;
type Batch = { id: string; name: string; machine: string };

// The changes that can move a part at its machine. Everything else skips the batch clock.
export const movesParts = (c: PartChanges) =>
  c.status !== undefined || !!c.add || !!c.addAt || c.doneProcess1 !== undefined || c.addedDone !== undefined || c.qa !== undefined || c.qaHeld !== undefined;

// The Shop Fab batches these parts are in, locked before the parts are (the order "I'm on it" takes
// them in): two phones ticking a batch's last two parts at once then see each other's. Factory and
// printer packs aren't timed: their "finished" is when someone came back to them. A transaction
// that locks a part itself before applyPartChanges calls this first.
export async function lockBatches(tx: Tx, partIds: string[]): Promise<Batch[]> {
  if (!partIds.length) return [];
  const rows = await tx
    .select({ id: partGroups.id, name: partGroups.name, machine: partGroups.machine })
    .from(partGroups)
    .where(and(isNotNull(partGroups.machine), inArray(partGroups.id, tx.select({ id: groupMembers.groupId }).from(groupMembers).where(inArray(groupMembers.partId, partIds)))))
    .orderBy(asc(partGroups.id))
    .for("no key update");
  return rows.flatMap((g) => (g.machine && !areaOfMachine(g.machine) ? [{ ...g, machine: g.machine }] : []));
}

// What a batch holds, as fab_times keeps it.
export const workOf = (members: Row[]) => ({
  stock: members.find((p) => p.material)?.material ?? null,
  pieces: members.reduce((n, p) => n + statusQuantity(p), 0),
  work: members.map((p) => ({ partId: p.id, qty: statusQuantity(p), ...(p.geometry?.cut && { cut: p.geometry.cut }) })),
});

// Starts and stops the batches' clocks after their parts were saved, in the same transaction.
// `before`: the changed parts as they were.
export async function clockBatches(tx: Tx, batches: Batch[], before: Map<string, Row>, now: Date) {
  if (!batches.length || !before.size) return;
  const ids = batches.map((b) => b.id);
  const rows = await tx
    .select({ groupId: groupMembers.groupId, part: parts })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .where(and(inArray(groupMembers.groupId, ids), isNull(parts.removedFromCadAt)));
  const runs = new Map((await tx.select().from(fabTimes).where(inArray(fabTimes.groupId, ids))).map((r) => [r.groupId, r]));
  for (const batch of batches) {
    const members = rows.filter((r) => r.groupId === batch.id).map((r) => r.part);
    const run = runs.get(batch.id) ?? null;
    const step = runStep(
      members.map((p) => atMachine(before.get(p.id) ?? p, batch.machine)),
      members.map((p) => atMachine(p, batch.machine)),
      run,
      now,
    );
    if (step === "start") await tx.insert(fabTimes).values({ groupId: batch.id, name: batch.name, machine: batch.machine, startedAt: now, ...workOf(members) });
    else if (!step || !run) continue;
    // Minutes someone gave stay, whatever the parts do.
    else if (step === "forget") {
      if (run.minutes == null) await tx.delete(fabTimes).where(eq(fabTimes.id, run.id));
    } else await tx.update(fabTimes).set(step === "finish" ? { finishedAt: now, ...workOf(members) } : { finishedAt: null }).where(eq(fabTimes.id, run.id));
  }
}
