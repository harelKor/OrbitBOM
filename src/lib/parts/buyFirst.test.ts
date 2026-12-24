import { describe, expect, it } from "vitest";
import { computeStatus } from "@/lib/status";
import { buyMaterialFirst } from "./buyFirst";
import { planPartUpdate } from "./changes";

type Row = Parameters<typeof planPartUpdate>[0];
const part = (over: Partial<Row> = {}) =>
  ({ classification: "inhouse", quantity: 2, process1: "lathe", addedProcesses: [], designState: null, doneProcess1: 0, postDone: 0, qaHeld: false, cotsQa: false, stockCount: 0, orderQty: null, inRobot: 0, assemblySentAt: null, fabricators: {}, overriddenFields: [], ...over }) as unknown as Row;

describe("a part whose material has to be ordered", () => {
  it("is COTS first, its own processes one place later, and orders none itself", () => {
    const row = part({ addedProcesses: [{ machine: "tap", done: 0, qa: true, qaDone: false }] });
    const { set } = planPartUpdate(row, buyMaterialFirst(row)!, "ui");
    expect(set.process1).toBe("cots");
    expect(set.addedProcesses?.map((p) => [p.machine, p.qa])).toEqual([["lathe", false], ["tap", true]]);
    expect(set.orderQty).toBe(0);
  });
  it("taken from the shelf, goes on to its own first process", () => {
    const row = part({ designState: "Released" });
    const bought = { ...row, ...planPartUpdate(row, buyMaterialFirst(row)!, "ui").set } as Row;
    const now = { ...bought, ...planPartUpdate(bought, { status: "In Stock", fromShelfPrompt: true }, "ui").set } as Row;
    expect(computeStatus(now)).toBe("Released P2+");
  });
  it("with no process yet is only COTS", () => {
    expect(buyMaterialFirst(part({ process1: null }))).toEqual({ process1: "cots", orderQty: 0 });
  });
  it("is left alone when it's COTS first already, at a factory, or being made", () => {
    expect(buyMaterialFirst(part({ process1: "cots" }))).toBeNull();
    expect(buyMaterialFirst(part({ classification: "external" }))).toBeNull();
    expect(buyMaterialFirst(part({ doneProcess1: 1 }))).toBeNull();
    expect(buyMaterialFirst(part({ designState: "Gcoded" }))).toBeNull();
  });
});
