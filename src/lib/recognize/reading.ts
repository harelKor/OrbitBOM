// What Scan knows about the part, put together for our items (match.ts), and when that's enough to open the window.
// Three things tell: its teeth counted by our own network (tips.ts), its size measured on the mat (lib/scan/), and
// what the AI reads off it. How alike it looks to a picture was tried for two months and guessed too often
// (Harel, 2026-12-31: "the scanner still works badly"), so nothing here goes by looks. Pure: the times come in.

import type { InvCategory } from "@/lib/inventory/categories";
import type { Camera } from "@/lib/scan/pose";
import { misfit, sizeOf, type Measured } from "@/lib/scan/size";
import { factsOf, FAR, fitItems, NOTHING, type MatchItem, type Reading } from "./match";
import type { QuickLook } from "./quick";

export type Teeth = { teeth: number | null; ring: number }; // counted, and the frames agree; ring: how surely there are teeth at all, 0..1
const RING = 0.55;
export const isToothed = (s: Teeth) => !!s.teeth || s.ring >= RING;

// Belts have a tooth count too, but nothing that goes round to count.
export const ringCategories = (cats: InvCategory[]) => cats.filter((c) => c.id !== "belts" && c.fields.some((f) => f.id === "teeth")).map((c) => c.id);

export function readingOf(s: Teeth, cats: InvCategory[]): Reading {
  return { ...NOTHING, categories: isToothed(s) ? ringCategories(cats) : [], must: s.teeth ? { teeth: [String(s.teeth)] } : {} };
}

const THICK = 5;
const BEHIND = 2; // sizes this much further off than the best one's aren't it
// The same for a part measured on the mat: how far every item's own size is from it.
export function matReading<T extends MatchItem>(m: Measured, cam: Camera, s: Teeth, items: T[], cats: InvCategory[]): Reading {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const size: Record<string, number> = {};
  for (const i of items) {
    const sized = sizeOf(i.category, factsOf(i, byId.get(i.category)));
    if (sized) size[i.id] = misfit(m, sized, cam);
  }
  const most = Math.min(FAR, Math.min(...Object.values(size)) + BEHIND);
  for (const i of items) {
    if (!(size[i.id] > most)) continue;
    // With the very teeth counted, a small miss is its thickness: a thin gear looks smaller than the usual one, lying lower.
    const same = s.teeth && factsOf(i, byId.get(i.category)).teeth === String(s.teeth) && size[i.id] < THICK;
    size[i.id] = same ? FAR : FAR + 1;
  }
  const r = { ...readingOf(s, cats), size };
  // A count can be one off, and then the size knows better: a tooth more is 1.3 mm more across. Only when it's just
  // that size, or a 47T we don't have would come back as the 48T we do.
  const sizedOnly: Reading = { ...r, must: {}, lean: s.teeth ? { teeth: { [s.teeth]: 0.5 } } : {} };
  const byCount = fitItems(r, items, cats).items.length > 0;
  return s.teeth && !byCount && fitItems(sizedOnly, items, cats).items.some((i) => size[i.id] < 1) ? sizedOnly : r;
}

// The AI's answer joined to it. What's printed on the part wins over everything; the AI's kind wins when the device
// didn't know it, or counted "teeth" on something that has none.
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
  return { ...r, categories, must, lean: same ? { ...r.lean, ...look.lean } : r.lean, text: look.text || r.text, like };
}
// The same when it was measured: what the AI makes of it mustn't leave a list with nothing in it.
export function joinAi<T extends MatchItem>(r: Reading, look: QuickLook, items: T[], cats: InvCategory[]): Reading {
  const joined = withAi(r, look, cats);
  if (!r.size || fitItems(joined, items, cats).items.length || !fitItems(r, items, cats).items.length) return joined;
  return { ...r, text: joined.text, like: joined.like };
}

export type Clock = {
  toothed: number; // ms it has looked like something with teeth
  counted: number; // ms the same tooth count has held
};
export type Move = "wait" | "flat" | "open";

// Harel, 2026-12-28: "for gears and stuff like that it takes long". A count that two frames agree on (tips.ts) was
// never wrong on 128 gears, and never seen on 281 real photos of things without teeth, so it opens at once: the
// moment given is for a third frame to speak against it.
export const TIMES = { count: 120, flat: 1100, giveUpCount: 4000 };

// Without the mat: keep looking, ask for it to be held flat (its teeth can't be counted at this slant), or open the
// window, which asks how many teeth when they never came out.
export function nextMove(s: Teeth, t: Clock): Move {
  if (!isToothed(s)) return "wait";
  if (s.teeth && t.counted >= TIMES.count) return "open";
  if (t.toothed >= TIMES.giveUpCount) return "open";
  return t.toothed >= TIMES.flat && !s.teeth ? "flat" : "wait";
}
