import { describe, expect, it } from "vitest";
import { spreadArrived } from "./cotsArrival";

const line = [{ id: "a", amount: 4 }, { id: "b", amount: 6 }];

describe("spreadArrived", () => {
  it("sets the whole line In Stock when everything came", () => {
    expect(spreadArrived(line, 10)).toEqual([
      { id: "a", changes: { status: "In Stock", arrivedOf: 4 } },
      { id: "b", changes: { status: "In Stock", arrivedOf: 6 } },
    ]);
  });
  it("fills the parts in order and leaves the ones that got none", () => {
    expect(spreadArrived(line, 3)).toEqual([{ id: "a", changes: { status: "In Stock", arrivedQty: 3, arrivedOf: 4 } }]);
    expect(spreadArrived(line, 7)).toEqual([
      { id: "a", changes: { status: "In Stock", arrivedOf: 4 } },
      { id: "b", changes: { status: "In Stock", arrivedQty: 3, arrivedOf: 6 } },
    ]);
  });
  it("puts extras on the last part that orders", () => {
    expect(spreadArrived([...line, { id: "c", amount: 0 }], 12).map((e) => e.changes.arrivedQty)).toEqual([undefined, 8, undefined]);
  });
  it("keeps a part whose amount is on another one waiting until all came", () => {
    const typed = [{ id: "a", amount: 10 }, { id: "b", amount: 0 }];
    expect(spreadArrived(typed, 6).map((e) => e.id)).toEqual(["a"]);
    expect(spreadArrived(typed, 10).map((e) => e.id)).toEqual(["a", "b"]);
  });
  it("a cart's lines, each with what came of it: one done, one keeps the rest on its way", () => {
    const came = new Map([["a", 4], ["b", 2]]);
    expect(line.flatMap((l) => spreadArrived([l], came.get(l.id)!))).toEqual([
      { id: "a", changes: { status: "In Stock", arrivedOf: 4 } },
      { id: "b", changes: { status: "In Stock", arrivedQty: 2, arrivedOf: 6 } },
    ]);
  });
  it("nothing came: nothing changes", () => expect(spreadArrived(line, 0)).toEqual([]));
});
