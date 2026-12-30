"use server";

import { revalidatePath } from "next/cache";
import { undoBatch } from "@/lib/actions/revert";
import { checkCapability } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";

// Undo after approving a QA (a Ready QA card, the dashboard's Ready QA box): the approval's own
// history batch goes back, so the part is exactly as the QA found it, its processes and counts
// included. Only the member's own approval (undoBatch checks), and only while nothing changed it since.
// The QA record stays, as what happened (submitQa).
export async function undoQaApproval(batchId: string): Promise<{ error?: string; message?: string }> {
  const { member, error } = await checkCapability("review");
  if (error !== undefined) return { error };
  if (!isUuid(batchId)) return { error: "Nothing to undo." };
  const r = await undoBatch(batchId, member.id);
  if (!r.batchId) return { error: r.skipped ? "Nothing to undo: the part changed again since." : r.message };
  revalidatePath("/robots", "layout");
  return { message: r.message };
}
