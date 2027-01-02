// What every step waits for, from the 3D, and the jobs the steps are in (plan/assembly-build-map.md, Harel
// 2027-01-01): so the Assembly page knows what can be built side by side. For the steps.json being written
// (steps.ts sends them with the drafts), or for the steps on the page now, whose jobs are in `jobs.json`.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { contacts, worldBoxes } from "../../src/lib/check/connections";
import { makeBuild } from "../../src/lib/assembly/check";
import { itemKey } from "../../src/lib/assembly/copies";
import { ALL_NEW, type V3, type Words } from "../../src/lib/assembly/guide";
import { stepNeeds } from "../../src/lib/assembly/needs";
import { call } from "./client";
import type { System } from "./system";

export type PlanStep = {
  id: string;
  title: string;
  column: string; // the sub-assembly it is built in, "" for the system's own
  bench: boolean;
  copies: number[];
  moves: { copies: number[]; path: V3[] }[];
  job: Words | null;
  needs?: string[] | "all"; // said by hand, whatever the 3D says; "all": everything before it ("Onto the robot")
};

type Build = ReturnType<typeof makeBuild>;
const MOST_MOVED = 60; // more copies than this going in at once is a whole group: what closes it says little

// Every column by itself: a sub-assembly doesn't wait for the steps round it.
export async function planNeeds(sys: System, steps: readonly PlanStep[], world: Build = makeBuild(sys.insts)): Promise<Map<string, string[]>> {
  const touching = await contacts(sys.insts, worldBoxes(sys.insts));
  const out = new Map<string, string[]>();
  for (const column of new Set(steps.map((s) => s.column))) {
    const list = steps.filter((s) => s.column === column);
    const owner = new Map<number, number>();
    list.forEach((s, i) => s.copies.forEach((c) => !owner.has(c) && owner.set(c, i)));
    const closes: [number, number][] = [];
    list.forEach((s, i) => {
      const later = [...owner].flatMap(([c, j]) => (j > i ? [c] : []));
      if (!later.length) return;
      for (const m of s.moves) {
        if (!m.copies.length || m.copies.length > MOST_MOVED) continue;
        for (const hit of world.allInTheWay(m.copies, later, [...m.path].reverse())) closes.push([i, owner.get(hit.by)!]);
      }
    });
    const needs = stepNeeds(list.map((s) => ({ id: s.id, bench: s.bench, copies: s.copies, job: s.job?.en ?? null })), touching, closes);
    list.forEach((s, i) => {
      const before = list.slice(0, i);
      // Everything: the steps no other one before it waits for bring the rest along.
      const ends = () => before.flatMap((x) => (before.some((y) => out.get(y.id)!.includes(x.id)) ? [] : [x.id]));
      out.set(s.id, s.needs === "all" ? ends() : (s.needs ?? needs.get(s.id)!));
    });
  }
  return out;
}

// In words: each step with the numbers of those it waits for, and what can start with nothing built.
export function showNeeds(steps: readonly PlanStep[], needs: ReadonlyMap<string, string[]>) {
  const number = new Map<string, number>();
  const count = new Map<string, number>();
  for (const s of steps) {
    count.set(s.column, (count.get(s.column) ?? 0) + 1);
    number.set(s.id, count.get(s.column)!);
  }
  for (const column of count.keys()) {
    console.log(`\n${column || "The system's own steps"}`);
    for (const s of steps.filter((x) => x.column === column)) {
      const after = needs.get(s.id)!.map((id) => number.get(id));
      console.log(`  ${number.get(s.id)}. ${s.title}${s.job ? ` [${s.job.en}]` : ""}: ${s.bench ? "on its own bench" : after.length ? `after ${after.join(", ")}` : "can start with nothing built"}`);
    }
  }
}

// ---------- The steps on the page now ----------

