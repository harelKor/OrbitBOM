import { expect, it } from "vitest";
import { raisedSinceOrder, type AmountRow } from "./raised";

const at = (n: number) => new Date(2027, 0, 1, 0, n);
const row = (batch: number, field: string, oldValue: unknown, newValue: unknown, via = "ui"): AmountRow => ({ field, oldValue, newValue, via, batchId: `b${batch}`, at: at(batch) });

it("counts what CAD added after the order's amount was set", () => {
  const set = row(1, "orderQty", null, 4);
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, [set, row(2, "quantity", 4, 10, "sync")])).toBe(6);
  // Twice, and once down again.
  expect(raisedSinceOrder({ quantity: 8, orderQty: 4 }, [row(3, "quantity", 12, 8, "sync"), set, row(2, "quantity", 4, 12, "sync")])).toBe(4);
  expect(raisedSinceOrder({ quantity: 3, orderQty: 4 }, [set, row(2, "quantity", 4, 3, "sync")])).toBe(0);
});

it("an amount the sync kept is from before CAD's new quantity in the same sync", () => {
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, [row(2, "orderQty", null, 4, "sync"), row(2, "quantity", 4, 10, "sync")])).toBe(6);
  // A member's is for the quantity saved with it.
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, [row(2, "orderQty", null, 4), row(2, "quantity", 4, 10)])).toBe(0);
});

it("leaves an amount typed lower on purpose alone, and one that isn't set", () => {
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, [row(1, "quantity", 2, 10, "sync"), row(2, "orderQty", null, 4)])).toBe(0);
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, [])).toBe(0);
  expect(raisedSinceOrder({ quantity: 10, orderQty: null }, [row(1, "quantity", 2, 10, "sync")])).toBe(0);
});

it("a box that came doesn't set the amount again, and neither does its undo", () => {
  const rows = [row(1, "orderQty", null, 4), row(2, "quantity", 4, 10, "sync"), row(3, "orderQty", 4, 1)];
  expect(raisedSinceOrder({ quantity: 10, orderQty: 1 }, rows)).toBe(6);
  // Arrived whole (cleared), then taken back.
  const undone = [row(1, "orderQty", null, 4), row(2, "quantity", 4, 10, "sync"), row(3, "orderQty", 4, null), row(4, "orderQty", null, 4)];
  expect(raisedSinceOrder({ quantity: 10, orderQty: 4 }, undone)).toBe(6);
  // A member who typed more has seen the new quantity.
  expect(raisedSinceOrder({ quantity: 10, orderQty: 8 }, [...rows.slice(0, 2), row(3, "orderQty", 4, 8)])).toBe(0);
});
