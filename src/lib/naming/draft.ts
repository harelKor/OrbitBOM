// Editing the Naming panel's draft (plan/part-naming.md): picking parts into a section, dragging
// them, adding and removing groups. Pure: every function returns a new draft.
import { MAX_GROUPS, type NamingDraft } from "./code";

// A section of the draft: "loose" (300-nn), "g:<id>" a group, "s:<id>" a sub-group.
export type SectionKey = string;
export const LOOSE: SectionKey = "loose";

export function partsOf(draft: NamingDraft, key: SectionKey): string[] {
  if (key === LOOSE) return draft.loose;
  for (const g of draft.groups) {
    if (key === `g:${g.id}`) return g.parts;
    for (const s of g.subs) if (key === `s:${s.id}`) return s.parts;
  }
  return [];
}

// A section's parts as the 3D view lights them: a group with its sub-groups' parts.
export function sectionParts(draft: NamingDraft, key: SectionKey): string[] {
  const g = draft.groups.find((x) => key === `g:${x.id}`);
  return g ? [...g.parts, ...g.subs.flatMap((s) => s.parts)] : partsOf(draft, key);
}

export const allIds = (draft: NamingDraft): string[] => [...draft.loose, ...draft.groups.flatMap((g) => [...g.parts, ...g.subs.flatMap((s) => s.parts)])];

export const hasSection = (draft: NamingDraft, key: SectionKey) => key === LOOSE || draft.groups.some((g) => `g:${g.id}` === key || g.subs.some((s) => `s:${s.id}` === key));

// Every list with `fn` applied to it (fn gets the list's key).
function mapLists(draft: NamingDraft, fn: (key: SectionKey, list: string[]) => string[]): NamingDraft {
  return {
    loose: fn(LOOSE, draft.loose),
    groups: draft.groups.map((g) => ({ ...g, parts: fn(`g:${g.id}`, g.parts), subs: g.subs.map((s) => ({ ...s, parts: fn(`s:${s.id}`, s.parts) })) })),
  };
}

export const removeParts = (draft: NamingDraft, ids: string[]): NamingDraft => {
  const out = new Set(ids);
  return mapLists(draft, (_, list) => (list.some((id) => out.has(id)) ? list.filter((id) => !out.has(id)) : list));
};

// Puts parts into a section at `index` (the end by default), taking them out of wherever they were.
export function insertParts(draft: NamingDraft, key: SectionKey, ids: string[], index?: number): NamingDraft {
  if (!ids.length) return draft;
  const target = hasSection(draft, key) ? key : LOOSE;
  // Where `index` points once the moved parts are out of the target list.
  const before = partsOf(draft, target);
  const at = index === undefined ? Infinity : index - before.slice(0, index).filter((id) => ids.includes(id)).length;
  return mapLists(removeParts(draft, ids), (k, list) => (k === target ? [...list.slice(0, at), ...ids, ...list.slice(at)] : list));
}

// Parts dropped at `index` of a section counted without them: what a drag shows while it moves
// and what the drop keeps (Harel, 2026-12-21: the cards make room as you drag).
export const placeParts = (draft: NamingDraft, key: SectionKey, ids: string[], index: number): NamingDraft => insertParts(removeParts(draft, ids), key, ids, index);

// A tap on a part: in the draft, it comes out; else it joins the open section.
export const togglePart = (draft: NamingDraft, key: SectionKey, id: string): NamingDraft => (allIds(draft).includes(id) ? removeParts(draft, [id]) : insertParts(draft, key, [id]));

let seq = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function addGroup(draft: NamingDraft): { draft: NamingDraft; key: SectionKey | null } {
  if (draft.groups.length >= MAX_GROUPS) return { draft, key: null };
  const id = newId("g");
  return { draft: { ...draft, groups: [...draft.groups, { id, parts: [], subs: [] }] }, key: `g:${id}` };
}

export function addSub(draft: NamingDraft, groupId: string): { draft: NamingDraft; key: SectionKey | null } {
  const g = draft.groups.find((x) => x.id === groupId);
  if (!g || g.subs.length >= MAX_GROUPS) return { draft, key: null };
  const id = newId("s");
  return { draft: { ...draft, groups: draft.groups.map((x) => (x.id === groupId ? { ...x, subs: [...x.subs, { id, parts: [] }] } : x)) }, key: `s:${id}` };
}

