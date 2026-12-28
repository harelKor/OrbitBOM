// What Scan knows about the part so far, put together, and when that's enough to open the window
// (Harel, 2026-12-28). Before, the likest picture opened after a third of a second whatever the part was,
// so a 44T gear came up as the 54T before a single tooth was counted, and a count that matched nothing was
// passed over for the pictures. Now the part's own facts come first: something toothed waits for its
// count, a wheel goes by its type, and pictures only sort what fits (match.ts). Pure: the times come in.

import type { InvCategory } from "@/lib/inventory/categories";
import { factsOf, NOTHING, type MatchItem, type Reading } from "./match";
import type { Group } from "./kind";
import type { QuickLook } from "./quick";

export type KindGuess = { category: string; type?: string; p: number }; // our category id and sub-type
export type Senses = {
  kinds: KindGuess[]; // what it looks like, likeliest first (kind.ts over the last looks)
  group: Group | null; // what it surely is, roughly: on real photos right every time it was named
  firm: boolean; // the likeliest kind is sure too
  maybe?: boolean; // it isn't named, but may well have teeth (maybeToothed)
  teeth: number | null; // counted, and the frames agree
  ring: number; // 0..1: a ring of teeth is in view, counted or not
  like: Record<string, number>; // item → likeness of its picture, only the near ones
  made?: boolean; // parts of a robot look like it (lib/recognize/parts.ts)
  lean?: Reading["lean"]; // what its colour or shape make likely
};

export const ELSE = "?"; // a kind that isn't one of our categories
const RING = 0.55;

// Belts have a tooth count too, but nothing that goes round to count.
export const ringCategories = (cats: InvCategory[]) => cats.filter((c) => c.id !== "belts" && c.fields.some((f) => f.id === "teeth")).map((c) => c.id);

const byCategory = (kinds: KindGuess[]) => {
  const sum = new Map<string, number>();
  for (const k of kinds) sum.set(k.category, (sum.get(k.category) ?? 0) + k.p);
  return [...sum].sort((a, b) => b[1] - a[1]);
};

// Holes along a plate's edge can pass for a few teeth: a count needs something that looks like a gear, sprocket or
// pulley at all. `kinds` empty: the eye isn't there, the count is all there is. `net`: our own network counted, which
// saw teeth on none of 67 robot parts without any, so only something that surely is another kind speaks against it.
export const countable = (s: Pick<Senses, "kinds" | "group">, cats: InvCategory[], net = false) => {
  const ring = new Set(ringCategories(cats));
  if (net && (!s.group || s.group === "toothed")) return true;
  return !s.kinds.length || s.kinds.reduce((n, k) => n + (ring.has(k.category) ? k.p : 0), 0) >= 0.15;
};

// Not surely something toothed, but likelier that than anything else: opened on a picture, a 44T with none would
// come up as the 54T that has one. So it waits for a count like a sure one, and rules nothing out.
export const maybeToothed = (s: Pick<Senses, "kinds" | "group" | "firm">, cats: InvCategory[]) => {
  const ring = new Set(ringCategories(cats));
  if (s.group) return s.group === "toothed";
  if (s.firm) return ring.has(s.kinds[0]?.category);
  return ring.has(byCategory(s.kinds)[0]?.[0]) || s.kinds.reduce((n, k) => n + (ring.has(k.category) ? k.p : 0), 0) >= 0.4;
};

export const isToothed = (s: Senses) => !!s.teeth || s.ring >= RING || s.group === "toothed";

// The categories a group is all of. The other groups have parts of many kinds, so they only sort.
const WHOLE: Partial<Record<Group, string>> = { wheel: "wheels", belt: "belts", chain: "chain" };

export function readingOf(s: Senses, cats: InvCategory[]): Reading {
  const r: Reading = { ...NOTHING, must: {}, lean: { ...s.lean }, like: s.like };
  const kinds = byCategory(s.kinds);
  const [likely] = s.kinds;
  const whole = s.group && WHOLE[s.group];
  // Gear, sprocket and pulley are mixed up now and then, so which of them only sorts: the count says the rest.
  if (isToothed(s)) r.categories = ringCategories(cats);
  else if (whole) r.categories = [whole];
  else if (s.firm && likely?.category === "bearings") r.categories = ["bearings"];
  if (r.categories.length !== 1) r.lean.category = Object.fromEntries(kinds);
  if (s.teeth) r.must.teeth = [String(s.teeth)];
  if (whole === "wheels") {
    const types = s.kinds.filter((k) => k.category === whole && k.type);
    if (s.firm && likely?.type) r.must.type = [likely.type];
    else if (types.length) r.lean.type = Object.fromEntries(types.map((t) => [t.type!, t.p]));
  }
  return r;
}

