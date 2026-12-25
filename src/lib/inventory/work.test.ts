import { describe, expect, it } from "vitest";
import type { Item } from "@/components/inventory/types";
import { countedLately, findItems, itemsAt, lowItems, NOWHERE, placesToCount } from "./work";

const item = (over: Partial<Item>): Item => ({ id: over.name ?? "x", name: "x", groupId: null, category: "other", categorySet: null, specs: {}, cotsLinks: [], conditionId: null, variants: [], locationId: null, inStock: 0, pieces: {}, seasonNeed: null, seasonNeedNew: null, newStock: 0, note: null, seasonTag: "2027", price: null, usage: null, openOrder: null, sheet: false, thumbUrl: null, ...over });

it("finds in Hebrew or English, names first, what's in stock before what isn't", () => {
  const items = [item({ name: "Bearing 8mm", inStock: 0 }), item({ name: "Bearing 10mm", inStock: 4 }), item({ name: "Belt" })];
  expect(findItems(items, [], "מיסב").map((i) => i.name)).toEqual(["Bearing 10mm", "Bearing 8mm"]);
  expect(findItems(items, [], "")).toEqual([]);
});

describe("lowItems", () => {
  it("orders what's missing, less what's already coming, robots first", () => {
    const season = item({ name: "A", inStock: 1, seasonNeed: 5 });
    const robot = item({ name: "B", inStock: 0, usage: { need: 4, onOrder: 1, parts: [], short: 4 } as never });
    const coming = item({ name: "C", inStock: 0, seasonNeed: 2, openOrder: { partId: "p", status: "In Route" } });
    const enough = item({ name: "D", inStock: 9, seasonNeed: 5 });
    const { toOrder, onOrder } = lowItems([season, robot, coming, enough]);
    expect(toOrder.map((r) => [r.item.name, r.order])).toEqual([["B", 3], ["A", 4]]);
    expect(onOrder.map((r) => r.item.name)).toEqual(["C"]);
  });
});

it("knows what's left to count in a zone and its drawers", () => {
  const now = Date.parse("2026-12-25");
  const places = [{ id: "z", name: "Zone 1" }, { id: "d", name: "Zone 1 · Drawer 1", parentId: "z" }];
  const items = [item({ name: "a", locationId: "d", countedAt: "2026-12-20" }), item({ name: "b", locationId: "d", countedAt: "2026-09-01" }), item({ name: "c", locationId: "z" }), item({ name: "e" })];
  expect(countedLately(items[0], now)).toBe(true);
  const left = placesToCount(items, places, [], now);
  expect(left.get("d")).toEqual({ total: 2, left: 1 });
  expect(left.get("z")).toEqual({ total: 3, left: 2 });
  expect(left.get(NOWHERE)).toEqual({ total: 1, left: 1 });
  const byId = new Map(places.map((p) => [p.id, p]));
  expect(itemsAt(items, "z", [], byId)).toHaveLength(3);
  expect(itemsAt(items, NOWHERE, [], byId).map((i) => i.name)).toEqual(["e"]);
});
