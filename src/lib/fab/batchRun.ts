// When a Shop Fab batch started and finished, from the status changes and counts people already make
// (plan/fab-time-estimates.md). Pure: applyEachPartChanges asks it, batchTimes.ts writes the answer.
import { DAY_TURNS_AT } from "@/config/fabTimes";
import { computeStatus, isDone, processesOf, stageOf, statusQuantity, type StatusInput } from "@/lib/status";

// Where a part is at the batch's machine: waiting (G-code being ready isn't a start), being made, or
// made there, whatever it still needs elsewhere (Post Processing, QA, its next machine).
export type AtMachine = { at: "waiting" | "making" | "made"; counted: boolean };

export function atMachine(part: StatusInput, machine: string): AtMachine {
  const procs = processesOf(part);
  const { index } = stageOf(part);
  // The process at this machine it's at now, or the last one it has been through.
  let i = Math.min(index, procs.length - 1);
  while (i >= 0 && procs[i].machine !== machine) i--;
  if (i < 0) return { at: isDone(part) ? "made" : "waiting", counted: false };
  const counted = procs[i].done > 0;
  const status = computeStatus(part);
  if (i < index || isDone(part) || status === "Post Processing" || procs[i].done >= statusQuantity(part)) return { at: "made", counted };
  return { at: status === "In Process 1" || status === "In Process 2+" ? "making" : "waiting", counted };
}

// The working day a moment belongs to (YYYY-MM-DD in Israel), turning at DAY_TURNS_AT.
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit" });
export const shopDay = (at: Date) => day.format(new Date(at.getTime() - DAY_TURNS_AT * 3_600_000));

export type Run = { startedAt: Date | null; finishedAt: Date | null };
export type RunStep = "start" | "forget" | "finish" | "resume" | null;

// What one save did to a batch's clock. `before` and `after`: its parts, in the same order.
export function runStep(before: AtMachine[], after: AtMachine[], run: Run | null, now: Date): RunStep {
  if (!after.length) return null;
  const idle = (l: AtMachine[]) => l.every((p) => p.at === "waiting" && !p.counted);
  // A batch whose first sign of life is a finished piece has no start: that piece's time is unknown.
  if (!run) return idle(before) && after.some((p) => p.at === "making") && after.every((p) => p.at !== "made" && !p.counted) ? "start" : null;
  const all = after.every((p) => p.at === "made");
  if (!run.finishedAt) {
    if (idle(after)) return "forget";
    return all && !before.every((p) => p.at === "made") ? "finish" : null;
  }
  // Un-made the same day (a mis-tap, a piece cut again at once): the clock runs on. Sent back by QA
  // another day: the batch's time stays, a remake isn't timed.
  return !all && run.startedAt && shopDay(run.finishedAt) === shopDay(now) ? "resume" : null;
}
