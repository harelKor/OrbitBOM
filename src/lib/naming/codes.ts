// What a Naming draft gives each part: its full name, its section's code, and where a typed number or section
// puts it. Pure, shared by the website's Naming window (components/naming/NamingPanel.tsx) and the one inside
// Onshape (app/onshape/panel/names).
import { formatCode, formatPrototypeCode, letterFor, MAX_GROUPS, placeDraft, withText, type NamingDraft, type Placed } from "./code";
import { LOOSE, partsOf, placeParts, type SectionKey } from "./draft";
import { suggestDraft, type NamingInput } from "./suggest";

// `token`: a prototype's name in its codes (1690-27-IntakeRoller-01), null on a season's system.
export type NamingAt = { year: string; system: number | null; token: string | null };
export type Coded = { name: string; section: string; n: number; typed: boolean; letter: string; clash: boolean };

// Each placed part's new name. `titleOf`: what it's called now, whose letter it keeps at the same code.
export function codesOf(placed: Placed[], at: NamingAt, typed: { letters: Record<string, string>; texts: Record<string, string> }, titleOf: (id: string) => string | null): Map<string, Coded> {
  const { year, system, token } = at;
  const spot = (p: Placed) => `${p.group}${p.sub}-${p.n}`;
  const seen = new Map<string, number>();
  for (const p of placed) seen.set(spot(p), (seen.get(spot(p)) ?? 0) + 1);
  return new Map(
    placed.map((p) => {
      const same = { n: p.n, typed: p.typed, clash: seen.get(spot(p))! > 1 };
      if (token !== null) return [p.partId, { ...same, name: withText(formatPrototypeCode(year, token, p.n), typed.texts[p.partId]), section: `1690-${year}-${token}`, letter: "" }];
      const code = { year, system: system ?? 0, group: p.group, sub: p.sub, n: p.n };
      const letter = typed.letters[p.partId] || letterFor(titleOf(p.partId), { team: "1690", ...code });
      return [p.partId, { ...same, name: withText(formatCode({ ...code, letter }), typed.texts[p.partId]), section: `${system ?? "?"}${p.group}${p.sub}`, letter }];
    }),
  );
}

// A typed number moves its part to that place in its section (Harel, 2026-12-22: "when changing the number of a
// part change its order"): after the parts numbered below it. A number past the end stays typed, so the gap shows.
export function moveToNumber(draft: NamingDraft, nums: Record<string, number>, id: string, key: SectionKey, v: number): { draft: NamingDraft; nums: Record<string, number> } {
  const now = new Map(placeDraft(draft, nums).map((p) => [p.partId, p.n]));
  const rest = Object.fromEntries(Object.entries(nums).filter(([k]) => k !== id));
  const at = partsOf(draft, key).filter((x) => x !== id && (now.get(x) ?? 0) < v).length;
  const next = placeParts(draft, key, [id], at);
  const landed = placeDraft(next, rest).find((p) => p.partId === id);
  return { draft: next, nums: landed?.n === v ? rest : { ...rest, [id]: v } };
}

// The section two typed digits stand for ("31" of 311-04): null when the draft has none.
export function sectionAt(draft: NamingDraft, digits: string): SectionKey | null {
  if (!/^\d\d$/.test(digits)) return null;
  const [g, s] = [Number(digits[0]), Number(digits[1])];
  if (g === 0) return s === 0 ? LOOSE : null;
  const group = draft.groups.slice(0, MAX_GROUPS)[g - 1];
  if (!group) return null;
  if (s === 0) return `g:${group.id}`;
  const sub = group.subs.slice(0, MAX_GROUPS)[s - 1];
  return sub ? `s:${sub.id}` : null;
}

// Suggest's draft for `wanted`, the made parts to number; the rest only tie them together (suggest.ts `made`).
// Parts the 3D model doesn't have (`missing`) go last, to place by hand.
export function draftFromGraph(graph: NamingInput, wanted: string[], prototype: boolean): { draft: NamingDraft; missing: string[] } {
  const want = new Set(wanted);
  const input = { ...graph, copies: graph.copies.map((c) => ({ ...c, made: want.has(c.part) })) };
  const seen = new Set(input.copies.filter((c) => c.made).map((c) => c.part));
  const missing = wanted.filter((id) => !seen.has(id));
  const grouped = suggestDraft(input);
  // A prototype has no groups: one list, in the order the groups put the parts (near ones together).
  const next = prototype ? { loose: [...grouped.loose, ...grouped.groups.flatMap((g) => [...g.parts, ...g.subs.flatMap((s) => s.parts)])], groups: [] } : grouped;
  return { draft: { ...next, loose: [...next.loose, ...missing] }, missing };
}
