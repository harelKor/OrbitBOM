"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { createFabBatch } from "@/app/(app)/groups/actions";
import { db, schema } from "@/db";
import { getMachine } from "@/config/machines";
import { fabStage } from "@/lib/fab";
import { finishChanges, type FinishTo } from "@/lib/fab/finish";
import { requireCapability, statusChangeDenied } from "@/lib/mode";
import { applyEachPartChanges, applyPartChanges } from "@/lib/parts/apply";
import { computeStatus, statusMachine } from "@/lib/status";
import { isUuid } from "@/lib/uuid";

// Shop Fab's Work view (plan/shop-fab-work.md): Start and Finish, each one save, so Undo takes all
// its parts back at once and two people pressing together can't leave a job half done.

const { partGroups, groupMembers, parts, systems } = schema;

export type JobResult = { error?: string; groupId?: string; count?: number };

const WAITING: readonly string[] = ["Released", "Released P2+", "Gcoded", "Reproduction", "Secondary Production"];

// Start a batch: it gets the member's name when it has none (or with `takeOver`, theirs in place of
// someone else's), and its parts waiting at its machine go In process.
export async function startFabJob(groupId: string, takeOver = false): Promise<JobResult> {
  const member = await requireCapability("work");
  if (!isUuid(groupId)) return { error: "Unknown batch." };
  const waitingIn = async (exec: Pick<typeof db, "select">, machine: string) =>
    (
      await exec
        .select({ part: parts })
        .from(groupMembers)
        .innerJoin(parts, eq(parts.id, groupMembers.partId))
        .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)))
    )
      .map((r) => r.part)
      .filter((p) => fabStage(p) && statusMachine(p) === machine && WAITING.includes(computeStatus(p)));
  const [before] = await db.select({ machine: partGroups.machine }).from(partGroups).where(eq(partGroups.id, groupId));
  if (!before?.machine) return { error: "That batch is gone. Refresh the page." };
  const ids = (await waitingIn(db, before.machine)).map((p) => p.id);
  const denied = ids.length ? await statusChangeDenied(ids, { status: "In Process 1" }) : null;
  if (denied) return { error: denied };
  const result = await db.transaction(async (tx): Promise<JobResult> => {
    // Locked, so of two people pressing Start the second is told who has it.
    const [group] = await tx.select().from(partGroups).where(eq(partGroups.id, groupId)).for("update");
    if (!group?.machine) return { error: "That batch is gone. Refresh the page." };
    if (group.madeBy && group.madeBy !== member.name && !takeOver) return { error: `${group.madeBy} already has this one.` };
    if (group.madeBy !== member.name) await tx.update(partGroups).set({ madeBy: member.name }).where(eq(partGroups.id, groupId));
    const now = (await waitingIn(tx, group.machine)).map((p) => p.id);
    if (now.length) await applyPartChanges(now, { status: "In Process 1", atProcess: true }, { memberId: member.id, via: "ui", tx });
    return { groupId, count: now.length };
  });
  if (!result.error) revalidatePath("/robots", "layout");
  return result;
}

// Take parts nobody has: they become a batch in the member's name, In process at once.
export async function takeFabParts(robotId: string, partIds: string[], machineId: string): Promise<JobResult> {
  await requireCapability("work");
  const r = await createFabBatch(robotId, partIds, machineId, "In Process 1");
  if (r.error) return { error: r.error };
  return { groupId: r.groupIds?.[0], count: partIds.length };
}

// Finish parts at a machine: every piece made there (lib/fab/finish.ts). Parts that aren't at it
// any more are left alone.
export async function finishFabParts(robotId: string, partIds: string[], machineId: string, to: FinishTo): Promise<JobResult> {
  const member = await requireCapability("work");
  if (!isUuid(robotId) || !partIds.length || partIds.some((id) => !isUuid(id)) || !getMachine(machineId)) return { error: "Unknown part." };
  if (to !== "next" && to !== "post") return { error: "Unknown choice." };
  const rows = await db
    .select({ id: parts.id })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(and(inArray(parts.id, partIds), eq(systems.robotId, robotId), isNull(parts.removedFromCadAt)));
  if (!rows.length) return { error: "Unknown part." };
  const ids = rows.map((r) => r.id);
  const denied = to === "post" ? await statusChangeDenied(ids, { status: "Post Processing" }) : null;
  if (denied) return { error: denied };
  // Worked out from each row as it is once locked, not from what the phone showed.
  const { changed } = await applyEachPartChanges(
    ids.map((id) => ({ id, changes: {} })),
    { memberId: member.id, via: "ui", adjust: (row) => finishChanges(row, machineId, to) ?? {} },
  );
  revalidatePath("/robots", "layout");
  return changed ? { count: changed } : { error: "Someone already finished these. The page is up to date now." };
}
