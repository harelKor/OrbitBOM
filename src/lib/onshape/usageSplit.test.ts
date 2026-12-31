import { describe, expect, it } from "vitest";
import { OTHER_FLOW, flowLabel, monthStart, splitMonth } from "./usageSplit";

const rows = [
  { memberId: "a", name: "Ana", flow: "check-bom", calls: 30 },
  { memberId: "a", name: "Ana", flow: "bom-release", calls: 5 },
  { memberId: "b", name: "Ben", flow: "files", calls: 12 },
  { memberId: "b", name: "Ben", flow: "flat-pattern", calls: 3 },
  { memberId: "c", name: null, flow: "something-new", calls: 2 },
];

describe("splitMonth", () => {
  it("adds a month's flows into Profile's lines, biggest first, and keeps what isn't split", () => {
    const s = splitMonth(rows, 60, { id: "a", everyone: true });
    expect(s.flows).toEqual([
      { label: "Update BOM", calls: 35 },
      { label: "Files and exports", calls: 15 },
      { label: OTHER_FLOW, calls: 2 },
    ]);
    expect(s.members).toEqual([
      { id: "a", name: "Ana", calls: 35, you: true },
      { id: "b", name: "Ben", calls: 15, you: false },
      { id: "c", name: null, calls: 2, you: false },
    ]);
    expect(s.total).toBe(60);
    expect(s.unsplit).toBe(8);
  });

  it("shows a member who isn't an admin only their own line", () => {
    expect(splitMonth(rows, 52, { id: "b", everyone: false }).members).toEqual([{ id: "b", name: "Ben", calls: 15, you: true }]);
    expect(splitMonth(rows, 52, { id: "z", everyone: false }).members).toEqual([]);
  });

  it("never says less than nothing is unsplit", () => {
    expect(splitMonth(rows, 10, { id: "a", everyone: true }).unsplit).toBe(0);
  });
});

describe("flowLabel and monthStart", () => {
  it("names unnamed flows Other and finds the month's first day", () => {
    expect(flowLabel("other")).toBe(OTHER_FLOW);
    expect(flowLabel("check-cad")).toBe("Update CAD");
    expect(monthStart("2026-12-31")).toBe("2026-12-01");
  });
});