type Listed = { id: string; kind: string; title: string; sub_assembly?: string; items?: string[]; shots?: { moves: { items: string[]; path: V3[] }[] }[] };
type Column = { steps: Listed[]; sub_assemblies: { code: string; name: string; parts: { id: string }[]; steps: Listed[] }[] };
// jobs.json: [{ "en": "Frame", "he": "שלדה", "steps": "1-6" }], by the numbers in the system's own column;
// "needs": { "12": [6], "36": "all" } beside a job says by hand what a step of it waits for.
type JobIn = { en: string; he: string; steps: string; needs?: Record<string, number[] | "all"> };
const range = (s: string) => s.split(",").flatMap((r) => {
  const [a, b = a] = r.split("-").map(Number);
  if (!(a > 0) || !(b >= a)) throw new Error(`jobs.json: "${s}" isn't a list of steps.`);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
});

export async function liveNeeds(sys: System, { from, out, apply, send }: { from?: string; out?: string; apply: boolean; send: boolean }) {
  const { system } = sys;
  const [got] = from ? (JSON.parse(readFileSync(from, "utf8")) as Column[]) : await call<Column[]>("list_assembly_steps", { robot_id: system.robotId, system_id: system.id, details: true });
  if (!got.steps.length) throw new Error("No steps on the page yet.");
  const file = join(sys.dir, "jobs.json");
  const jobs = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as JobIn[]) : [];
  const jobAt = new Map<number, JobIn>();
  for (const j of jobs) for (const n of range(j.steps)) {
    if (!got.steps[n - 1]) throw new Error(`jobs.json: there's no step ${n}.`);
    if (jobAt.has(n)) throw new Error(`jobs.json: step ${n} is in two jobs.`);
    jobAt.set(n, j);
  }
  const at = new Map<string, number[]>();
  sys.insts.forEach((c, i) => {
    for (const k of new Set([c.item, itemKey(c.item), sys.parts[c.n - 1].key ?? sys.parts[c.n - 1].id])) at.set(k, [...(at.get(k) ?? []), i]);
  });
  const copies = (items: string[]) => [...new Set(items.flatMap((i) => at.get(i) ?? []))];
  // A sub-assembly's copies are what its steps take.
  const inside = new Map(got.sub_assemblies.map((x) => [x.code, copies(x.steps.flatMap((s) => s.items ?? []))]));
  const read = (list: Listed[], column: string): PlanStep[] => list.map((s, i) => {
    const mine = s.kind === "sub_assembly" ? (inside.get(s.sub_assembly ?? "") ?? []) : copies(s.items ?? []);
    const j = column ? undefined : jobAt.get(i + 1);
    const said = j?.needs?.[i + 1];
    return {
      id: s.id,
      title: s.title,
      column,
      bench: s.kind === "sub_assembly",
      copies: mine,
      moves: (s.shots ?? []).flatMap((x) => x.moves.map((m) => ({ copies: m.items.includes(ALL_NEW) ? mine : copies(m.items).filter((c) => mine.includes(c)), path: m.path }))),
      job: j ? { en: j.en, he: j.he } : null,
      ...(said && { needs: said === "all" ? said : said.map((n) => list[n - 1].id) }),
    };
  });
  const steps = [...read(got.steps, ""), ...got.sub_assemblies.flatMap((x) => read(x.steps, x.name))];
  const needs = await planNeeds(sys, steps);
  showNeeds(steps, needs);
  if (jobs.length && jobAt.size < got.steps.length) console.log(`\nIn no job: steps ${got.steps.flatMap((_, i) => (jobAt.has(i + 1) ? [] : [i + 1])).join(", ")}.`);
  const said = steps.map((s) => ({ step: s.id, needs: needs.get(s.id), ...(!s.column && jobs.length && { job: s.job }) }));
  if (out) writeFileSync(out, JSON.stringify(said, null, 1));
  if (!send) return;
  const args = { robot_id: system.robotId, system_id: system.id, ai_name: "Claude Opus 5.6", changes: [{ action: "plan", steps: said }] };
  const plan = await call<{ confirm_token: string | null; preview: { changes: string[] } }>("draft_assembly_steps", args);
  console.log(`\n${plan.preview.changes.join("\n")}`);
  if (!apply || !plan.confirm_token) return console.log("Nothing sent. Add --apply to send it.");
  await call("draft_assembly_steps", { ...args, confirm_token: plan.confirm_token, confirm_large: true });
  console.log("Sent: everybody's Assembly page goes by it now.");
}
