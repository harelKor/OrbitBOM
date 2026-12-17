import { describe, expect, it } from "vitest";
import type { StatusInput } from "@/lib/status";
import { approveBlocker, checkedItems, checkedMachines, checklist, qaStage, ruleMatches, type QaContext, type TemplateLine } from "./checklist";

const made = (over: Partial<StatusInput> = {}): StatusInput => ({
  classification: "inhouse",
  quantity: 2,
  designState: null,
  process1: "laser",
  doneProcess1: 2,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  ...over,
});

const ctx = (over: Partial<QaContext> = {}): QaContext => ({ cots: false, machines: ["laser"], category: "aluminum-plates", group: "consumables", ...over });

describe("QA rules", () => {
  it("matches every set field, any value of one", () => {
    expect(ruleMatches({}, ctx())).toBe(true);
    expect(ruleMatches({ type: "made" }, ctx())).toBe(true);
    expect(ruleMatches({ type: "cots" }, ctx())).toBe(false);
    expect(ruleMatches({ machines: ["cnc", "laser"] }, ctx())).toBe(true);
    expect(ruleMatches({ machines: ["cnc"] }, ctx())).toBe(false);
    expect(ruleMatches({ groups: ["consumables"] }, ctx())).toBe(true);
    expect(ruleMatches({ categories: ["polycarbonate"] }, ctx())).toBe(false);
    expect(ruleMatches({ groups: ["cots"], categories: ["aluminum-plates"] }, ctx())).toBe(true);
    expect(ruleMatches({ machines: ["laser"], categories: ["polycarbonate"] }, ctx())).toBe(false);
    expect(ruleMatches({ categories: ["bearings"] }, ctx({ category: null, group: null }))).toBe(false);
  });

  it("checks the machines before a mid-way QA, and all of them at the last", () => {
    const mid = made({ addedProcesses: [{ machine: "bending", done: 0, qa: true, qaDone: false }] });
    expect(qaStage(mid)).toBe("before P2");
    expect(checkedMachines(mid)).toEqual(["laser"]);
    const last = made({ addedProcesses: [{ machine: "bending", done: 2, qa: true, qaDone: true }] });
    expect(qaStage(last)).toBe("final");
    expect(checkedMachines(last)).toEqual(["laser", "bending"]);
    expect(qaStage(made({ classification: "cots", process1: null }))).toBe("bought");
  });
});

describe("a part's checklist", () => {
  const team: TemplateLine[] = [
    { id: "a", text: "Deburred", measure: false, rule: { type: "made" } },
    { id: "b", text: "Bend 90°", measure: false, rule: { machines: ["bending"] } },
    { id: "c", text: "Right part number", measure: false, rule: { type: "cots" } },
  ];
  it("takes the team's lines its rules pick, then its own, then the drawing's at the last QA", () => {
    const lines = checklist({ ctx: ctx(), stage: "final", team, own: [{ id: "x", text: "Slot fits the hex", measure: false }], drawing: [{ id: "d1", text: "Ø22" }] });
    expect(lines.map((l) => l.key)).toEqual(["t:a", "p:x", "d:d1"]);
    expect(lines[2]).toMatchObject({ measure: true, nominal: "Ø22", from: "drawing" });
    expect(checklist({ ctx: ctx(), stage: "before P2", team, own: [], drawing: [{ id: "d1", text: "Ø22" }] }).map((l) => l.key)).toEqual(["t:a"]);
  });

  it("approves only when every line passed and each size is typed", () => {
    const lines = checklist({ ctx: ctx(), stage: "final", team, own: [], drawing: [{ id: "d1", text: "120" }] });
    expect(approveBlocker(lines, {})).toBe('"Deburred" isn\'t ticked as passed.');
    expect(approveBlocker(lines, { "t:a": { pass: true }, "d:d1": { pass: true } })).toBe('Type what "120" measured.');
    expect(approveBlocker(lines, { "t:a": { pass: true }, "d:d1": { pass: true, value: "119.9" } })).toBeNull();
    expect(approveBlocker([], {})).toBeNull();
    expect(checkedItems(lines, { "t:a": { pass: true }, "d:d1": { pass: false, value: " 118 " } })).toEqual([
      { key: "t:a", text: "Deburred", pass: true },
      { key: "d:d1", text: "120", measure: true, nominal: "120", pass: false, value: "118" },
    ]);
  });
});
