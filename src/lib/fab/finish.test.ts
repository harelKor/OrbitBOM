import { describe, expect, it } from "vitest";
import { finishChanges } from "./finish";
import { planPartUpdate, type PartRow } from "@/lib/parts/changes";
import { computeStatus, partStatusLabel, type StatusInput } from "@/lib/status";

const proc = (machine: string, over = {}) => ({ machine, done: 0, qa: false, qaDone: false, ...over });
const base: StatusInput = { classification: "inhouse", quantity: 4, designState: "In Process 1", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false };
const after = (p: StatusInput, machine: string, to: "next" | "post") => {
  const c = finishChanges(p, machine, to);
  return c && ({ ...p, ...planPartUpdate({ postDone: 0, overriddenFields: [], fabricators: {}, ...p } as unknown as PartRow, c, "ui").set } as StatusInput);
};

describe("finishChanges", () => {
  it("counts every piece and sends a last machine's part to QA", () => {
    for (const p of [base, { ...base, designState: null, doneProcess1: 3 }, { ...base, designState: null, doneProcess1: 4, qaHeld: true }]) expect(computeStatus(after(p, "laser", "next")!)).toBe("Ready for QA");
  });
  it("sends it to the next machine", () => {
    const p = after({ ...base, addedProcesses: [proc("countersunk")] }, "laser", "next")!;
    expect(partStatusLabel(p)).toBe("Released P2");
    expect(partStatusLabel(after(p, "countersunk", "next")!)).toBe("Ready for QA");
  });
  it("stops at CAD's QA between machines, even when it was held", () => {
    const p = { ...base, addedProcesses: [proc("cnc", { qa: true })] };
    expect(computeStatus(after(p, "laser", "next")!)).toBe("Ready for QA");
    expect(computeStatus(after({ ...p, designState: null, doneProcess1: 4, qaHeld: true }, "laser", "next")!)).toBe("Ready for QA");
  });
  it("goes to Post Processing when asked", () => {
    expect(computeStatus(after({ ...base, designState: null, doneProcess1: 4, qaHeld: true }, "laser", "post")!)).toBe("Post Processing");
  });
  it("changes nothing for a part that isn't at that machine", () => {
    expect(finishChanges(base, "cnc", "next")).toBeNull();
    expect(finishChanges({ ...base, designState: "Ready for QA" }, "laser", "next")).toBeNull();
    expect(finishChanges({ ...base, designState: null, doneProcess1: 4, addedProcesses: [proc("cnc", { qa: true })] }, "laser", "next")).toBeNull();
    expect(finishChanges({ ...base, designState: "Post Processing" }, "laser", "next")).toBeNull();
  });
});
