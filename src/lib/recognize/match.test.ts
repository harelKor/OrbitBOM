import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "@/lib/inventory/categories";
import { acrossInName, answer, factsOf, fitItems, inches, NOTHING, unanswer, type MatchItem, type Reading } from "./match";

const cats = DEFAULT_CATEGORIES as unknown as InvCategory[];
let n = 0;
const item = (category: string, name: string, specs: Record<string, string> = {}): MatchItem => ({ id: `${++n}`, category, name, specs });
const read = (r: Partial<Reading>): Reading => ({ ...NOTHING, ...r });
const names = (l: MatchItem[]) => l.map((i) => i.name);

const gear44 = item("gears", '20DP 44T 3/8" Hex Gear', { teeth: "44", dp: "20 DP", bore: '3/8" Hex' });
const gear44shift = item("gears", "44T 20 DP Ball shifter Gear", { teeth: "44", dp: "20 DP" });
const gear54 = item("gears", '20DP 54T 1/2" Hex Gear', { teeth: "54", dp: "20 DP", bore: '1/2" Hex' });
const gear48name = item("gears", '20DP 48T 1/2" Hex Gear');
const sprocket44 = item("sprockets", "#25 44T Sprocket", { teeth: "44", chain: "#25" });
const wheels = [
  item("wheels", '4" Stealth Wheel, 1/2" Hex, 60A (Black)', { type: "Stealth", diameter: '4"', durometer: "60A", bore: '1/2" Hex' }),
  item("wheels", '2" Stealth Wheel, 1/2" Hex, 60A (Black)', { type: "Stealth", diameter: '2"', durometer: "60A", bore: '1/2" Hex' }),
  item("wheels", '4" Compliant Wheel, 1/2" Hex, 60A (Black)', { type: "Compliant", diameter: '4"', durometer: "60A", bore: '1/2" Hex' }),
  item("wheels", '4" Compliant Wheel, 1/2" Hex, 35A (Green)', { type: "Compliant", diameter: '4"', durometer: "35A", bore: '1/2" Hex' }),
  item("wheels", '4" OD x 1" Wide 6 Spoke Straight Flex Wheel (1/2" Hex, 30A)', { type: "Flex", diameter: '1"', durometer: "30A" }),
  item("wheels", '4" Gray Wheel'),
];
const shelf = [gear54, gear44, gear44shift, gear48name, sprocket44, ...wheels];

describe("a gear", () => {
  it("a counted 44T is the 44T with no picture, never the 54T that looks just like it", () => {
    const fit = fitItems(read({ categories: ["gears"], must: { teeth: ["44"] }, like: { [gear54.id]: 0.98 } }), shelf, cats);
    expect(names(fit.items)).toEqual([gear44.name, gear44shift.name]);
    expect(fit.partly).toEqual([]);
    expect(fit.name).toBe("44T Gear");
  });
  it("reads the count from the name when the field is empty", () => {
    expect(names(fitItems(read({ categories: ["gears"], must: { teeth: ["48"] } }), shelf, cats).items)).toEqual([gear48name.name]);
  });
  it("says what it is when none of ours has that many teeth", () => {
    const fit = fitItems(read({ categories: ["gears"], must: { teeth: ["46"] }, like: { [gear44.id]: 0.9, [gear54.id]: 0.9 } }), shelf, cats);
    expect(fit.items).toEqual([]);
    expect(fit.partly).toEqual([]);
    expect(fit.name).toBe("46T Gear");
  });
  it("asks gear or sprocket when only the count is known, then goes by the answer", () => {
    const r = read({ categories: ["gears", "sprockets"], must: { teeth: ["44"] } });
    const fit = fitItems(r, shelf, cats);
    expect(fit.ask?.field).toBe("category");
    expect(names(fitItems(answer(r, "category", "sprockets"), shelf, cats).items)).toEqual([sprocket44.name]);
  });
  it("a bore that isn't written on an item leaves it as a maybe, after the ones that say it", () => {
    const fit = fitItems(read({ categories: ["gears"], must: { teeth: ["44"], bore: ['3/8" Hex'] } }), shelf, cats);
    expect(names(fit.items)).toEqual([gear44.name]);
    expect(names(fit.partly)).toEqual([gear44shift.name]);
  });
  it("likeness sorts the ones that fit", () => {
    const fit = fitItems(read({ categories: ["gears"], must: { teeth: ["44"] }, like: { [gear44shift.id]: 0.7, [gear44.id]: 0.4 } }), shelf, cats);
    expect(names(fit.items)[0]).toBe(gear44shift.name);
  });
});

describe("a wheel", () => {
  it("goes by type and size", () => {
    expect(names(fitItems(read({ categories: ["wheels"], must: { type: ["Stealth"], diameter: ['4"'] } }), shelf, cats).items)).toEqual([wheels[0].name]);
  });
  it("by its name when the size field is wrong", () => {
    expect(names(fitItems(read({ categories: ["wheels"], must: { type: ["Flex"], diameter: ['4"'] } }), shelf, cats).items)).toEqual([wheels[4].name]);
  });
  it("asks the question that tells the rest apart", () => {
    const r = read({ categories: ["wheels"], must: { type: ["Compliant"] } });
    const fit = fitItems(r, shelf, cats);
    expect(fit.ask?.field).toBe("durometer");
    expect(names(fitItems(answer(r, "durometer", "35A"), shelf, cats).items)).toEqual([wheels[3].name]);
    expect(unanswer(answer(r, "durometer", "35A"), "durometer")).toEqual(r);
  });
  it("a likely size sorts, and never rules out", () => {
    const fit = fitItems(read({ categories: ["wheels"], must: { type: ["Stealth"] }, lean: { diameter: { '2"': 0.8 } } }), shelf, cats);
    expect(names(fit.items)).toEqual([wheels[1].name, wheels[0].name]);
  });
});

describe("sizes in words", () => {
  it.each([['1 5/8"', 1.625], ["2.25", 2.25], ['3/8"', 0.375], ["150mm", 5.905], ['2-1/4"', 2.25], ['1/2"-20', 0.5]])("%s", (t, v) => expect(inches(t)).toBeCloseTo(v, 2));
  it.each([
    ['4" OD x 1" Wide 6 Spoke Straight Flex Wheel (1/2" Hex, 30A)', '4"'],
    ['Flex 1 5/8" 1/2" Hex 30A Wheel', '1 5/8"'],
    ['9T x 5" OD x 1/2" Wide Star Flex Wheel (1/2" Hex, 30A)', '5"'],
    ['150mm dual omni wheel, 1.5" wide, 1.125" bore', "150mm"],
    ['1-5/8" Flex Wheel', '1 5/8"'],
    ["Spike Wheel (no tread)", null],
  ])("%s", (t, v) => expect(acrossInName(t)).toBe(v));
  it.each([
    ['4" Stealth Wheel, 1/2" Hex, 60A', "Stealth", '4"'],
    ['6" Mecanum Wheel', "Mecanum", '6"'],
    ['4" Omni', "Omni", '4"'],
    ['2-1/4" Compliant Wheel (35A, 1" Wide)', "Compliant", '2 1/4"'],
  ])("a wheel's type is read from its name: %s", (name, type, diameter) => {
    expect(factsOf(item("wheels", name), cats.find((c) => c.id === "wheels"))).toMatchObject({ type, diameter });
  });
  it("the name fills what the fields leave out", () => {
    expect(factsOf(item("gears", '20DP 36T 1/2" Hex Gear'), cats.find((c) => c.id === "gears"))).toMatchObject({ teeth: "36", dp: "20 DP", bore: '1/2" Hex' });
  });
});
