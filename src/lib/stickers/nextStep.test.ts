import { describe, expect, it } from "vitest";
import type { Organised } from "@/lib/parts/keptIn";
import { nextSteps, type StepRights } from "./nextStep";

const part = (more: Record<string, unknown> = {}) =>
  ({ classification: "inhouse", quantity: 4, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, inRobot: 0, postDone: 0, keptIn: null, ...more }) as unknown as Organised;
const BUILD: StepRights = { work: true, make: true, review: false, playing: false };
const CAD: StepRights = { work: true, make: false, review: true, playing: false };
const NONE: StepRights = { work: false, make: false, review: false, playing: false };
const kinds = (more: Record<string, unknown>, can = BUILD, tone: Parameters<typeof nextSteps>[1] = "right") => nextSteps(part(more), tone, can).map((s) => s.kind);

describe("a scanned sticker's next step", () => {
  it("offers nothing unless the sticker is still the right shape", () => {
    expect(kinds({}, BUILD, "old")).toEqual([]);
    expect(kinds({}, BUILD, "gone")).toEqual([]);
    expect(kinds({}, BUILD, "unknown")).toEqual([]);
    expect(kinds({}, BUILD, "check")).toEqual(["addOne", "allMade"]);
  });

  it("counts pieces at the machine, All made only while more than one is left", () => {
    expect(kinds({})).toEqual(["addOne", "allMade"]);
    expect(nextSteps(part({ designState: "In Process 1", doneProcess1: 1 }), "right", BUILD)[1]).toEqual({ kind: "allMade", left: 3 });
    expect(kinds({ designState: "In Process 1", doneProcess1: 3 })).toEqual(["addOne"]);
    // CAD doesn't work parts through the shop; a member with no team does nothing.
    expect(kinds({}, CAD)).toEqual([]);
    expect(kinds({}, NONE)).toEqual([]);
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
