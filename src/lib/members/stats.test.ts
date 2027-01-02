import { describe, expect, it } from "vitest";
import type { StatusInput } from "@/lib/status";
import { madeAt, statsOf, WEEKS, type MemberBatch } from "./stats";

const part = (over: Partial<StatusInput> = {}): StatusInput => ({ classification: "inhouse", quantity: 4, designState: "In Process 1", process1: "cnc", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, ...over });
const now = new Date("2027-01-02T12:00:00Z");
const batch = (over: Partial<MemberBatch> = {}): MemberBatch => ({ id: "b", robotId: "r", madeBy: "Noa", machine: "cnc", stock: "6mm", at: new Date("2026-12-31T12:00:00Z"), finished: null, parts: [], ...over });
const none = { steps: 0, qa: 0, released: 0 };

describe("madeAt", () => {
  it("counts the pieces made so far, and all of a part that went on", () => {
    expect(madeAt(part({ doneProcess1: 2 }), "cnc")).toBe(2);
    expect(madeAt(part(), "cnc")).toBe(0);
    expect(madeAt(part({ designState: null, doneProcess1: 4, addedProcesses: [{ machine: "lathe", done: 1 } as never] }), "cnc")).toBe(4);
  });
});

describe("statsOf", () => {
  it("takes a finished batch's own count and an open one's parts", () => {
    const s = statsOf([batch({ finished: { at: new Date("2027-01-01T10:00:00Z"), pieces: 7 } }), batch({ id: "c", machine: "lathe", parts: [part({ process1: "lathe", doneProcess1: 1 })] })], none, now);
    expect(s.made).toBe(8);
    expect(s.batches).toBe(1);
    expect(s.machines).toEqual([{ id: "cnc", pieces: 7 }, { id: "lathe", pieces: 1 }]);
    expect(s.weeks[WEEKS - 1]).toBe(8);
    expect(s.recent.map((r) => r.id)).toEqual(["b", "c"]);
  });
  it("leaves work older than the chart out of it, not out of the total", () => {
    const s = statsOf([batch({ finished: { at: new Date("2026-05-01T10:00:00Z"), pieces: 3 } })], none, now);
    expect(s.made).toBe(3);
    expect(s.weeks.every((n) => n === 0)).toBe(true);
  });
});
