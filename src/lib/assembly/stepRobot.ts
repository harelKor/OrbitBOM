// What ticking a step does to its parts' In Robot counts (Harel, 2026-12-25: "you should be able to
// put parts into in robot directly from there when finishing steps"). Pure, over the page's data.
import type { AssemblyData } from "@/lib/data/assembly";
import { makeReadiness } from "./ready";
import { makeBook } from "./view";

export type StepRobot = {
  add: { id: string; n: number }[]; // part id → copies counted in (or, minus, taken out)
  left: number; // the step's parts not counted (or not all of them): not in stock yet
};

// What CAD added to a ticked step since it was built and isn't in the robot yet (ready.ts).
export function stepMore(data: AssemblyData, stepId: string) {
  const book = makeBook(data);
  const step = book.stepById.get(stepId);
  return step ? makeReadiness(book, data).step(step).more : null;
}

// A part's copies belong to the steps in build order (ready.ts), so a part several steps use is
// counted to what its ticked steps took. Counts made by hand are kept: ticking never counts a copy
// twice, and unticking leaves alone a part with more copies in than its ticked steps took.
export function stepRobot(data: AssemblyData, stepId: string, done: boolean): StepRobot {
  const steps = data.steps.map((s) => (s.id === stepId ? { ...s, tick: s.tick ?? { by: null, at: "" } } : s));
  const ticked = { ...data, steps };
  const units = makeReadiness(makeBook(ticked), ticked).units.filter((u) => u.step && u.ticked);
  const took = new Map<string, number>(); // part id → copies of all ticked steps, this one included
  for (const u of units) for (const n of u.needs) took.set(n.part.id, (took.get(n.part.id) ?? 0) + n.copies);
  const out: StepRobot = { add: [], left: 0 };
  for (const u of units) {
    if (u.step!.id !== stepId) continue;
    for (const { part, copies } of u.needs) {
      const all = took.get(part.id)!;
      const now = part.stock.inRobot;
      if (done) {
        const to = part.stock.inStock ? Math.min(all, part.stock.have) : 0;
        if (to > now) out.add.push({ id: part.id, n: to - now });
        if (Math.max(to, now) < all) out.left++;
      } else if (now <= all && now > all - copies) out.add.push({ id: part.id, n: all - copies - now });
    }
  }
  return out;
}
