import { describe, expect, it } from "vitest";
import type { Saved } from "@/lib/parts/changes";
import { planPartUpdate } from "@/lib/parts/changes";
import { computeStatus, orderStatus } from "@/lib/status";
import { fabCounts, fabStage } from "@/lib/fab";
import { piecesToMake, planQaFail, qaFailDenied, qaFailReason, qaPieces } from "./fail";

const part = (over: Partial<Saved> = {}): Saved => ({
  displayName: "Plate", partNumber: null, classification: "inhouse", description: null, material: "3mm", quantity: 10, process1: "laser", addedProcesses: [],
  designState: null, doneProcess1: 10, postDone: 0, qaHeld: false, cotsQa: false, priority: "normal", deadline: null, designerName: null, fabricators: {}, note: null,
  estMinutes: null, actualMinutes: null, drawingUrl: null, inventoryItemId: null, cotsLinks: [], unitPrice: null, cotsCategory: null, stockCount: 0, cotsSentBack: null,
  cotsDeliveryDate: null, orderName: null, orderMerge: null, orderQty: null, assemblySentAt: null, inRobot: 0, spareQty: 0, overriddenFields: [], ...over,
});
const fail = (p: Saved, outcome: Parameters<typeof planQaFail>[1], n: number): Saved => ({ ...p, ...planQaFail(p, outcome, n, "QA: cracked").set });
const does = (p: Saved, changes: Parameters<typeof planPartUpdate>[1]): Saved => ({ ...p, ...planPartUpdate(p, changes, "ui").set });

describe("some of a made part's pieces failed QA", () => {
  it("keeps the good ones counted, and the shop makes the rest", () => {
    let p = fail(part({ postDone: 10 }), "Reproduction", 3);
    expect(p).toMatchObject({ doneProcess1: 7, postDone: 7 });
    expect(computeStatus(p)).toBe("Reproduction");
    expect(fabStage(p)).toBe("ready");
    expect(fabCounts(p)).toMatchObject({ made: 7, addOne: { add: { doneProcess1: 1 } } });
    // Batched and started: still 7 done.
    p = does(p, { status: "In Process 1", atProcess: true });
    expect(p.doneProcess1).toBe(7);
    expect(computeStatus(p)).toBe("In Process 1");
    for (let i = 0; i < 3; i++) p = does(p, { add: { doneProcess1: 1 } });
    expect(computeStatus(p)).toBe("Ready for QA");
  });
  it("sends the failed ones through every process checked, not the ones after", () => {
    const two = part({ addedProcesses: [{ machine: "cnc", done: 10, qa: false, qaDone: true }] });
    expect(fail(two, "Reproduction", 4)).toMatchObject({ doneProcess1: 6, addedProcesses: [{ done: 6 }] });
    const mid = part({ addedProcesses: [{ machine: "cnc", done: 0, qa: true, qaDone: false }] });
    let p = fail(mid, "Reproduction", 4);
    expect(p).toMatchObject({ doneProcess1: 6, addedProcesses: [{ done: 0, qaDone: false }] });
    p = does(p, { doneProcess1: 10 });
    expect(computeStatus(p)).toBe("Ready for QA"); // the QA before the CNC, again
  });
  it("sends a factory's part to the factory again", () => {
    let p = fail(part({ process1: "zivudim", designState: "Ready for QA", doneProcess1: 0 }), "Reproduction", 2);
    expect(computeStatus(p)).toBe("Released");
    p = does(p, { status: "In Factory" });
    expect(computeStatus(p)).toBe("In Factory");
    expect(p.doneProcess1).toBe(8);
    p = does(p, { status: "Ready for QA" });
    expect(computeStatus(p)).toBe("Ready for QA");
  });
});

