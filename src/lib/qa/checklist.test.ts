import { describe, expect, it } from "vitest";
import type { StatusInput } from "@/lib/status";
import { sizeLimits, typedSizes, approveBlocker, checkedItems, checkedMachines, checklist, qaStage, ruleMatches, type QaContext, type TemplateLine } from "./checklist";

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

const ctx = (over: Partial<QaContext> = {}): QaContext => ({ cots: false, machines: ["laser"], category: "aluminum-plates", group: "consumables", kind: "plate", final: true, drawing: false, ...over });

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

describe("sizes against the drawing's tolerance", () => {
  it("reads the limits a label gives", () => {
    expect(sizeLimits("Ø8 ±0.05")).toEqual([7.95, 8.05]);
    expect(sizeLimits("4× Ø5.1 ±0.10\nThrough")?.map((n) => +n.toFixed(3))).toEqual([5, 5.2]);
    expect(sizeLimits("120 +0.10/−0.05 to the edge")?.map((n) => +n.toFixed(3))).toEqual([119.95, 120.1]);
    expect(sizeLimits("22 −0.01/−0.03")?.map((n) => +n.toFixed(3))).toEqual([21.97, 21.99]);
    expect(sizeLimits("22 0/−0.03")?.map((n) => +n.toFixed(3))).toEqual([21.97, 22]);
    for (const label of [undefined, "120", "Ø8 H7", "Bearing 8-16", "M5", "1/4-20", "0.5\" ±0.01", "8 ±0.1 and 9 ±0.1", "8 +0.1"]) expect(sizeLimits(label)).toBeNull();
  });
  it("reads what was typed", () => {
    expect(typedSizes("119,9")).toEqual([119.9]);
    expect(typedSizes("Ø 8.02 mm")).toEqual([8.02]);
    expect(typedSizes("8.01, 8.03")).toEqual([8.01, 8.03]);
    expect(typedSizes("ok")).toBeNull();
    expect(typedSizes("2 pcs: 8.01")).toBeNull();
  });
  it("doesn't approve a size outside its tolerance", () => {
    const lines = checklist({ ctx: ctx(), stage: "final", team: [], own: [], drawing: [{ id: "d1", text: "120 ±0.10", name: "Overall X" }, { id: "d2", text: "Ø8 H7" }] });
    const blocker = (value: string) => approveBlocker(lines, { "d:d1": { pass: true, value }, "d:d2": { pass: true, value: "9" } });
    expect(blocker("118")).toBe('"Overall X" measured 118, outside its tolerance (119.9 to 120.1).');
    expect(blocker("120.0, 120.4")).toContain("outside its tolerance");
    for (const ok of ["119.9", "120,1", "good"]) expect(blocker(ok)).toBeNull();
  });
});

describe("checklists by part type (Harel, 2026-12-22)", () => {
  const plate = { kinds: ["plate" as const] };
  it("picks by type, at the last QA, and with a drawing", () => {
    expect(ruleMatches(plate, ctx())).toBe(true);
    expect(ruleMatches(plate, ctx({ kind: "turned" }))).toBe(false);
    expect(ruleMatches(plate, ctx({ kind: null }))).toBe(false);
    expect(ruleMatches({ ...plate, final: true }, ctx({ final: false }))).toBe(false);
    expect(ruleMatches({ type: "made", drawing: true }, ctx())).toBe(false);
    expect(ruleMatches({ type: "made", drawing: true }, ctx({ drawing: true }))).toBe(true);
  });

  it("asks a size the drawing also has once, with the drawing's number, general lines first", () => {
    const team: TemplateLine[] = [
      { id: "t", text: "Plate thickness", measure: true, rule: plate },
      { id: "e", text: "No burrs or sharp corners", measure: false, rule: { type: "made" } },
    ];
    const drawing = [{ id: "dim:thickness", text: "6.35" }, { id: "dim:overall-x", text: "120", name: "Overall X" }];
    const lines = checklist({ ctx: ctx(), stage: "final", team, own: [], drawing });
    expect(lines.map((l) => l.key)).toEqual(["t:e", "t:t", "d:dim:overall-x"]);
    expect(lines[1].nominal).toBe("6.35");
    expect(lines[2]).toMatchObject({ text: "Overall X", nominal: "120", measure: true });
    // Before a later process the drawing's sizes aren't checked yet, so the line stands alone.
    expect(checklist({ ctx: ctx({ final: false }), stage: "before P2", team, own: [], drawing })[1].nominal).toBeUndefined();
  });
});
