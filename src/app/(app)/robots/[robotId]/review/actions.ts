"use server";

import { revalidatePath } from "next/cache";
import { checkCapability, requireCapability, statusChangeDenied } from "@/lib/mode";
import { partChangesCapability } from "@/components/shell/mode";
import { partChangesSchema } from "@/lib/parts/changesSchema";
import { approveInventoryReviews, dismissInventoryReviews, rejectInventoryReviews } from "@/lib/review/inventory";
import { approveReviews, dismissReviews, editSuggestedPart, okSetups, partReview, partReviewsFor, rejectReviewFields, rejectReviews, setupFacts, suggestOnePart, suggestRobotSetups } from "@/lib/review/review";
import type { SetupFact } from "@/lib/parts/alike";
import { isUuid } from "@/lib/uuid";

export type ActionResult = { error?: string; message?: string };

// Approve and Reject revalidate before they return, so the page's next props already leave the
// decided parts out (the page hides them the moment they're clicked).
function refresh() {
  revalidatePath("/robots", "layout");
}

export async function approveParts(partIds: string[]): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  await approveReviews(partIds, member.id);
  refresh();
  return {};
}

export async function rejectParts(partIds: string[]): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  const { keptEdits } = await rejectReviews(partIds, member.id);
  refresh();
  return keptEdits ? { message: `Put back the suggestion. ${keptEdits} field${keptEdits === 1 ? " was" : "s were"} edited since and kept as edited.` } : {};
}

// The card's X: the part leaves To Review as it is now. A link waiting for Approve isn't made,
// and isn't remembered as rejected either.
export async function dismissParts(partIds: string[]): Promise<ActionResult> {
  await requireCapability("review");
  if (partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  await dismissReviews(partIds);
  refresh();
  return {};
}

export async function dismissInventory(ids: string[]): Promise<ActionResult> {
  await requireCapability("review");
  if (ids.some((id) => !isUuid(id))) return { error: "Unknown change." };
  await dismissInventoryReviews(ids);
  refresh();
  return {};
}

// To Review's Inventory section: a Claude's edits to items and new categories.
export async function approveInventory(ids: string[]): Promise<ActionResult> {
  await requireCapability("review");
  if (ids.some((id) => !isUuid(id))) return { error: "Unknown change." };
  await approveInventoryReviews(ids);
  refresh();
  return {};
}

export async function rejectInventory(ids: string[]): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (ids.some((id) => !isUuid(id))) return { error: "Unknown change." };
  const { keptEdits } = await rejectInventoryReviews(ids, member.id);
  refresh();
  revalidatePath("/inventory", "layout");
  return keptEdits ? { message: `Put back the old values. ${keptEdits} field${keptEdits === 1 ? " was" : "s were"} edited since and kept as edited.` } : {};
}

// Runs the site's rules over the robot's parts that have no material or processes. Reads the
// 3D model's files for part sizes; never calls Onshape. With a systemId, only that subsystem's parts.
export async function suggestSetup(robotId: string, systemId?: string): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (!isUuid(robotId) || (systemId && !isUuid(systemId))) return { error: "Unknown robot." };
  const { checked, suggested, linked } = await suggestRobotSetups(robotId, member.id, systemId);
  refresh();
  if (!checked) return { message: `Every part${systemId ? " in this subsystem" : ""} already has a material and processes.` };
  const left = checked - suggested;
  return {
    message:
      `Set up ${suggested} of ${checked} parts that needed it.` +
      (linked ? ` Suggested ${linked} inventory ${linked === 1 ? "link" : "links"}.` : "") +
      (left ? ` ${left} need a person or Claude: ask it to "set up the parts of this robot that have no material".` : ""),
  };
}

// ---------- one part, from its window ----------

export type PartReviewState = Awaited<ReturnType<typeof partReview>>;

export async function partReviewState(partId: string): Promise<PartReviewState> {
  await requireCapability("work");
  if (!isUuid(partId)) return null;
  return partReview(partId);
}

// The Approve deck: what waits for each of the page's suggested parts, in one read. The ids come
// comma-separated: GET reads (src/lib/reads.ts) take text arguments only.
export async function partReviewStates(ids: string): Promise<Record<string, NonNullable<PartReviewState>>> {
  await requireCapability("review");
  const partIds = String(ids ?? "").split(",").filter(Boolean);
  if (partIds.length > 2000 || partIds.some((id) => !isUuid(id))) return {};
  return partReviewsFor(partIds);
}

// The part window's Suggest: setup rules plus auto-link on that one part, into To Review.
export async function suggestPart(partId: string): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (!isUuid(partId)) return { error: "Unknown part." };
  const r = await suggestOnePart(partId, member.id);
  if (!r) return { error: "Unknown part." };
  refresh();
  if (!r.setUp && !r.linked) return { message: "Nothing to change: the part's material and processes are already what Suggest would pick, and no inventory item clearly matches it." };
  return {};
}

// ---------- the Approve deck's card, edited in place (Harel, 2026-12-21) ----------

// A suggested field changed on the card: the same checks as any part edit (updatePart), and the
// new value becomes the suggestion's.
export async function editSuggestion(partId: string, changes: unknown): Promise<ActionResult> {
  if (!isUuid(partId)) return { error: "Unknown part." };
  const parsed = partChangesSchema.safeParse(changes);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { member, error } = await checkCapability(partChangesCapability(parsed.data));
  if (error !== undefined) return { error };
  const denied = await statusChangeDenied([partId], parsed.data);
  if (denied) return { error: denied };
  await editSuggestedPart(partId, parsed.data, member.id);
  refresh();
  return {};
}

// The ✕ beside one suggested row: those fields back to their old values, off the suggestion.
export async function rejectSuggestionFields(partId: string, fields: string[]): Promise<ActionResult> {
  const member = await requireCapability("review");
  if (!isUuid(partId) || !Array.isArray(fields) || fields.length > 20 || fields.some((f) => typeof f !== "string")) return { error: "Unknown part." };
  await rejectReviewFields(partId, fields, member.id);
  refresh();
  return {};
}

// ---------- Set up: alike parts together (Harel, 2026-12-31) ----------

// GET read: ids comma-separated, as partReviewStates.
export async function setupFactsOf(ids: string): Promise<Record<string, SetupFact>> {
  await requireCapability("review");
  const partIds = String(ids ?? "").split(",").filter(Boolean);
  if (partIds.length > 2000 || partIds.some((id) => !isUuid(id))) return {};
  return setupFacts(partIds);
}

// One row's OK: the same setup on every part of the row.
export async function okSetup(partIds: string[], changes: unknown): Promise<ActionResult & { done?: string[] }> {
  const member = await requireCapability("review");
  if (!Array.isArray(partIds) || !partIds.length || partIds.length > 2000 || partIds.some((id) => !isUuid(id))) return { error: "Unknown part." };
  const parsed = partChangesSchema.safeParse(changes);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { classification, material, inventoryItemId, process1, addedProcesses } = parsed.data;
  const set = Object.fromEntries(Object.entries({ classification, material, inventoryItemId, process1, addedProcesses }).filter(([, v]) => v !== undefined)) as typeof parsed.data;
  const { done, left } = await okSetups(partIds.map((id) => ({ id, changes: set })), member.id);
  refresh();
  return { done, ...(left && { message: left === 1 ? "1 part was set up or released by someone else meanwhile, and stayed as it is." : `${left} parts were set up or released by someone else meanwhile, and stayed as they are.` }) };
}
