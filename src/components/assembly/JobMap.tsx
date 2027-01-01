"use client";

import { useMemo } from "react";
import { useLang } from "@/components/shell/Hebrew";
import { placeKey, type Place } from "@/lib/assembly/groups";
import { say } from "@/lib/assembly/guide";
import { jobsOf, jobState, lanesOf, type Job, type JobState } from "@/lib/assembly/jobs";
import type { Readiness } from "@/lib/assembly/ready";
import type { Book } from "@/lib/assembly/view";
import { Progress } from "./Progress";

// A system's jobs in the order they can be built, as a version tree: a line runs from each job to the ones
// that wait for it, so what stands side by side can be built side by side (Harel, 2027-01-01: "simple like
// before"). A row goes to that job's steps, as a sub-assembly's row always did.

const ROW = 44; // every row as tall, so the lines need no measuring
const LANE = 12;
const x = (lane: number) => 9 + lane * LANE;
const y = (row: number) => ROW / 2 + row * ROW;

// The job's name: the team's own words, but for "Other steps".
export function JobName({ job, book, className = "" }: { job: Job; book: Book; className?: string }) {
  const lang = useLang();
  const name = job.name ? say(job.name, lang) : job.place.sub ? book.subName(job.place.systemId!, job.place.sub) : null;
  return name ? <span translate="no" dir="auto" className={className}>{name}</span> : <span className={className}>Other steps</span>;
}

export function JobMap({ book, ready, systemId, here, onOpen }: { book: Book; ready: Readiness; systemId: string; here: string; onOpen: (p: Place, job: string | null) => void }) {
  const jobs = useMemo(() => jobsOf(book, systemId), [book, systemId]);
  const { lane, lines, width } = useMemo(() => lanesOf(jobs), [jobs]);
  const states = useMemo(() => jobs.map((j) => jobState(book, ready, jobs, j)), [book, ready, jobs]);
  const left = x(width - 1) + 12;
  return (
    <div className="relative mt-1 -ml-2">
      <svg aria-hidden className="pointer-events-none absolute top-0 left-0 z-[1]" width={left} height={jobs.length * ROW} fill="none" strokeWidth="2">
        {lines.map((l) => (
          <path key={`${l.from}-${l.to}`} d={pathOf(l, lane)} className={states[l.from].kind === "done" ? "stroke-emerald-500" : "stroke-line-strong"} />
        ))}
      </svg>
      <ol>
        {jobs.map((j, i) => {
          const at = here === j.key;
          return (
            <li key={j.key} style={{ height: ROW }} className="relative py-0.5">
              <Dot state={states[i]} here={at} left={x(lane[i])} />
              <button
                onClick={() => onOpen(j.place, j.job)}
                aria-current={at ? "location" : undefined}
                style={{ paddingLeft: left }}
                className={`press flex h-full w-full items-center gap-2 rounded-md pr-1.5 text-left text-sm ${at ? "bg-accent/15 text-fg ring-2 ring-accent" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
              >
                <span className="min-w-0 flex-1">
                  <JobName job={j} book={book} className={`block truncate leading-tight ${states[i].kind === "go" ? "font-semibold text-fg" : ""}`} />
                  <StateLine state={states[i]} book={book} />
                </span>
                <Progress done={states[i].done} total={states[i].total} />
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// One short line under the name; none once it's built, or while nobody knows what is here.
function StateLine({ state, book }: { state: JobState; book: Book }) {
  const lang = useLang();
  const line = "block truncate text-[0.6875rem] leading-tight";
  if (state.kind === "done") return null;
  if (state.worker) return <span translate="no" dir="auto" className={`${line} font-semibold text-accent`}>{state.worker.by}</span>;
  if (state.kind === "go") return <span className={`${line} font-semibold text-ok`}>Ready to build</span>;
  if (state.kind === "missing") return <span className={`${line} font-semibold text-warn`}>{state.short === 1 ? "1 part missing" : state.short ? `${state.short} parts missing` : "Parts missing"}</span>;
  if (!state.after.length) return null;
  return (
    // Pieces of text that follow each other from the right in Hebrew, still at the left edge of the row.
    <span dir={lang === "he" ? "rtl" : undefined} className={`${line} text-subtle`} style={{ textAlign: "left" }}>
      <span>after</span> <JobName job={state.after[0]} book={book} />
      {state.after.length > 1 && " "}
      {state.after.length > 1 && <span>{`and ${state.after.length - 1} more`}</span>}
    </span>
  );
}

// Green with a check: built. Orange: can be built now. An amber ring: waits for parts. Grey: other jobs first.
function Dot({ state, here, left }: { state: JobState; here: boolean; left: number }) {
  const look =
    state.kind === "done" ? "border-emerald-500 bg-emerald-500 text-white" : state.kind === "go" ? "border-[#ff7a1a] bg-[#ff7a1a]" : state.kind === "missing" ? "border-amber-500 bg-surface" : "border-line-strong bg-surface";
  return (
    <span aria-hidden style={{ left }} className={`pointer-events-none absolute top-1/2 z-[2] flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 ${look} ${here ? "ring-2 ring-accent ring-offset-1 ring-offset-surface" : ""}`}>
      {state.kind === "done" && (
        <svg viewBox="0 0 10 10" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 5.2 4.2 7.4 8 3" />
        </svg>
      )}
    </span>
  );
}

// Down the line's own lane, curving over to it and back within a row.
function pathOf({ from, to, lane }: { from: number; to: number; lane: number }, lanes: number[]) {
  const curve = (x1: number, y1: number, x2: number, y2: number) => (x1 === x2 ? `L${x2} ${y2}` : `C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`);
  const [a, b] = [x(lanes[from]), x(lanes[to])];
  const start = `M${a} ${y(from)}`;
  if (to === from + 1) return start + curve(a, y(from), b, y(to));
  return `${start}${curve(a, y(from), x(lane), y(from + 1))}L${x(lane)} ${y(to - 1)}${curve(x(lane), y(to - 1), b, y(to))}`;
}

export const jobKey = (at: Place, job: string | null) => (job === null ? placeKey(at) : `${at.systemId}~${job}`);
