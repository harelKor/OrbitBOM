// Who is building which step now ("I'm on it", Harel 2026-12-29), so two students don't build the same one.
// One member a step and one step a member: pressing it on another step moves them there. It ends with Done,
// by pressing it again, or by itself. Pure; reading and saving are workingSave.ts.
import type { AssemblyStep } from "@/lib/data/assembly";
import { placeKey } from "./groups";
import type { NowStep } from "./ready";
import { standsFor, type Book } from "./view";

export const WORKING_MS = 3 * 60 * 60_000; // whoever forgot to say they left doesn't keep the step
export const workingSince = (now: number) => new Date(now - WORKING_MS); // one from before this has ended

export type Worker = { id: string; by: string; since: string }; // by: the first name
export const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "Someone";

// Who a step belongs to now: whoever is on it; for a sub-assembly's step also whoever is on a step inside,
// and inside it whoever took the whole sub-assembly. `on`: who pressed it on a step itself.
export function workerOf(book: Book, s: AssemblyStep, on: (s: AssemblyStep) => Worker | null = (x) => x.working ?? null): Worker | null {
  if (book.done(s)) return null;
  const own = on(s);
  if (own) return own;
  const inner = s.kind === "sub" ? standsFor(s) : null;
  if (inner) for (const x of book.steps(inner)) if (!book.done(x) && on(x)) return on(x);
  const holder = s.subCode ? book.steps({ systemId: s.systemId, sub: null }).find((x) => x.kind === "sub" && x.subRef === s.subCode) : undefined;
  return holder ? on(holder) : null;
}

// This phone's own press, shown before the server answers, and till the page is read again after it.
export type OwnWork = { on: string | null; me: Worker; until: unknown };
export function shownWorker(own: OwnWork | null, page: unknown, s: AssemblyStep): Worker | null {
  const said = s.working ?? null;
  if (!own || (own.until !== null && own.until !== page)) return said;
  if (own.on === s.id) return own.me;
  return said?.id === own.me.id ? null : said;
}

// Next steps, a row a bench: the first step of each place that nobody else is on, so a student is sent to
// free work, then the ones others are building. A job is a bench too. `next`: how many of its bench are ready
// after it; `soon`: those that can be built straight after the ones that can be now.
export type NextRow = NowStep & { next: number; worker: Worker | null };
const benchOf = (x: NowStep) => `${placeKey(x.place)}~${x.step.job?.en ?? ""}`;
export function nextRows(now: readonly NowStep[], who: (s: AssemblyStep) => Worker | null, me: string | null, soon: readonly NowStep[] = []): NextRow[] {
  const free = new Map<string, NextRow>();
  const busy: NextRow[] = [];
  for (const x of now) {
    const worker = who(x.step);
    if (worker && worker.id !== me) {
      busy.push({ ...x, next: 0, worker });
      continue;
    }
    // A sub-assembly built on its own bench doesn't wait for the steps round it: a row of its own.
    // So is a finished step that only takes the copies CAD added, and the one this member is on.
    const key = standsFor(x.step) || x.more || worker ? x.step.id : benchOf(x);
    const row = free.get(key);
    if (row) row.next++;
    else free.set(key, { ...x, next: 0, worker });
  }
  for (const x of soon) {
    const row = free.get(benchOf(x));
    if (row) row.next++;
  }
  const rows = [...free.values()];
  return [...rows.filter((r) => r.worker), ...rows.filter((r) => !r.worker), ...busy];
}
