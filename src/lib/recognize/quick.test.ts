import { describe, expect, it } from "vitest";
import type { InvCategory } from "@/lib/inventory/categories";
import { cleanQuick, quickPrompt, type QuickAnswer, type QuickItem } from "./quick";

const options = (id: string, label: string, list: string[]) => ({ id, label, kind: "options", options: list });
const cats = [
  { id: "motors", label: "Motors", fields: [] },
  { id: "wheels", label: "Wheels", fields: [options("type", "Type", ["Stealth", "Omni"]), options("diameter", "Diameter", ['2"', '4"'])] },
  { id: "gears", label: "Gears", fields: [{ id: "teeth", label: "Teeth", kind: "number" }, options("dp", "DP", ["20 DP", "32 DP"])] },
] as unknown as InvCategory[];
const items: QuickItem[] = [
  { id: "x60", name: "Kraken X60", category: "motors" },
  { id: "w4", name: "4in  Stealth\nWheel", category: "wheels" },
  { id: "x44", name: "Kraken X44", category: "motors" },
];
const say = (a: Partial<QuickAnswer>) => cleanQuick({ part: "", toothed: false, items: [], ...a }, items, cats);

describe("Scan's quick look", () => {
  it("numbers our items under their categories, each on one line", () => {
    const text = quickPrompt(items, cats, null);
    expect(text).toContain("Motors\n0: Kraken X60\n2: Kraken X44");
    expect(text).toContain("Wheels\n1: 4in Stealth Wheel");
    expect(text).not.toContain("counted");
    expect(quickPrompt(items, cats, 36)).toContain("counted 36 teeth");
  });

  it("answers with our ids, the surest first, without guesses, repeats or numbers we don't have", () => {
    const look = say({ part: " a  motor ", items: [{ n: 2, sure: 0.4 }, { n: 0, sure: 0.9 }, { n: 2, sure: 0.5 }, { n: 1, sure: 0.05 }, { n: 99, sure: 1 }] });
    expect(look).toMatchObject({ part: "a motor", toothed: false, itemIds: ["x60", "x44"] });
  });

  it("finds nothing in an empty answer", () => {
    expect(say({}).itemIds).toEqual([]);
  });

  it("a type it's sure of is certain, a size without a scale only likely", () => {
    const look = say({ categoryId: "wheels", specs: [{ field: "type", value: "stealth", sure: 0.95 }, { field: "diameter", value: "4 in", sure: 0.9 }, { field: "diameter", value: '4"', sure: 0.7 }, { field: "made up", value: "x", sure: 1 }] });
    expect(look.category).toBe("wheels");
    expect(look.must).toEqual({ type: "Stealth" });
    expect(look.lean).toEqual({ diameter: { '4"': 0.7 } });
  });

  it("takes teeth and DP only when they're printed on the part", () => {
    const seen = { categoryId: "gears", toothed: true, specs: [{ field: "teeth", value: "54", sure: 1 }, { field: "dp", value: "20 DP", sure: 0.9 }] };
    expect(say(seen).must).toEqual({});
    expect(say({ ...seen, textSeen: "44T - 20DP WCP" }).must).toEqual({ teeth: "44", dp: "20 DP" });
  });
});
