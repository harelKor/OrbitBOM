// The naming window's draft as the browser keeps it between openings, and what to do with it when the
// parts were renamed meanwhile (Harel, 2026-12-24): opened over the new names, its numbers would put the
// old ones back, so the window opens from the names as they are and offers the draft. Pure.

import { type NamingDraft } from "./code";
import { allIds, keepKnown } from "./draft";

export type Naming = { draft: NamingDraft; letters: Record<string, string>; nums: Record<string, number>; texts: Record<string, string> };
// `from`: every part's name when the draft was started. `aside`: a draft set aside, offered until it's
// restored or thrown away.
export type Kept = { draft?: NamingDraft } & Partial<Omit<Naming, "draft">> & { from?: Record<string, string>; aside?: Naming };

const sorted = (m: Record<string, unknown>) => Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1));
// Groups' ids are made up as they're added, so they don't count.
const shape = (n: Naming) => JSON.stringify([n.draft.loose, n.draft.groups.map((g) => [g.parts, g.subs.map((s) => s.parts)]), sorted(n.letters), sorted(n.nums), sorted(n.texts)]);
export const sameNaming = (a: Naming, b: Naming) => shape(a) === shape(b);

const full = (k: Partial<Naming>, known: Set<string>): Naming | null => (k.draft ? { draft: keepKnown(k.draft, known), letters: k.letters ?? {}, nums: k.nums ?? {}, texts: k.texts ?? {} } : null);

// `start`: what the parts' own codes give; `names`: each part's name now.
export function openNaming(kept: Kept | null, start: Naming, names: Record<string, string>): { open: Naming; aside: Naming | null } {
  const known = new Set(Object.keys(names));
  const own = kept && full(kept, known);
  const older = kept?.aside ? full(kept.aside, known) : null;
  const offer = (n: Naming | null) => (n && allIds(n.draft).length && !sameNaming(n, start) ? n : null);
  if (!own) return { open: start, aside: offer(older) };
  // Parts of the draft, and those with a code of their own now. A draft kept before `from` was can't
  // say what it started from.
  const from = kept.from;
  const renamed = !from || [...allIds(own.draft), ...allIds(start.draft)].some((id) => from[id] !== names[id]);
  return renamed ? { open: start, aside: offer(own) ?? offer(older) } : { open: own, aside: offer(older) };
}

// What to keep: nothing when nothing was changed and no draft waits.
export function toKeep(now: Naming, start: Naming, from: Record<string, string>, aside: Naming | null): Kept | null {
  const own = sameNaming(now, start) ? {} : { ...now, from };
  return "draft" in own || aside ? { ...own, ...(aside ? { aside } : {}) } : null;
}
