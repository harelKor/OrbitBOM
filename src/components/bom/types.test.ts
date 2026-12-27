import { describe, expect, it } from "vitest";
import { itemOfPart, partPicture, partTitle, type CardPart, type Shelf } from "./types";

// A bought part shows as its inventory item (Harel, 2026-12-27); a made part's item is its material.
const shelf = { itemId: "i", itemName: "Kraken X60", thumbUrl: "item.png" } as Shelf;
const part = (over: Partial<CardPart>) => ({ displayName: "WCP-0940", onshapeName: "Motor", classification: "cots", shelf, thumbUrl: "cad.png", ...over }) as CardPart;

describe("a bought part's name and picture", () => {
  it("are its inventory item's", () => {
    expect(partTitle(part({}))).toBe("Kraken X60");
    expect(partPicture(part({}))).toBe("item.png");
  });
  it("are its own with no item, and for a made part", () => {
    expect(partTitle(part({ shelf: null }))).toBe("WCP-0940");
    const made = part({ classification: "inhouse" });
    expect([partTitle(made), partPicture(made), itemOfPart(made)]).toEqual(["WCP-0940", "cad.png", null]);
  });
  it("keep the CAD picture over a category's stand-in", () => {
    expect(partPicture(part({ shelf: { ...shelf, categoryThumb: true } }))).toBe("cad.png");
    expect(partPicture(part({ shelf: { ...shelf, categoryThumb: true }, thumbUrl: null }))).toBe("item.png");
  });
});
