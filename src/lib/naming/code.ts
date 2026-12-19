// Part codes (plan/part-naming.md, Harel 2026-12-19): a made part's name is its code and nothing
// else, 1690-<yy>-<system><group><sub>-<nn><letter>: 1690-27-311-01A is system 3, group 1 (310),
// sub-group 1 (311), the first part there, version A. A part in no group is 300-nn, one straight
// in a group 310-nn. The letter moves on (A → B) when a part changes after it was made.
import { extractPartCodes } from "@/lib/drawing/drawingMatch";

// Every season robot, A and B, uses the team's own number (Harel, 2026-12-19).
export const TEAM_PREFIX = "1690";

export type Code = { team: string; year: string; system: number; group: number; sub: number; n: number; letter: string };

// "27" for 2027.
export const yearCode = (year: number) => String(year % 100).padStart(2, "0");

export function formatCode(c: Omit<Code, "team"> & { team?: string }): string {
  return `${c.team ?? TEAM_PREFIX}-${c.year}-${c.system}${c.group}${c.sub}-${String(c.n).padStart(2, "0")}${c.letter}`;
}

const FULL = /^(\d{3,4})-(\d{2})-(\d)(\d)(\d)-(\d{2,3})([A-Z]{0,2})$/;

// The first full code in a name (any words around it), or null.
export function parseCode(name: string | null | undefined): Code | null {
  if (!name) return null;
  for (const code of extractPartCodes(name)) {
    const m = code.match(FULL);
    if (m) return { team: m[1], year: m[2], system: Number(m[3]), group: Number(m[4]), sub: Number(m[5]), n: Number(m[6]), letter: m[7] };
  }
  return null;
}

// A code without its letter: what Robot A's and Robot B's copies of a part share.
export const baseOf = (c: Code) => formatCode({ ...c, letter: "" });
export function baseCode(name: string | null | undefined): string | null {
  const c = parseCode(name);
  return c ? baseOf(c) : null;
}

// A → B … Z → AA. An empty letter counts as before A.
export function nextLetter(letter: string): string {
  if (!letter) return "A";
  const chars = letter.split("");
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "Z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "A";
  }
  return `A${chars.join("")}`;
}

// The later of two letters (B after A, AA after Z).
export const laterLetter = (a: string, b: string) => (a.length !== b.length ? (a.length > b.length ? a : b) : a > b ? a : b);

// The system's digit most of its parts' codes already use, or null.
export function guessSystemNumber(names: (string | null | undefined)[]): number | null {
  const counts = new Map<number, number>();
  for (const name of names) {
    const c = parseCode(name);
    if (c && c.system > 0) counts.set(c.system, (counts.get(c.system) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [digit, n] of counts) if (best === null || n > counts.get(best)!) best = digit;
  return best;
}

// The Naming panel's draft: the parts in no group (300-nn), then each group (310, 320, …) with its
// own parts and its sub-groups (311, 312, …), in the order the member put them. A group's or
// sub-group's digit is its place in the list.
export type DraftSub = { id: string; name: string; parts: string[] };
export type DraftGroup = DraftSub & { subs: DraftSub[] };
export type NamingDraft = { loose: string[]; groups: DraftGroup[] };

export const MAX_GROUPS = 9;

// Each part's place in the draft: its group and sub-group digits and its count there.
export type Placed = { partId: string; group: number; sub: number; n: number };
export function placeDraft(draft: NamingDraft): Placed[] {
  const out: Placed[] = draft.loose.map((partId, i) => ({ partId, group: 0, sub: 0, n: i + 1 }));
  draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
    g.parts.forEach((partId, i) => out.push({ partId, group: gi + 1, sub: 0, n: i + 1 }));
    g.subs.slice(0, MAX_GROUPS).forEach((s, si) => s.parts.forEach((partId, i) => out.push({ partId, group: gi + 1, sub: si + 1, n: i + 1 })));
  });
  return out;
}

// The section codes ("31", "311") the draft's groups get, with their names, for assembly_subs.
export function sectionNames(draft: NamingDraft, system: number): { code: string; name: string }[] {
  const out: { code: string; name: string }[] = [];
  draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
    if (g.name.trim()) out.push({ code: `${system}${gi + 1}`, name: g.name.trim() });
    g.subs.slice(0, MAX_GROUPS).forEach((s, si) => {
      if (s.name.trim()) out.push({ code: `${system}${gi + 1}${si + 1}`, name: s.name.trim() });
    });
  });
  return out;
}

// The letter a part keeps: its own when it already has this very code (the same place), else A.
export function letterFor(current: string | null | undefined, code: Omit<Code, "letter">): string {
  const c = parseCode(current);
  return c && baseOf(c) === formatCode({ ...code, letter: "" }) && c.letter ? c.letter : "A";
}

// A draft from the codes the parts already have, so opening the panel shows the system as named.
// Parts with no code (or another system's) aren't in it.
export function draftFromCodes(partsInOrder: { id: string; name: string | null }[], system: number): NamingDraft {
  const draft: NamingDraft = { loose: [], groups: [] };
  const placed = partsInOrder
    .map((p) => ({ id: p.id, c: parseCode(p.name) }))
    .filter((x): x is { id: string; c: Code } => !!x.c && x.c.system === system)
    .sort((a, b) => a.c.group - b.c.group || a.c.sub - b.c.sub || a.c.n - b.c.n);
  for (const { id, c } of placed) {
    if (!c.group) {
      draft.loose.push(id);
      continue;
    }
    while (draft.groups.length < c.group) draft.groups.push({ id: `g${draft.groups.length + 1}`, name: "", parts: [], subs: [] });
    const g = draft.groups[c.group - 1];
    if (!c.sub) {
      g.parts.push(id);
      continue;
    }
    while (g.subs.length < c.sub) g.subs.push({ id: `${g.id}s${g.subs.length + 1}`, name: "", parts: [] });
    g.subs[c.sub - 1].parts.push(id);
  }
  return draft;
}
