"use server";

import { randomUUID } from "node:crypto";
import { logAdmin } from "@/lib/adminLog";
import { and, asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireCapability } from "@/lib/mode";
import { PART_KINDS } from "@/lib/parts/kind";
import { FAIL_OUTCOMES } from "@/lib/qa/checklist";
import { submitQa } from "@/lib/qa/qa";
import { checkUpload, PHOTO_MAX_BYTES, presignUpload, StorageNotConfiguredError } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { QA_PHOTO, startSize } from "@/lib/storage/uploads";
import { isUuid } from "@/lib/uuid";

// QA checklists (Harel, 2026-12-17, lib/qa/). Doing a QA and a part's own lines are CAD's review;
// the team's list is admins' (manage), on Settings → QA checklists.
type Result = { error?: string };
const { qaChecklistItems, partQaItems, partQaOff, parts } = schema;
const LINE_MAX = 200;

// `seen`: the line's words and size when it was answered (lib/qa/checklist.ts lineSeen).
const Answers = z.record(z.string().max(120), z.object({ pass: z.boolean(), seen: z.string().max(2000).optional() }));
const Outcome = z.enum(["approved", ...FAIL_OUTCOMES]);

// A photo of what failed (Harel, 2026-12-31): a presigned PUT for the browser's shrunk JPEG, signed for its exact size.
export async function startQaPhoto(size?: number): Promise<{ url: string; key: string } | { error: string }> {
  const member = await requireCapability("review");
  const sized = startSize(size, PHOTO_MAX_BYTES);
  if ("error" in sized) return sized;
  if (!(await takeUpload(member.id, sized.bytes))) return { error: UPLOAD_CAP_REACHED };
  try {
    const key = `qa/photos/${randomUUID()}.jpg`;
    return { url: await presignUpload(key, sized.bytes), key };
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return { error: err.message };
    throw err;
  }
}

// An approval answers with its history batch: the card's Undo takes back exactly that (undoQaApproval).
// `photo`: a fail's photo, uploaded with startQaPhoto.
export async function submitPartQa(partId: string, answers: unknown, outcome: unknown, note: string | null, failed?: number, photo?: string | null): Promise<Result & { batchId?: string }> {
  const member = await requireCapability("review");
  const a = Answers.safeParse(answers);
  const o = Outcome.safeParse(outcome);
  if (!isUuid(partId) || !a.success || !o.success) return { error: "That QA doesn't look right." };
  if (photo != null && (typeof photo !== "string" || !QA_PHOTO.test(photo))) return { error: "That photo doesn't look right." };
  if (photo && o.data !== "approved") {
    const bad = await checkUpload(photo, PHOTO_MAX_BYTES);
    if (bad) return { error: bad };
  }
  const r = await submitQa(partId, a.data, o.data, typeof note === "string" ? note : null, member.id, failed, o.data === "approved" ? null : (photo ?? null));
  if ("error" in r) return r;
  revalidatePath("/robots", "layout");
  revalidatePath("/cots", "layout");
  if (o.data === "In Order List") revalidatePath("/inventory");
  return o.data === "approved" ? { batchId: r.batchId } : {};
}

const cleanLine = (text: string) => text.trim().replace(/\s+/g, " ").slice(0, LINE_MAX);

// A part's own lines go on the part a spare copy was made from, so both are checked the same.
export async function addPartQaLine(partId: string, text: string): Promise<Result> {
  const member = await requireCapability("review");
  const line = cleanLine(text);
  if (!isUuid(partId) || !line) return { error: "Write the line to check." };
  const [part] = await db.select({ id: parts.id, spareOf: parts.spareOf }).from(parts).where(eq(parts.id, partId));
  if (!part) return { error: "Unknown part." };
  await db.insert(partQaItems).values({ partId: part.spareOf ?? part.id, text: line, createdBy: member.id });
  return {};
}

export async function deletePartQaLine(id: string): Promise<Result> {
  await requireCapability("review");
  if (!isUuid(id)) return { error: "Unknown line." };
  await db.delete(partQaItems).where(eq(partQaItems.id, id));
  return {};
}