// The AI's answer joined to it. What's printed on the part wins over everything; the AI's kind wins over
// the device's when the device wasn't sure, or counted "teeth" on something that has none.
export function withAi(r: Reading, look: QuickLook, cats: InvCategory[]): Reading {
  const ring = ringCategories(cats);
  const must = { ...r.must };
  let categories = r.categories;
  if (look.category) {
    if (!ring.includes(look.category) && must.teeth && look.itemIds.length) delete must.teeth;
    const contradicts = !!must.teeth && !ring.includes(look.category);
    if (!contradicts && (categories.length !== 1 || !categories.includes(look.category))) {
      if (categories[0] !== look.category) delete must.type;
      categories = [look.category];
    }
  }
  const same = categories.length === 1 && categories[0] === look.category;
  if (same) for (const [k, v] of Object.entries(look.must)) must[k] = [v];
  const like = { ...r.like };
  for (const [id, sure] of Object.entries(look.like)) like[id] = Math.max(like[id] ?? 0, 0) + sure;
  return { categories, must, lean: same ? { ...r.lean, ...look.lean } : r.lean, text: look.text || r.text, like };
}

// The picture that's surely it: only when nothing known about the part speaks against that item, and no
// item that fits as well is without a picture (it could be that one). `fits`: with nothing read off the part,
// that's every item, not just the ones with a picture like it.
export function surelyThis<T extends MatchItem>(id: string, fits: T[], hasLooks: (id: string) => boolean, cats: InvCategory[]): boolean {
  const it = fits.find((i) => i.id === id);
  if (!it) return false;
  const typeOf = (i: T) => factsOf(i, cats.find((c) => c.id === i.category)).type;
  const type = typeOf(it);
  return fits.every((i) => i === it || hasLooks(i.id) || i.category !== it.category || (!!type && !!typeOf(i) && typeOf(i) !== type));
}

export type Clock = {
  seen: number; // ms since a part came into view
  toothed: number; // ms it has looked like something with teeth, surely or maybe
  counted: number; // ms the same tooth count has held
  guess: number; // ms with the same best guess
  looks: number;
  alone: number; // looks in a row in which one picture stood out
  held: number; // ms it has lain still in the picture
};
export type Move = "wait" | "flat" | "open" | "sure";

// Harel, 2026-12-28: "for gears and stuff like that it takes long". A count that two frames agree on (tips.ts) was
// never wrong on 128 gears, and never seen on 281 real photos of things without teeth, so it opens at once: the
// moment given is for a third frame to speak against it. The rest opens once it lies still, since what's seen on
// the way into the picture is a hand; more looks than two or three hardly told a robot's plates apart any better.
export const TIMES = { count: 120, flat: 1100, giveUpCount: 4000, kind: 450, type: 900, still: 300, long: 1000, lies: 700, restless: 2800, alone: 3 };
const LOOKS = 2;

// What to do now: keep looking, ask for it to be held flat (its teeth can't be counted at this slant),
// or open the window; "sure" opens it as that one item.
export function nextMove(s: Senses, t: Clock, slow = false): Move {
  if (isToothed(s)) {
    if (s.teeth && t.counted >= TIMES.count) return "open";
    if (t.toothed >= TIMES.giveUpCount) return "open"; // it then asks how many teeth
    return t.toothed >= TIMES.flat && !s.teeth ? "flat" : "wait";
  }
  if (t.alone >= (slow ? 1 : TIMES.alone)) return "sure";
  if (s.maybe) return t.toothed >= TIMES.giveUpCount ? "open" : "wait";
  const known = (!!s.group && !!WHOLE[s.group]) || (s.firm && s.kinds[0]?.category === "bearings");
  if (known && (slow ? t.looks >= 2 : t.guess >= (s.firm ? TIMES.kind : TIMES.type) && (t.held >= TIMES.still || t.seen >= TIMES.restless))) return "open";
  if ((s.made || Object.keys(s.like).length) && (slow ? t.looks >= 2 : t.looks >= LOOKS && ((t.seen >= TIMES.long && t.held >= TIMES.lies) || t.seen >= TIMES.restless))) return "open";
  return "wait";
}
