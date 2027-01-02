// The jobs of a system (plan/assembly-build-map.md, Harel 2027-01-01): what one pair takes to one bench. A
// sub-assembly is one, and so are the steps of the system's own column that carry the same job name. Which
// waits for which comes from what their steps need, so two pairs see what they can build side by side. Also
// where each job's dot and lines go, drawn like a version tree (components/assembly/JobMap.tsx). Pure.
import type { AssemblyStep } from "@/lib/data/assembly";
import { placeKey, type Place } from "./groups";
import type { Words } from "./guide";
import type { Readiness } from "./ready";
import { standsFor, type Book } from "./view";
import { workerOf, type Worker } from "./working";

export type Job = {
  key: string;
  place: Place; // the sub-assembly, or the system
  job: string | null; // in the system's own column: its name; "" for the steps in none
  name: Words | null; // null: the sub-assembly's own name, or "Other steps"
  steps: AssemblyStep[]; // the finished system's order
  needs: string[]; // the jobs right before it
};

// Whether a system's steps are in jobs at all: without any it is shown as its sub-assemblies, as before.
export const hasJobs = (book: Book, systemId: string) => book.steps({ systemId, sub: null }).some((s) => s.job);
// What a link to a step asks for (?job=): its job, in a system that is in jobs.
export const jobOf = (book: Book, place: Place, s: AssemblyStep): string | null => (place.systemId && !place.sub && hasJobs(book, place.systemId) ? (s.job?.en ?? "") : null);
export const inJob = (s: AssemblyStep, job: string) => (s.job?.en ?? "") === job;

// In an order they can be built in, each as near as can be to where its first step is written.
export function jobsOf(book: Book, systemId: string): Job[] {
  const own = { systemId, sub: null };
  const column = book.steps(own);
  const at = new Map<string, number>();
  const jobs = new Map<string, Job>();
  const keyOf = (s: AssemblyStep) => `${systemId}~${s.job?.en ?? ""}`;
  column.forEach((s, i) => {
    const key = keyOf(s);
    const job = jobs.get(key) ?? { key, place: own, job: s.job?.en ?? "", name: null, steps: [], needs: [] };
    job.steps.push(s);
    if (s.job && !job.name?.he) job.name = s.job;
    jobs.set(key, job);
    if (!at.has(key)) at.set(key, i);
  });
  for (const x of book.systems.find((s) => s.id === systemId)?.subs ?? []) {
    const place = { systemId, sub: x.code };
    const step = column.findIndex((s) => standsFor(s)?.sub === x.code);
    jobs.set(placeKey(place), { key: placeKey(place), place, job: null, name: null, steps: book.steps(place), needs: [] });
    at.set(placeKey(place), step < 0 ? column.length : step - 0.5);
  }
  // A step nobody said the needs of waits for the one before it.
  const needs = new Map([...jobs.keys()].map((k) => [k, new Set<string>()]));
  const byId = new Map(column.map((s) => [s.id, s]));
  column.forEach((s, i) => {
    const mine = needs.get(keyOf(s))!;
    const inner = standsFor(s);
    if (inner) mine.add(placeKey(inner));
    else for (const x of s.needs ? s.needs.flatMap((id) => byId.get(id) ?? []) : column.slice(Math.max(0, i - 1), i)) mine.add(keyOf(x));
  });
  for (const [k, set] of needs) set.delete(k);

  const out: Job[] = [];
  const left = new Set(jobs.keys());
  while (left.size) {
    const first = (list: string[]) => list.reduce((a, b) => (at.get(b)! < at.get(a)! ? b : a));
    const free = [...left].filter((k) => [...needs.get(k)!].every((n) => !left.has(n)));
    // Two jobs that wait for each other (written by hand that way): the first one goes first.
    const key = first(free.length ? free : [...left]);
    left.delete(key);
    for (const n of needs.get(key)!) if (left.has(n)) needs.get(key)!.delete(n);
    out.push(jobs.get(key)!);
  }
  // Only the jobs right before it: what those wait for is theirs to say.
  const all = new Map<string, Set<string>>();
  for (const j of out) all.set(j.key, new Set([...needs.get(j.key)!].flatMap((n) => [n, ...all.get(n)!])));
  return out.map((j) => ({ ...j, needs: [...needs.get(j.key)!].filter((n) => ![...needs.get(j.key)!].some((o) => o !== n && all.get(o)!.has(n))) }));
}

// ---------- How a job stands ----------

