// Where a part picked into the Naming panel goes first (Harel, 2026-12-21): the group or sub-group
// the parts beside it in the 3D model already belong to, not just the highlighted section. "Beside"
// is Suggest's own graph (suggest.ts buildGraph: shared faces, screws, bodies, else the nearest parts), so
// a part bolted to two plates of 311 lands in 311. A neighbour counts when it's already in the panel,
// or already named with a code of this system whose section the panel has. Null: no neighbour is
// anywhere yet, so the highlighted section takes it, as before. The card can still be dragged.
import { parseCode, type NamingDraft } from "./code";
import { LOOSE, type SectionKey } from "./draft";
import { buildGraph, type NamingInput } from "./suggest";

export type Closeness = Map<string, Map<string, number>>;

// Suggest's graph over every part the 3D view read (each one `made`, so COTS picked by hand count
// too); a part touching nothing already leans on the two nearest (buildGraph).
export const closeness = (input: NamingInput): Closeness => buildGraph(input);

// The panel's section for a code of this system (300 → loose, 310 → the first group, 312 → its
// second sub-group), or null when the panel has no such section.
export function sectionOfCode(draft: NamingDraft, name: string | null | undefined, system: number): SectionKey | null {
  const c = parseCode(name);
  if (!c || c.system !== system) return null;
  if (!c.group) return LOOSE;
  const g = draft.groups[c.group - 1];
  if (!g) return null;
  if (!c.sub) return `g:${g.id}`;
  const s = g.subs[c.sub - 1];
  return s ? `s:${s.id}` : null;
}

export function homeSection(partId: string, draft: NamingDraft, near: Closeness | null, nameOf: (id: string) => string | null | undefined, system: number | null): SectionKey | null {
  const row = near?.get(partId);
  if (!row?.size) return null;
  const placed = new Map<string, SectionKey>();
  draft.loose.forEach((id) => placed.set(id, LOOSE));
  for (const g of draft.groups) {
    g.parts.forEach((id) => placed.set(id, `g:${g.id}`));
    for (const s of g.subs) s.parts.forEach((id) => placed.set(id, `s:${s.id}`));
  }
  const score = new Map<SectionKey, number>();
  for (const [other, w] of row) {
    if (other === partId) continue;
    const key = placed.get(other) ?? (system ? sectionOfCode(draft, nameOf(other), system) : null);
    if (key) score.set(key, (score.get(key) ?? 0) + w);
  }
  let best: SectionKey | null = null;
  for (const [key, w] of score) if (w > 0 && (best === null || w > score.get(best)!)) best = key;
  return best;
}
