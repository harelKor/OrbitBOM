import { soundsOf } from "@/lib/search/sounds";
import { fastenerKey, fastenerSearchWords } from "./fastener";

// The Inventory search box understands Hebrew and English shop words (Harel, 2026-10-27): a word
// from one of these lists also finds items named with any other word in it, so "מיסב" finds
// "Bearing 8×16×5mm" and "pulley" finds "פולי". Edit here; there is no settings UI.
const WORDS: string[][] = [
  ["gear", "גגש", "גלגל שיניים", "גלגלי שיניים"],
  ["pulley", "פולי", "פולים"],
  ["polycarbonate", "poly", "פולי", "לקסן"],
  ["belt", "רצועה", "רצועות"],
  ["bearing", "מיסב", "מיסבים"],
  ["wheel", "גלגל", "גלגלים"],
  ["sprocket", "ספרוקט", "ספרוקטים"],
  ["chain", "שרשרת", "שרשראות"],
  ["shaft", "ציר", "צירים"],
  ["screw", "bolt", "בורג", "ברגים", "ברגי"],
  ["rivet", "ניט", "ניטים"],
  ["drill", "מקדח", "מקדחים"],
  ["tap", "מברז", "מברזים"],
  ["wire", "cable", "כבל", "כבלים", "חוט"],
  ["fuse", "breaker", "פיוז", "פיוזים"],
  ["battery", "מצבר", "מצברים"],
  ["tube", "profile", "פרופיל", "פרופילים", "צינור", "צינורות"],
  ["plate", "sheet", "פלטה", "פלטות"],
  ["motor", "מנוע", "מנועים"],
  ["camera", "מצלמה", "מצלמות"],
  ["encoder", "אינקודר", "אנקודר"],
  ["gearbox", "planetary", "גיר", "גירבוקס"],
  ["glue", "דבק"],
  ["tape", "טייפ", "סלוטייפ"],
  ["filament", "פילמנט"],
  ["carbon", "קרבון"],
  ["end mill", "endmill", "כרסום"],
  ["insert", "סכין"],
  ["caliper", "קליבר"],
  ["pliers", "פלייר", "פלאייר"],
  ["wrench", "מפתח"],
  ["allen", "hex key", "אלן"],
  ["crimper", "קרימפר"],
  ["ferrule", "סופית", "סופיות"],
  ["connector", "קונקטור", "קונקטורים"],
  ["zip tie", "אזיקון", "אזיקונים"],
  ["servo", "סרבו"],
  ["epoxy", "אפוקסי"],
  ["electrical tape", "איזולירבנד", "בידוד"],
  ["heat shrink", "שרינק", "מכווץ"],
  ["ring terminal", "נעל", "נעלי"],
  ["solder", "בדיל", "הלחמה"],
  ["thick", "סמיך"],
  ["thin", "דליל"],
  ["minute", "דקות", "דקה"],
  ["flute", "פלוט", "פלוטים"],
  ["washer", "דסקית", "דסקיות"],
  ["nut", "אום", "אומים"],
  ["spacer", "ספייסר", "ספייסרים"],
  // Tools and materials (Harel, 2027-01-02: "understand items based on different wording").
  ["screwdriver", "מברג", "מברגים"],
  ["driver", "מברגה", "מברגות"],
  ["ratchet", "ראצט", "רצט"],
  ["wrench", "spanner"],
  ["saw", "מסור", "מסורים"],
  ["hammer", "mallet", "פטיש", "פטישים"],
  ["file", "deburr", "פצירה", "שופין"],
  ["knife", "cutter", "סכין", "סכינים", "חותך", "קאטר"],
  ["scissors", "מספריים"],
  ["soldering iron", "מלחם"],
  ["multimeter", "רב מודד", "מולטימטר"],
  ["clamp", "vise", "מלחציים", "קלמפ", "קלמפים"],
  ["sandpaper", "sanding", "נייר שיוף", "נייר לטש"],
  ["brush", "מברשת", "מברשות"],
  ["glove", "כפפה", "כפפות"],
  ["safety glasses", "goggles", "משקפי מגן", "משקפיים"],
  ["tweezers", "פינצטה"],
  ["ruler", "סרגל"],
  ["tape measure", "מטר"],
  ["caliper", "זחון"],
  ["switch", "מתג", "מתגים", "סוויץ"],
  ["button", "כפתור", "כפתורים"],
  ["sensor", "חיישן", "חיישנים"],
  ["spring", "קפיץ", "קפיצים"],
  ["magnet", "מגנט", "מגנטים"],
  ["bushing", "תותב", "תותבים", "בושינג"],
  ["collar", "קולר", "קולרים"],
  ["hex", "משושה"],
  ["rope", "cord", "חבל", "חבלים"],
  ["velcro", "hook and loop", "סקוץ", "סקוטש"],
  ["foam", "ספוג"],
  ["rubber", "גומי"],
  ["wood", "עץ"],
  ["plastic", "פלסטיק"],
  ["aluminum", "aluminium", "alu", "אלומיניום"],
  ["steel", "פלדה"],
  ["brass", "פליז"],
  ["tubing", "hose", "צינורית"],
  ["latch", "תפס", "תפסים"],
  ["grease", "גריז"],
  ["lubricant", "wd40", "wd-40", "שמן"],
  ["charger", "מטען", "מטענים"],
  ["radio", "רדיו", "נתב"],
  ["neo", "ניאו"],
  ["gusset", "גאסט", "גאסטים"],
  ["bracket", "תושבת", "תושבות"],
  ["rod", "מוט", "מוטות"],
  ["roller", "גלילה", "רולר", "רולרים"],
];

