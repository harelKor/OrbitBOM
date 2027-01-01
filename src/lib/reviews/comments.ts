import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { can, type Mode } from "@/components/shell/mode";
import { db, schema } from "@/db";
import { pushCommentGivenLater, pushCommentsLater } from "@/lib/push/events";
import type { ModelKind } from "@/db/schema";
import type { Member } from "@/lib/auth";
import { cleanView, type ViewState } from "@/components/viewer/viewState";
import { plainKey } from "@/lib/versions/versionDiff";
import { deleteObject } from "@/lib/storage/r2";
import { cleanAnchor } from "./anchor";
import { MAX_AI_BODY } from "./claude";
import { reviewForNewComment } from "./designReviews";
import { fixedAtVersion, fixedNow } from "./fixedIn";
import { maySnip } from "./snipPath";
import { cleanStrokes, mergeStrokes } from "./snipStrokes";
import { allowedStatuses, COMMENT_STATUSES, isActive, needsNote, type CommentStatus } from "./status";

// A snip as the browser sends it: its picture already uploaded (/api/review-snips), its lines.
export type SnipInput = { path: string; w: number; h: number; strokes: unknown };

const { reviewComments, reviewCommentReplies, systems } = schema;

// CAD Review comments (plan/design-review.md; Harel, 2026-11-08): anyone signed in writes one; its
// status goes Open → On it → To check → Done (status.ts, Harel 2026-11-13). Server actions and the
// MCP tools both come through here.
export class CommentError extends Error {}

export const MAX_BODY = 2000;

export function canTick(mode: Mode, member: Pick<Member, "isMentor">) {
  return can(mode, "sync") || member.isMentor;
}

// Mentors approve and reject; so does an admin in Edit mode (Harel, 2026-11-08).
export function canApprove(mode: Mode, member: Pick<Member, "isMentor">) {
  return mode === "edit" || member.isMentor;
}

// A comment on a system, or with `systemId` null on the whole robot (Harel, 2026-11-09).
// `onshapeVersion`: the Onshape version it was written on, from the Onshape panel. `snip`: a
// picture cut from the 3D view (already uploaded) with its lines. `view`: the 3D view it was
// written in (viewState.ts), `pin`: the newest pick's point there, assembly mm (S6).
export async function addComment(
  member: Member,
  input: { robotId?: string; systemId: string | null; body: string; partKey?: string | null; partName?: string | null; onshapeVersion?: { id: string; name: string } | null; snip?: SnipInput | null; view?: unknown; pin?: unknown; anchor?: unknown; anchors?: unknown; model?: ModelKind; aiName?: string | null; assignedTo?: string | null },
) {
  const body = cleanBody(input.body, "comment", input.aiName);
  let robotId = input.robotId ?? null;
  if (input.systemId) {
    const [system] = await db.select({ id: systems.id, robotId: systems.robotId }).from(systems).where(eq(systems.id, input.systemId));
    if (!system || (robotId && system.robotId !== robotId)) throw new CommentError("That system is gone.");
    robotId = system.robotId;
  } else {
    const [robot] = robotId ? await db.select({ id: schema.robots.id }).from(schema.robots).where(eq(schema.robots.id, robotId)) : [];
    if (!robot) throw new CommentError("That robot is gone.");
  }
  const assignedTo = await memberOf(input.assignedTo ?? null);
  const snip = await cleanSnip(member, input.snip);
  const partKey = plainPart(input.partKey);
  // Written while a Design Review is open on the robot, and in its scope: it's that DR's.
  const designReviewId = await reviewForNewComment(robotId!, input.systemId);
  const [row] = await db
    .insert(reviewComments)
    .values({
      robotId: robotId!,
      systemId: input.systemId,
      authorId: member.id,
      aiName: input.aiName?.slice(0, 60) || null,
      body,
      partKey,
      partName: partKey ? input.partName?.slice(0, 200) || null : null,
      onshapeVersionId: input.onshapeVersion?.id ?? null,
      onshapeVersionName: input.onshapeVersion ? input.onshapeVersion.name.slice(0, 200) : null,
      snip,
      view: input.view ? cleanView(input.view) : null,
      pin: cleanPin(input.pin),
      // The face / edge / corner picked, when it's on the comment's part (Harel, 2026-11-18).
      anchor: anchorOf(input.anchor, partKey),
      // Several picks, on any parts: kept when there's more than one (Harel, 2026-11-18).
      anchors: anchorsOf(input.anchors),
      model: input.model === "basepart" ? "basepart" : "final",
      designReviewId,
      assignedTo,
    })
    .returning();
  if (assignedTo) pushCommentGivenLater(row.id, member.id);
  return row;
}

