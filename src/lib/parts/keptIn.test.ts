import { describe, expect, it } from "vitest";
import { planPartUpdate, type Saved } from "./changes";
import { homeOf, organiseState, type Organised } from "./keptIn";

const part = (more: Record<string, unknown> = {}) =>
  ({ classification: "inhouse", quantity: 1, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, inRobot: 0, postDone: 0, overriddenFields: [], fabricators: {}, ...more }) as unknown as Saved & Organised;
const next = (qa = false) => [{ machine: "cnc", done: 0, qa, qaDone: false }];

describe("where a made part is kept", () => {
  it("knows the place each status belongs in", () => {
    const home = (more: Record<string, unknown>) => homeOf(part(more));
    expect(home({})).toBeNull();
    expect(home({ designState: "In Process 1" })).toBeNull();
    expect(home({ designState: "Reproduction" })).toBeNull();
    expect(home({ designState: "Post Processing" })).toBe("pp");
    expect(home({ designState: "Ready for QA" })).toBe("qa");
    expect(home({ designState: "In Stock" })).toBe("drawer");
    expect(home({ designState: null, doneProcess1: 1, addedProcesses: next() })).toBe("machining");
    expect(home({ designState: null, doneProcess1: 1, addedProcesses: next(true) })).toBe("qa");
    // Bought, printed, or in the robot: not the shop's to put away.
    expect(home({ classification: "cots", designState: "In Stock" })).toBeNull();
    expect(home({ process1: "3d-bambu", designState: "In Stock" })).toBeNull();
    expect(home({ designState: "In Stock", inRobot: 1 })).toBeNull();
  });

  it("asks again when the part moves on, and forgets when it's back on a machine", () => {
    const qa = part({ designState: "Ready for QA", keptIn: "qa" });
    expect(organiseState(qa)).toBe("away");
    const stock = { ...qa, ...planPartUpdate(qa, { qa: "approve" }, "ui").set };
    expect([stock.keptIn, organiseState(stock)]).toEqual(["qa", "todo"]);
    expect(planPartUpdate(qa, { status: "Reproduction" }, "ui").set.keptIn).toBeNull();
    // On the shelf since before To organise: not asked about.
    expect(organiseState(part({ designState: "In Stock", fabFinishedAt: "2026-12-01T10:00:00Z" }))).toBeNull();
    expect(organiseState(part({ designState: "In Stock", fabFinishedAt: "2026-12-27T10:00:00Z" }))).toBe("todo");
  });
});