// Puts back a line Claude took off; it stays on the part's list for good.
export async function putBackQaLine(partId: string, key: string): Promise<Result> {
  await requireCapability("review");
  if (!isUuid(partId) || typeof key !== "string") return { error: "Unknown line." };
  const [part] = await db.select({ id: parts.id, spareOf: parts.spareOf }).from(parts).where(eq(parts.id, partId));
  if (!part) return { error: "Unknown part." };
  await db.update(partQaOff).set({ putBackAt: new Date() }).where(and(eq(partQaOff.partId, part.spareOf ?? part.id), eq(partQaOff.lineKey, key)));
  return {};
}

// The team's list.
const Rule = z.object({
  type: z.enum(["made", "cots"]).optional(),
  kinds: z.array(z.enum(PART_KINDS)).max(PART_KINDS.length).optional(),
  final: z.boolean().optional(),
  drawing: z.boolean().optional(),
  machines: z.array(z.string().max(40)).max(40).optional(),
  groups: z.array(z.string().max(40)).max(20).optional(),
  categories: z.array(z.string().max(60)).max(80).optional(),
});
const Line = z.object({ text: z.string(), rule: Rule });

export async function addQaLine(input: unknown): Promise<Result> {
  const admin = await requireCapability("manage");
  await logAdmin(admin.id, "Added QA checklist line", null);
  const p = Line.safeParse(input);
  const text = p.success ? cleanLine(p.data.text) : "";
  if (!p.success || !text) return { error: "Write the line to check." };
  await db.insert(qaChecklistItems).values({
    text,
    rule: p.data.rule,
    position: sql`(select coalesce(max(${qaChecklistItems.position}), -1) + 1 from ${qaChecklistItems})`,
  });
  revalidatePath("/settings");
  return {};
}

export async function updateQaLine(id: string, input: unknown): Promise<Result> {
  const admin = await requireCapability("manage");
  await logAdmin(admin.id, "Edited QA checklist line", null);
  const p = Line.partial().safeParse(input);
  if (!isUuid(id) || !p.success) return { error: "That change doesn't look right." };
  const set: Partial<typeof qaChecklistItems.$inferInsert> = {};
  if (p.data.text !== undefined) {
    const text = cleanLine(p.data.text);
    if (!text) return { error: "Write the line to check." };
    set.text = text;
  }
  if (p.data.rule !== undefined) set.rule = p.data.rule;
  if (Object.keys(set).length) await db.update(qaChecklistItems).set(set).where(eq(qaChecklistItems.id, id));
  revalidatePath("/settings");
  return {};
}

export async function deleteQaLine(id: string): Promise<Result> {
  const admin = await requireCapability("manage");
  await logAdmin(admin.id, "Deleted QA checklist line", null);
  if (!isUuid(id)) return { error: "Unknown line." };
  // QAs already done keep the line as it was checked (qa_checks.items).
  await db.delete(qaChecklistItems).where(eq(qaChecklistItems.id, id));
  revalidatePath("/settings");
  return {};
}

// Puts a line in another's place (its neighbour in its section, which may be further off in the whole list).
export async function moveQaLine(id: string, toId: string): Promise<Result> {
  await requireCapability("manage");
  if (!isUuid(id) || !isUuid(toId)) return { error: "Unknown line." };
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('qa_checklist_items'))`);
    const ids = (await tx.select({ id: qaChecklistItems.id }).from(qaChecklistItems).orderBy(asc(qaChecklistItems.position), asc(qaChecklistItems.createdAt))).map((r) => r.id);
    const at = ids.indexOf(id);
    const to = ids.indexOf(toId);
    if (at < 0 || to < 0) return;
    [ids[at], ids[to]] = [ids[to], ids[at]];
    for (const [i, k] of ids.entries()) await tx.update(qaChecklistItems).set({ position: i }).where(eq(qaChecklistItems.id, k));
  });
  revalidatePath("/settings");
  return {};
}
