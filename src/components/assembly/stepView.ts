"use client";

import { useMemo } from "react";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { useSame } from "@/components/ui/useSame";
import { perCopy, splitModel } from "@/lib/assembly/copies";
import { partFinder } from "@/lib/assembly/copySizes";
import { subColor, systemColor, type Place } from "@/lib/assembly/groups";
import { flipScene, sceneOf, shotsOf, stillSig, type Scene, type StepShot } from "@/lib/assembly/guide";
import { earlierKeys, earlierPieces, piecesModel, standsFor, stepKeys, stepPiece, stepRefsOf, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { NEW_PART } from "./colors";

export type StepView = {
  shown: ViewerModel | null;
  colors: Map<string, string>;
  names: Map<string, string>;
  shots: StepShot[];
  scenes: Scene[];
  flip: { ok: Scene; bad: Scene } | null;
  sigs: (string | undefined)[]; // what each picture shows now (stillSig), then the right and wrong one; none without the 3D
  refs: ReturnType<typeof stepRefsOf>;
};

// One step's 3D and its pictures: this step's parts orange, the earlier ones in their own (greyer) colours,
// earlier steps brought in whole each in one colour. In a system or a sub-assembly every step is drawn from one
// model with the rest hidden, so going to the next step moves the camera and doesn't load again; the
// robot's own column takes a model per step (every copy apart would be thousands of meshes).
// `step` null: the finished thing.
export function useStepView(book: Book, data: AssemblyData, place: Place, list: AssemblyStep[], step: AssemblyStep | null, model: ViewerModel | null | undefined): StepView {
  const lang = useLang();
  const index = step ? list.indexOf(step) : list.length;
  // The same after a tick or a save elsewhere: the page's data is new then, the 3D isn't, and the film that
  // is playing goes on (new names or colours started its picture again).
  const refs = useSame(useMemo(() => (step ? stepRefsOf(book, list, step) : []), [book, list, step]));
  const pieces = useSame(
    useMemo(() => {
      const all = { keys: book.keys(place), systemId: place.systemId };
      if (place.systemId) return [all, ...list.map((s) => stepPiece(book, s))];
      return step ? [...earlierPieces(book, list, index), ...refs.flatMap((r) => r.pieces), stepPiece(book, step)] : [all];
    }, [book, place, list, index, refs, step]),
  );
  const split = !!place.systemId || !!step;
  const shown = useMemo(() => {
    if (!model) return null;
    const m = piecesModel(model, pieces);
    return split ? splitModel(m) : m;
  }, [model, pieces, split]);
  const own = useSame(useMemo(() => (step ? stepKeys(book, step) : []), [book, step]));
  const before = useSame(useMemo(() => (step ? [...new Set([...earlierKeys(book, list, index), ...refs.flatMap((r) => r.keys)])] : []), [book, list, index, refs, step]));
  const inner = step && standsFor(step);
  const mine = inner?.systemId ? (inner.sub ? subColor(inner.sub) : systemColor(book.systems.findIndex((s) => s.id === inner.systemId))) : NEW_PART;
  const colors = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of refs) for (const k of r.keys) m.set(k, r.color);
    for (const k of own) m.set(k, mine);
    return shown ? perCopy(shown, m) : m;
  }, [refs, own, mine, shown]);
  const known = useSame(useMemo(() => ({ parts: data.parts.map(({ id, key, systemId, name }) => ({ id, key, systemId, name })), copyPart: data.copyPart }), [data]));
  const names = useMemo(() => {
    const find = partFinder(known);
    if (!shown) return new Map(known.parts.map((p) => [p.key, p.name]));
    return new Map(shown.placements.map((p) => [p.k, find(p.k)?.name ?? ""]));
  }, [known, shown]);
  const shots = useMemo(() => (step ? shotsOf(step) : []), [step]);
  const copies = useMemo(() => [...new Set((shown?.placements ?? []).map((p) => p.k))], [shown]);
  const drawn = useSame(
    useMemo(
      () => ({
        scenes: shots.map((_, i) => sceneOf(copies, before, own, shots, i, lang)),
        flip: step?.guide?.flip ? { ok: flipScene(copies, before, own, step.guide.flip, false), bad: flipScene(copies, before, own, step.guide.flip, true) } : null,
      }),
      [shots, copies, before, own, lang, step],
    ),
  );
  const sigs = useMemo(() => [...drawn.scenes, ...(drawn.flip ? [drawn.flip.ok] : [])].map((s) => (shown ? stillSig(shown, s, colors) : undefined)), [drawn, shown, colors]);
  return { shown, colors, names, shots, scenes: drawn.scenes, flip: drawn.flip, sigs, refs };
}

export const partOf = (data: AssemblyData, key: string) => partFinder(data)(key);