async function memberOf(id: string | null) {
  if (!id) return null;
  const [m] = await db.select({ id: schema.members.id }).from(schema.members).where(eq(schema.members.id, id));
  if (!m) throw new CommentError("That person isn't a member any more.");
  return m.id;
}

// Who it's for (Harel, 2027-01-01): the CAD Team, mentors and its author pick anyone, everybody themselves.
export async function assignComment(member: Member, mode: Mode, id: string, to: string | null) {
  const c = await commentOf(id);
  const own = (to ?? c.assignedTo) === member.id;
  if (!canTick(mode, member) && c.authorId !== member.id && !own) throw new CommentError("Only the CAD Team or its author gives a comment to somebody.");
  const assignedTo = await memberOf(to);
  if (assignedTo === c.assignedTo) return c;
  await db.update(reviewComments).set({ assignedTo }).where(eq(reviewComments.id, id));
  if (assignedTo) pushCommentGivenLater(id, member.id);
  return c;
}

export type FixedIn = { id: string | null; name: string };
// As a browser sends it: Onshape's id of the version (null: none yet, "V12 +") and its name.
export function cleanFixedIn(x: unknown): FixedIn | null {
  const f = x as Partial<FixedIn> | null | undefined;
  const name = typeof f?.name === "string" ? f.name.trim().slice(0, 200) : "";
  if (!name) return null;
  return { id: typeof f!.id === "string" && /^[0-9a-f]{24}$/i.test(f!.id) ? f!.id.toLowerCase() : null, name };
}

// The CAD version it was fixed in, corrected by hand; empty takes it off.
export async function setFixedIn(member: Member, mode: Mode, id: string, fixed: unknown) {
  const c = await commentOf(id);
  if (!canTick(mode, member) && c.authorId !== member.id) throw new CommentError("Only the CAD Team or its author says where it was fixed.");
  if (isActive(c.state)) throw new CommentError("Set it To check first.");
  await db.update(reviewComments).set({ fixedIn: cleanFixedIn(fixed) }).where(eq(reviewComments.id, id));
  return c;
}

// A snip as sent (its picture already uploaded), checked, with its lines marked as the sender's. One
// picture is one comment's or reply's: it's deleted with it.
async function cleanSnip(member: Member, input: SnipInput | null | undefined) {
  if (!input) return null;
  const { path, strokes } = input;
  const w = Math.round(Number(input.w));
  const h = Math.round(Number(input.h));
  const bad = () => new CommentError("That snip didn't upload. Take it again.");
  if (!maySnip(path, member.id) || !(w > 0 && w <= 8000 && h > 0 && h <= 8000)) throw bad();
  const [onComment, onReply] = await Promise.all([
    db.select({ id: reviewComments.id }).from(reviewComments).where(eq(sql`${reviewComments.snip}->>'path'`, path)).limit(1),
    db.select({ id: reviewCommentReplies.id }).from(reviewCommentReplies).where(eq(sql`${reviewCommentReplies.snip}->>'path'`, path)).limit(1),
  ]);
  if (onComment.length || onReply.length) throw bad();
  return { path, w, h, strokes: cleanStrokes(strokes, w, h).map((s) => ({ ...s, by: member.id })), changed: [] };
}

// While two versions are compared, the older one's parts go by "~" + their key in the browser: saved, a
// part has its own key, so the comment finds it on any version.
const plainPart = (key: string | null | undefined) => (key ? plainKey(key).slice(0, 300) || null : null);
const plainAnchor = (x: unknown) => {
  const a = cleanAnchor(x);
  return a && { ...a, key: plainKey(a.key) };
};

function anchorsOf(x: unknown) {
  if (!Array.isArray(x)) return null;
  const list = x.slice(0, 30).flatMap((a) => plainAnchor(a) ?? []);
  return list.length > 1 ? list : null;
}

function anchorOf(x: unknown, partKey: string | null | undefined) {
  const a = plainAnchor(x);
  return a && partKey && a.key === partKey ? a : null;
}

