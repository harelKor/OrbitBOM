import { type HebrewTutorials, inHebrew } from "./hebrew";
import type { Feature, Tutorial } from "./types";

// The help search behind the top bar's "Pages & features" and "Tutorials" sections and the
// Tutorials page's own box. It runs in the browser on the bundled tutorials (no request, no
// database), so it answers while the member types. Plain questions have to work: "syncing system
// in onshape" finds "Link and sync a system from Onshape". So words are cut to a stem (syncing →
// sync), small words are dropped, words people use for the same thing count as the same word
// (sync ≈ update ≈ pull), a word being typed matches by its start, and a longer word may have one
// typo.

const STOP = new Set(
  "a an and are as at be by can do does did doing for from get got how i if in into is it its me my of on or our so the this that to us we what when which why will with you your should would could want need please".split(" "),
);

// Hebrew mode searches the Hebrew copies too (Harel, 2026-12-20). A Hebrew word is kept whole
// (final letters made plain: ם → מ) and matched loosely instead (`hebrewForms`), since its prefixes
// and endings can't be cut off reliably.
const HEBREW = /[\u05d0-\u05ea]/;
const FINALS: Record<string, string> = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };
const stemHebrew = (word: string) => word.replace(/[ךםןףץ]/g, (c) => FINALS[c]);
// The forms a Hebrew word may stand for: without up to two one-letter prefixes (ו ה ב ל מ ש כ:
// "והחלקים", "בחלק") and without a plural ending (ים / ות), keeping three letters at least. Two
// words match when they share a form.
const formsCache = new Map<string, string[]>();
function hebrewForms(w: string) {
  let forms = formsCache.get(w);
  if (forms) return forms;
  const bare = [w];
  for (let i = 0, x = w; i < 2 && x.length > 3 && "והבלמשכ".includes(x[0]); i++) bare.push((x = x.slice(1)));
  forms = [...new Set(bare.flatMap((x) => (x.length > 4 && /(ימ|ות)$/.test(x) ? [x, x.slice(0, -2)] : [x])))];
  formsCache.set(w, forms);
  return forms;
}
const HEBREW_STOP = new Set("של את על עם איך מה זה זו זאת אני אתה יש אין אם או כי גם הוא היא הם אל כל לי לו לה רוצה רוצים צריך צריכים אפשר".split(" ").map(stemHebrew));

// Cuts a word to a stem, the same way for the text and the query, so the two only need to agree
// with each other (not be real English roots).
export function stem(word: string) {
  if (HEBREW.test(word)) return stemHebrew(word);
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(ss|us|is)$/.test(w)) {
    // class, status, axis: not plurals
  } else if (/(xes|ses|shes|ches|zes)$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s")) w = w.slice(0, -1);
  if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("ation") && w.length > 7) w = w.slice(0, -5);
  else if (w.endsWith("er") && w.length > 5 && !/(order|folder|filter|number|printer|layer|header|center|corner|drawer|sticker|marker|container)$/.test(w)) w = w.slice(0, -2);
  // cutting → cutt → cut; making / make → mak
  if (/([^aeiouls])\1$/.test(w)) w = w.slice(0, -1);
  if (w.endsWith("e") && w.length > 3) w = w.slice(0, -1);
  return w;
}

// Text → its words, English and Hebrew ("ה-CAD" is "cad": one letter alone is a prefix).
const split = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’'׳״"]/g, "")
    .split(/[^a-z0-9\u05d0-\u05ea]+/)
    .filter((w) => w && !(w.length === 1 && HEBREW.test(w)));

export function words(text: string) {
  return split(text)
    .filter((w) => !STOP.has(w))
    .map(stem)
    .filter((w) => !HEBREW_STOP.has(w));
}

