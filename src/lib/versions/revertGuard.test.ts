import { describe, expect, it } from "vitest";
import { harmText, revertHarms, type GuardPart } from "./revertGuard";

const part = (name: string, over: Partial<GuardPart> = {}): GuardPart => ({
  classification: "inhouse",
  quantity: 2,
  designState: "Not Started",
  process1: "CNC Router",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  removedFromCadAt: null,
  overriddenFields: [],
  displayName: null,
  onshapeName: name,
  partNumber: null,
  ...over,
});
const state = (quantity: number, change = "modified") => ({ change, snapshot: { quantity } });

describe("what going back a BOM version would do to parts in work", () => {
  it("leaves parts nobody has started free to move", () => {
    expect(revertHarms([{ part: part("Plate"), row: null }, { part: part("Spacer"), row: state(5) }])).toEqual([]);
  });

  it("finds a released part that would be taken away or recounted", () => {
    const released = { designState: "Released" };
    expect(revertHarms([{ part: part("Plate", released), row: null }])).toEqual(["Plate"]);
    expect(revertHarms([{ part: part("Arm", released), row: state(2, "removed") }])).toEqual(["Arm"]);
    expect(revertHarms([{ part: part("Spacer", released), row: state(4) }])).toEqual(["Spacer"]);
  });

  it("lets a released part move when its count and place stay", () => {
    const released = { designState: "Released" };
    expect(revertHarms([{ part: part("Plate", released), row: state(2) }])).toEqual([]);
    // Its quantity is the team's own, which a revert never touches.
    expect(revertHarms([{ part: part("Plate", { ...released, overriddenFields: ["quantity"] }), row: state(7) }])).toEqual([]);
    // Already out of the CAD: nothing changes for it.
    expect(revertHarms([{ part: part("Plate", { ...released, removedFromCadAt: new Date() }), row: null }])).toEqual([]);
  });

  it("says which version and which parts", () => {
    expect(harmText("V12", "V11", ["A"])).toBe("The BOM is on V12. Going back to V11 would remove or change the quantity of a released part: A.");
    expect(harmText("V12", "V11", ["A", "B", "C", "D"])).toContain("4 released parts: A, B, C…");
  });
});
