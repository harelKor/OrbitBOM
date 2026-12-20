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

// Where the first full code sits in a name: its start and length, or null.
function codeSpan(name: string): { at: number; length: number } | null {
  const upper = name.toUpperCase();
  for (const code of extractPartCodes(name)) {
    if (!FULL.test(code)) continue;
    const at = upper.indexOf(code);
    if (at >= 0) return { at, length: code.length };
  }
  return null;
}

// The words a name carries beside its code ("1690-27-311-01A Roller plate" → "Roller plate"); a name
// with no code is all words. Members may add them (Harel, 2026-12-19).
export function textOf(name: string | null | undefined): string {
  if (!name) return "";
  const span = codeSpan(name);
  const rest = span ? name.slice(0, span.at) + " " + name.slice(span.at + span.length) : name;
  return rest.replace(/\s+/g, " ").trim();
}

// A name with its code changed and its words kept; a name with no code gets the code in front.
export function swapCode(name: string | null | undefined, code: string): string {
  if (!name) return code;
  const span = codeSpan(name);
  return span ? name.slice(0, span.at) + code + name.slice(span.at + span.length) : `${code} ${name.trim()}`;
}

// The full name for a code and its added words.
export const withText = (code: string, text: string | null | undefined) => (text?.trim() ? `${code} ${text.trim()}` : code);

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

// A system's digit from its name: systems are named "300", "200"… (Harel, 2026-12-19), maybe with
// words ("300 Intake"). Null when the name has no such number.
export function systemDigit(name: string | null | undefined): number | null {
  const m = name?.match(/(?:^|\D)([1-9])00(?!\d)/) ?? name?.match(/^\s*([1-9])(?!\d)/);
  return m ? Number(m[1]) : null;
}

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
export type DraftSub = { id: string; parts: string[] };
export type DraftGroup = DraftSub & { subs: DraftSub[] };
export type NamingDraft = { loose: string[]; groups: DraftGroup[] };

export const MAX_GROUPS = 9;

// Each part's place in the draft: its group and sub-group digits and its count there. `nums`: numbers
// members typed (Harel, 2026-12-19); the others count on by place, past the typed ones.
export type Placed = { partId: string; group: number; sub: number; n: number; typed: boolean };
export function placeDraft(draft: NamingDraft, nums: Record<string, number> = {}): Placed[] {
  const out: Placed[] = [];
  const section = (list: string[], group: number, sub: number) => {
    const taken = new Set(list.map((id) => nums[id]).filter((n) => n > 0));
    let next = 1;
    for (const partId of list) {
      if (nums[partId] > 0) {
        out.push({ partId, group, sub, n: nums[partId], typed: true });
        continue;
      }
      while (taken.has(next)) next++;
      out.push({ partId, group, sub, n: next++, typed: false });
    }
  };
  section(draft.loose, 0, 0);
  draft.groups.slice(0, MAX_GROUPS).forEach((g, gi) => {
    section(g.parts, gi + 1, 0);
    g.subs.slice(0, MAX_GROUPS).forEach((s, si) => section(s.parts, gi + 1, si + 1));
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
    while (draft.groups.length < c.group) draft.groups.push({ id: `g${draft.groups.length + 1}`, parts: [], subs: [] });
    const g = draft.groups[c.group - 1];
    if (!c.sub) {
      g.parts.push(id);
      continue;
    }
    while (g.subs.length < c.sub) g.subs.push({ id: `${g.id}s${g.subs.length + 1}`, parts: [] });
    g.subs[c.sub - 1].parts.push(id);
  }
  return draft;
}

// Prototype codes (Harel, 2026-12-20): a Prototypes entry's parts are simpler,
// 1690-<yy>-<prototype name>-<nn>, no letter, no groups or sections. The name goes in without spaces
// or signs ("Intake Roller" → "IntakeRoller"), so the code stays one word.
export const prototypeToken = (name: string | null | undefined) => (name ?? "").replace(/[^\p{L}\p{N}]+/gu, "");

export const formatPrototypeCode = (year: string, token: string, n: number) => `${TEAM_PREFIX}-${year}-${token}-${String(n).padStart(2, "0")}`;

// The prototype code in a name: where it sits, its year, word and count; null when there's none.
const PROTO = /(?<![\p{L}\p{N}])(\d{3,4})-(\d{2})-([\p{L}\p{N}]+)-(\d{2,3})(?![\p{L}\p{N}])/u;
function prototypeSpan(name: string): { at: number; length: number; year: string; token: string; n: number } | null {
  const m = name.match(PROTO);
  // A season code's middle is digits (311); a prototype's is its name.
  if (!m || m.index === undefined || /^\d{3}$/.test(m[3])) return null;
  return { at: m.index, length: m[0].length, year: m[2], token: m[3], n: Number(m[4]) };
}

export function parsePrototypeCode(name: string | null | undefined): { year: string; token: string; n: number } | null {
  const s = name ? prototypeSpan(name) : null;
  return s && { year: s.year, token: s.token, n: s.n };
}

// The words a name carries beside its prototype code; a name with none is all words.
export function prototypeTextOf(name: string | null | undefined): string {
  if (!name) return "";
  const s = prototypeSpan(name);
  const rest = s ? name.slice(0, s.at) + " " + name.slice(s.at + s.length) : name;
  return rest.replace(/\s+/g, " ").trim();
}

// The panel's list from the codes the prototype's parts already have (this prototype's word only),
// in their count order.
export function prototypeDraftFromCodes(partsInOrder: { id: string; name: string | null }[], token: string): NamingDraft {
  const placed = partsInOrder
    .map((p) => ({ id: p.id, c: parsePrototypeCode(p.name) }))
    .filter((x): x is { id: string; c: { year: string; token: string; n: number } } => !!x.c && x.c.token.toLowerCase() === token.toLowerCase())
    .sort((a, b) => a.c.n - b.c.n);
  return { loose: placed.map((x) => x.id), groups: [] };
}