// Words that mean the same thing here. Each line is one group; a query word matches any word of
// its group (a little less than itself).
const SYNONYMS = [
  "sync update pull refresh import reimport resync",
  "fab make manufacture fabricate produce cut machine",
  "cots buy order purchase vendor cart",
  "inventory shelf stock storage",
  "find locate where search look",
  "delete remove trash erase",
  "undo revert rollback restore",
  "comment feedback remark note",
  "3d model viewer",
  "print printer printing 3dprint",
  "member user people person teammate",
  "photo picture image thumbnail",
  "drawing blueprint dxf",
  "scan barcode camera qr",
  "status progress state stage",
  "version snapshot",
  "part component piece",
  "phone mobile",
  "install app",
  "admin settings",
  "help tutorial guide",
  "count tally done finished",
  "assembly assemble build guide",
  "setup set configure",
  "release ready",
  "map spot zone place location drawer",
  "move transfer",
  "add new create",
  "edit change modify rename",
  // Hebrew
  "סנכרון סנכרן עדכון עדכן",
  "ייצור לייצר ייצר",
  "הזמנה הזמין קנייה לקנות ספק",
  "מלאי מדף",
  "מציאת למצוא איפה חיפוש",
  "מחיקה למחוק מחק אשפה",
  "ביטול לבטל שחזור",
  "תגובה הערה",
  "תמונה צילום",
  "שרטוט שרטוטים",
  "סריקה לסרוק ברקוד מצלמה",
  "חבר משתמש",
  "טלפון נייד",
  "הוספה להוסיף חדש ליצור",
  "עריכה לערוך שינוי לשנות",
].map((line) => new Set(line.split(" ").map(stem)));

const synonymsOf = new Map<string, Set<string>>();
for (const group of SYNONYMS) for (const w of group) synonymsOf.set(w, new Set([...(synonymsOf.get(w) ?? []), ...group]));

