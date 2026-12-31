// From what the part IS to which of our items that is (Harel, 2026-12-28: "showed it a 44T gear and it kept
// giving me the 54T gear which had an image, it should count the teeth and give the correct by name
// suggestion, since not all parts have an image"). Scan first reads the part: its kind, tooth count, bore,
// size. Then every item is held against that, by its fields and by its name, whether or not it has a
// picture. An item that says something else is out; likeness only sorts the ones that fit. A part measured on the
// mat (lib/scan/) is held against their sizes too. When nothing fits, the answer is what the part is. Pure.

import { buildName, fieldChoices, getCategory, type InvCategory } from "@/lib/inventory/categories";
import { parseSpecs } from "@/lib/inventory/quick";

export type MatchItem = { id: string; name: string; category: string; specs: Record<string, string> };
export type Reading = {
  categories: string[]; // our category ids it can be; empty: not known
  must: Record<string, string[]>; // field → the values it can have; anything else isn't it
  lean: Record<string, Record<string, number>>; // field → value → how likely, to sort by only
  text: string; // what's printed on it
  like: Record<string, number>; // item → how surely it's that one by other means (the AI, its 3D shape), 0..1
  size?: Record<string, number>; // measured on the mat: item → how far off its size is (lib/scan/size.ts misfit), for the ones that say one
};
export const FAR = 3; // that far off it isn't it
export const NOTHING: Reading = { categories: [], must: {}, lean: {}, text: "", like: {} };
export type Ask = { field: string; label: string; choices: { value: string; label: string; items: number }[] };
export type Fit<T> = {
  items: T[]; // what it can be, best first
  partly: T[]; // could be, but the item doesn't say (no bore written on it): shown after
  ask: Ask | null; // the question that tells the most of them apart
  name: string; // what it is, in our own words: "44T Gear"
};

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9./#]+/g, "");
const SIZE = /(\d+[\s-]+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*("|''|in\b|inch(?:es)?\b|mm\b)/gi;
const NOT_ACROSS = /^\s*(?:wide|wd\b|width|hex|round|thunder|bore|id\b|bearing|l\b|long|tread|hole)/i;

// A size in inches: '1 5/8"', '1-5/8"', "2.25", "150mm".
export function inches(text: string): number | null {
  const m = /(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?)/.exec(text);
  if (!m) return null;
  const n = m[3] ? +m[1] + +m[2] / +m[3] : m[5] ? +m[4] / +m[5] : +m[6];
  return /mm/i.test(text) ? n / 25.4 : n;
}

// How big across a wheel's name says it is: '4" OD x 1" Wide 6 Spoke (1/2" Hex)' → 4". Read before the
// field, which was filled from the wrong size on some of them (2026-12-28: 1" for that one).
export function acrossInName(name: string): string | null {
  for (const m of name.matchAll(SIZE)) {
    if (NOT_ACROSS.test(name.slice(m.index + m[0].length))) continue;
    const n = inches(m[0]);
    if (n && n >= 0.75 && n <= 14) return `${m[1].replace(/[\s-]+/g, " ")}${/mm/i.test(m[2]) ? "mm" : '"'}`;
  }
  return null;
}

// What an item says about itself: its fields, with the gaps filled from its name.
export function factsOf(item: MatchItem, cat: InvCategory | undefined): Record<string, string> {
  if (!cat) return item.specs;
  const facts: Record<string, string> = { ...parseSpecs(item.name, cat) };
  for (const [k, v] of Object.entries(item.specs)) if (v?.trim()) facts[k] = v;
  if (cat.fields.some((f) => f.id === "teeth")) {
    const t = teethIn(item.name);
    if (t) facts.teeth = t;
  }
  // '4" Stealth Wheel': the size rule of the add box uses the word up, so the type is read from the whole name.
  const type = cat.fields.find((f) => f.id === "type");
  if (type && !facts.type) facts.type = fieldChoices(type).filter((c) => new RegExp(`(?:^|[^a-z])${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z])`, "i").test(item.name)).sort((a, b) => b.length - a.length)[0] ?? "";
  if (!facts.dp && cat.fields.some((f) => f.id === "dp")) {
    const dp = /(\d{1,2})\s*DP\b/i.exec(item.name)?.[1];
    if (dp) facts.dp = `${dp} DP`;
  }
  if (cat.fields.some((f) => f.id === "diameter")) {
    const d = acrossInName(item.name);
    if (d) facts.diameter = d;
  }
  return facts;
}

// The tooth count a name says: "44T Gear", "44 tooth".
export const teethIn = (name: string): string | null => /(?:^|[^\d.])(\d{1,3})\s*T\b/i.exec(name)?.[1] ?? /(\d{1,3})[\s-]*(?:tooth|teeth)\b/i.exec(name)?.[1] ?? null;

const SIZES = new Set(["diameter", "od", "length", "width"]);
export function sameValue(field: string, a: string, b: string): boolean {
  if (plain(a) === plain(b)) return true;
  if (field === "teeth") return Number(a) === Number(b);
  if (!SIZES.has(field)) return false;
  const [x, y] = [inches(a), inches(b)];
  return !!x && !!y && Math.abs(x - y) <= 0.03 * Math.max(x, y);
}

// Fields a person can tell at a glance come first when it has to ask.
const EASY: Record<string, number> = { type: 1.3, diameter: 1.3, bore: 1.25, durometer: 1.1, color: 1, pitch: 1.05, chain: 1.05, width: 1, dp: 0.9 };
const MOST_CHOICES = 8;

function askFor<T extends MatchItem>(items: { item: T; facts: Record<string, string> }[], cats: InvCategory[], known: Reading): Ask | null {
  if (items.length < 2) return null;
  const kinds = [...new Set(items.map((i) => i.item.category))];
  const countable = kinds.every((k) => getCategory(cats, k)?.fields.some((f) => f.id === "teeth"));
  if (kinds.length > 1 && !(countable && !known.must.teeth))
    return { field: "category", label: "What is it?", choices: kinds.map((k) => ({ value: k, label: getCategory(cats, k)?.noun ?? k, items: items.filter((i) => i.item.category === k).length })).sort((a, b) => b.items - a.items) };
  const cat = getCategory(cats, kinds[0]);
  let best: { ask: Ask; worth: number } | null = null;
  for (const f of cat?.fields ?? []) {
    if (kinds.length > 1 && f.id !== "teeth") continue;
    if (f.hidden || known.must[f.id]?.length === 1) continue;
    const groups: { value: string; items: number }[] = [];
    let said = 0;
    for (const { facts } of items) {
      const v = facts[f.id]?.trim();
      if (!v) continue;
      said++;
      const g = groups.find((x) => sameValue(f.id, x.value, v));
      if (g) g.items++;
      else groups.push({ value: v, items: 1 });
    }
    // The tooth count says the most by far, and it's what the camera couldn't read.
    const teeth = f.id === "teeth";
    if (groups.length < 2 || (!teeth && groups.length > MOST_CHOICES * 2)) continue;
    // how much an answer tells, on average
    const bits = -groups.reduce((s, g) => s + (g.items / said) * Math.log2(g.items / said), 0) * (said / items.length);
    const worth = teeth ? 99 : bits * (EASY[f.id] ?? 0.7);
    if (best && worth <= best.worth) continue;
    const order = fieldChoices(f);
    const place = (v: string) => (SIZES.has(f.id) ? (inches(v) ?? 99) : teeth ? Number(v) : order.indexOf(v) < 0 ? 99 : order.indexOf(v));
    const choices = groups
      .sort((a, b) => b.items - a.items)
      .slice(0, teeth ? undefined : MOST_CHOICES)
      .sort((a, b) => place(a.value) - place(b.value))
      .map((g) => ({ ...g, label: teeth ? `${g.value}T` : g.value }));
    best = { ask: { field: f.id, label: f.label, choices }, worth };
  }
  return best?.ask ?? null;
}

// What it is, in words: the one category it can be and the values that are certain.
export function nameOf(r: Reading, cats: InvCategory[]): string {
  const sure = Object.fromEntries(Object.entries(r.must).flatMap(([k, v]) => (v.length === 1 ? [[k, v[0]]] : [])));
  const list = r.categories.map((c) => getCategory(cats, c)).filter((c) => !!c);
  if (list.length === 1) return buildName(list[0], sure) || list[0].noun || list[0].label;
  const nouns = list.map((c) => c.noun ?? c.label).slice(0, 3).join(" / ");
  return [sure.teeth && `${sure.teeth}T`, nouns].filter(Boolean).join(" ");
}

const LIKELY = 0.3;

export function fitItems<T extends MatchItem>(r: Reading, items: T[], cats: InvCategory[]): Fit<T> {
  const read = Object.entries(r.must).filter(([, v]) => v.length);
  const words = [...new Set(r.text.toLowerCase().match(/[a-z0-9][a-z0-9./#-]{2,}/g) ?? [])];
  const fits: { item: T; facts: Record<string, string>; score: number; silent: number }[] = [];
  // With nothing read off the part there's only what it looks like: its picture, or its kind for those without one.
  const onlyLike = !read.length && !r.categories.length;
  for (const item of items) {
    const off = r.size?.[item.id];
    if (off !== undefined && off > FAR) continue;
    if (onlyLike && off === undefined && !r.like[item.id] && (r.lean.category?.[item.category] ?? 0) < LIKELY) continue;
    if (r.categories.length && !r.categories.includes(item.category)) continue;
    const facts = factsOf(item, getCategory(cats, item.category));
    let silent = r.size && off === undefined && !r.like[item.id] ? 1 : 0; // measured, and it doesn't say its size
    let out = false;
    for (const [field, values] of read) {
      const v = facts[field]?.trim();
      if (!v) silent += field === "teeth" || field === "type" ? 2 : 1;
      else if (!values.some((x) => sameValue(field, x, v))) out = true;
      if (out) break;
    }
    // Nothing it says agrees with what was read: not a match, just an item that says little.
    if (out || (read.length && silent >= read.length && off === undefined)) continue;
    let score = (r.like[item.id] ?? 0) * 2 + (r.lean.category?.[item.category] ?? 0) + (off === undefined ? 0 : 2 * Math.exp((-off * off) / 2));
    for (const [field, likely] of Object.entries(r.lean)) {
      const v = facts[field];
      if (v) for (const [value, p] of Object.entries(likely)) if (sameValue(field, value, v)) score += p;
    }
    if (words.length) {
      const own = plain(item.name);
      score += Math.min(2, words.filter((w) => own.includes(plain(w))).length * 0.5);
    }
    fits.push({ item, facts, score, silent });
  }
  // Measured, and some are that size: the ones that say no size, or anything else, only get in the way.
  const sized = !!r.size && fits.some((f) => r.size![f.item.id] !== undefined);
  if (sized && !read.length) for (let i = fits.length - 1; i >= 0; i--) if (r.size![fits[i].item.id] === undefined && !r.like[fits[i].item.id]) fits.splice(i, 1);
  fits.sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "en", { numeric: true }));
  const full = fits.filter((f) => !f.silent);
  // Ours that fit are all of one kind: it goes by that.
  const kinds = [...new Set(full.map((f) => f.item.category))];
  return { items: full.map((f) => f.item), partly: fits.filter((f) => f.silent).map((f) => f.item), ask: askFor(full, cats, r), name: nameOf(kinds.length === 1 ? { ...r, categories: kinds } : r, cats) };
}

// An answer to its question, or a value typed by hand: from now on that's certain.
export function answer(r: Reading, field: string, value: string): Reading {
  if (field === "category") return { ...r, categories: [value] };
  return { ...r, must: { ...r.must, [field]: [value] } };
}
// Back to not knowing it.
export function unanswer(r: Reading, field: string): Reading {
  if (field === "category") return { ...r, categories: [] };
  const must = { ...r.must };
  delete must[field];
  return { ...r, must };
}
