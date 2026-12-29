"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { NotEnough, NothingToLend, addToLend, borrowLeftovers, createLend, settleLeftover, deleteLend, lendAgain, removeLent, returnLent, setLentPhoto, unlendable, updateLend, type LendFields, type LendPick } from "@/lib/inventory/lends";
import { requireCapability } from "@/lib/mode";
import { PHOTO_MAX_BYTES, checkUpload, deleteObject } from "@/lib/storage/r2";
import { isUuid } from "@/lib/uuid";

// `leftovers`: items made just for a borrow, now all given back and at 0: keep or delete? `short`:
// how many couldn't be given back because the shelf didn't have them.
export type LendResult = { error?: string; id?: string; leftovers?: { id: string; name: string }[]; short?: number };

// A photo the browser uploaded (inventory photo.tsx), as the inventory actions check it.
const PHOTO_KEY = /^inventory\/photos\/[0-9a-f-]{36}\.jpg$/;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const fieldsSchema = z.object({
  team: z.string().trim().min(1, "Write the team's number or name.").max(120),
  lentOn: day,
  returnBy: day.nullable(),
  note: z.string().trim().max(2000).nullable(),
  contactId: z.uuid().nullable(),
});
const picksSchema = z
  .array(
    z.union([
      z.object({ itemId: z.uuid(), count: z.number().int().min(1).max(100000), made: z.boolean().optional() }),
      // A custom part: not on the shelf, just its name (Harel, 2026-12-04).
      z.object({ name: z.string().trim().min(1, "Name the custom part.").max(200), count: z.number().int().min(1).max(100000), imagePath: z.string().regex(PHOTO_KEY, "Unknown photo.").nullable().optional() }),
    ]),
  )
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
  const made = new Set<string>();
  const custom: Extract<LendPick, { name: string }>[] = [];
  for (const p of r.data) {
    if ("itemId" in p) {
      merged.set(p.itemId, (merged.get(p.itemId) ?? 0) + p.count);
      if (p.made) made.add(p.itemId);
    } else custom.push(p);
  }
  const refused = await unlendable([...merged.keys()]);
  if (refused.size) return [...refused.values()][0];
  // A custom part's photo is checked once it arrived, like any upload (SEC-4).
  for (const p of custom) {
    const bad = p.imagePath ? await checkUpload(p.imagePath, PHOTO_MAX_BYTES) : null;
    if (bad) return bad;
  }
  return [...[...merged].map(([itemId, count]) => ({ itemId, count, ...(made.has(itemId) && { made: true }) })), ...custom];
}

// Lend to team, or to one of our projects (Harel, 2026-12-27): the window after Next.
export async function lendToTeam(fieldsIn: unknown, picksIn: unknown, toProject = false): Promise<LendResult> {
  const member = await requireCapability("work");
  const fields = parseFields(fieldsIn);
  if (typeof fields === "string") return { error: fields };
  const picks = await parsePicks(picksIn);
  if (typeof picks === "string") return { error: picks };
  const cats = await listCategories(); // cached, read before the transaction
  try {
    const { id } = await createLend(fields, picks, { memberId: member.id, via: "ui", cats }, "out", toProject === true ? "project" : "team", { exact: true });
    refresh();
    return { id };
  } catch (e) {
    if (e instanceof NothingToLend || e instanceof NotEnough) return { error: e.message };
    throw e;
  }
}

// Lend to us (Harel, 2026-12-17): the window after Next. The picks come onto the shelf.
export async function borrowFromTeam(fieldsIn: unknown, picksIn: unknown): Promise<LendResult> {
  const member = await requireCapability("work");
  const fields = parseFields(fieldsIn);
  if (typeof fields === "string") return { error: fields };
  const picks = await parsePicks(picksIn);
  if (typeof picks === "string") return { error: picks };
  if (picks.some((p) => "name" in p)) return { error: "Pick an item from the shelf or make a new one." };
  const cats = await listCategories();
  const { id } = await createLend(fields, picks, { memberId: member.id, via: "ui", cats }, "in");
  refresh();
  return { id };
}

