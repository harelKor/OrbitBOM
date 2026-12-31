import { describe, expect, it } from "vitest";
import { nextSteps, type StepRights } from "./nextStep";

const part = (more: Record<string, unknown> = {}) =>
  ({ classification: "inhouse", quantity: 4, designState: "Released", material: "3mm 6061-T6", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, inRobot: 0, postDone: 0, keptIn: null, ...more }) as unknown as Parameters<typeof nextSteps>[0];
const BUILD: StepRights = { work: true, make: true, review: false, playing: false };
const CAD: StepRights = { work: true, make: false, review: true, playing: false };
const NONE: StepRights = { work: false, make: false, review: false, playing: false };
const kinds = (more: Record<string, unknown>, can = BUILD, tone: Parameters<typeof nextSteps>[1] = "right", batch: { waiting: number } | null = null) => nextSteps(part(more), tone, can, batch).map((s) => s.kind);

describe("a scanned sticker's next step", () => {
  it("offers nothing unless the sticker is still the right shape", () => {
    expect(kinds({}, BUILD, "old")).toEqual([]);
    expect(kinds({}, BUILD, "gone")).toEqual([]);
    expect(kinds({}, BUILD, "unknown")).toEqual([]);
    expect(kinds({}, BUILD, "check")).toEqual(["take"]);
  });

  it("is I'm on it before any counting, also on what QA sent back", () => {
    expect(nextSteps(part(), "right", BUILD)).toEqual([{ kind: "take", bare: false }]);
    expect(nextSteps(part({ material: null }), "right", BUILD)).toEqual([{ kind: "take", bare: true }]);
    for (const designState of ["Gcoded", "Reproduction", "Secondary Production"]) expect(kinds({ designState })[0]).toBe("take");
    expect(kinds({ designState: "Reproduction", doneProcess1: 3 })[0]).toBe("take"); // 3 of 4 good
    // Its batch: nobody on it, then somebody making the other parts, so this one is next.
    expect(kinds({}, BUILD, "right", { waiting: 2 })).toEqual(["take"]);
    expect(kinds({}, BUILD, "right", { waiting: 0 })).toEqual(["addOne", "allMade"]);
    expect(kinds({ designState: "Reproduction", doneProcess1: 3 }, BUILD, "right", { waiting: 0 })[0]).toBe("addOne");
  });

  it("counts pieces at the machine, All made only while more than one is left", () => {
    expect(kinds({ designState: "In Process 1" })).toEqual(["addOne", "allMade"]);
    expect(nextSteps(part({ designState: "In Process 1", doneProcess1: 1 }), "right", BUILD)[1]).toEqual({ kind: "allMade", left: 3 });
    expect(kinds({ designState: "In Process 1", doneProcess1: 3 })).toEqual(["addOne"]);
    // CAD doesn't work parts through the shop; a member with no team does nothing.
    expect(kinds({}, CAD)).toEqual([]);
    expect(kinds({}, NONE)).toEqual([]);
    expect(kinds({ designState: "Reproduction" }, CAD)).toEqual([]);
    // A factory's or a printer's part isn't counted here.
    expect(kinds({ process1: "zivudim" })).toEqual([]);
    expect(kinds({ process1: "3d-bambu" })).toEqual([]);
  });

  it("moves a made part held at its machine on to QA, or P-P first", () => {
    expect(kinds({ designState: null, doneProcess1: 4, qaHeld: true })).toEqual(["toQa", "toPost"]);
    expect(kinds({ designState: null, doneProcess1: 4, qaHeld: true }, CAD)).toEqual([]);
  });

  it("finishes Post Processing, and asks for the P-P Box when it isn't there", () => {
    expect(kinds({ designState: "Post Processing", keptIn: "pp" })).toEqual(["postDone"]);
    expect(nextSteps(part({ designState: "Post Processing" }), "right", BUILD)).toEqual([{ kind: "postDone" }, { kind: "putAway", place: "pp" }]);
  });

  it("opens QA for who approves it; the rest put it in the QA Drawer", () => {
    expect(kinds({ designState: "Ready for QA" }, CAD)).toEqual(["qa", "putAway"]);
    expect(kinds({ designState: "Ready for QA", keptIn: "qa" }, CAD)).toEqual(["qa"]);
    expect(kinds({ designState: "Ready for QA" }, BUILD)).toEqual(["putAway"]);
    expect(kinds({ designState: "Ready for QA" }, NONE)).toEqual([]);
  });

  it("puts a made part in its drawer, and a broken one in a playing robot gets This broke", () => {
    expect(nextSteps(part({ designState: "In Stock", keptIn: "qa" }), "right", BUILD)).toEqual([{ kind: "putAway", place: "drawer" }]);
    expect(kinds({ designState: "In Stock", keptIn: "drawer" })).toEqual([]);
    expect(kinds({ designState: "In Stock", inRobot: 2 }, { ...BUILD, playing: true })).toEqual(["broke"]);
    expect(kinds({ designState: "In Stock", inRobot: 2, keptIn: "drawer" })).toEqual([]);
  });
});