// "8×16×5mm" and "8*16*5" find "8x16x5"; "M5x0.8 x 35", "M5 × 35mm" and "M5x35" are one key
// (fastener.ts), so "M5x35" finds "Socket button head screw M5x0.8 x 35" (audit, 2026-11-20).
// A unit is part of its number however it's typed: "9 mm", "18 tooth" and "18 שיניים" are "9mm" and "18t", and
// an inch size goes without its word ("1/2 inch hex" finds 1/2" Hex).
const clean = (s: string) =>
  fastenerKey(
    s
      .toLowerCase()
      .replace(/["'׳״”]/g, "")
      .replace(/½/g, "1/2")
      .replace(/¼/g, "1/4")
      .replace(/(^|[\s(x×*])\.(?=\d)/g, "$10.")
      .replace(/(\d)\s*(?:teeth|tooth|שיניים|שן)(?![\p{L}\p{N}])/gu, "$1t")
      .replace(/(\d)\s*(?:inch|inches|אינץ|אינטש)(?![\p{L}\p{N}])/gu, "$1")
      .replace(/(\d)\s*ממ(?![\p{L}\p{N}])/gu, "$1mm")
      .replace(/(\d)\s+(?=(?:mm|awg|dp|t)(?![\p{L}\p{N}]))/gu, "$1")
      .replace(/(\d)\s*[×*]\s*(?=\d)/g, "$1x")
      .replace(/(\d+(?:\.\d+)?x\d+(?:\.\d+)?x\d+(?:\.\d+)?)\s*mm\b/g, "$1"),
  );
const LISTS = WORDS.map((list) => list.map(clean));

const isHebrew = (s: string) => /[\u0590-\u05ff]/.test(s);
// One of several: "bearings", "batteries", "switches".
const singular = (w: string) =>
  !/^[a-z]{4,}$/.test(w) || /(ss|us|is)$/.test(w) ? [] : w.endsWith("ies") ? [`${w.slice(0, -3)}y`] : /(ch|sh|x|ss)es$/.test(w) ? [w.slice(0, -2)] : w.endsWith("s") ? [w.slice(0, -1)] : [];

const listed = (w: string) => {
  const hebrew = isHebrew(w);
  return LISTS.filter((list) => list.some((x) => x === w || (hebrew && w.length >= 3 && (x.startsWith(w) || (x.length >= 3 && w.startsWith(x))))));
};

// What one typed word may match in an item's text: the word itself, plus every word listed with
// it. Hebrew words also match their longer forms both ways: "ברג" and "גגשים" work too.
export function searchAlternatives(word: string): string[] {
  const w = clean(word);
  const out = new Set([w, ...singular(w)]);
  let lists = [...out].flatMap(listed);
  // "הבורג", "למנוע": the letter in front isn't part of the word.
  if (!lists.length && w.length >= 4 && isHebrew(w) && /^[הלבמוש]/.test(w)) {
    lists = listed(w.slice(1));
    if (lists.length) out.add(w.slice(1));
  }
  lists.forEach((list) => list.forEach((x) => out.add(x)));
  return [...out];
}

// Letters and digits only: "Side plate" and "sideplate", "1691-26-501" and "169126501" meet.
const compact = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "");

// Words that say nothing about the thing ("screws for the intake").
const FILLERS = new Set(["the", "for", "with", "של", "עם", "את", "בשביל"]);

// A fraction's decimal and the other way round, so ".5" finds 1/2" and "3/8" finds 0.375.
function otherSizes(t: string): string {
  const out: string[] = [];
  for (const m of t.matchAll(/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) if (+m[2] > 1 && +m[1] < +m[2]) out.push(String(+(+m[1] / +m[2]).toFixed(4)));
  for (const m of t.matchAll(/(?<![\d.])0(\.\d+)(?!\d)/g)) for (const d of [2, 4, 8, 16]) if (Number.isInteger(+m[1] * d)) { out.push(`${+m[1] * d}/${d}`); break; }
  return out.join(" ");
}

// A text and a query as they're compared. A list is searched again at every keystroke, so each is made once.
type Ready = { clean: string; all: string; compact: string; tokens: Set<string>; sounds?: Set<string> };
type Word = { alts: { alt: string; compact: string }[]; parts: string[]; digits: boolean; sounds: string[] };
type Asked = { clean: string; words: Word[]; whole: string };
function kept<T>(make: (s: string) => T, most: number) {
  const map = new Map<string, T>();
  return (s: string) => {
    let v = map.get(s);
    if (v === undefined) {
      if (map.size >= most) map.clear();
      map.set(s, (v = make(s)));
    }
    return v;
  };
}
// The lists' own names of two words ("גלגל שיניים", "zip tie") are read as one, or as their words anywhere.
const PAIRS = [...new Set(LISTS.flat().filter((x) => x.includes(" ")))].sort((a, b) => b.length - a.length);
const GLUE = "\u0001";
const pairUp = (q: string) => PAIRS.reduce((t, p) => ` ${t} `.split(` ${p} `).join(` ${p.replaceAll(" ", GLUE)} `).trim(), q);
const ready = kept<Ready>((text) => {
  const c = clean(text);
  const all = `${c} ${fastenerSearchWords(text)} ${otherSizes(c)}`;
  return { clean: c, all, compact: compact(all), tokens: new Set(all.split(/[^\p{L}\p{N}./]+/u)) };
}, 20_000);
const asked = kept<Asked>((query) => {
  const c = clean(query).trim();
  // The query is read whole first, so "M5 x 35" and "M5x0.8 x 35" are one word, "m5x35".
  const typed = pairUp(c).split(/\s+/).filter(Boolean).map((w) => w.replaceAll(GLUE, " "));
  const said = typed.filter((w) => !FILLERS.has(w));
  return {
    clean: c,
    whole: compact(c),
    words: (said.length ? said : typed).map((w) => ({
      alts: searchAlternatives(w).map((alt) => ({ alt, compact: compact(alt) })),
      parts: w.includes(" ") ? w.split(" ") : [],
      digits: /\d/.test(w),
      // A name the lists don't have, in the other alphabet's letters ("קראקן" for Kraken).
      sounds: /^\p{L}{4,}$/u.test(w) && !listed(w).length ? soundsOf(w).filter((x) => x.length >= 3).map((x) => (isHebrew(w) ? "en:" : "he:") + x) : [],
    })),
  };
}, 200);

const soundsIn = (t: Ready) =>
  (t.sounds ??= new Set((t.all.match(/\p{L}{4,}/gu) ?? []).flatMap((w) => soundsOf(w).map((x) => (isHebrew(w) ? "he:" : "en:") + x))));
const found = (t: Ready, w: Word) =>
  (w.parts.length > 0 && w.parts.every((p) => t.all.includes(p))) ||
  w.alts.some((a) => t.all.includes(a.alt) || (a.compact.length > 0 && t.compact.includes(a.compact))) || (w.sounds.length > 0 && w.sounds.some((x) => soundsIn(t).has(x)));

// Every typed word must be found in the text, in either language, in any order, anywhere in it (the middle
// or end of a name too). Spaces, dashes and dots don't count, so "sideplate" finds "Side plate" and
// "26501" finds "1691-26-501"; failing that, the whole query run together may match (Harel,
// 2026-11-04).
// A screw's text also carries its head's words in both languages (fastener.ts): "button head"
// finds "M5×10 כיפה" and "גלילי" finds "Socket head cap screw M5x20", without editing items.
export function matchesSearch(text: string, query: string): boolean {
  const q = asked(query);
  if (!q.words.length) return true;
  const t = ready(text);
  return q.words.every((w) => found(t, w)) || (q.words.length > 1 && q.whole.length >= 3 && t.compact.includes(q.whole));
}

// How well a text answers a query, for ordering results: the name starting with it first, then
// a word starting with it, then anywhere; a half more when every word is a whole word of it ("5mm" before
// 25mm). 0 = no match.
export function searchRank(text: string, query: string): number {
  if (!matchesSearch(text, query)) return 0;
  const [t, q] = [ready(text), asked(query)];
  const exact = q.words.length && q.words.every((w) => w.alts.some((a) => t.tokens.has(a.alt))) ? 0.5 : 0;
  if (t.clean.startsWith(q.clean) || compact(t.clean).startsWith(q.whole)) return 3 + exact;
  if (t.clean.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q.clean.split(/\s+/)[0]))) return 2 + exact;
  return 1 + exact;
}

// For a search nothing answers whole: how much of it this text has, 0 when it's too little to offer. Every
// size typed counts as much as a word, and at least one word has to be there: a number alone says little.
export function closeness(text: string, query: string): number {
  const { words } = asked(query);
  if (words.length < 2) return 0;
  const t = ready(text);
  const hits = words.filter((w) => found(t, w));
  return hits.some((w) => !w.digits) && hits.length * 2 >= words.length ? hits.length + (hits.filter((w) => !w.digits).length) / 10 : 0;
}

// The rows closest to a search nothing answers whole, the best ones only.
export function closest<T>(rows: readonly T[], textOf: (row: T) => string, query: string): T[] {
  const scored = rows.map((row) => ({ row, n: closeness(textOf(row), query) }));
  const best = Math.max(0, ...scored.map((s) => s.n));
  return best ? scored.filter((s) => s.n === best).map((s) => s.row) : [];
}

// The keys of a keyboard left in the other language: "נקשרןמע" is "bearing", "nhxc" is "מיסב".
const KEYS = new Map(["/q", "'w", "קe", "רr", "אt", "טy", "וu", "ןi", "םo", "פp", "שa", "דs", "גd", "כf", "עg", "יh", "חj", "לk", "ךl", "זz", "סx", "בc", "הv", "נb", "מn", "צm", "ת,", "ץ.", "ף;"].map(([he, en]) => [he, en]));
const KEYS_BACK = new Map([...KEYS].map(([he, en]) => [en, he]));
function otherKeyboard(query: string): string | null {
  const q = query.trim().toLowerCase();
  if (!/\p{L}{3,}/u.test(q)) return null;
  const keys = isHebrew(q) ? KEYS : KEYS_BACK;
  const out = [...q].map((c) => keys.get(c) ?? c).join("");
  return out === q ? null : out;
}

// One typed word off by a letter or two ("bering", "sproket"): letters added, missed, changed or
// swapped. Gives up past `max`.
function typos(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}

// What a search that found nothing probably meant, from the words the BOM and the shelf use, or
// null. Only words of letters, 4 or longer, are corrected: a size or a part number one digit off is
// another part (Harel, 2026-12-25: "typing mistakes").
export function correctQuery(query: string, texts: Iterable<string>): string | null {
  texts = [...texts];
  const other = otherKeyboard(query);
  if (other) for (const text of texts) if (matchesSearch(text, other)) return other;
  const typed = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const wanted = typed.filter((w) => w.length >= 4 && /^\p{L}+$/u.test(w));
  if (!wanted.length) return null;
  const known = new Map<string, number>();
  for (const text of texts) for (const w of text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) known.set(w, (known.get(w) ?? 0) + 1);
  // The shop's other words for them too: "מיסבב" is nowhere on the shelf, nor is "מיסב".
  for (const w of LISTS.flat()) if (/^\p{L}{4,}$/u.test(w) && !known.has(w)) known.set(w, 0);
  let changed = false;
  const words = typed.map((w) => {
    if (!wanted.includes(w) || known.has(w)) return w;
    const max = w.length >= 8 ? 2 : 1;
    let best = w;
    let score = Infinity;
    for (const [k, n] of known) {
      // A word still being typed is compared with the start of a longer one too.
      const d = Math.min(typos(w, k, max), k.length > w.length ? typos(w, k.slice(0, w.length), max) + 0.5 : Infinity);
      const s = d - Math.min(n, 1000) / 10000; // the more common word on a tie
      if (d <= max && s < score) [best, score] = [k, s];
    }
    changed ||= best !== w;
    return best;
  });
  return changed ? words.join(" ") : null;
}

// Store searches are in English (Harel, 2026-10-28): a Hebrew or mixed query is turned into
// English shop words first. Whole phrases come before single words; numbers and English words
// are kept. Edit here.
const PHRASES: [string, string][] = [
  ["דבק מהיר", "ca glue"],
  ["דבק קרטון", "hot glue"],
  ["דבק חם", "hot glue"],
  ["נעל כבל", "ring terminal"],
  ["מפתח אלן", "hex key"],
  ["פלוט אחד", "single flute"],
  ["שני פלוטים", "2 flute"],
  ["חוט סיליקון", "silicone wire"],
  ["כבל סיליקון", "silicone wire"],
  ["גלגל שיניים", "gear"],
];

// The English for a Hebrew query, or null when it has no Hebrew (or no word could be turned
// into English).
export function toEnglishQuery(query: string): string | null {
  let q = clean(query);
  if (!isHebrew(q)) return null;
  for (const [he, en] of PHRASES) q = q.split(he).join(` ${en} `);
  const out: string[] = [];
  let unknown = 0;
  for (const word of q.split(/\s+/).filter(Boolean)) {
    if (!isHebrew(word)) {
      out.push(word);
      continue;
    }
    const alts = searchAlternatives(word);
    const en = alts.find((a) => !isHebrew(a));
    if (en) out.push(en);
    else unknown++;
  }
  const english = [...new Set(out)].join(" ").trim();
  // Only numbers left means the words themselves weren't understood.
  if (!english || !/[a-z]/.test(english)) return null;
  return unknown > out.length ? null : english;
}
