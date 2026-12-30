"use server";

import { eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { RELEASED_LATER, IN_PROCESS_LATER } from "@/config/statuses";
import { db, schema } from "@/db";
import { requireCapability, statusChangeDenied } from "@/lib/mode";
import { planUndo, restorable } from "@/lib/parts/undo";
import { revertAiBatch } from "@/lib/review/review";
import { computeStatus, type StatusInput } from "@/lib/status";
import { isUuid } from "@/lib/uuid";

export type ActionResult = { error?: string; message?: string };

// Revert change on an AI log: everything that run changed goes back to before it. Any member on a
// team can revert, not only admins (Harel, 2026-12-01); read-only members change nothing anywhere.
// Only a run the AI logs page lists, and only what the member could set by hand.
export async function revertLog(batchId: string): Promise<ActionResult> {
  const member = await requireCapability("work");
  if (!isUuid(batchId)) return { error: "Unknown change." };
  const [log] = await db.select({ id: schema.aiLogs.id }).from(schema.aiLogs).where(eq(schema.aiLogs.batchId, batchId)).limit(1);
  if (!log) return { error: "That change isn't on the AI logs." };
  const denied = await statusesDenied(batchId);
  if (denied) return { error: denied };
  const { message } = await revertAiBatch(batchId, member.id, "ui");
  revalidatePath("/", "layout");
  return { message };
}

// The statuses the revert would put back follow the member's status rules, as if picked by hand
// (statusChangeDenied). Back to Not Started is always allowed: that is the run undone whole.
async function statusesDenied(batchId: string): Promise<string | null> {
  const plan = await planUndo(batchId);
  if (!plan?.reverts.length) return null;
  const ids = [...new Set(plan.reverts.map((r) => r.partId))];
  const rows = await db.select().from(schema.parts).where(inArray(schema.parts.id, ids));
  for (const row of rows) {
    const after: Record<string, unknown> = { ...row };
    for (const r of plan.reverts) if (r.partId === row.id && r.field in row) after[r.field] = restorable(r.field, r.to);
    const from = computeStatus(row);
    const to = computeStatus(after as unknown as StatusInput);
    if (to === from || to === "Not Started") continue;
    // A process number belongs to the restored processes, not the part as it is now: its group's rules.
    const status = to === RELEASED_LATER ? "Released" : to === IN_PROCESS_LATER ? "In Process 1" : to;
    const denied = await statusChangeDenied([row.id], { status, note: (after.note as string | null) ?? null });
    if (denied) return `${row.displayName ?? row.onshapeName ?? "A part"}: ${denied}`;
  }
  return null;
}
