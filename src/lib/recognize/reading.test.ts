import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "@/lib/inventory/categories";
import type { Camera } from "@/lib/scan/pose";
import type { Measured } from "@/lib/scan/size";
import { fitItems, type MatchItem } from "./match";
import type { QuickLook } from "./quick";
import { joinAi, matReading, nextMove, readingOf, withAi } from "./reading";

const cats = DEFAULT_CATEGORIES as unknown as InvCategory[];
const items: MatchItem[] = [
  { id: "g54", name: '20DP 54T 1/2" Hex Gear', category: "gears", specs: { teeth: "54", dp: "20 DP", bore: '1/2" Hex' } },
  { id: "g44", name: '20DP 44T 3/8" Hex Gear', category: "gears", specs: { teeth: "44", dp: "20 DP", bore: '3/8" Hex' } },
  { id: "s44", name: "#25 44T Sprocket", category: "sprockets", specs: { teeth: "44" } },
  { id: "b16", name: '1.125" Bearing', category: "bearings", specs: { od: '1.125"', flanged: "Radial" } },
  { id: "w4gray", name: '4" Gray Wheel', category: "wheels", specs: {} },
  { id: "x60", name: "Kraken X60", category: "motors", specs: {} },
];
const ids = (l: MatchItem[]) => l.map((i) => i.id);

describe("teeth counted without the mat", () => {
  it("opens on a count that holds, and only on that", () => {
    expect(nextMove({ teeth: null, ring: 0.2 }, { toothed: 0, counted: 0 })).toBe("wait");
    expect(nextMove({ teeth: 44, ring: 0.9 }, { toothed: 300, counted: 50 })).toBe("wait"); // a third frame may still speak against it
    expect(nextMove({ teeth: 44, ring: 0.9 }, { toothed: 300, counted: 150 })).toBe("open");
    expect(nextMove({ teeth: null, ring: 0.9 }, { toothed: 2000, counted: 0 })).toBe("flat");
    expect(nextMove({ teeth: null, ring: 0.9 }, { toothed: 5000, counted: 0 })).toBe("open");
  });
  it("a counted 44T is a 44T, gear or sprocket (Harel, 2026-12-28)", () => {
    const f = fitItems(readingOf({ teeth: 44, ring: 1 }, cats), items, cats);
    expect(ids(f.items).sort()).toEqual(["g44", "s44"]);
    expect(f.ask?.field).toBe("category");
  });
  it("a count none of ours has gives none, and says what it is", () => {
    const f = fitItems(readingOf({ teeth: 46, ring: 1 }, cats), items, cats);
    expect([f.items, f.partly]).toEqual([[], []]);
    expect(f.name).toMatch(/^46T Gear/);
  });
  it("asks for the teeth when they can't be counted", () => {
    expect(fitItems(readingOf({ teeth: null, ring: 0.9 }, cats), items, cats).ask?.field).toBe("teeth");
  });
});

// Something round lying under a camera half a metre up.
const cam: Camera = { f: 1500, cx: 960, cy: 540, k1: 0, r: [1, 0, 0, 0, -1, 0, 0, 0, -1], t: [0, 0, 500], eye: [0, 0, 500] };
const round = (d: number, h: number, hole = 0): Measured => {
  const seen = (d * 500) / (500 - h);
  return { seen: { a: seen, b: seen, angle: 0, cx: 0, cy: 0, wide: Array(12).fill(seen), mx: 0, my: 0, area: (Math.PI * seen * seen) / 4, full: 1 }, mm: 0.33, hole: hole ? { wide: Array(12).fill(hole), share: 0.05 } : null, loop: null, screw: null };
};
describe("measured on the mat", () => {
  const g44 = round(58.42, 12.7, 10.5);
  it("a 44T by its size alone, never the 54T", () => {
    const f = fitItems(matReading(g44, cam, { teeth: null, ring: 0.9 }, items, cats), items, cats);
    expect(ids(f.items)).toEqual(["g44"]);
  });
  it("the count and the size agree", () => {
    const f = fitItems(matReading(g44, cam, { teeth: 44, ring: 0.9 }, items, cats), items, cats);
    expect(ids(f.items)).toEqual(["g44"]);
    expect(ids(f.partly)).toEqual([]); // the 44T sprocket is 91 mm across
  });
  it("a thin 44T, which lies lower and looks smaller, is still the 44T once counted", () => {
    const f = fitItems(matReading(round(58.42, 0, 14), cam, { teeth: 44, ring: 0.9 }, items, cats), items, cats);
    expect(ids(f.items)).toEqual(["g44"]);
  });
  it("a count that's one off gives way to the size", () => {
    const f = fitItems(matReading(g44, cam, { teeth: 43, ring: 0.9 }, items, cats), items, cats);
    expect(ids(f.items)).toEqual(["g44"]);
  });
  it("a 47T we don't have isn't the 48T we do", () => {
    const more = [...items, { id: "g48", name: '20DP 48T 1/2" Hex Gear', category: "gears", specs: { teeth: "48", dp: "20 DP", bore: '1/2" Hex' } }];
    const f = fitItems(matReading(round(62.23, 12.7, 14), cam, { teeth: 47, ring: 0.9 }, more, cats), more, cats);
    expect([...f.items, ...f.partly]).toEqual([]);
    expect(f.name).toMatch(/^47T/);
  });
  it("a bearing by its size, and nothing that says no size", () => {
    const f = fitItems(matReading(round(28.575, 7.9), cam, { teeth: null, ring: 0 }, items, cats), items, cats);
    expect([ids(f.items), ids(f.partly)]).toEqual([["b16"], []]);
  });
  it("nothing of that size: nothing", () => {
    const f = fitItems(matReading(round(140, 5), cam, { teeth: null, ring: 0 }, items, cats), items, cats);
    expect([...f.items, ...f.partly]).toEqual([]);
  });
  it("the AI can't empty a list the size gave", () => {
    const r = matReading(round(28.575, 7.9), cam, { teeth: null, ring: 0 }, items, cats);
    const joined = joinAi(r, { part: "wheel", toothed: false, category: "wheels", must: {}, lean: {}, text: "", itemIds: ["w4gray"], like: { w4gray: 0.6 } }, items, cats);
    expect(ids(fitItems(joined, items, cats).items)).toContain("b16");
  });
});

describe("the AI's answer", () => {
  const look = (o: Partial<QuickLook>): QuickLook => ({ part: "", toothed: false, category: null, must: {}, lean: {}, text: "", itemIds: [], like: {}, ...o });
  const counted = readingOf({ teeth: 45, ring: 1 }, cats);
  it("a count printed on the gear beats the counted one", () => {
    expect(withAi(counted, look({ category: "gears", must: { teeth: "44" }, text: "44T 20DP" }), cats).must.teeth).toEqual(["44"]);
  });
  it("can't bring back an item the count rules out", () => {
    const r = withAi(readingOf({ teeth: 44, ring: 1 }, cats), look({ category: "gears", like: { g54: 0.9 }, itemIds: ["g54"] }), cats);
    expect(ids(fitItems(r, items, cats).items)).toEqual(["g44"]);
    expect(ids(fitItems(readingOf({ teeth: 44, ring: 1 }, cats), items, cats).items)).not.toContain("g54");
  });
  it("teeth counted on something that has none are dropped", () => {
    const r = withAi(readingOf({ teeth: 30, ring: 0.4 }, cats), look({ category: "motors", like: { x60: 0.9 }, itemIds: ["x60"] }), cats);
    expect(ids(fitItems(r, items, cats).items)).toEqual(["x60"]);
  });
});
