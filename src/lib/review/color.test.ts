import { describe, expect, it } from "vitest";
import { colorClash, colorWord, familyOf, nearColor, type Rgb } from "./color";
import { matchByName, type NameMatchItem } from "./nameMatch";

const BLACK: Rgb = [0.08, 0.08, 0.09];
const GREY: Rgb = [0.6, 0.6, 0.62];
const ORANGE: Rgb = [0.95, 0.5, 0.1];
const TEAL: Rgb = [0.3, 0.72, 0.6];
const RED: Rgb = [0.85, 0.1, 0.1];

describe("colour families", () => {
  it("reads neutrals and hues", () => {
    expect(familyOf(BLACK)).toBe("neutral");
    expect(familyOf(GREY)).toBe("neutral");
    expect(familyOf(ORANGE)).toBe("orange");
    expect(familyOf(RED)).toBe("red");
    expect(colorWord(BLACK)).toBe("black");
    expect(colorWord(TEAL)).toBe("green");
  });
  it("counts black, grey and white as one, hues within 35°", () => {
    expect(nearColor(BLACK, GREY)).toBe(true);
    expect(nearColor(GREY, ORANGE)).toBe(false);
    expect(nearColor(ORANGE, [0.9, 0.55, 0.15])).toBe(true);
    expect(nearColor(ORANGE, TEAL)).toBe(false);
  });
});

describe("colorClash", () => {
  it("compares with the colour in the item's name", () => {
    expect(colorClash(RED, ["Red PLA"], [])).toBeNull();
    expect(colorClash(GREY, ["Black wheel 4in"], [])).toBeNull();
    expect(colorClash(TEAL, ["Black wheel 4in"], [])).toMatch(/green/);
    expect(colorClash(GREY, ["גלגל כתום"], [])).toMatch(/grey/);
  });
  it("else with the colours of the parts already linked to it", () => {
    expect(colorClash(GREY, ["Kraken X60"], [BLACK])).toBeNull();
    expect(colorClash(ORANGE, ["Kraken X60"], [BLACK, GREY])).toMatch(/orange.*black/);
  });
  it("says nothing without a colour on either side", () => {
    expect(colorClash(null, ["Black wheel"], [])).toBeNull();
    expect(colorClash(ORANGE, ["Kraken X60"], [])).toBeNull();
  });
});

describe("matchByName with colours", () => {
  const item = (id: string, name: string, colors: Rgb[] = []): NameMatchItem => ({
    id,
    name,
    aliases: [],
    category: undefined,
    specs: {},
    urls: [],
    onshapeKey: null,
    docKeys: [],
    thumbHashes: [],
    group: "electronics",
    categoryId: null,
    cotsLinks: [],
    price: null,
    colors: colors.map((rgb, i) => ({ partId: `other-${i}`, rgb })),
  });
  const part = (id: string, name: string, color: Rgb | null) => ({ id, displayName: name, onshapeName: null, cotsLinks: [], unitPrice: null, color });

  it("keeps a match whose colour fits", async () => {
    const m = await matchByName([part("a", "Kraken X60", BLACK)], [item("k", "Kraken X60", [BLACK])]);
    expect(m.get("a")?.item.id).toBe("k");
    expect(m.get("a")?.clash).toBeUndefined();
  });
  it("marks a match whose colour doesn't fit, so Suggest makes it in-house", async () => {
    const m = await matchByName([part("a", "Kraken X60", TEAL)], [item("k", "Kraken X60", [BLACK])]);
    expect(m.get("a")?.clash).toMatch(/green/);
  });
});
