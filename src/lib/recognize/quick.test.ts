import { describe, expect, it } from "vitest";
import type { InvCategory } from "@/lib/inventory/categories";
import { cleanQuick, quickPrompt, type QuickItem } from "./quick";

const cats = [{ id: "motors", label: "Motors", fields: [] }, { id: "wheels", label: "Wheels", fields: [] }] as unknown as InvCategory[];
const items: QuickItem[] = [
  { id: "x60", name: "Kraken X60", category: "motors" },
  { id: "w4", name: "4in  Stealth\nWheel", category: "wheels" },
  { id: "x44", name: "Kraken X44", category: "motors" },
];

describe("Scan's quick look", () => {
  it("numbers our items under their categories, each on one line", () => {
    const text = quickPrompt(items, cats, null);
    expect(text).toContain("Motors\n0: Kraken X60\n2: Kraken X44");
    expect(text).toContain("Wheels\n1: 4in Stealth Wheel");
    expect(text).not.toContain("teeth on it");
    expect(quickPrompt(items, cats, 36)).toContain("counted 36 teeth");
  });

  it("answers with our ids, the surest first, without guesses, repeats or numbers we don't have", () => {
    const look = cleanQuick({ part: " a  motor ", toothed: false, items: [{ n: 2, sure: 0.4 }, { n: 0, sure: 0.9 }, { n: 2, sure: 0.5 }, { n: 1, sure: 0.05 }, { n: 99, sure: 1 }] }, items);
    expect(look).toEqual({ part: "a motor", toothed: false, itemIds: ["x60", "x44"] });
  });

  it("finds nothing in an empty answer", () => {
    expect(cleanQuick({ part: "", toothed: false, items: [] }, items).itemIds).toEqual([]);
  });
});