// A removed group's parts (its sub-groups' too) go back to the loose list; a removed sub-group's
// parts go straight into its group.
export function removeSection(draft: NamingDraft, key: SectionKey): NamingDraft {
  for (const g of draft.groups) {
    if (key === `g:${g.id}`) return { loose: [...draft.loose, ...g.parts, ...g.subs.flatMap((s) => s.parts)], groups: draft.groups.filter((x) => x !== g) };
    const s = g.subs.find((x) => key === `s:${x.id}`);
    if (s) return { ...draft, groups: draft.groups.map((x) => (x === g ? { ...x, parts: [...x.parts, ...s.parts], subs: x.subs.filter((y) => y !== s) } : x)) };
  }
  return draft;
}

// Dragging a whole group: its place in the list is its digit (310 → 320), so moving it renumbers it
// and everything in it (Harel, 2026-12-19). `index` counts places in the list before the move.
export function moveGroup(draft: NamingDraft, groupId: string, index: number): NamingDraft {
  const from = draft.groups.findIndex((g) => g.id === groupId);
  if (from < 0) return draft;
  const groups = draft.groups.filter((g) => g.id !== groupId);
  const at = Math.max(0, Math.min(groups.length, index > from ? index - 1 : index));
  groups.splice(at, 0, draft.groups[from]);
  return { ...draft, groups };
}

// Dragging a sub-group, within its group or into another one.
export function moveSub(draft: NamingDraft, subId: string, toGroupId: string, index: number): NamingDraft {
  const fromGroup = draft.groups.find((g) => g.subs.some((s) => s.id === subId));
  const to = draft.groups.find((g) => g.id === toGroupId);
  if (!fromGroup || !to || (to !== fromGroup && to.subs.length >= MAX_GROUPS)) return draft;
  const from = fromGroup.subs.findIndex((s) => s.id === subId);
  const sub = fromGroup.subs[from];
  const at = to === fromGroup && index > from ? index - 1 : index;
  return {
    ...draft,
    groups: draft.groups.map((g) => {
      const subs = g.subs.filter((s) => s.id !== subId);
      if (g.id === toGroupId) subs.splice(Math.max(0, Math.min(subs.length, at)), 0, sub);
      return g === fromGroup || g.id === toGroupId ? { ...g, subs } : g;
    }),
  };
}

// A draft kept in the browser, with parts no longer in the system dropped.
export function keepKnown(draft: NamingDraft, known: Set<string>): NamingDraft {
  return mapLists(draft, (_, list) => list.filter((id) => known.has(id)));
}

// A group dragged to `index` among the other groups: what a section drag shows live and what the
// drop keeps (Harel, 2026-12-22: "improve the dragging of whole sections").
export function placeGroup(draft: NamingDraft, groupId: string, index: number): NamingDraft {
  const g = draft.groups.find((x) => x.id === groupId);
  if (!g) return draft;
  const groups = draft.groups.filter((x) => x !== g);
  groups.splice(Math.max(0, Math.min(groups.length, index)), 0, g);
  return { ...draft, groups };
}

// A sub-group dragged to `index` among the other sub-groups of a group (its own or another).
export function placeSub(draft: NamingDraft, subId: string, toGroupId: string, index: number): NamingDraft {
  const from = draft.groups.find((g) => g.subs.some((s) => s.id === subId));
  const to = draft.groups.find((g) => g.id === toGroupId);
  if (!from || !to || (to !== from && to.subs.length >= MAX_GROUPS)) return draft;
  const sub = from.subs.find((s) => s.id === subId)!;
  return {
    ...draft,
    groups: draft.groups.map((g) => {
      if (g !== from && g !== to) return g;
      const subs = g.subs.filter((s) => s.id !== subId);
      if (g === to) subs.splice(Math.max(0, Math.min(subs.length, index)), 0, sub);
      return { ...g, subs };
    }),
  };
}
