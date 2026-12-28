import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "@/lib/inventory/categories";
import { fitItems, type MatchItem } from "./match";
import type { QuickLook } from "./quick";
import { countable, maybeToothed, nextMove, readingOf, surelyThis, withAi, type Clock, type Senses } from "./reading";

const cats = DEFAULT_CATEGORIES as unknown as InvCategory[];
const items: MatchItem[] = [
  { id: "g54", name: '20DP 54T 1/2" Hex Gear', category: "gears", specs: { teeth: "54", bore: '1/2" Hex' } },
  { id: "g44", name: '20DP 44T 3/8" Hex Gear', category: "gears", specs: { teeth: "44", bore: '3/8" Hex' } },
  { id: "s44", name: "#25 44T Sprocket", category: "sprockets", specs: { teeth: "44" } },
  { id: "w4", name: '4" Stealth Wheel, 60A', category: "wheels", specs: { type: "Stealth", diameter: '4"' } },
  { id: "w4gray", name: '4" Gray Wheel', category: "wheels", specs: {} },
  { id: "o4", name: "Omni 4\" 90A Wheel", category: "wheels", specs: { type: "Omni" } },
  { id: "x60", name: "Kraken X60", category: "motors", specs: {} },
];
const senses = (s: Partial<Senses>): Senses => ({ kinds: [], group: null, firm: false, teeth: null, ring: 0, like: {}, ...s });
const clock = (c: Partial<Clock>): Clock => ({ seen: 0, toothed: c.seen ?? 0, counted: 0, guess: 0, looks: 0, alone: 0, held: c.seen ?? 0, ...c });
const fit = (s: Senses) => fitItems(readingOf(s, cats), items, cats);
const ids = (l: MatchItem[]) => l.map((i) => i.id);

describe("a 44T gear whose likest picture is the 54T (Harel, 2026-12-28)", () => {
  const gear = senses({ kinds: [{ category: "gears", p: 0.97 }], group: "toothed", firm: true, ring: 1, like: { g54: 0.95 } });
  it("doesn't open on the picture, however sure it looks", () => {
    expect(nextMove(gear, clock({ seen: 800, guess: 800, looks: 12, alone: 12 }))).toBe("wait");
    expect(nextMove(gear, clock({ seen: 2000, guess: 2000, looks: 30, alone: 30 }))).toBe("flat");
  });
  it("opens on the count, as the 44T", () => {
    const counted = { ...gear, teeth: 44 };
    expect(nextMove(counted, clock({ seen: 200, counted: 50 }))).toBe("wait"); // a third frame may still speak against it
    expect(nextMove(counted, clock({ seen: 300, counted: 150, held: 0 }))).toBe("open"); // before the eye has looked at all
    expect(ids(fit(counted).items)).toEqual(["g44", "s44"]);
  });
  it("a count none of ours has isn't passed over for a picture", () => {
    const f = fit({ ...gear, teeth: 46 });
    expect([f.items, f.partly]).toEqual([[], []]);
    expect(f.name).toMatch(/^46T Gear/);
  });
  it("asks for the teeth when they can't be counted", () => {
    expect(nextMove(gear, clock({ seen: 5200 }))).toBe("open");
    expect(fit(gear).ask?.field).toBe("teeth");
  });
  it("offers gear or sprocket when it can't tell them apart", () => {
    const f = fit(senses({ kinds: [{ category: "gears", p: 0.6 }, { category: "sprockets", p: 0.35 }], teeth: 44 }));
    expect(ids(f.items).sort()).toEqual(["g44", "s44"]);
    expect(f.ask?.field).toBe("category");
  });
});

describe("a gear it isn't sure is one", () => {
  const seen = { kinds: [{ category: "gears", p: 0.55 }, { category: "bearings", p: 0.25 }], group: null, firm: false };
  const s = senses({ ...seen, maybe: maybeToothed(seen, cats), ring: 0.3, like: { g54: 0.8 } });
  it("waits for the count, and never opens as the one with the picture", () => {
    expect(s.maybe).toBe(true);
    expect(nextMove(s, clock({ seen: 3000, looks: 20 }))).toBe("wait");
    expect(nextMove(s, clock({ seen: 5100, looks: 40 }))).toBe("open");
    expect(surelyThis("g54", items, (id) => id === "g54", cats)).toBe(false);
  });
  it("then lists the gears without a picture too, and asks for the teeth", () => {
    const f = fit(s);
    expect(ids(f.items)).toEqual(["g54", "g44"]);
    expect(f.ask?.field).toBe("teeth");
  });
  it("isn't said of what surely is something else", () => {
    expect(maybeToothed({ ...seen, group: "wheel" }, cats)).toBe(false);
    expect(maybeToothed({ kinds: [{ category: "bearings", p: 0.95 }], group: null, firm: true }, cats)).toBe(false);
    expect(maybeToothed({ kinds: [{ category: "?", p: 0.6 }, { category: "gears", p: 0.2 }], group: null, firm: false }, cats)).toBe(false);
  });
  it("a bench looked at first doesn't use up the time for counting", () => {
    const gear = senses({ kinds: [{ category: "gears", p: 0.97 }], group: "toothed", firm: true });
    expect(nextMove(gear, clock({ seen: 9000, toothed: 200 }))).toBe("wait");
  });
});