// Harel, 2026-12-25: the good pieces survive every pick on the way, and only the failed ones are made.
describe("making the failed pieces", () => {
  it("keeps the good ones through Gcoded, In Process and Released", () => {
    let p = fail(part(), "Reproduction", 3);
    for (const status of ["Gcoded", "In Process 1", "Released", "In Process 1"]) {
      p = does(p, { status, atProcess: true });
      expect(p.doneProcess1).toBe(7);
    }
  });
  it("asks for the failed ones only, the same number while they're counted in", () => {
    let p = fail(part(), "Reproduction", 3);
    const last = { failed: 3 };
    expect(piecesToMake(p, last)).toBe(3);
    for (let i = 0; i < 3; i++) expect(piecesToMake((p = does(p, { add: { doneProcess1: 1 } })), last)).toBe(3);
    // Started over by hand, or released at more: what is missing.
    expect(piecesToMake(does(fail(part(), "Reproduction", 3), { status: "Reproduction" }), last)).toBe(3 + 7);
    expect(piecesToMake({ ...fail(part(), "Reproduction", 3), quantity: 12 }, last)).toBe(5);
    expect(piecesToMake(part({ doneProcess1: 4 }), null)).toBe(10);
    // More of a finished part: the rest, the same number while they're counted in.
    const more = (doneProcess1: number) => ({ ...part({ designState: "Released", doneProcess1 }), releasedSnapshot: { quantity: 10, madeBefore: 7 } });
    expect([more(7), more(8), more(10)].map((p) => piecesToMake(p, null))).toEqual([3, 3, 3]);
  });
});

describe("all of a made part's pieces failed QA", () => {
  it("starts again from zero, its QAs too", () => {
    const p = fail(part({ addedProcesses: [{ machine: "cnc", done: 10, qa: true, qaDone: true }] }), "Reproduction", 10);
    expect(p).toMatchObject({ designState: "Reproduction", doneProcess1: 0, addedProcesses: [{ done: 0, qaDone: false }] });
  });
  it("Secondary Production at a factory or printer waits for CAD to release it", () => {
    for (const process1 of ["zivudim", "3d-bambu"]) expect(computeStatus(fail(part({ process1, designState: "Ready for QA", doneProcess1: 0 }), "Secondary Production", 10))).toBe("Not Started");
  });
});

describe("a bought part failed QA", () => {
  const bought = part({ classification: "cots", process1: null, doneProcess1: 0, designState: "In Stock", cotsQa: true, note: "Blue" });
  it("orders the failed ones again with the reason", () => {
    expect(qaPieces(bought)).toEqual({ count: 10, failed: 10, again: "order" });
    expect(qaPieces({ ...bought, orderQty: 6 })).toEqual({ count: 10, failed: 6, again: "order" });
    expect(fail(bought, "In Order List", 3)).toMatchObject({ designState: "In Order List", cotsQa: false, orderQty: 3, note: "Blue\n\nQA: cracked" });
  });
  it("bought as Process 1: ordered again at its arrival QA, only machined again later", () => {
    const p1 = part({ process1: "cots", orderQty: 0, addedProcesses: [{ machine: "cnc", done: 0, qa: false, qaDone: false }] });
    expect(qaPieces(p1)).toEqual({ count: 10, failed: 1, again: "order" });
    const again = fail(p1, "In Order List", 2);
    expect(orderStatus(again)).toBe("In Order List");
    expect(again.orderQty).toBe(2);
    const made = { ...p1, addedProcesses: [{ machine: "cnc", done: 10, qa: false, qaDone: true }] };
    expect(qaPieces(made).again).toBe("make");
    for (const n of [4, 10]) {
      const p = fail(made, "Reproduction", n);
      expect(p).toMatchObject({ doneProcess1: 10, addedProcesses: [{ done: 10 - n }] });
      expect(computeStatus(p)).toBe("Reproduction");
      expect(orderStatus(p)).toBe("In Stock");
    }
  });
});

it("refuses a number or an outcome that doesn't fit", () => {
  expect(qaFailDenied(part(), "Reproduction", 0)).toBeTruthy();
  expect(qaFailDenied(part(), "Reproduction", 11)).toBeTruthy();
  expect(qaFailDenied(part(), "Secondary Production", 3)).toBeTruthy();
  expect(qaFailDenied(part(), "In Order List", 3)).toBeTruthy();
  expect(qaFailDenied(part(), "Reproduction", 3)).toBeNull();
  expect(qaFailReason(3, 10, ["Right part"], "Cracked")).toBe("QA: 3 of 10 failed: Right part. Cracked");
});
