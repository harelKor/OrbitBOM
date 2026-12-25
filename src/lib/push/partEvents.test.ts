import { describe, expect, it } from "vitest";
import { partEvents, type PartEventRow } from "./partEvents";

const made = (p: Partial<PartEventRow> = {}): PartEventRow => ({
  id: "p1",
  systemId: "s1",
  robotId: null,
  displayName: "Plate",
  onshapeName: null,
  classification: "inhouse",
  quantity: 2,
  designState: "Released",
  process1: "CNC",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  ...p,
});
const cots = (designState: string, p: Partial<PartEventRow> = {}) => made({ classification: "cots", process1: null, designState, ...p });

describe("part events for Web Push", () => {
  it("sees a made part reach Ready for QA once", () => {
    expect(partEvents(made({ doneProcess1: 1 }), made({ doneProcess1: 2 }))).toEqual([{ kind: "qa", partId: "p1", systemId: "s1", robotId: null, name: "Plate" }]);
    // Already waiting: nothing new.
    expect(partEvents(made({ doneProcess1: 2 }), made({ doneProcess1: 2 }))).toEqual([]);
    // Held at its process ("Move to QA?" No): not yet.
    expect(partEvents(made({ doneProcess1: 1 }), made({ doneProcess1: 2, qaHeld: true }))).toEqual([]);
  });

  it("sees an order arrive, and a bought part waiting for QA", () => {
    expect(partEvents(cots("In Route"), cots("Arrived")).map((e) => e.kind)).toEqual(["arrived"]);
    expect(partEvents(cots("In Order List"), cots("In Stock", { cotsQa: true })).map((e) => e.kind)).toEqual(["qa", "arrived"]);
    // Counted from the shelf, or already here: nothing arrived.
    expect(partEvents(cots("In Route"), cots("In Stock"), { counted: true })).toEqual([]);
    expect(partEvents(cots("Arrived"), cots("In Stock"))).toEqual([]);
    // Not ordered yet.
    expect(partEvents(cots("Released"), cots("In Stock"))).toEqual([]);
  });

  it("names a part with no name", () => {
    expect(partEvents(cots("In Route", { displayName: null }), cots("Arrived", { displayName: null }))[0].name).toBe("Unnamed part");
  });
});

describe("parts back from QA", () => {
  it("tells of a part sent from Ready for QA to be made or fixed again, not of one moved there otherwise", () => {
    const waiting = made({ doneProcess1: 2 });
    expect(partEvents(waiting, made({ doneProcess1: 0, designState: "Reproduction" }))).toEqual([{ kind: "back", partId: "p1", systemId: "s1", robotId: null, name: "Plate" }]);
    expect(partEvents(made({ doneProcess1: 1 }), made({ doneProcess1: 0, designState: "Reproduction" }))).toEqual([]);
  });
});