describe("a plate whose holes pass for teeth", () => {
  it("has no tooth count when it looks like nothing toothed", () => {
    const by = (kinds: Senses["kinds"], group: Senses["group"] = null) => ({ kinds, group });
    expect(countable(by([{ category: "?", p: 0.7 }, { category: "gears", p: 0.05 }]), cats)).toBe(false);
    expect(countable(by([{ category: "?", p: 0.5 }, { category: "gears", p: 0.1 }, { category: "sprockets", p: 0.1 }]), cats)).toBe(true);
    expect(countable(by([]), cats)).toBe(true);
    // Our own network is believed until it surely is something else.
    expect(countable(by([{ category: "fasteners", p: 0.31 }, { category: "belts", p: 0.12 }]), cats, true)).toBe(true);
    expect(countable(by([{ category: "wheels", p: 0.9 }], "wheel"), cats, true)).toBe(false);
  });
});

describe("a wheel", () => {
  const stealth = senses({ kinds: [{ category: "wheels", type: "Stealth", p: 0.95 }], group: "wheel", firm: true, like: { o4: 0.8, w4: 0.5 } });
  it("goes by its type; the ones that don't say come after", () => {
    expect(ids(fit(stealth).items)).toEqual(["w4"]);
    expect(nextMove(stealth, clock({ guess: 950, seen: 1000, looks: 9 }))).toBe("open");
  });
  it("a wheel of a type it isn't sure of only sorts", () => {
    const f = fit(senses({ kinds: [{ category: "wheels", type: "Stealth", p: 0.6 }, { category: "wheels", type: "Omni", p: 0.35 }], group: "wheel" }));
    expect(ids(f.items)).toEqual(["w4", "o4", "w4gray"]);
  });
});

describe("a part of a robot, or one with no kind", () => {
  const plate = senses({ made: true });
  it("opens once it lies still and was looked at a few times", () => {
    expect(nextMove(plate, clock({ seen: 1100, looks: 4 }))).toBe("open");
    expect(nextMove(plate, clock({ seen: 1100, looks: 1 }))).toBe("wait");
    expect(nextMove(plate, clock({ seen: 1500, looks: 6, held: 200 }))).toBe("wait"); // the hand is still bringing it
    expect(nextMove(plate, clock({ seen: 2900, looks: 9, held: 100 }))).toBe("open"); // it never lies still
  });
  it("on a slow device after two looks", () => {
    expect(nextMove(plate, clock({ seen: 900, looks: 1 }), true)).toBe("wait");
    expect(nextMove(plate, clock({ seen: 2100, looks: 2 }), true)).toBe("open");
  });
});

describe("which item it surely is", () => {
  it("not when another that fits has no picture to compare", () => {
    const wheels = items.filter((i) => i.category === "wheels");
    expect(surelyThis("w4", wheels, (id) => id !== "w4gray", cats)).toBe(false);
    expect(surelyThis("w4", wheels, () => true, cats)).toBe(true);
    expect(surelyThis("x60", wheels, () => true, cats)).toBe(false);
  });
});

describe("the AI's answer", () => {
  const look = (o: Partial<QuickLook>): QuickLook => ({ part: "", toothed: false, category: null, must: {}, lean: {}, text: "", itemIds: [], like: {}, ...o });
  const counted = readingOf(senses({ kinds: [{ category: "gears", p: 1 }], teeth: 45 }), cats);
  it("a count printed on the gear beats the counted one", () => {
    expect(withAi(counted, look({ category: "gears", must: { teeth: "44" }, text: "44T 20DP" }), cats).must.teeth).toEqual(["44"]);
  });
  it("can't bring back an item the count rules out", () => {
    const r = withAi(readingOf(senses({ kinds: [{ category: "gears", p: 1 }], teeth: 44 }), cats), look({ category: "gears", like: { g54: 0.9 }, itemIds: ["g54"] }), cats);
    expect(ids(fitItems(r, items, cats).items)).toEqual(["g44"]);
    expect(ids(fitItems(readingOf(senses({ kinds: [{ category: "gears", p: 1 }], teeth: 44 }), cats), items, cats).items)).not.toContain("g54");
  });
  it("teeth counted on something that has none are dropped", () => {
    const r = withAi(readingOf(senses({ teeth: 30 }), cats), look({ category: "motors", like: { x60: 0.9 }, itemIds: ["x60"] }), cats);
    expect(ids(fitItems(r, items, cats).items)).toEqual(["x60"]);
  });
});
