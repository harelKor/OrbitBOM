import { describe, expect, it } from "vitest";
import { alikeRows, isComplete, stockSizeOf, type SetupFact, type SetupValues } from "./alike";

type P = SetupValues & { id: string; quantity: number; name: string; shelfSuggestion?: { itemId: string } | null };
const blank: SetupValues = { classification: "undefined", material: null, inventoryItemId: null, process1: null, addedProcesses: [] };
const part = (id: string, p: Partial<P> = {}): P => ({ ...blank, id, quantity: 1, name: `Part ${id}`, ...p });
const hex = (d1: number, change: SetupFact["change"] = {}): SetupFact => ({ look: { kind: "hex", d1, d2: d1 * 1.15, length: 100 }, onshapeMaterial: null, change, reason: null });
const shaft: SetupFact["change"] = { classification: "inhouse", material: "1/2 Hex", inventoryItemId: "i1", process1: "lathe" };
const rowsOf = (parts: P[], facts: Record<string, SetupFact>, apart?: Set<string>) => alikeRows(parts, facts, (p) => p.name, apart);

describe("alike parts together", () => {
  it("puts shafts of one size in one row, whatever their length, with the suggestion filled in", () => {
    const long = hex(12.72, shaft);
    long.look!.length = 400;
    const rows = rowsOf([part("a"), part("b"), part("c")], { a: hex(12.7, shaft), b: long, c: hex(9.5) });
    expect(rows.map((r) => [r.kind, r.size, r.parts.map((p) => p.id)])).toEqual([
      ["hex", "12.7", ["a", "b"]],
      ["hex", "9.5", ["c"]],
    ]);
    expect(rows[0].values).toMatchObject(shaft);
    expect(isComplete(rows[0].values)).toBe(true);
    expect(isComplete(rows[1].values)).toBe(false);
  });

  it("keeps parts apart that would get another setup, and ones taken out by hand", () => {
    const facts = { a: hex(12.7, shaft), b: hex(12.7, { ...shaft, process1: "cnc" }), c: hex(12.7, shaft) };
    expect(rowsOf([part("a"), part("b"), part("c")], facts).map((r) => r.parts.length)).toEqual([2, 1]);
    expect(rowsOf([part("a"), part("b"), part("c")], facts, new Set(["c"])).map((r) => r.parts.length)).toEqual([1, 1, 1]);
  });

  it("groups bought parts by their item, else by name", () => {
    const cots = { classification: "cots" } as const;
    const rows = rowsOf([part("a", { ...cots, name: "Bearing" }), part("b", { ...cots, name: "bearing " }), part("c", { ...cots, shelfSuggestion: { itemId: "i9" } }), part("d", { ...cots, inventoryItemId: "i9" })], {});
    expect(rows.map((r) => [r.kind, isComplete(r.values), r.parts.map((p) => p.id)])).toEqual([
      ["bought", true, ["c", "d"]],
      ["bought", false, ["a", "b"]],
    ]);
  });

  it("reads the size stock is bought by", () => {
    expect(stockSizeOf({ kind: "plate", t: 5.02 })).toBe("5");
    expect(stockSizeOf({ kind: "box-tube", d1: 25.4, d2: 50.8, wall: 2 })).toBe("50.8 × 25.4");
    expect(stockSizeOf({ kind: "block" })).toBeNull();
  });
});
