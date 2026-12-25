// Hebrew mode's matcher (plan/hebrew-mode.md): turns one piece of the app's own English text into
// Hebrew from the word list in src/config/hebrew.ts, or answers null when the list doesn't know it.
// Answering null is what keeps team data (part names, items, notes) as typed: only whole phrases
// the list names are changed, never words inside other text.
//
// Pure (no DOM): the page translator (src/components/shell/Hebrew.tsx) and the tests call it.

export type WordList = { exact: Record<string, string>; patterns: Record<string, string> };

// Placeholders in a pattern: {n} and {m} are numbers; {t} is text that is itself looked up in the
// list (a status inside a sentence); any other name ({x}, {y}, {name}) is text kept as it is.
const PLACEHOLDER = /\{([a-z][a-z0-9]*)\}/g;
const isNumber = (name: string) => name === "n" || name === "m";
const NUMBER = "([-−]?\\d[\\d,.]*(?:\\s?%)?)";
// Kept text never runs across a comma, "·", ":" or ";", so "{x} released" can't swallow
// "3 in process, 2 released".
const TEXT = "([^,·:;]+?)";
// Kept text that ends the pattern after words of its own may hold commas: a list ("Only for
// Electrical, Computers & Devices").
const TAIL = "([^·:;]+?)";

// Kept text is a name or a value. One that starts with a small English word ("Remove the part",
// "In the system") is a sentence the list doesn't know, so the pattern doesn't apply.
const SENTENCE = /^(the|a|an|this|that|these|those|it|its|their|them|from|to|on|in|at|by|with|of|for|and|or|but|all|every|each|some|any|no|more|less|is|are|was|were|be|has|have|not|only|just|still|already)\b/;

type Compiled = { re: RegExp; names: string[]; he: string; literal: number };

// Hebrew runs read right to left inside an isolate (U+2067 … U+2069), so "3 חלקים" or "שמור:" read
// the right way round while the page itself stays left-to-right (Harel, 2026-12-20).
export const RLI = "⁧";
export const PDI = "⁩";
const HEBREW = /[֐-׿]/;
export const isolate = (s: string) => (HEBREW.test(s) ? RLI + s + PDI : s);
// A name or code kept inside a Hebrew sentence reads in its own direction (U+2068 … U+2069): without
// it "6061-T6 3mm Plate" came out as "T6 3mm Plate-6061" (Harel, 2026-12-25).
export const FSI = "\u2068";
const kept = (s: string) => (/[A-Za-z0-9]/.test(s) ? FSI + s + PDI : s);
export const stripIsolates = (s: string) => s.replace(/[⁦-⁩]/g, "");

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compile(en: string, he: string): Compiled {
  const names: string[] = [];
  let src = "";
  let last = 0;
  for (const m of en.matchAll(PLACEHOLDER)) {
    src += escape(en.slice(last, m.index)).replace(/ /g, "\\s+");
    const tail = m.index > 0 && m.index + m[0].length === en.length;
    src += isNumber(m[1]) ? NUMBER : tail ? TAIL : TEXT;
    names.push(m[1]);
    last = m.index + m[0].length;
  }
  src += escape(en.slice(last)).replace(/ /g, "\\s+");
  return { re: new RegExp(`^${src}$`, "s"), names, he, literal: en.replace(PLACEHOLDER, "").length };
}

// A pattern's anchor: its first literal word (lower case), or its last when it starts with a
// placeholder. Text is only tried against the patterns filed under its own first or last word,
// so a long list stays fast on a page of thousands of cells.
const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
function anchors(en: string): { first?: string; last?: string } {
  const literal = en.replace(PLACEHOLDER, "\u0000");
  const w = words(literal);
  const first = w[0] && !w[0].includes("\u0000") ? w[0] : undefined;
  const lastWord = w[w.length - 1];
  const last = lastWord && !lastWord.includes("\u0000") ? lastWord : undefined;
  return { first, last };
}

