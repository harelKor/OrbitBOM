import "server-only";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { areaOfMachine } from "@/config/machines";
import { batchWaiting } from "@/lib/fab";
import { lastQaFails, type QaFailNote } from "@/lib/qa/qa";
import { computeStatus, isDone, statusMachine, type StatusInput } from "@/lib/status";

const { groupMembers, partGroups, parts } = schema;

// Who has a scanned part on Shop Fab. `batch`: its batch at the machine it's at now, with who made it
// theirs and how many of its parts still wait (0: somebody is on it). `from`: the batch of the machine
// before, which it leaves when somebody takes it.
export type FabNow = { batch: { id: string; madeBy: string | null; waiting: number } | null; from: string | null };

export async function fabNow(part: StatusInput & { id: string }): Promise<FabNow> {
  const none: FabNow = { batch: null, from: null };
  const machine = statusMachine(part);
  if (!machine || areaOfMachine(machine)) return none;
  const batches = await db
    .select({ id: partGroups.id, machine: partGroups.machine, madeBy: partGroups.madeBy })
    .from(groupMembers)
    .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.partId, part.id), isNotNull(partGroups.machine)));
  const here = batches.find((b) => b.machine === machine);
  if (!here) return { ...none, from: batches[0]?.id ?? null };
  const members = await db
    .select({ part: parts })
    .from(parts)
    .where(and(isNull(parts.removedFromCadAt), inArray(parts.id, db.select({ id: groupMembers.partId }).from(groupMembers).where(eq(groupMembers.groupId, here.id)))));
  return { batch: { id: here.id, madeBy: here.madeBy, waiting: batchWaiting(machine, members.map((m) => m.part)).length }, from: null };
}

// The part's newest QA when it failed and nothing passed since (an admin's In Stock counts as passed).
export async function qaFailNow(part: StatusInput & { id: string }): Promise<QaFailNote | null> {
  if (part.classification === "cots" || isDone(part) || computeStatus(part) === "Not Started") return null;
  return (await lastQaFails([part.id])).get(part.id) ?? null;
}
