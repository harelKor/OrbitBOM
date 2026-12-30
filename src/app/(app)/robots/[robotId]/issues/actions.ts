"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db, schema } from "@/db";
import { hasIssues } from "@/lib/issues/rules";
import { ABOUTS, brokeBefore, CAUSES, CHANGES, DURING, FIXES, ISSUE_PHOTO, KINDS, MAX_PHOTOS, MAX_TEXT, type InPlace, type IssueState } from "@/lib/issues/rules";
import { closeIssue, createIssue, deleteIssue, fixOnOther, identOf, inPlaceOf, IssueError, issuePart, issuePartName, makeStronger, markIssueFixed, otherRobotOf, reopenIssue, setIssueFix, setIssueOwner } from "@/lib/issues/issues";
import { requireMember, type Member } from "@/lib/auth";
import { allIssues, robotLabel } from "@/lib/data/issues";
import { checkCapability, getMode } from "@/lib/mode";
import type { Mode } from "@/components/shell/mode";
import { CommentError } from "@/lib/reviews/comments";
import { checkUpload, PHOTO_MAX_BYTES, presignUpload, StorageNotConfiguredError } from "@/lib/storage/r2";
import { takeUpload, UPLOAD_CAP_REACHED } from "@/lib/storage/uploadCap";
import { startSize } from "@/lib/storage/uploads";
import { isUuid } from "@/lib/uuid";

export type IssueResult = { error?: string; id?: string; robotId?: string };

const keys = <T extends string>(list: readonly { key: T }[]) => list.map((x) => x.key) as [T, ...T[]];
const id = z.string().uuid();
const text = z.string().max(MAX_TEXT, `Keep it under ${MAX_TEXT} characters.`);
const issueSchema = z.object({
  robotId: id,
  about: z.enum(ABOUTS),
  kind: z.enum(KINDS),
  systemId: id.nullable(),
  partId: id.nullable(),
  what: text,
  photos: z.array(z.string().regex(ISSUE_PHOTO)).max(MAX_PHOTOS),
  quantity: z.number().int().min(1).max(999),
  during: z.enum(keys(DURING)).nullable(),
  event: z.string().max(80).nullable(),
  match: z.string().max(40).nullable(),
  fix: z.enum(FIXES).nullable(),
});
const closeSchema = z.object({ causeKind: z.enum(keys(CAUSES)).nullable(), cause: text, change: z.enum(keys(CHANGES)), lesson: text });

// Runs one write as the member in their mode: a refusal comes back as `{ error }`. Issues move
// parts and the shelf, and show in the side menu, so the robots' and inventory's pages reload.
async function run(member: Member, work: (member: Member, mode: Mode) => Promise<IssueResult | void>): Promise<IssueResult> {
  try {
    const r = await work(member, await getMode());
    revalidatePath("/robots", "layout");
    revalidatePath("/inventory", "layout");
    return r ?? {};
  } catch (err) {
    if (err instanceof IssueError || err instanceof CommentError) return { error: err.message };
    throw err;
  }
}
const GONE = { error: "That issue is gone." };

// Step 1 of a photo: a presigned PUT for the browser's shrunk JPEG, signed for its exact size.
export async function startIssuePhoto(size?: number): Promise<{ url: string; key: string } | { error: string }> {
  const { member, error } = await checkCapability("work");
  if (error !== undefined) return { error };
  const sized = startSize(size, PHOTO_MAX_BYTES);
  if ("error" in sized) return sized;
  if (!(await takeUpload(member.id, sized.bytes))) return { error: UPLOAD_CAP_REACHED };
  try {
    const key = `issues/photos/${randomUUID()}.jpg`;
    return { url: await presignUpload(key, sized.bytes), key };
  } catch (err) {
    if (err instanceof StorageNotConfiguredError) return { error: err.message };
    throw err;
  }
}

export async function openIssue(input: unknown): Promise<IssueResult> {
  const { member, error } = await checkCapability("work");
  if (error !== undefined) return { error };
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  for (const key of parsed.data.photos) {
    const bad = await checkUpload(key, PHOTO_MAX_BYTES);
    if (bad) return { error: bad };
  }
  return run(member, (m, mode) => createIssue(m, mode, parsed.data));
}

