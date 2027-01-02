// The Assembly page's view of its data (pure, for the browser): which parts each place holds,
// each column's steps, what's done, and the model cut down to some parts.
import type { ViewerModel } from "@/components/viewer/types";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { copyItem, forCopy, itemKey } from "./copies";
import { placeKey, type Place } from "./groups";

// keys: items (part keys, or single copies "<key>#<copy>", copies.ts) throughout.
export type SubInfo = { code: string; name: string; keys: string[] };
export type SystemInfo = { id: string; name: string; keys: string[]; subs: SubInfo[] };

export type Book = {
  systems: SystemInfo[];
  steps: (p: Place) => AssemblyStep[]; // a column's steps, in order
  keys: (p: Place) => string[]; // the parts in a place (a system: all of its parts; the robot: every part)
  subOfKey: Map<string, Place>; // item (a part or one copy) → its sub-assembly; forCopy reads a copy's
  systemOfKey: Map<string, string>; // part key → its system (the first, for COTS shared between systems)
  stepById: Map<string, AssemblyStep>;
  subName: (systemId: string, code: string) => string;
  systemName: (systemId: string) => string;
  done: (s: AssemblyStep) => boolean;
  progress: (p: Place) => { done: number; total: number };
};

// The place a step stands for: a sub-assembly step's sub-assembly, a system step's system.
export function standsFor(s: AssemblyStep): Place | null {
  if (s.kind === "sub" && s.subRef && s.systemId) return { systemId: s.systemId, sub: s.subRef };
  if (s.kind === "system" && s.systemRef) return { systemId: s.systemRef, sub: null };
  return null;
}

// Whether everyone sees a sub-assembly: not one whose own step is still a draft.
export function seenSubs(steps: readonly Pick<AssemblyStep, "draft" | "kind" | "systemId" | "subRef">[]) {
  const off = new Set(steps.filter((s) => s.draft && s.kind === "sub").map((s) => `${s.systemId}:${s.subRef}`));
  return (systemId: string | null, code: string | null) => !code || !off.has(`${systemId}:${code}`);
}

// What everyone sees: without Claude's drafts, a sub-assembly whose own step is still a draft, and
// everything in it (its parts are the system's until it is approved). The same data when there are none.
export function published(data: AssemblyData): AssemblyData {
  if (!data.steps.some((s) => s.draft)) return data;
  const on = seenSubs(data.steps);
  return {
    ...data,
    parts: data.parts.map((p) => (on(p.systemId, p.sub) ? p : { ...p, sub: null })),
    subs: data.subs.filter((x) => on(x.systemId, x.code)),
    subItems: data.subItems?.filter((x) => on(x.systemId, x.code)),
    steps: data.steps.filter((s) => !s.draft && on(s.systemId, s.subCode)),
  };
}

// CAD's page: a step whose pictures Claude drew again shows the new ones, marked, until CAD takes them or
// keeps the old ones (Harel, 2027-01-01). Everyone else's page never has them.
export function withNext(data: AssemblyData): AssemblyData {
  return { ...data, steps: data.steps.map(({ next, ...s }) => (next ? { ...s, guide: next, redrawn: true } : s)) };
}

export function makeBook(data: AssemblyData): Book {
  const names = new Map(data.subs.map((x) => [`${x.systemId}:${x.code}`, x.name]));
  const subName = (systemId: string, code: string) => names.get(`${systemId}:${code}`) ?? "Sub-assembly";
  const subOfKey = new Map<string, Place>();
  const systemOfKey = new Map<string, string>();
  const subItems = data.subItems ?? data.parts.flatMap((p) => (p.sub ? [{ systemId: p.systemId, item: p.key, code: p.sub }] : []));
  const systems: SystemInfo[] = data.systems.map((s) => {
    const own = data.parts.filter((p) => p.systemId === s.id);
    const keys = new Set(own.map((p) => p.key));
    for (const p of own) if (!systemOfKey.has(p.key)) systemOfKey.set(p.key, s.id);
    // Only items of parts still in the system's BOM.
    const items = subItems.filter((x) => x.systemId === s.id && keys.has(itemKey(x.item)));
    for (const x of items) if (!subOfKey.has(x.item)) subOfKey.set(x.item, { systemId: s.id, sub: x.code });
    return {
      id: s.id,
      name: s.name,
      keys: [...keys],
      subs: data.subs.filter((x) => x.systemId === s.id).map((x) => ({ code: x.code, name: x.name, keys: [...new Set(items.filter((i) => i.code === x.code).map((i) => i.item))] })),
    };
  });
  const allKeys = [...new Set(data.parts.map((p) => p.key))];
  const byPlace = new Map<string, AssemblyStep[]>();
  for (const st of data.steps) {
    const k = placeKey({ systemId: st.systemId, sub: st.subCode });
    byPlace.set(k, [...(byPlace.get(k) ?? []), st]);
  }
  for (const list of byPlace.values()) list.sort((a, b) => a.position - b.position);
  const steps = (p: Place) => byPlace.get(placeKey(p)) ?? [];
  const keys = (p: Place) => {
    if (!p.systemId) return allKeys;
    const sys = systems.find((s) => s.id === p.systemId);
    if (!sys) return [];
    return p.sub ? (sys.subs.find((x) => x.code === p.sub)?.keys ?? []) : sys.keys;
  };
  // A step that stands for a sub-assembly or a system is done when its steps all are; with none,
  // by its own tick.
  const done = (s: AssemblyStep): boolean => {
    const inner = standsFor(s);
    if (inner) {
      const list = steps(inner).filter((x) => !x.draft);
      if (list.length) return list.every(done);
    }
    return !!s.tick;
  };
  const progress = (p: Place) => {
    const list = steps(p).filter((s) => !s.draft); // a draft isn't a step to build yet
    return { done: list.filter(done).length, total: list.length };
  };
  const systemName = (id: string) => systems.find((s) => s.id === id)?.name ?? "System";
  return { systems, steps, keys, subOfKey, systemOfKey, stepById: new Map(data.steps.map((s) => [s.id, s])), subName, systemName, done, progress };
}

