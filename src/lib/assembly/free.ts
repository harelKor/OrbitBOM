// "I'm free" (plan/assembly-build-map.md, Harel 2027-01-01): which job to give a student with nothing to do:
// of the ones that can be started now and nobody is on, the one most steps wait for. Pure.
import type { AssemblyStep } from "@/lib/data/assembly";
import { inJob } from "./jobs";
import { placeKey } from "./groups";
import { standsFor, type Book } from "./view";
import type { NextRow, Worker } from "./working";

export type FreeJob = {
  row: NextRow; // its first step
  steps: AssemblyStep[]; // what is left of the job
  opens: number; // steps outside it that can't be built before it
};

export function freeJobs(book: Book, rows: readonly NextRow[], who: (s: AssemblyStep) => Worker | null): FreeJob[] {
  const out = rows.flatMap((row): FreeJob[] => {
    if (row.worker || row.more) return [];
    const steps = benchOf(book, row.step).filter((s) => !book.done(s));
    // Somebody is at that bench already, on another of its steps.
    if (steps.some((s) => who(s))) return [];
    const mine = new Set(steps.map((s) => s.id));
    return [{ row, steps, opens: [...waiting(book, steps)].filter((s) => !mine.has(s.id) && !book.done(s)).length }];
  });
  return out.sort((a, b) => b.opens - a.opens || b.row.next - a.row.next); // the sort keeps the build order
}

// What is taken to one bench with a step: its job, its sub-assembly, or the step alone.
function benchOf(book: Book, s: AssemblyStep): AssemblyStep[] {
  if (standsFor(s)) return [s];
  const list = book.steps({ systemId: s.systemId, sub: s.subCode });
  if (s.subCode) return list;
  return s.job ? list.filter((x) => inJob(x, s.job!.en)) : [s];
}

// Every step that waits for these, one after another: in their column, and in the columns round it.
function waiting(book: Book, from: readonly AssemblyStep[]): Set<AssemblyStep> {
  const out = new Set<AssemblyStep>();
  const seen = new Set<AssemblyStep>(from);
  const queue = [...from];
  for (let s = queue.pop(); s; s = queue.pop()) {
    const place = { systemId: s.systemId, sub: s.subCode };
    const list = book.steps(place);
    const at = list.indexOf(s);
    const after = list.filter((x, i) => !standsFor(x) && (x.needs ? x.needs.includes(s.id) : i > at));
    for (const x of after) out.add(x);
    // The step that puts the whole of this column in: built inside, so it isn't one more, but others wait for it.
    const round = place.systemId ? book.steps({ systemId: place.sub ? place.systemId : null, sub: null }).filter((x) => samePlace(standsFor(x), place)) : [];
    for (const x of [...after, ...round])
      if (!seen.has(x)) {
        seen.add(x);
        queue.push(x);
      }
  }
  return out;
}
const samePlace = (a: ReturnType<typeof standsFor>, b: NonNullable<ReturnType<typeof standsFor>>) => !!a && placeKey(a) === placeKey(b);
