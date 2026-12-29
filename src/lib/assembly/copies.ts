// Single copies of a part on the Assembly page (Harel, 2026-12-21: "a lot of screws that are the
// same kind, i would want to be able to choose an individual one for a step"). A step or a
// sub-assembly holds items: a part key (every copy of the part, as before) or "<key>#<copy>" (that
// one copy). A copy is a placement of the 3D model, named by its occurrence id (`o`, from the build)
// or, in a model built before those, by its number among the part's copies.
import type { ViewerModel } from "@/components/viewer/types";

export const itemKey = (item: string) => {
  const i = item.indexOf("#");
  return i < 0 ? item : item.slice(0, i);
};
export const itemCopy = (item: string): string | null => {
  const i = item.indexOf("#");
  return i < 0 ? null : item.slice(i + 1);
};
export const copyItem = (key: string, copy: string) => `${key}#${copy}`;

// Every placement with a copy id. Done once on the whole model, so the numbers don't depend on
// which parts a view keeps.
export function withCopies(model: ViewerModel): ViewerModel {
  if (model.placements.every((p) => p.o)) return model;
  const n = new Map<string, number>();
  return {
    ...model,
    placements: model.placements.map((p) => {
      if (p.o) return p;
      const i = (n.get(p.k) ?? 0) + 1;
      n.set(p.k, i);
      return { ...p, o: `n${i}` };
    }),
  };
}

// Each copy as a part of its own: its key becomes "<key>#<copy>" and it gets a mesh of its own, so
// the viewer colours, hides and picks one copy (load.ts).
export function splitModel(model: ViewerModel): ViewerModel {
  return { ...model, split: true, placements: model.placements.map((p) => ({ ...p, k: copyItem(p.k, p.o ?? "") })) };
}

// The copies of each part, in model order: of the system's own groups, or of the whole model (null).
export function copiesIn(model: ViewerModel, systemId: string | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const p of model.placements) {
    if (systemId && model.groups && !(model.groups[p.g ?? 0]?.systemIds ?? []).includes(systemId)) continue;
    const list = out.get(p.k) ?? [];
    if (p.o && !list.includes(p.o)) list.push(p.o);
    out.set(p.k, list);
  }
  return out;
}

// What a map of items says about one copy: its own entry first, then its part's.
export function forCopy<T>(m: ReadonlyMap<string, T>, item: string): T | undefined {
  return m.get(item) ?? m.get(itemKey(item));
}

// A map of items spread over a split model's copies (colours, names).
export function perCopy<T>(model: ViewerModel, m: ReadonlyMap<string, T>): Map<string, T> {
  const out = new Map<string, T>();
  for (const p of model.placements) {
    const v = forCopy(m, p.k);
    if (v !== undefined) out.set(p.k, v);
  }
  return out;
}

// Whether an item holds what was tapped: a copy ("<key>#<copy>") or, on a view drawn per part, a part.
export const holds = (item: string, tapped: string) => (tapped.includes("#") ? covers(item, tapped) : itemKey(item) === tapped);

// Whether an item covers a copy item ("<key>#<copy>"): the same copy, or its whole part.
export const covers = (item: string, copy: string) => item === copy || item === itemKey(copy);

// The items nothing in CAD answers to any more: their part left the BOM, or that one copy left the 3D
// model. `copies`: copiesIn's, none while there is no model. A part the model doesn't draw at all says
// nothing about its copies (the model can be older than the BOM).
export function lostItems(items: Iterable<string>, inBom: { has: (key: string) => boolean }, copies?: ReadonlyMap<string, readonly string[]>): string[] {
  return [...items].filter((i) => {
    const copy = itemCopy(i);
    const all = copies?.get(itemKey(i));
    return !inBom.has(itemKey(i)) || (!!copy && !!all?.length && !all.includes(copy));
  });
}

// The items of one part, for a picker: taking one copy, or every copy ("All"). `all` is the part's
// copies; when every one ends up picked singly they fold back into the part itself.
export function toggleCopy(items: ReadonlySet<string>, copy: string, all: readonly string[]): Set<string> {
  const key = itemKey(copy);
  const next = new Set(items);
  if (next.has(key)) {
    next.delete(key);
    for (const o of all) if (copyItem(key, o) !== copy) next.add(copyItem(key, o));
  } else if (next.has(copy)) next.delete(copy);
  else next.add(copy);
  return fold(next, key, all);
}

// Every copy: dropped when the part is in whole, else taken (some single copies become all).
export function toggleAll(items: ReadonlySet<string>, key: string): Set<string> {
  const next = dropAll(items, key);
  if (!items.has(key)) next.add(key);
  return next;
}

export function dropAll(items: ReadonlySet<string>, key: string): Set<string> {
  return new Set([...items].filter((i) => itemKey(i) !== key));
}

function fold(items: Set<string>, key: string, all: readonly string[]): Set<string> {
  if (all.length > 1 && all.every((o) => items.has(copyItem(key, o)))) {
    for (const o of all) items.delete(copyItem(key, o));
    items.add(key);
  }
  return items;
}

// How many copies of a part some items hold: all of them for the part itself, else its singles.
export function countOf(items: Iterable<string>, key: string, total: number): number {
  let n = 0;
  for (const i of items) {
    if (i === key) return total;
    if (itemKey(i) === key) n++;
  }
  return n;
}

// Items by part, in first-seen order: `copies` null for the whole part, else how many single copies.
export function byPart(items: Iterable<string>): { key: string; copies: number | null }[] {
  const out = new Map<string, { key: string; copies: number | null }>();
  for (const i of items) {
    const key = itemKey(i);
    const e = out.get(key) ?? { key, copies: 0 };
    if (i === key) e.copies = null;
    else if (e.copies !== null) e.copies++;
    out.set(key, e);
  }
  return [...out.values()];
}
