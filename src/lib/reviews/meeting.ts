// Present: a Design Review's comments one at a time on the big screen (Harel, 2026-12-29). The rules
// only: the order, where the meeting is, what a member can press. Pure (components/review/Meeting.tsx).
import { allowedStatuses, needsNote, type CommentStatus, type Who } from "./status";

type Listed = { id: string; systemId: string | null; systemName: string | null; state: CommentStatus; designReview: { id: string } | null };

export type MeetingAt = {
  reviewId: string;
  id: string | null; // the comment on screen; null: past the last one
  n: number; // its place when it came on screen, for when somebody deletes it
  // Hide done: the comments that were Done when it was pressed. One set Done after that stays in its
  // place, or the comment on screen would go the moment it's approved.
  hidden: string[] | null;
  known: string[]; // there when the meeting started, or shown since: any other is new
};

// The whole robot's first, then system by system by name, as the comments column has them; in a system
// the oldest first (`comments` come oldest first).
export function meetingList<T extends Listed>(comments: readonly T[], reviewId: string, hidden: readonly string[] | null): T[] {
  const off = new Set(hidden ?? []);
  return comments
    .filter((c) => c.designReview?.id === reviewId && !off.has(c.id))
    .sort((a, b) => {
      if (a.systemId === b.systemId) return 0;
      if (!a.systemId) return -1;
      if (!b.systemId) return 1;
      return (a.systemName ?? "").localeCompare(b.systemName ?? "") || a.systemId.localeCompare(b.systemId);
    });
}

export function startMeeting(comments: readonly Listed[], reviewId: string): MeetingAt {
  const list = meetingList(comments, reviewId, null);
  return { reviewId, id: list[0]?.id ?? null, n: 0, hidden: null, known: list.map((c) => c.id) };
}

// Where it is in the list now; the list's length is the end. A comment deleted meanwhile leaves its
// place to the one after it.
export function placeIn(list: readonly { id: string }[], at: Pick<MeetingAt, "id" | "n">): number {
  if (at.id === null) return list.length;
  const i = list.findIndex((c) => c.id === at.id);
  return i >= 0 ? i : Math.min(at.n, list.length);
}

export function goTo(at: MeetingAt, list: readonly { id: string }[], place: number): MeetingAt {
  const n = Math.min(Math.max(place, 0), list.length);
  const id = list[n]?.id ?? null;
  return { ...at, id, n, known: id && !at.known.includes(id) ? [...at.known, id] : at.known };
}

export const newIn = <T extends { id: string }>(list: readonly T[], known: readonly string[]) => list.filter((c) => !known.includes(c.id));

// Hide done on or off. From a Done comment that goes away, on to the next one left.
export function toggleDone(at: MeetingAt, comments: readonly Listed[]): MeetingAt {
  const was = meetingList(comments, at.reviewId, at.hidden);
  const place = placeIn(was, at);
  const hidden = at.hidden ? null : comments.filter((c) => c.designReview?.id === at.reviewId && c.state === "done").map((c) => c.id);
  const list = meetingList(comments, at.reviewId, hidden);
  const next = was.slice(place).find((c) => list.some((x) => x.id === c.id));
  return goTo({ ...at, hidden }, list, next ? list.findIndex((c) => c.id === next.id) : list.length);
}

// The big buttons under the comment, from what this member may set (status.ts): the rest stays in the
// status pill's menu. Done from the CAD Team is To check, a mentor's to approve, as in the Onshape panel.
export type MeetingButton = { kind: "on_it" | "done" | "send_back"; to: CommentStatus; note: "none" | "asked" | "must" };
export function meetingButtons(c: { state: CommentStatus; onItBy: string | null }, who: Who, mentor: boolean): MeetingButton[] {
  const may = allowedStatuses(c.state, who);
  const out: MeetingButton[] = [];
  if (c.state === "open" && may.includes("on_it")) out.push({ kind: "on_it", to: "on_it", note: "none" });
  if (c.state === "to_check" && who.approver) {
    // Back to whoever had taken it, else open for anyone.
    const to = c.onItBy ? "on_it" : "open";
    out.push({ kind: "send_back", to, note: needsNote(c.state, to, { mentor }) ? "must" : "asked" });
  }
  const done = who.approver ? "done" : "to_check";
  if (may.includes(done)) out.push({ kind: "done", to: done, note: "none" });
  return out;
}

export function tally(list: readonly { state: CommentStatus }[]) {
  const n = (...s: CommentStatus[]) => list.filter((c) => s.includes(c.state)).length;
  return { done: n("done"), open: n("open", "on_it"), check: n("to_check") };
}
