// A part's life story (Harel, 2026-12-31): its history (part_history, one event per batch of changes),
// its QAs, its batches and its comments, newest first. Pure: the GET route (api/parts/<id>/story)
// reads the rows, the part window draws what this gives. Read only.
import { statusText } from "@/config/statuses";
import { fieldName } from "./fieldNames";
import { UNSHOWN_FIELDS } from "./changes";

export type StoryKind = "added" | "status" | "made" | "qa" | "batch" | "robot" | "comment" | "edit";
export type StoryEvent = {
  key: string;
  at: string; // ISO
  kind: StoryKind;
  text: string; // the app's words
  by: string | null; // a member's name, or Onshape / Claude
  detail?: string | null; // team data (a note, a comment): never translated
  photo?: string; // a signed link
  bad?: boolean; // a failed QA
};

export type StoryHistory = { batchId: string; at: Date; field: string; oldValue: unknown; newValue: unknown; by: string | null; via: "ui" | "sync" | "mcp" };
export type StoryQa = { id: string; at: Date; outcome: string; by: string | null; note: string | null; failed: string[]; failedCount: number | null; checkedCount: number | null; photo?: string | null };
export type StoryBatch = { id: string; name: string; machine: string | null; madeBy: string | null; startedAt: Date | null; finishedAt: Date | null };
export type StoryComment = { id: string; at: Date; by: string | null; body: string; state: string };

// How far back a part's story goes: its newest changes are what people look for.
export const STORY_ROWS = 400;

const COUNTERS = new Set(["donePreprocess", "doneProcess1", "doneProcess2", "addedProcesses", "postDone", "qaHeld", "cotsQa"]);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);
const who = (h: Pick<StoryHistory, "by" | "via">) => (h.via === "sync" ? (h.by ?? "Onshape") : h.via === "mcp" ? `${h.by ?? "A member"}'s Claude` : h.by);

// One batch of history rows (one save) as one event, or none for what isn't shown.
function ofBatch(rows: StoryHistory[]): StoryEvent | null {
  const first = rows[0];
  const base = { key: `h:${first.batchId}`, at: first.at.toISOString(), by: who(first) };
  const field = (f: string) => rows.find((r) => r.field === f);
  if (field("created")) return { ...base, kind: "added", text: first.via === "sync" ? "Added from Onshape" : "Added" };
  const state = field("designState");
  if (state && typeof state.newValue === "string") return { ...base, kind: "status", text: `Status: ${statusText(state.newValue)}` };
  const robot = field("inRobot");
  if (robot) return { ...base, kind: "robot", text: `In Robot: ${num(robot.newValue)}` };
  if (field("assemblySentAt")) return { ...base, kind: "robot", text: field("assemblySentAt")!.newValue ? "Sent to assembly" : "Taken off assembly" };
  const p1 = field("doneProcess1") ?? field("doneProcess2") ?? field("donePreprocess");
  if (p1 && num(p1.newValue) > num(p1.oldValue)) return { ...base, kind: "made", text: `Made: ${num(p1.newValue)}` };
  if (rows.every((r) => COUNTERS.has(r.field))) return { ...base, kind: "made", text: "Counts changed" };
  const shown = [...new Set(rows.filter((r) => !UNSHOWN_FIELDS.includes(r.field) && !COUNTERS.has(r.field)).map((r) => fieldName(r.field)))];
  if (!shown.length) return null;
  return { ...base, kind: "edit", text: `Changed: ${shown.join(", ")}` };
}

export function partStory({ history, qa, batches, comments }: { history: StoryHistory[]; qa: StoryQa[]; batches: StoryBatch[]; comments: StoryComment[] }): StoryEvent[] {
  const byBatch = new Map<string, StoryHistory[]>();
  for (const h of history) byBatch.set(h.batchId, [...(byBatch.get(h.batchId) ?? []), h]);
  const out: StoryEvent[] = [];
  for (const rows of byBatch.values()) {
    const e = ofBatch(rows);
    if (e) out.push(e);
  }
  for (const q of qa) {
    const passed = q.outcome === "approved";
    const some = !passed && q.failedCount != null && q.checkedCount != null && q.failedCount < q.checkedCount;
    const why = [q.failed.join(", "), q.note?.trim()].filter(Boolean).join(". ");
    out.push({
      key: `q:${q.id}`,
      at: q.at.toISOString(),
      kind: "qa",
      by: q.by,
      text: passed ? "QA passed" : some ? `QA failed: ${q.failedCount} of ${q.checkedCount}, ${statusText(q.outcome)}` : `QA failed: ${statusText(q.outcome)}`,
      ...(!passed && { bad: true, detail: why || null }),
      ...(q.photo && { photo: q.photo }),
    });
  }
  for (const b of batches) {
    if (b.startedAt) out.push({ key: `b:${b.id}:start`, at: b.startedAt.toISOString(), kind: "batch", by: b.madeBy, text: "Started in a batch", detail: b.name });
    if (b.finishedAt) out.push({ key: `b:${b.id}:end`, at: b.finishedAt.toISOString(), kind: "batch", by: b.madeBy, text: "Batch finished", detail: b.name });
  }
  for (const c of comments) out.push({ key: `c:${c.id}`, at: c.at.toISOString(), kind: "comment", by: c.by, text: c.state === "done" ? "Comment (done)" : "Comment", detail: c.body });
  return out.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key));
}
