"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { NothingToLend, addToLend, createLend, deleteLend, returnLent, unlendable, updateLend, type LendFields } from "@/lib/inventory/lends";
import { requireCapability } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";

export type LendResult = { error?: string; id?: string };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const fieldsSchema = z.object({
  team: z.string().trim().min(1, "Write the team's number or name.").max(120),
  lentOn: day,
  returnBy: day.nullable(),
  note: z.string().trim().max(2000).nullable(),
  contactId: z.uuid().nullable(),
});
const picksSchema = z
  .array(z.object({ itemId: z.uuid(), count: z.number().int().min(1).max(100000) }))
  .min(1, "Pick at least one item.")
  .max(500);

const refresh = () => {
  revalidatePath("/inventory", "layout");
};

function parseFields(input: unknown): LendFields | string {
  const r = fieldsSchema.safeParse(input);
  if (!r.success) return r.error.issues[0]?.message ?? "Check the lend's details.";
  const f = r.data;
  if (f.returnBy && f.returnBy < f.lentOn) return "The return date is before the day it was lent.";
  return { ...f, note: f.note || null };
}

async function parsePicks(input: unknown) {
  const r = picksSchema.safeParse(input);
  if (!r.success) return r.error.issues[0]?.message ?? "Pick at least one item.";
  // The same item picked twice counts once, with both counts.
  const merged = new Map<string, number>();
  for (const p of r.data) merged.set(p.itemId, (merged.get(p.itemId) ?? 0) + p.count);
  const picks = [...merged].map(([itemId, count]) => ({ itemId, count }));
  const refused = await unlendable(picks.map((p) => p.itemId));
  if (refused.size) return [...refused.values()][0];
  return picks;
}

// Lend to team: the window after Next.
export async function lendToTeam(fieldsIn: unknown, picksIn: unknown): Promise<LendResult> {
  const member = await requireCapability("work");
  const fields = parseFields(fieldsIn);
  if (typeof fields === "string") return { error: fields };
  const picks = await parsePicks(picksIn);
  if (typeof picks === "string") return { error: picks };
  const cats = await listCategories(); // cached, read before the transaction
  try {
    const { id } = await createLend(fields, picks, { memberId: member.id, via: "ui", cats });
    refresh();
    return { id };
  } catch (e) {
    if (e instanceof NothingToLend) return { error: e.message };
    throw e;
  }
}

// The open card's +: more items on the same lend.
export async function addToLendAction(lendId: string, picksIn: unknown): Promise<LendResult> {
  const member = await requireCapability("work");
  if (!isUuid(lendId)) return { error: "Unknown lend." };
  const picks = await parsePicks(picksIn);
  if (typeof picks === "string") return { error: picks };
  const cats = await listCategories();
  const taken = await addToLend(lendId, picks, { memberId: member.id, via: "ui", cats });
  if (taken === null) return { error: "That lend was deleted." };
  if (!taken) return { error: "None of those items has anything on the shelf to lend." };
  refresh();
  return { id: lendId };
}

// The card's ✏: team, dates, note, contact.
export async function editLend(lendId: string, fieldsIn: unknown): Promise<LendResult> {
  await requireCapability("work");
  if (!isUuid(lendId)) return { error: "Unknown lend." };
  const fields = parseFields(fieldsIn);
  if (typeof fields === "string") return { error: fields };
  if (!(await updateLend(lendId, fields))) return { error: "That lend was deleted." };
  refresh();
  return { id: lendId };
}

// An item's Return in the open card (`itemRowId`), or the window's Return all (null).
export async function returnLentItems(lendId: string, itemRowId: string | null): Promise<LendResult> {
  const member = await requireCapability("work");
  if (!isUuid(lendId) || (itemRowId !== null && !isUuid(itemRowId))) return { error: "Unknown lend." };
  const cats = await listCategories();
  await db.transaction((tx) => returnLent(tx, lendId, itemRowId, { memberId: member.id, via: "ui", cats }));
  refresh();
  return { id: lendId };
}

// The window's Delete: a lend made by mistake. What's still out goes back on the shelf.
export async function deleteLendAction(lendId: string): Promise<LendResult> {
  const member = await requireCapability("discard");
  if (!isUuid(lendId)) return { error: "Unknown lend." };
  const cats = await listCategories();
  await deleteLend(lendId, { memberId: member.id, via: "ui", cats });
  refresh();
  return {};
}