// The open card's +: more items on the same lend.
export async function addToLendAction(lendId: string, picksIn: unknown): Promise<LendResult> {
  const member = await requireCapability("work");
  if (!isUuid(lendId)) return { error: "Unknown lend." };
  const picks = await parsePicks(picksIn);
  if (typeof picks === "string") return { error: picks };
  const cats = await listCategories();
  let taken: number | null;
  try {
    taken = await addToLend(lendId, picks, { memberId: member.id, via: "ui", cats }, { exact: true });
  } catch (e) {
    if (e instanceof NotEnough) return { error: e.message };
    throw e;
  }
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

// An item's Return in the open card (`itemRowId`, maybe just `amount` of it), or the window's
// Return all (null).
export async function returnLentItems(lendId: string, itemRowId: string | null, amount?: number): Promise<LendResult> {
  const member = await requireCapability("work");
  if (!isUuid(lendId) || (itemRowId !== null && !isUuid(itemRowId))) return { error: "Unknown lend." };
  if (amount !== undefined && !(Number.isFinite(amount) && amount > 0)) return { error: "Type how many to return." };
  const cats = await listCategories();
  const { short } = await db.transaction((tx) => returnLent(tx, lendId, itemRowId, { memberId: member.id, via: "ui", cats }, { split: true, amount }));
  refresh();
  return { id: lendId, short, leftovers: await borrowLeftovers(lendId) };
}

// The give-back popup's answer for an item made just for a borrow: keep it at 0, or delete it.
export async function settleBorrowedItem(itemId: string, keep: boolean): Promise<LendResult> {
  const member = await requireCapability(keep ? "work" : "discard");
  if (!isUuid(itemId)) return { error: "Unknown item." };
  if (!(await settleLeftover(itemId, keep, member.id))) return { error: "That item was already settled." };
  refresh();
  return {};
}

// A returned item's Back to lent: off the shelf again, onto the same lend.
export async function lendAgainAction(lendId: string, itemRowId: string): Promise<LendResult> {
  const member = await requireCapability("work");
  if (!isUuid(lendId) || !isUuid(itemRowId)) return { error: "Unknown lend." };
  const cats = await listCategories();
  try {
    if (!(await lendAgain(lendId, itemRowId, { memberId: member.id, via: "ui", cats }))) return { error: "That item isn't returned any more." };
  } catch (e) {
    if (e instanceof NothingToLend) return { error: "There's none of it on the shelf to lend again." };
    throw e;
  }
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

// An item's × on the open lend: off the lend (back on the shelf when still out). The last one takes
// the lend with it.
export async function removeLentItem(lendId: string, itemRowId: string): Promise<LendResult & { lendGone?: boolean }> {
  const member = await requireCapability("work");
  if (!isUuid(lendId) || !isUuid(itemRowId)) return { error: "Unknown lend." };
  const cats = await listCategories();
  const r = await removeLent(lendId, itemRowId, { memberId: member.id, via: "ui", cats });
  if (!r) return { error: "That item isn't on the lend any more." };
  if (r.imagePath) await deleteObject(r.imagePath).catch(() => {});
  refresh();
  return { id: lendId, lendGone: r.lendGone };
}

// A custom part's picture on the open lend (Harel, 2026-12-04): the photo the browser uploaded.
export async function setLentPhotoAction(lendId: string, itemRowId: string, key: string): Promise<LendResult> {
  await requireCapability("work");
  if (!isUuid(lendId) || !isUuid(itemRowId) || !PHOTO_KEY.test(key)) return { error: "Unknown photo." };
  const bad = await checkUpload(key, PHOTO_MAX_BYTES);
  if (bad) return { error: bad };
  const before = await setLentPhoto(lendId, itemRowId, key);
  if (before === false) return { error: "That part isn't on the lend any more." };
  if (before && before !== key) await deleteObject(before).catch(() => {});
  refresh();
  return { id: lendId };
}
