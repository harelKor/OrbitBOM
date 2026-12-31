import { describe, expect, it } from "vitest";
import { nearestSizes, onShelf, whereUnits } from "./whereUnits";
import type { UsagePart } from "./usage";

const part = (p: Partial<UsagePart>): UsagePart => ({ partId: "p", inventoryItemId: "i", quantity: 1, robotId: "r", robotName: "Robot A", systemName: "Intake", partName: "x", ...p });

describe("whereUnits", () => {
  it("says which systems hold the units, what's lent and what's on its way", () => {
    const parts = [
      part({ partId: "a", status: "In Stock", quantity: 3, systemName: "Intake" }),
      part({ partId: "b", status: "Released", quantity: 2, taken: 1, systemName: "Arm" }),
      part({ partId: "c", status: "In Route", quantity: 4, systemName: "Arm" }),
      part({ partId: "d", status: "In Order List", quantity: 2 }),
    ];
    const item = { inStock: 4, usage: { parts, onOrder: 7, orderOf: new Map([["b", 1], ["c", 4], ["d", 2]]) }, lent: { count: 2 }, borrowed: null };
    expect(onShelf(item)).toBe(0);
    expect(whereUnits(item)).toEqual([
      { kind: "system", name: "Robot A · Intake", n: 3 },
      { kind: "system", name: "Robot A · Arm", n: 1 },
      { kind: "lent", n: 2 },
      { kind: "route", n: 4 },
      { kind: "order", n: 3 },
    ]);
  });

  it("is empty when the units are nowhere", () => {
    expect(whereUnits({ inStock: 0, usage: null })).toEqual([]);
  });
});

describe("nearestSizes", () => {
  const it_ = (id: string, specs: Record<string, string>, inStock = 2, name = id) => ({ id, name, category: "spacer", specs, inStock });
  it("orders the same category's items on the shelf by how near their sizes are", () => {
    const item = it_("x", { length: "12mm", bore: "1/2\"" }, 0);
    const list = [it_("far", { length: "40mm", bore: "1/2\"" }), it_("near", { length: "10mm", bore: "1/2\"" }), it_("none", { length: "11mm", bore: "1/2\"" }, 0), { ...it_("gear", { length: "12mm" }), category: "gear" }];
    expect(nearestSizes(item, list).map((i) => i.id)).toEqual(["near", "far"]);
  });

  it("goes by the numbers in names when the item has no fields", () => {
    const item = it_("M5 x 12", {}, 0);
    const list = [it_("M5 x 16", {}), it_("M5 x 40", {}), it_("Washer", {})];
    expect(nearestSizes(item, list).map((i) => i.id)).toEqual(["M5 x 16", "M5 x 40"]);
  });
});