// A step's title as shown: a sub-assembly or system step with none is called what it stands for.
export function stepTitle(book: Book, s: AssemblyStep, lang: "en" | "he" = "en"): string {
  if (lang === "he" && s.guide?.titleHe) return s.guide.titleHe;
  if (s.title) return s.title;
  const inner = standsFor(s);
  if (!inner?.systemId) return s.title;
  return inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId);
}

// The child place of a place that holds a part: the robot → the part's system; a system → the
// sub-assembly it's in. Null in a sub-assembly, or for a part in no sub-assembly.
// `key`: a part key or one copy of it (a split model's key).
export function childOf(book: Book, place: Place, key: string): Place | null {
  if (!place.systemId) {
    const sys = book.systemOfKey.get(itemKey(key));
    return sys ? { systemId: sys, sub: null } : null;
  }
  if (place.sub) return null;
  const sub = forCopy(book.subOfKey, key);
  return sub && sub.systemId === place.systemId ? sub : null;
}

// The colours of earlier steps brought into a step whole, one per step, in the order they were added.
export const REF_COLORS = ["#14b8a6", "#a78bfa", "#facc15", "#f472b6", "#38bdf8", "#84cc16"];

// Some parts of one system's copies (systemId), or of every copy in the robot (null). COTS from a
// shared document have the same key in every system, so a system's bolts are drawn only from it.
export type Piece = { keys: string[]; systemId: string | null };

// The system whose copies a step's parts are: a system step's system, else the step's own (null in
// the robot's column, where a step may take parts of any system).
export const stepSystem = (s: AssemblyStep) => (s.kind === "system" ? s.systemRef : s.systemId);

export const stepPiece = (book: Book, s: AssemblyStep): Piece => ({ keys: stepKeys(book, s), systemId: stepSystem(s) });

// A step's pieces with those of the earlier steps it brings in (and theirs).
export function wholePieces(book: Book, s: AssemblyStep, seen = new Set<string>()): Piece[] {
  if (seen.has(s.id)) return [];
  seen.add(s.id);
  const refs = s.stepRefs.flatMap((id) => book.stepById.get(id) ?? []);
  return [stepPiece(book, s), ...refs.flatMap((r) => wholePieces(book, r, seen))];
}

// Every part a step ends up with: its own and those of the earlier steps it brings in (and theirs).
export function wholeKeys(book: Book, s: AssemblyStep): string[] {
  return [...new Set(wholePieces(book, s).flatMap((p) => p.keys))];
}

// The earlier steps a step brings in whole: each with its number in the column, parts and colour.
export function stepRefsOf(book: Book, list: AssemblyStep[], s: AssemblyStep) {
  return s.stepRefs.flatMap((id, i) => {
    const ref = book.stepById.get(id);
    return ref ? [{ step: ref, n: list.indexOf(ref) + 1, keys: wholeKeys(book, ref), pieces: wholePieces(book, ref), color: REF_COLORS[i % REF_COLORS.length] }] : [];
  });
}

// The parts a step shows: the ones it adds (a sub-assembly or system step: the whole of it).
export function stepKeys(book: Book, s: AssemblyStep): string[] {
  const inner = standsFor(s);
  return inner ? book.keys(inner) : s.partKeys;
}

// The parts of the steps before `index` in a column: drawn plain under the new ones.
export function earlierKeys(book: Book, list: AssemblyStep[], index: number): string[] {
  return [...new Set(list.slice(0, index).flatMap((s) => stepKeys(book, s)))];
}

export function earlierPieces(book: Book, list: AssemblyStep[], index: number): Piece[] {
  return list.slice(0, index).map((s) => stepPiece(book, s));
}

// The model with only these parts: the other placements dropped and the Part Studio files nothing
// uses any more left out, so a sub-assembly or a step loads only its own files. `systemId`: only
// that system's copies (Harel, 2026-11-11).
export function subModel(model: ViewerModel, keys: Iterable<string>, systemId?: string | null): ViewerModel {
  return piecesModel(model, [{ keys: [...keys], systemId: systemId ?? null }]);
}

// A piece's keys are items: a part (every copy) or one copy ("<key>#<copy>", the placement's `o`).
export function piecesModel(model: ViewerModel, pieces: Piece[]): ViewerModel {
  const anyCopy = new Set<string>();
  const bySystem = new Map<string, Set<string>>();
  for (const p of pieces) {
    if (!p.systemId || !model.groups) {
      for (const k of p.keys) anyCopy.add(k);
      continue;
    }
    const set = bySystem.get(p.systemId) ?? new Set<string>();
    for (const k of p.keys) set.add(k);
    bySystem.set(p.systemId, set);
  }
  const groupSystems = model.groups?.map((g) => g.systemIds) ?? [];
  const has = (set: Set<string> | undefined, p: ViewerModel["placements"][number]) => !!set && (set.has(p.k) || (!!p.o && set.has(copyItem(p.k, p.o))));
  const placements = model.placements.filter((p) => has(anyCopy, p) || (groupSystems[p.g ?? 0] ?? []).some((id) => has(bySystem.get(id), p)));
  const used = new Set(placements.map((p) => p.s));
  return { ...model, studios: model.studios.map((u, s) => (used.has(s) ? u : null)), placements };
}