// A pin: three finite numbers, assembly mm, within 100 m of the origin.
export function cleanPin(x: unknown): [number, number, number] | null {
  if (!Array.isArray(x) || x.length !== 3 || !x.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e5)) return null;
  return x.map((n) => Math.round(n * 100) / 100) as [number, number, number];
}

export type { ViewState };

// Lines drawn on a comment's snip: `own` are the saver's lines as they now are; `keep` (its
// author only) the other members' lines they didn't erase, by position (snipStrokes.ts).
export async function saveSnipLines(member: Member, id: string, sent: { own: unknown; keep?: unknown }) {
  const c = await commentOf(id);
  if (!c.snip) throw new CommentError("That comment has no snip.");
  const own = cleanStrokes(sent.own, c.snip.w, c.snip.h);
  const keep = Array.isArray(sent.keep) ? sent.keep.map(Number) : [];
  const snip = mergeStrokes(c.snip, member, c.authorId === member.id, { own, keep });
  await db.update(reviewComments).set({ snip }).where(eq(reviewComments.id, id));
  return c;
}

// The Update system window's ticks: comments still to act on (of one system, when `systemId` is
// given) go To check, with `versionId`, the version it just committed. Returns how many.
export async function tickComments(member: Member, mode: Mode, systemId: string | null, ids: string[], versionId: string | null = null, tx: Pick<typeof db, "update"> = db) {
  if (!canTick(mode, member)) throw new CommentError("Only the CAD Team ticks comments off.");
  if (!ids.length) return 0;
  const rows = await tx
    .update(reviewComments)
    .set({ state: "to_check", doneAt: new Date(), doneBy: member.id, doneVersionId: versionId, fixedIn: versionId ? await fixedAtVersion(versionId) : null })
    .where(and(systemId ? eq(reviewComments.systemId, systemId) : undefined, inArray(reviewComments.id, ids), inArray(reviewComments.state, ["open", "on_it"])))
    .returning({ id: reviewComments.id });
  // Mentors are asked to approve them (Web Push), once the answer went out: inside a commit's
  // transaction the comments are read again then, so a rolled-back commit tells nobody.
  pushCommentsLater(rows.map((r) => r.id), member.id);
  return rows.length;
}

async function commentOf(id: string) {
  const [row] = await db.select().from(reviewComments).where(eq(reviewComments.id, id));
  if (!row) throw new CommentError("That comment is gone.");
  return row;
}

// Sets a comment's status (rules in status.ts). Each status keeps who set it and when; going back
// clears what came after it. A mentor sending a To check one back writes `note`, kept as the
// last rejection. `fixed`: the CAD version it was fixed in, when the sender has one open; else the newest one is taken.
export async function setCommentStatus(member: Member, mode: Mode, id: string, to: CommentStatus, note = "", fixed: unknown = null) {
  if (!COMMENT_STATUSES.some((s) => s.key === to)) throw new CommentError("Unknown status.");
  const c = await commentOf(id);
  if (c.state === to) return c;
  const who = { team: canTick(mode, member), approver: canApprove(mode, member), author: c.authorId === member.id };
  if (!allowedStatuses(c.state, who).includes(to))
    throw new CommentError(to === "done" || c.state === "done" ? "Only a mentor sets a comment Done or takes it back." : "Only the CAD Team or its author changes a comment's status.");
  const why = note.trim();
  if (needsNote(c.state, to, { mentor: member.isMentor }) && !why) throw new CommentError("Write why it isn't done yet.");
  const now = new Date();
  const order = ["open", "on_it", "to_check", "done"];
  const back = order.indexOf(to) < order.indexOf(c.state);
  const set: Partial<typeof reviewComments.$inferInsert> = { state: to };
  if (to === "on_it") Object.assign(set, { onItAt: now, onItBy: member.id });
  if (to === "to_check") Object.assign(set, { doneAt: now, doneBy: member.id, doneVersionId: null });
  if (to === "done") Object.assign(set, { approvedAt: now, approvedBy: member.id });
  if (back) {
    Object.assign(set, { approvedAt: null, approvedBy: null });
    if (to !== "to_check") Object.assign(set, { doneAt: null, doneBy: null, doneVersionId: null });
    if (to === "open") Object.assign(set, { onItAt: null, onItBy: null });
  }
  if (isActive(to)) set.fixedIn = null;
  else if (!back) {
    const given = cleanFixedIn(fixed);
    if (given || !c.fixedIn) set.fixedIn = given ?? (await fixedNow(c));
  }
  if (why) Object.assign(set, { rejectNote: why.slice(0, MAX_BODY), rejectedAt: now, rejectedBy: member.id });
  // Only if nobody changed it meanwhile.
  const rows = await db.update(reviewComments).set(set).where(and(eq(reviewComments.id, id), eq(reviewComments.state, c.state))).returning({ id: reviewComments.id });
  if (!rows.length) throw new CommentError("Someone changed it just now. Look again.");
  // The why goes in the thread too, where the conversation is (Harel, 2026-11-13).
  if (why) await db.insert(reviewCommentReplies).values({ commentId: id, authorId: member.id, body: why.slice(0, MAX_BODY) });
  if (to === "to_check") pushCommentsLater([id], member.id);
  return c;
}