export type JobState = {
  done: number;
  total: number;
  // go: a step of it can be built now; missing: the only thing it waits for is parts; after: other jobs first.
  kind: "done" | "go" | "missing" | "after";
  short: number; // missing: how many parts
  after: Job[]; // after: those jobs
  worker: Worker | null; // somebody on one of its steps
};

export function jobState(book: Book, ready: Readiness, jobs: readonly Job[], job: Job): JobState {
  const steps = job.steps.filter((s) => !s.draft);
  const left = steps.filter((s) => !book.done(s));
  const out: JobState = { done: steps.length - left.length, total: steps.length, kind: "after", short: 0, after: [], worker: null };
  for (const s of left) out.worker ??= standsFor(s) ? null : workerOf(book, s);
  if (!left.length && steps.length) return { ...out, kind: "done" };
  if (!ready.known) return out;
  const before = new Map<string, Job>();
  const short = new Set<string>();
  let held = false; // a step with nothing before it, whose parts aren't all here
  for (const s of left) {
    const inner = standsFor(s);
    // Built in steps of its own: it has its own place on the map.
    if (inner && book.steps(inner).length) {
      const at = jobs.find((j) => placeKey(j.place) === placeKey(inner));
      if (at && at !== job) before.set(at.key, at);
      continue;
    }
    const r = ready.step(s);
    if (r.state === "now") return { ...out, kind: "go" };
    for (const b of r.before) {
      const at = jobs.find((j) => j !== job && j.steps.some((o) => o.id === b.id));
      if (at) before.set(at.key, at);
    }
    if (r.before.length) continue;
    held = true;
    for (const n of r.short) short.add(n.part.id);
  }
  return held ? { ...out, kind: "missing", short: short.size } : { ...out, after: [...before.values()] };
}

// What to go on with when a job is done: one that was waiting for it, else any that can be built now and
// nobody is on.
export function nextJob(book: Book, ready: Readiness, jobs: readonly Job[], key: string): Job | null {
  const free = jobs.filter((j) => {
    const s = j.key === key ? null : jobState(book, ready, jobs, j);
    return s?.kind === "go" && !s.worker;
  });
  return free.find((j) => j.needs.includes(key)) ?? free[0] ?? null;
}

// ---------- The lines ----------

// Each job has a row; `lane` is how far right its dot is. A line goes from a job to one that waits for it:
// down lane `lane` between their rows.
export type Lanes = { lane: number[]; lines: { from: number; to: number; lane: number }[]; width: number };

export function lanesOf(jobs: readonly Pick<Job, "key" | "needs">[]): Lanes {
  const row = new Map(jobs.map((j, i) => [j.key, i]));
  // "row:lane" → whose line runs there (the job it comes from), or -1 for a dot. Lines of one job share a
  // lane and leave it one by one, as branches off one trunk.
  const taken = new Map<string, number>();
  const free = (lane: number, from: number, to: number, whose?: number) => {
    for (let r = from; r <= to; r++) {
      const t = taken.get(`${r}:${lane}`);
      if (t !== undefined && t !== whose) return false;
    }
    return true;
  };
  const take = (lane: number, from: number, to: number, whose: number) => {
    for (let r = from; r <= to; r++) taken.set(`${r}:${lane}`, whose);
  };
  const last = jobs.map((_, i) => Math.max(i, ...jobs.flatMap((j, k) => (j.needs.includes(jobs[i].key) ? [k] : []))));
  const lane: number[] = [];
  const lines: Lanes["lines"] = [];
  jobs.forEach((j, r) => {
    const before = j.needs.map((n) => row.get(n)!).filter((p) => p < r).sort((a, b) => lane[a] - lane[b] || a - b);
    // Straight down from a job before it, as far left as can be; else the first lane with room, not under a
    // job that still has others waiting for it.
    const over = before.find((p) => free(lane[p], p + 1, r, p));
    let mine = over === undefined ? 0 : lane[over];
    const open = (l: number) => jobs.some((_, k) => k < r && lane[k] === l && last[k] > r);
    if (over === undefined) while (taken.has(`${r}:${mine}`) || open(mine)) mine++;
    lane.push(mine);
    for (const p of before) {
      const shared = [...Array(jobs.length).keys()].filter((l) => taken.get(`${p + 1}:${l}`) === p);
      let l = [lane[p], ...shared, mine].find((x) => free(x, p + 1, r - 1, p)) ?? 0;
      while (!free(l, p + 1, r - 1, p)) l++;
      take(l, p + 1, r - 1, p);
      lines.push({ from: p, to: r, lane: l });
    }
    take(mine, r, r, -1);
  });
  return { lane, lines, width: Math.max(0, ...lane, ...lines.map((l) => l.lane)) + 1 };
}
