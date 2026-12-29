import { describe, expect, it } from "vitest";
import { COTS_STATUSES } from "@/config/cots";
import { STATUSES } from "@/config/statuses";
import { computeStatus, type StatusInput } from "@/lib/status";
import { statusFilter } from "./statusFilter";

const part = (p: Partial<StatusInput>): StatusInput => ({ classification: "inhouse", quantity: 2, designState: null, process1: "cnc", doneProcess1: 0, addedProcesses: [], qaHeld: false, cotsQa: false, ...p });

describe("find_parts' status", () => {
  it("knows every status a part can have", () => {
    for (const s of [...STATUSES, ...COTS_STATUSES]) expect(statusFilter(s.name), s.name).not.toBeNull();
    const added = [{ machine: "lathe", done: 0, qa: false }];
    for (const s of STATUSES) for (const p of [part({ designState: s.name }), part({ designState: s.name, addedProcesses: added })]) expect(statusFilter(computeStatus(p))!(p), s.name).toBe(true);
    for (const s of COTS_STATUSES) expect(statusFilter(s.name)!(part({ classification: "cots", designState: s.name })), s.name).toBe(true);
  });

  it("takes the name as the site shows it, in any case", () => {
    const qa = part({ doneProcess1: 2 });
    for (const name of ["Ready for QA", "Ready QA", " ready qa "]) expect(statusFilter(name)!(qa), name).toBe(true);
    expect(statusFilter("Released")!(qa)).toBe(false);
  });

  it("takes a numbered process and In Robot", () => {
    const at = (n: number) => part({ doneProcess1: 2, addedProcesses: Array.from({ length: 3 }, (_, i) => ({ machine: "lathe", done: i + 2 < n ? 2 : 0, qa: false })) });
    expect(statusFilter("released p3")!(at(3))).toBe(true);
    expect(statusFilter("Released P3")!(at(2))).toBe(false);
    const inRobot = part({ designState: "In Stock", doneProcess1: 0, inRobot: 2 });
    expect(statusFilter("In Robot")!(inRobot)).toBe(true);
    expect(statusFilter("In Robot")!({ ...inRobot, inRobot: 1 })).toBe(false);
  });

  it("refuses a name that is no status", () => {
    for (const name of ["Done", "", "Released P", "In Process 1000"]) expect(statusFilter(name), name).toBeNull();
  });
});
