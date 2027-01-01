"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { getMode } from "@/lib/mode";
import { addComment, addReply, assignComment, CommentError, deleteComment, deleteReply, editComment, editReply, saveSnipLines, setCommentStatus, setFixedIn, type SnipInput } from "@/lib/reviews/comments";
import type { CommentStatus } from "@/lib/reviews/status";
import { deleteNamedView, saveNamedView } from "@/lib/reviews/namedViews";
import { finishDesignReview, setCommentReview, startDesignReview } from "@/lib/reviews/designReviews";
import { isUuid } from "@/lib/uuid";
import type { ModelKind } from "@/db/schema";

// CAD Review comments (src/lib/reviews/comments.ts checks who may do what).
export type CommentResult = { error?: string; id?: string };

// No revalidate for a comment's own changes (Wave 4, Harel 2026-12-31): in Next 16 any revalidatePath
// draws the calling page again, and on the CAD page that was every system's tree for each status tap.
// The page fetches its comments instead (components/review/liveComments.ts); the Onshape panel refreshes
// itself. Starting or finishing a Design Review still draws the page again (`redraw`).
async function run(fn: () => Promise<{ id?: string } | unknown>, redraw = false): Promise<CommentResult> {
  try {
    const r = await fn();
    if (redraw) revalidatePath("/robots", "layout");
    return { id: (r as { id?: string } | null)?.id };
  } catch (err) {
    if (err instanceof CommentError) return { error: err.message };
    throw err;
  }
}

// `systemId` null: a comment on the whole robot. `onshapeVersion`: from the Onshape panel, the
// version it was written on. `snip`: a picture cut from the 3D view, already uploaded. `at`: the
// 3D view it was written in and its pin (S6; checked in comments.ts). `model`: the Basepart or
// Final 3D model it was written on (Harel, 2026-11-12).
export async function addReviewComment(
  robotId: string,
  systemId: string | null,
  body: string,
  part: { key: string; name: string | null } | null,
  onshapeVersion: { id: string; name: string } | null = null,
  snip: SnipInput | null = null,
  at: { view: unknown; pin: unknown; anchor?: unknown; anchors?: unknown } | null = null,
  model: ModelKind = "final",
  assignedTo: string | null = null, // who it is for
): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(robotId) || (systemId !== null && !isUuid(systemId))) return { error: "Unknown system." };
  if (onshapeVersion && (!systemId || !/^[0-9a-f]{24}$/i.test(onshapeVersion.id) || typeof onshapeVersion.name !== "string")) return { error: "Unknown Onshape version." };
  if (assignedTo !== null && !isUuid(assignedTo)) return { error: "Unknown person." };
  return run(() =>
    addComment(member, { robotId, systemId, body, partKey: part?.key ?? null, partName: part?.name ?? null, onshapeVersion: onshapeVersion && { id: onshapeVersion.id.toLowerCase(), name: onshapeVersion.name }, snip, view: at?.view, pin: at?.pin, anchor: at?.anchor, anchors: at?.anchors, model, assignedTo }),
  );
}

// Lines drawn on a comment's snip (anyone; erasing others' lines is the author's alone).
export async function saveReviewSnip(id: string, own: unknown, keep: unknown): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id)) return { error: "Unknown comment." };
  return run(() => saveSnipLines(member, id, { own, keep }));
}

// A comment's status from its pill (rules in src/lib/reviews/status.ts). `note`: a mentor's why,
// sending a To check one back. `fixed`: the CAD version it was fixed in, when one is open.
export async function setReviewCommentStatus(id: string, to: CommentStatus, note = "", fixed: { id: string | null; name: string } | null = null): Promise<CommentResult> {
  const [member, mode] = await Promise.all([requireMember(), getMode()]);
  if (!isUuid(id) || typeof note !== "string") return { error: "Unknown comment." };
  return run(() => setCommentStatus(member, mode, id, to, note, fixed));
}