function cleanBody(text: string, what: string, aiName?: string | null) {
  const max = aiName ? MAX_AI_BODY : MAX_BODY;
  const body = text.trim();
  if (!body) throw new CommentError(`Write the ${what} first.`);
  if (body.length > max) throw new CommentError(`Keep a ${what} under ${max} characters.`);
  return body;
}

// Its author changes a comment's text, whatever its status; it shows as edited.
export async function editComment(member: Member, id: string, text: string) {
  const c = await commentOf(id);
  const body = cleanBody(text, "comment", c.aiName);
  if (c.authorId !== member.id) throw new CommentError("Only its author edits a comment.");
  if (c.body !== body) await db.update(reviewComments).set({ body, editedAt: new Date() }).where(eq(reviewComments.id, id));
  return c;
}

// A reply in a comment's thread: anyone signed in, like the comment itself. It may carry a snip
// and a linked part, like a comment (Harel, 2026-11-17).
export async function addReply(member: Member, commentId: string, text: string, extra: { snip?: SnipInput | null; partKey?: string | null; partName?: string | null; aiName?: string | null } = {}) {
  const body = cleanBody(text, "reply", extra.aiName);
  await commentOf(commentId);
  const snip = await cleanSnip(member, extra.snip);
  const partKey = plainPart(extra.partKey);
  const [row] = await db
    .insert(reviewCommentReplies)
    .values({ commentId, authorId: member.id, aiName: extra.aiName?.slice(0, 60) || null, body, snip, partKey, partName: partKey ? extra.partName?.slice(0, 200) || null : null })
    .returning();
  return row;
}

async function replyOf(id: string) {
  const [row] = await db.select().from(reviewCommentReplies).where(eq(reviewCommentReplies.id, id));
  if (!row) throw new CommentError("That reply is gone.");
  return row;
}

export async function editReply(member: Member, id: string, text: string) {
  const r = await replyOf(id);
  const body = cleanBody(text, "reply", r.aiName);
  if (r.authorId !== member.id) throw new CommentError("Only its author edits a reply.");
  if (r.body !== body) await db.update(reviewCommentReplies).set({ body, editedAt: new Date() }).where(eq(reviewCommentReplies.id, id));
  return r;
}

// Its author takes a reply back; an admin removes any.
export async function deleteReply(member: Member, id: string) {
  const r = await replyOf(id);
  if (!member.isAdmin && r.authorId !== member.id) throw new CommentError("Only its author deletes a reply.");
  await db.delete(reviewCommentReplies).where(eq(reviewCommentReplies.id, id));
  if (r.snip) await deleteObject(r.snip.path).catch(() => {});
  return r;
}

// Its author takes back an open comment; an admin removes any.
export async function deleteComment(member: Member, id: string) {
  const c = await commentOf(id);
  if (!member.isAdmin && (c.authorId !== member.id || c.state !== "open")) throw new CommentError("Only its author deletes an Open comment.");
  // Its replies go with it (cascade): their snips' pictures too.
  const replySnips = await db.select({ snip: reviewCommentReplies.snip }).from(reviewCommentReplies).where(eq(reviewCommentReplies.commentId, id));
  await db.delete(reviewComments).where(eq(reviewComments.id, id));
  for (const p of [c.snip?.path, ...replySnips.map((r) => r.snip?.path)]) if (p) await deleteObject(p).catch(() => {});
  return c;
}

