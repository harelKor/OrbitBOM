import { describe, expect, it } from "vitest";
import { waitingAtMachines, type WorkPart } from "./machineWork";

const part = (id: string, more: Partial<WorkPart> = {}): WorkPart => ({ id, robotId: "r", material: "3mm 6061-T6", classification: "inhouse", quantity: 2, designState: "Released", process1: "laser", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, ...more });
const cnc = (more = {}) => ({ machine: "cnc", done: 0, qa: false, qaDone: false, ...more });
const batch = (partIds: string[], more: { machine?: string | null; madeBy?: string | null } = {}) => ({ machine: "laser", madeBy: null, partIds, ...more });
const at = (machine: string, parts: number, robotId = "r") => ({ robotId, machine, parts });

describe("The parts waiting at each machine", () => {
  it("counts loose parts and batches nobody has", () => {
    expect(waitingAtMachines([part("a"), part("b"), part("c"), part("lathe", { process1: "lathe" }), part("other", { robotId: "q" })], [batch(["b", "c"])])).toEqual([at("laser", 3), at("lathe", 1), at("laser", 1, "q")]);
  });

  it("leaves out what somebody has, given or being made", () => {
    const parts = [part("given"), part("started", { designState: "In Process 1" }), part("next"), part("loose", { designState: "In Process 1" })];
    expect(waitingAtMachines(parts, [batch(["given"], { madeBy: "Noa" }), batch(["started", "next"])])).toEqual([]);
  });

  it("counts a part at its next machine, also while it is still in the batch of the one before", () => {
    const next = part("a", { doneProcess1: 2, designState: null, addedProcesses: [cnc()] });
    expect(waitingAtMachines([next], [batch(["a"], { madeBy: "Noa" })])).toEqual([at("cnc", 1)]);
    // Not while it waits for CAD's QA before that machine.
    expect(waitingAtMachines([{ ...next, addedProcesses: [cnc({ qa: true })] }], [])).toEqual([]);
  });

  it("counts what QA sent back, and nothing that can't be started", () => {
    const parts = [part("again", { designState: "Reproduction" }), part("bare", { material: null }), part("new", { designState: "Not Started" }), part("done", { designState: "In Stock" }), part("bought", { classification: "cots" }), part("printed", { process1: "3d-bambu" })];
    expect(waitingAtMachines(parts, [])).toEqual([at("laser", 1)]);
  });
});