export async function giveIssue(issueId: string, ownerId: string | null): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId) || (ownerId && !isUuid(ownerId))) return GONE;
  return run(member, (m, mode) => setIssueOwner(m, mode, issueId, ownerId));
}

export async function changeIssueFix(issueId: string, fix: string | null): Promise<IssueResult> {
  const member = await requireMember();
  const parsed = issueSchema.shape.fix.safeParse(fix);
  if (!isUuid(issueId) || !parsed.success) return GONE;
  return run(member, (m, mode) => setIssueFix(m, mode, issueId, parsed.data));
}

export async function fixIssue(issueId: string): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId)) return GONE;
  return run(member, (m, mode) => markIssueFixed(m, mode, issueId));
}

export async function finishIssue(issueId: string, closing: unknown): Promise<IssueResult> {
  const member = await requireMember();
  const parsed = closeSchema.safeParse(closing);
  if (!isUuid(issueId)) return GONE;
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  return run(member, (m, mode) => closeIssue(m, mode, issueId, parsed.data));
}

export async function backIssue(issueId: string): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId)) return GONE;
  return run(member, (m, mode) => reopenIssue(m, mode, issueId));
}

export async function removeIssue(issueId: string): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId)) return GONE;
  return run(member, (m, mode) => deleteIssue(m, mode, issueId));
}

export async function strongerIssue(issueId: string): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId)) return GONE;
  return run(member, (m, mode) => makeStronger(m, mode, issueId));
}

export async function copyIssueToOther(issueId: string): Promise<IssueResult> {
  const member = await requireMember();
  if (!isUuid(issueId)) return GONE;
  return run(member, (m, mode) => fixOnOther(m, mode, issueId));
}

// ---------- Reads the windows make as they open (GET /api/reads, lib/readList.ts) ----------

export type EarlierIssue = { id: string; robotId: string; robot: string; happenedAt: string; what: string; state: IssueState };

async function earlier(ident: Parameters<typeof brokeBefore>[0], exceptId?: string): Promise<EarlierIssue[]> {
  const [rows, robots] = await Promise.all([allIssues(), db.select({ id: schema.robots.id, name: schema.robots.name, kind: schema.robots.kind }).from(schema.robots)]);
  const label = new Map(robots.map((r) => [r.id, robotLabel(r)]));
  return brokeBefore(ident, rows, exceptId).map((r) => ({ id: r.id, robotId: r.robotId, robot: label.get(r.robotId) ?? "", happenedAt: r.happenedAt.toISOString(), what: r.what, state: r.state }));
}

// The part window's This broke: what can go in its place, and when it broke before.
export async function partIssues(partId: string): Promise<{ partId: string; name: string; quantity: number; robotId: string; inPlace: InPlace; before: EarlierIssue[] } | null> {
  await requireMember();
  if (!isUuid(partId)) return null;
  const found = await issuePart(partId);
  if (!found) return null;
  const [robot] = await db.select({ kind: schema.robots.kind, phase: schema.robots.phase }).from(schema.robots).where(eq(schema.robots.id, found.robotId));
  if (!robot || !hasIssues(robot)) return null;
  const { part, robotId } = found;
  const [inPlace, before, name] = await Promise.all([inPlaceOf(part, await getMode()), earlier(identOf(part)), issuePartName(part)]);
  return { partId: part.id, name, quantity: Math.max(part.quantity, 1), robotId, inPlace, before };
}

// An open issue's window: the same for its part, and the other robot it can be fixed on too.
export async function issueDetails(issueId: string): Promise<{ inPlace: InPlace | null; before: EarlierIssue[]; other: { label: string } | null; onOther: { id: string; robotId: string } | null } | null> {
  await requireMember();
  if (!isUuid(issueId)) return null;
  const rows = await allIssues();
  const issue = rows.find((r) => r.id === issueId);
  if (!issue) return null;
  const found = issue.partId && issue.kind === "broke" ? await issuePart(issue.partId) : null;
  const made = rows.find((r) => r.fromIssueId === issueId);
  const [inPlace, before, other] = await Promise.all([found ? inPlaceOf(found.part, await getMode()) : null, issue.about === "part" ? earlier(issue, issueId) : [], made ? null : otherRobotOf(issue)]);
  return { inPlace, before, other: other && { label: other.label }, onOther: made ? { id: made.id, robotId: made.robotId } : null };
}