function oneTypo(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else if (a[i + 1] === b[j] && a[i] === b[j + 1]) {
      // swapped letters
      i += 2;
      j += 2;
    } else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

type Field = { words: Set<string>; weight: number };
// A phrase as stems with nothing dropped, to find a keyword phrase inside a question as a whole
// ("what is this part" asks for Scan, though each of its words alone says little).
const phraseOf = (text: string) => split(text).map(stem);
const contains = (hay: string[], needle: string[]) => {
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return true;
  return false;
};

type Doc<T> = { item: T; fields: Field[]; sections: { title: Set<string>; body: Set<string> }[]; title: string; phrases: string[][] };

export type Index<T> = { docs: Doc<T>[] };

// How well one query word matches a set of text words: 1 the same, 0.9 a Hebrew word with another
// prefix or ending, 0.85 a stem of a word being typed, 0.7 a synonym, 0.6 one typo.
function wordMatch(q: string, set: Set<string>, typing: boolean) {
  if (set.has(q)) return 1;
  let best = 0;
  if (HEBREW.test(q)) {
    const forms = hebrewForms(q);
    for (const w of set) if (HEBREW.test(w) && hebrewForms(w).some((f) => forms.includes(f))) return 0.9;
  }
  const syn = synonymsOf.get(q);
  if (syn) for (const s of syn) if (set.has(s)) best = Math.max(best, 0.7);
  for (const w of set) {
    if (typing && q.length >= 2 && w.startsWith(q)) best = Math.max(best, 0.85);
    else if (q.length >= 5 && best < 0.6 && oneTypo(q, w)) best = 0.6;
  }
  return best;
}

export type Hit<T> = { item: T; score: number; section: number | null };

export function makeIndex<T>(items: T[], describe: (t: T) => { title: string; fields: { text: string; weight: number }[]; sections?: { title: string; body: string }[]; phrases?: string[] }): Index<T> {
  return {
    docs: items.map((item) => {
      const d = describe(item);
      return {
        item,
        title: d.title,
        fields: [{ text: d.title, weight: 10 }, ...d.fields].map((f) => ({ words: new Set(words(f.text)), weight: f.weight })),
        sections: (d.sections ?? []).map((s) => ({ title: new Set(words(s.title)), body: new Set(words(s.body)) })),
        phrases: [d.title, ...(d.phrases ?? [])].map(phraseOf).filter((p) => p.length >= 2),
      };
    }),
  };
}

export function search<T>(index: Index<T>, query: string, limit = 5): Hit<T>[] {
  const q = words(query);
  if (!q.length) return [];
  const asked = phraseOf(query);
  // The last word may be half typed (no space after it yet).
  const typingLast = !/\s$/.test(query);
  const hits: Hit<T>[] = [];
  for (const doc of index.docs) {
    let score = 0;
    let matched = 0;
    q.forEach((w, i) => {
      const typing = typingLast && i === q.length - 1;
      let best = 0;
      for (const f of doc.fields) best = Math.max(best, wordMatch(w, f.words, typing) * f.weight);
      if (best > 0) matched++;
      score += best;
    });
    // Most of the question has to be there: one stray word is fine in a long question, not in a
    // short one.
    const need = q.length <= 2 ? q.length : Math.ceil(q.length * 0.6);
    if (matched < need) continue;
    score *= matched / q.length;
    // The words in the title's order ("order list") count extra, and a whole keyword phrase of
    // the tutorial inside the question ("what is this part") more, the longer it is.
    const phrase = q.join(" ");
    if (words(doc.title).join(" ").includes(phrase)) score += 6;
    let longest = 0;
    for (const p of doc.phrases) if (p.length > longest && contains(asked, p)) longest = p.length;
    if (longest) score += 4 + 4 * longest;
    let section: number | null = null;
    let bestSection = 0;
    doc.sections.forEach((s, i) => {
      // A word in the step's title counts twice as much as one in its text.
      const m = q.reduce((sum, w, j) => {
        const typing = typingLast && j === q.length - 1;
        return sum + Math.max(2 * wordMatch(w, s.title, typing), wordMatch(w, s.body, typing));
      }, 0);
      if (m > bestSection + 0.01) {
        bestSection = m;
        section = i;
      }
    });
    // A question the title answers as a whole opens the tutorial at its top, not at a step.
    const titleWords = doc.fields[0].words;
    const byTitle = q.every((w, j) => wordMatch(w, titleWords, typingLast && j === q.length - 1) >= 0.7);
    hits.push({ item: doc.item, score, section: !byTitle && bestSection >= Math.min(2, q.length) * 1.4 ? section : null });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}

// With `he` (Hebrew mode) each tutorial is found by its Hebrew copy as well as its English, so
// "סנכרון מערכת" and "sync a system" both work.
export function tutorialIndex(tutorials: Tutorial[], he?: HebrewTutorials) {
  const text = (t: Tutorial) => [t.intro ?? "", ...t.steps.map((s) => s.body), ...(t.tips ?? []), ...(t.troubleshoot ?? []).map((x) => `${x.problem} ${x.fix}`)].join(" ");
  return makeIndex(tutorials, (en) => {
    const h = he?.[en.slug];
    const t = inHebrew(en, h);
    const both = (f: (x: Tutorial) => string) => (h ? `${f(t)} ${f(en)}` : f(en));
    const keywords = [...(h?.keywords ?? []), ...en.keywords];
    return {
      title: both((x) => x.title),
      fields: [
        { text: keywords.join(" "), weight: 8 },
        { text: both((x) => x.summary), weight: 4 },
        { text: both((x) => x.steps.map((s) => s.title).join(" ")), weight: 4 },
        { text: both(text), weight: 1.5 },
      ],
      sections: en.steps.map((s, i) => (h ? { title: `${t.steps[i].title} ${s.title}`, body: `${t.steps[i].body} ${s.body}` } : { title: s.title, body: s.body })),
      phrases: keywords,
    };
  });
}

export function featureIndex(features: Feature[]) {
  return makeIndex(features, (f) => ({ title: f.title, fields: [{ text: f.keywords.join(" "), weight: 8 }], phrases: f.keywords }));
}
