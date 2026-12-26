// The Parts list window (Harel, 2026-12-26): every part of a system (or the robot) under the step that
// takes it, in build order, with how far along it is. Pure, over ready.ts.
import type { AssemblyStep } from "@/lib/data/assembly";
import { placeKey, type Place } from "./groups";
import type { Need, Readiness } from "./ready";
import { standsFor, type Book } from "./view";

// How far a part is: 0 nothing done yet, 1 being made or on order, 2 at QA or arrived, 3 here, 4 in the robot.
export type Stage = 0 | 1 | 2 | 3 | 4;
export function stageOf(n: Need): Stage {
  if (n.inRobot >= n.copies) return 4;
  if (!n.short) return 3;
  const { kind } = n.where;
  if (kind === "qa" || kind === "arrived") return 2;
  return kind === "unreleased" || kind === "unordered" || kind === "shelf" ? 0 : 1;
}

export type StepRows = { step: AssemblyStep | null; n: number; ticked: boolean; rows: Need[] }; // step null: in no step
export type Section = { place: Place; steps: StepRows[] };

// `place`: a system or a sub-assembly shows its whole system, the robot everything.
export function sectionsOf(book: Book, ready: Pick<Readiness, "units">, place: Place): Section[] {
  const out = new Map<string, Section>();
  for (const u of ready.units) {
    if (!u.needs.length || (place.systemId && u.place.systemId !== place.systemId)) continue;
    const key = placeKey(u.place);
    const s = out.get(key) ?? { place: u.place, steps: [] };
    const column = u.step ? book.steps({ systemId: u.step.systemId, sub: u.step.subCode }) : [];
    // The missing ones first; the order inside stays the step's own.
    const rows = [...u.needs].sort((a, b) => Number(b.short > 0) - Number(a.short > 0));
    s.steps.push({ step: u.step, n: u.step ? column.indexOf(u.step) + 1 : 0, ticked: u.ticked, rows });
    out.set(key, s);
  }
  // What no step holds goes under its system's steps, which come first when the place has both.
  for (const s of out.values()) s.steps.sort((a, b) => Number(!a.step) - Number(!b.step));
  return [...out.values()];
}

export type Filter = "all" | "missing";
export const passes = (n: Need, f: Filter) => f === "all" || n.short > 0;

// What several steps or systems need of one part, as one.
export function oneNeed(needs: readonly Need[]): Need | null {
  if (!needs.length) return null;
  const at = needs.find((n) => n.short > 0) ?? needs[0];
  const sum = (k: "copies" | "here" | "inRobot" | "short") => needs.reduce((s, n) => s + n[k], 0);
  return { ...at, copies: sum("copies"), here: sum("here"), inRobot: sum("inRobot"), short: sum("short") };
}

// Each part once, with the steps that take it, by where it is now.
export type PartRow = { need: Need; at: { step: AssemblyStep | null; n: number; place: Place; copies: number; short: number }[] };
export function partRows(sections: readonly Section[]): PartRow[] {
  const out = new Map<string, PartRow>();
  for (const s of sections)
    for (const st of s.steps)
      for (const n of st.rows) {
        const r = out.get(n.part.id) ?? { need: { ...n, copies: 0, here: 0, inRobot: 0, short: 0 }, at: [] };
        if (!r.need.short && n.short) Object.assign(r.need, { where: n.where, due: n.due });
        r.need.copies += n.copies;
        r.need.here += n.here;
        r.need.inRobot += n.inRobot;
        r.need.short += n.short;
        r.at.push({ step: st.step, n: st.n, place: s.place, copies: n.copies, short: n.short });
        out.set(n.part.id, r);
      }
  return [...out.values()];
}

// A step's section: the place it is in, or the one it stands for when nothing is written inside.
export const sectionKey = (book: Book, s: AssemblyStep) => {
  const inner = standsFor(s);
  return placeKey(inner && !book.steps(inner).length ? inner : { systemId: s.systemId, sub: s.subCode });
};
