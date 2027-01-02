// The whole build as one line (plan/assembly-build-map.md, Harel 2027-01-01): every step under a place, in
// the order it was built and then in the order it will be, and which copy of the 3D model each one puts in.
// The opening page's time bar goes along it (components/assembly/BuildView.tsx). Pure.
import type { ViewerModel } from "@/components/viewer/types";
import type { AssemblyStep } from "@/lib/data/assembly";
import { copyItem, itemCopy, itemKey } from "./copies";
import { placeKey, type Place } from "./groups";
import { standsFor, stepKeys, type Book } from "./view";

export type Beat = { step: AssemblyStep; place: Place };

// Done steps first, by when they were ticked, so the past is what happened; the rest as written. What a
// step stands for comes before the step itself.
export function beatsOf(book: Book, at: Place): { beats: Beat[]; done: number } {
  const all: Beat[] = [];
  const seen = new Set<string>();
  const walk = (p: Place) => {
    if (seen.has(placeKey(p))) return;
    seen.add(placeKey(p));
    for (const step of book.steps(p)) {
      const inner = standsFor(step);
      if (inner) walk(inner);
      all.push({ step, place: p });
    }
  };
  walk(at);
  if (!at.systemId) for (const s of book.systems) walk({ systemId: s.id, sub: null });
  const when = (s: AssemblyStep): string => {
    const inner = standsFor(s);
    return s.tick?.at ?? (inner ? book.steps(inner).reduce((a, x) => (when(x) > a ? when(x) : a), "") : "");
  };
  const past = all.filter((b) => book.done(b.step)).map((b, i) => ({ b, i, at: when(b.step) }));
  past.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i));
  return { beats: [...past.map((x) => x.b), ...all.filter((b) => !book.done(b.step))], done: past.length };
}

// The step that puts each placement in (its id), null for a copy no step holds. A step that names one copy
// has it, whoever names the whole part; a step that stands for steps of its own puts nothing new in.
export function stepOfCopies(book: Book, beats: readonly Beat[], model: ViewerModel): (string | null)[] {
  const first = new Map<string, string>(); // "<system>|<item>" → step id
  for (const { step, place } of beats) {
    const inner = standsFor(step);
    if (inner && book.steps(inner).length) continue;
    const system = inner?.systemId ?? step.systemId ?? "";
    // A step names a whole part of which its sub-assembly holds only some copies: those copies.
    const own = place.sub ? book.keys(place) : [];
    const items = stepKeys(book, step).flatMap((i) => {
      if (itemCopy(i) || own.includes(i)) return [i];
      const held = own.filter((k) => itemKey(k) === i);
      return held.length ? held : [i];
    });
    for (const i of items) if (!first.has(`${system}|${i}`)) first.set(`${system}|${i}`, step.id);
  }
  return model.placements.map((p) => {
    const systems = [...(model.groups?.[p.g ?? 0]?.systemIds ?? []), ""];
    for (const item of [copyItem(p.k, p.o ?? ""), p.k]) for (const s of systems) if (first.has(`${s}|${item}`)) return first.get(`${s}|${item}`)!;
    return null;
  });
}

// The model with a mesh per part and step, so each step's copies are shown, hidden and coloured together:
// "<part key>#<step id>", nothing after the # for a copy in no step.
export const byStep = (model: ViewerModel, steps: readonly (string | null)[]): ViewerModel => ({
  ...model,
  split: true,
  placements: model.placements.map((p, i) => ({ ...p, k: copyItem(p.k, steps[i] ?? "") })),
});