// Who it is for (null: nobody in particular), and the CAD version it was fixed in (Harel, 2027-01-01).
export async function assignReviewComment(id: string, to: string | null): Promise<CommentResult> {
  const [member, mode] = await Promise.all([requireMember(), getMode()]);
  if (!isUuid(id) || (to !== null && !isUuid(to))) return { error: "Unknown comment." };
  return run(() => assignComment(member, mode, id, to));
}

export async function setReviewCommentFixedIn(id: string, fixed: { id: string | null; name: string } | null): Promise<CommentResult> {
  const [member, mode] = await Promise.all([requireMember(), getMode()]);
  if (!isUuid(id)) return { error: "Unknown comment." };
  return run(() => setFixedIn(member, mode, id, fixed));
}

export async function deleteReviewComment(id: string): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id)) return { error: "Unknown comment." };
  return run(() => deleteComment(member, id));
}

// Edit a comment's or a reply's text (its author), reply in a thread (anyone), delete a reply.
export async function editReviewComment(id: string, body: string): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id) || typeof body !== "string") return { error: "Unknown comment." };
  return run(() => editComment(member, id, body));
}

export async function replyToReviewComment(commentId: string, body: string, part: { key: string; name: string | null } | null = null, snip: SnipInput | null = null): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(commentId) || typeof body !== "string") return { error: "Unknown comment." };
  if (part && (typeof part.key !== "string" || (part.name !== null && typeof part.name !== "string"))) return { error: "Unknown part." };
  return run(() => addReply(member, commentId, body, { snip, partKey: part?.key ?? null, partName: part?.name ?? null }));
}

export async function editReviewReply(id: string, body: string): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id) || typeof body !== "string") return { error: "Unknown reply." };
  return run(() => editReply(member, id, body));
}

export async function deleteReviewReply(id: string): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id)) return { error: "Unknown reply." };
  return run(() => deleteReply(member, id));
}

// Onshape's Named views of a robot (S6): no page refresh, the view cube reads them again itself.
async function viewAction(fn: () => Promise<{ id?: string } | unknown>): Promise<CommentResult> {
  try {
    const r = await fn();
    return { id: (r as { id?: string } | null)?.id };
  } catch (err) {
    if (err instanceof CommentError) return { error: err.message };
    throw err;
  }
}

export async function saveReviewView(robotId: string, name: string, view: unknown): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(robotId) || typeof name !== "string") return { error: "Unknown robot." };
  return viewAction(() => saveNamedView(member, robotId, name, view));
}

export async function deleteReviewView(id: string): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(id)) return { error: "Unknown view." };
  return viewAction(() => deleteNamedView(member, id));
}

// Design Reviews (Harel, 2026-11-18): admins start and finish them (designReviews.ts checks it).
export async function startReviewAction(robotId: string, input: { wholeRobot: boolean; systemIds: string[]; state: string }): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(robotId) || !Array.isArray(input.systemIds) || !input.systemIds.every(isUuid) || typeof input.state !== "string") return { error: "Unknown robot." };
  return run(() => startDesignReview(member, robotId, { wholeRobot: !!input.wholeRobot, systemIds: input.systemIds, state: input.state }), true);
}

// `version`: the name of a robot version to make for it, or null for none.
export async function finishReviewAction(robotId: string, version: string | null): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(robotId) || (version !== null && typeof version !== "string")) return { error: "Unknown robot." };
  return run(() => finishDesignReview(member, robotId, { version: version === null ? null : version.slice(0, 120) }), true);
}

// ⋮ Add to DR… (a DR's id) or Remove from DR (null).
export async function setCommentReviewAction(commentId: string, reviewId: string | null): Promise<CommentResult> {
  const member = await requireMember();
  if (!isUuid(commentId) || (reviewId !== null && !isUuid(reviewId))) return { error: "Unknown comment." };
  return run(() => setCommentReview(member, commentId, reviewId));
}