export function createTranslator(list: WordList) {
  const exact = new Map<string, string>();
  const lower = new Map<string, string>();
  for (const [en, he] of Object.entries(list.exact)) {
    exact.set(en, he);
    if (!lower.has(en.toLowerCase())) lower.set(en.toLowerCase(), he);
  }
  const byFirst = new Map<string, Compiled[]>();
  const byLast = new Map<string, Compiled[]>();
  const loose: Compiled[] = [];
  for (const [en, he] of Object.entries(list.patterns)) {
    const c = compile(en, he);
    const { first, last } = anchors(en);
    if (first) byFirst.set(first, [...(byFirst.get(first) ?? []), c]);
    else if (last) byLast.set(last, [...(byLast.get(last) ?? []), c]);
    else loose.push(c);
  }

  // Any case ("save" finds "Save"), except capitals, which are a logo or a code ("PARTS").
  const word = (s: string) => exact.get(s) ?? (/[a-z]/.test(s) ? lower.get(s.toLowerCase()) : undefined);

  function pattern(core: string): string | null {
    const w = words(core);
    // The most specific pattern (most words of its own) first.
    const tries = [...(byFirst.get(w[0]) ?? []), ...(byLast.get(w[w.length - 1]) ?? []), ...loose].sort((a, b) => b.literal - a.literal);
    for (const c of tries) {
      const m = c.re.exec(core);
      if (!m) continue;
      // {t} must itself be in the list, or the pattern doesn't apply (no half-English sentences).
      const values = new Map<string, string>();
      let ok = true;
      c.names.forEach((name, i) => {
        const v = m[i + 1];
        const he = name === "t" ? phrase(v) : !isNumber(name) && SENTENCE.test(v) ? null : v;
        if (he == null) ok = false;
        else values.set(name, he);
      });
      if (!ok) continue;
      return c.he.replace(PLACEHOLDER, (all, name: string) => {
        const v = values.get(name);
        return v == null ? all : name === "t" || isNumber(name) ? v : kept(v);
      });
    }
    return null;
  }

  // The whole phrase, then without symbols around it ("+ Add", "Name:", "Save…", "← Back").
  function phrase(core: string): string | null {
    const hit = word(core) ?? pattern(core);
    if (hit != null) return hit;
    // Pieces joined with " · " ("Made parts · Laser, CNC"): each piece on its own, the ones the
    // list doesn't know (names) kept.
    if (core.includes(" · ")) {
      const parts = core.split(" · ");
      const he = parts.map((p) => (/[A-Za-z]/.test(p) ? phrase(p) : null));
      return he.some((p) => p != null) ? parts.map((p, i) => he[i] ?? kept(p)).join(" · ") : null;
    }
    const m = /^([^A-Za-z0-9{(]*?)([A-Za-z0-9(][\s\S]*?[A-Za-z0-9)]|[A-Za-z])([^A-Za-z0-9)]*)$/.exec(core);
    if (!m || (!m[1] && !m[3])) return null;
    const inner = word(m[2]) ?? pattern(m[2]);
    return inner == null ? null : m[1] + inner + m[3];
  }

  const memo = new Map<string, string | null>();
  // The Hebrew for one text node's or attribute's text, spaces around it kept, or null.
  return function translate(text: string): string | null {
    const cached = memo.get(text);
    if (cached !== undefined) return cached;
    let out: string | null = null;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
    const core = m[2].replace(/\s+/g, " ");
    if (/[A-Za-z]/.test(core)) {
      const he = phrase(core);
      if (he != null) out = m[1] + he + m[3];
    }
    if (memo.size > 20000) memo.clear();
    memo.set(text, out);
    return out;
  };
}

// The list's own checks (src/config/hebrew.test.ts): every value filled in and every placeholder
// of the English kept in the Hebrew.
export function listProblems(list: WordList): string[] {
  const problems: string[] = [];
  for (const [kind, entries] of [["exact", list.exact], ["patterns", list.patterns]] as const) {
    for (const [en, he] of Object.entries(entries)) {
      if (!he.trim()) problems.push(`${kind}: "${en}" has no Hebrew`);
      if (en !== en.trim() || en.includes("  ")) problems.push(`${kind}: "${en}" has spaces around or doubled`);
      const need = [...en.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();
      const got = [...he.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();
      if (need.join() !== got.join()) problems.push(`${kind}: "${en}" → "${he}" placeholders differ`);
      if (kind === "exact" && need.length) problems.push(`exact: "${en}" has placeholders (belongs in patterns)`);
      if (kind === "patterns" && !need.length) problems.push(`patterns: "${en}" has no placeholder (belongs in exact)`);
    }
  }
  return problems;
}
