import { describe, expect, it } from "vitest";
import type { Priority } from "@/config/priorities";
import { batchNeed, batchWaiting, sortBatches } from "./fab";

const batch = (id: string, priority: Priority, day: number) => ({ id, priority, createdAt: `2027-02-${String(day).padStart(2, "0")}T08:00:00.000Z` });

describe("sortBatches", () => {
  const ids = (list: ReturnType<typeof batch>[]) => sortBatches(list).map((b) => b.id);

  it("goes High, Mid, no priority, Low", () => {
    expect(ids([batch("low", "low", 1), batch("none", "normal", 1), batch("high", "critical", 9), batch("mid", "high", 5)])).toEqual(["high", "mid", "none", "low"]);
  });
  it("puts the oldest first within a priority", () => {
    expect(ids([batch("new", "normal", 12), batch("old", "normal", 2), batch("urgent new", "critical", 14), batch("urgent old", "critical", 13)])).toEqual(["urgent old", "urgent new", "old", "new"]);
  });
  it("puts what assembly waits for between the priority and the age", () => {
    const need = (lastFor: number, steps: number, first: number) => ({ lastFor, steps, first });
    const list = [
      { ...batch("old", "normal", 1) },
      { ...batch("most steps", "normal", 5), need: need(0, 4, 9) },
      { ...batch("frees one", "normal", 6), need: need(1, 1, 9) },
      { ...batch("earliest", "normal", 7), need: need(1, 1, 2) },
      { ...batch("low", "low", 1), need: need(5, 5, 0) },
    ];
    expect(ids(list)).toEqual(["earliest", "frees one", "most steps", "old", "low"]);
  });
  it("adds up a batch's parts", () => {
    const blocking = new Map([["a", { lastFor: 1, steps: 2, first: 5 }], ["b", { lastFor: 0, steps: 1, first: 3 }]]);
    expect(batchNeed(["a", "b", "c"], blocking)).toEqual({ lastFor: 1, steps: 3, first: 3 });
    expect(batchNeed(["c"], blocking)).toBeNull();
  });
  it("leaves the list it was given as it is, and ties always in the same order", () => {
    const list = [batch("b", "normal", 1), batch("a", "normal", 1)];
    expect(ids(list)).toEqual(["a", "b"]);
    expect(list.map((b) => b.id)).toEqual(["b", "a"]);
  });
});

describe("batchWaiting", () => {
  const part = (designState: string | null, more: object = {}) => ({
    classification: "inhouse" as const,
    quantity: 2,
    designState,
    process1: "cnc" as string | null,
    addedProcesses: [] as { machine: string; done: number; qa: boolean; qaDone?: boolean }[],
    doneProcess1: 0,
    qaHeld: false,
    cotsQa: false,
    ...more,
  });
  const count = (...members: ReturnType<typeof part>[]) => batchWaiting("cnc", members).length;

  it("waits while Released, and still once its G-code is uploaded", () => {
    expect(count(part("Released"), part("Released"))).toBe(2);
    expect(count(part("Gcoded"), part("Gcoded"))).toBe(2);
  });
  it("is started once one part is being made or is made", () => {
    expect(count(part("Released"), part("In Process 1"))).toBe(0);
    expect(count(part("Released"), part(null, { doneProcess1: 1 }))).toBe(0);
    expect(count(part("Released"), part("Ready for QA"))).toBe(0);
    expect(count(part("In Stock"))).toBe(0);
  });
  it("waits again for the parts QA sent back", () => {
    expect(count(part("In Stock"), part("Reproduction"))).toBe(1);
    expect(count(part("Ready for QA"), part("Secondary Production"))).toBe(1);
  });
  it("leaves out parts not released yet", () => {
    expect(count(part("Released"), part("Not Started"))).toBe(1);
  });
  it("goes by the machine a part is at now", () => {
    const next = [{ machine: "cnc", done: 0, qa: true, qaDone: true }];
    // Laser done and approved: waiting in its CNC batch, finished with in its laser one.
    const p = part(null, { process1: "laser", doneProcess1: 2, addedProcesses: next });
    expect(batchWaiting("cnc", [p])).toHaveLength(1);
    expect(batchWaiting("laser", [p])).toHaveLength(0);
    expect(batchWaiting("laser", [p, part("Released", { process1: "laser" })])).toHaveLength(0);
    expect(batchWaiting(null, [p])).toHaveLength(0);
  });
});
