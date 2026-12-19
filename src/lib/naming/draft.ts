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

// A tap on a part: in the draft, it comes out; else it joins the open section.
export const togglePart = (draft: NamingDraft, key: SectionKey, id: string): NamingDraft => (allIds(draft).includes(id) ? removeParts(draft, [id]) : insertParts(draft, key, [id]));

let seq = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

export function addGroup(draft: NamingDraft): { draft: NamingDraft; key: SectionKey | null } {
  if (draft.groups.length >= MAX_GROUPS) return { draft, key: null };
  const id = newId("g");
  return { draft: { ...draft, groups: [...draft.groups, { id, name: "", parts: [], subs: [] }] }, key: `g:${id}` };
}

export function addSub(draft: NamingDraft, groupId: string): { draft: NamingDraft; key: SectionKey | null } {
  const g = draft.groups.find((x) => x.id === groupId);
  if (!g || g.subs.length >= MAX_GROUPS) return { draft, key: null };
  const id = newId("s");
  return { draft: { ...draft, groups: draft.groups.map((x) => (x.id === groupId ? { ...x, subs: [...x.subs, { id, name: "", parts: [] }] } : x)) }, key: `s:${id}` };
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

export function renameSection(draft: NamingDraft, key: SectionKey, name: string): NamingDraft {
  return {
    ...draft,
    groups: draft.groups.map((g) => (key === `g:${g.id}` ? { ...g, name } : { ...g, subs: g.subs.map((s) => (key === `s:${s.id}` ? { ...s, name } : s)) })),
  };
}

// A draft kept in the browser, with parts no longer in the system dropped.
export function keepKnown(draft: NamingDraft, known: Set<string>): NamingDraft {
  return mapLists(draft, (_, list) => list.filter((id) => known.has(id)));
}
