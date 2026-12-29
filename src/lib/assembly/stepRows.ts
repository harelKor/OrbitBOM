// The parts a step takes, one line each: what its Parts check lists and what Fetch looks for (fetch.ts).
// Pure, so both name a tick the same way.
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { rowsOf } from "./copySizes";
import { whereText, type Need, type Readiness } from "./ready";
import { stepKeys, type Book } from "./view";

// waits: where it is, when it isn't all here.
export type StepRow = AssemblyPart & { waits: string | null; needs: Need[] };

export function stepRows(book: Book, data: AssemblyData, ready: Readiness, step: AssemblyStep, done: boolean): StepRow[] {
  // A step in the robot's own column can take one part from several systems: one line for them.
  const needKey = (p: AssemblyPart) => (step.systemId ? p.id : `${p.key}|${p.name}`);
  const needs = new Map<string, Need[]>();
  if (ready.known) for (const x of ready.step(step).needs) needs.set(needKey(x.part), [...(needs.get(needKey(x.part)) ?? []), x]);
  return rowsOf(data, stepKeys(book, step), step.systemId).map(({ part: p, copies }) => {
    const mine = needs.get(needKey(p)) ?? [];
    // How many of the copies this step takes are here (the robot's column can take one part from
    // several systems). Nothing once it's done.
    const short = done ? undefined : mine.find((n) => n.short);
    return { ...p, qty: copies ?? p.qty, needs: mine, waits: short ? whereText(short.where) : null };
  });
}

// "It's here" ticks (components/assembly/useTicks.ts): a list a step, on this device. The count is part of
// the tick: when the step takes more than before, it asks again.
export const kitKey = (step: { id: string }) => `kit:${step.id}`;
export const kitTick = (r: { id: string; qty: number }) => `${r.id}:${r.qty}`;
export const isIn = (r: { needs: Need[] }) => r.needs.length > 0 && r.needs.every((n) => n.inRobot >= n.copies);
