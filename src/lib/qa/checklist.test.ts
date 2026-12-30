import { describe, expect, it } from "vitest";
import type { StatusInput } from "@/lib/status";
import { answerFor, approveBlocker, checkedItems, checkedMachines, checklist, freshAnswers, holds, lineSeen, qaStage, ruleMatches, type QaContext, type TemplateLine } from "./checklist";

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
    { id: "a", text: "Deburred", rule: { type: "made" } },
    { id: "b", text: "Bend 90°", rule: { machines: ["bending"] } },
    { id: "c", text: "Right part number", rule: { type: "cots" } },
  ];
  it("takes the team's lines its rules pick, then its own, then the drawing's at the last QA", () => {
    const lines = checklist({ ctx: ctx(), stage: "final", team, own: [{ id: "x", text: "Slot fits the hex" }], drawing: [{ id: "d1", text: "Ø22" }] }).lines;
    expect(lines.map((l) => l.key)).toEqual(["t:a", "p:x", "d:d1"]);
    expect(lines[2]).toMatchObject({ nominal: "Ø22", from: "drawing", place: ["d1"] });
    expect(checklist({ ctx: ctx(), stage: "before P2", team, own: [], drawing: [{ id: "d1", text: "Ø22" }] }).lines.map((l) => l.key)).toEqual(["t:a"]);
  });

  it("approves only when every line passed, with nothing typed (Harel, 2026-12-27)", () => {
    const lines = checklist({ ctx: ctx(), stage: "final", team, own: [], drawing: [{ id: "d1", text: "120" }] }).lines;
    const [a, d] = lines;
    expect(approveBlocker(lines, {})).toBe('"Deburred" isn\'t ticked as passed.');
    expect(approveBlocker(lines, { "t:a": answerFor(a, true), "d:d1": answerFor(d, false) })).toBe('"120" isn\'t ticked as passed.');
    expect(approveBlocker(lines, { "t:a": answerFor(a, true), "d:d1": answerFor(d, true) })).toBeNull();
    expect(approveBlocker([], {})).toBeNull();
    expect(checkedItems(lines, { "t:a": answerFor(a, true), "d:d1": answerFor(d, false) })).toEqual([
      { key: "t:a", text: "Deburred", pass: true },
      { key: "d:d1", text: "120", nominal: "120", pass: false },
    ]);
    // A line nobody answered didn't fail: the shop is told only what did.
    expect(checkedItems(lines, { "d:d1": answerFor(d, false) }).map((i) => i.key)).toEqual(["d:d1"]);
  });

  it("holds a Pass to the size and tolerance it was given for", () => {
    const at = (text: string) => checklist({ ctx: ctx(), stage: "final", team, own: [], drawing: [{ id: "d1", text, name: "Depth" }] }).lines;
    const before = at("5 ±0.05");
    const passed = { "t:a": answerFor(before[0], true), "d:d1": answerFor(before[1], true) };
    expect(approveBlocker(before, passed)).toBeNull();
    // CAD changed the tolerance since: the line is open again, and says why.
    const now = at("5 ±0.02");
    expect(approveBlocker(now, passed)).toBe('"Depth" changed since you checked it. Check it again.');
    expect(freshAnswers(now, passed)).toEqual({ "t:a": passed["t:a"] });
    expect(checkedItems(now, passed).map((i) => i.key)).toEqual(["t:a"]);
    // An answer with nothing said about what it was for holds for nothing.
    expect(holds(now[0], { pass: true })).toBeUndefined();
    expect(lineSeen(now[1])).toBe("Depth\n5 ±0.02");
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
      { id: "t", text: "Plate thickness", rule: plate },
      { id: "e", text: "No burrs or sharp corners", rule: { type: "made" } },
    ];
    const drawing = [{ id: "dim:thickness", text: "6.35" }, { id: "dim:overall-x", text: "120", name: "Overall X" }];
    const { lines } = checklist({ ctx: ctx(), stage: "final", team, own: [], drawing });
    expect(lines.map((l) => l.key)).toEqual(["t:e", "t:t", "d:dim:overall-x"]);
    expect(lines[1]).toMatchObject({ nominal: "6.35", place: ["dim:thickness"] });
    expect(lines[2]).toMatchObject({ text: "Overall X", nominal: "120" });
    // Before a later process the drawing's sizes aren't checked yet, so the line stands alone.
    expect(checklist({ ctx: ctx({ final: false }), stage: "before P2", team, own: [], drawing }).lines[1].nominal).toBeUndefined();
  });
});

describe("Claude's lines (plan/qa-beside-drawing.md)", () => {
  const team: TemplateLine[] = [{ id: "a", text: "Deburred", rule: {} }, { id: "b", text: "Taps are done", rule: {} }];
  const own = [{ id: "x", text: "Screw goes in", place: ["tap1"], ai: { name: "Claude", why: "It holds the gearbox" } }, { id: "y", text: "Ours" }];
  const off = [{ key: "t:b", why: "The screw line checks it", name: "Claude" }, { key: "p:y", why: "x", name: "Claude" }];
  it("adds its lines, and takes off a team line but never a member's own", () => {
    const r = checklist({ ctx: ctx(), stage: "final", team, own, drawing: [], off });
    expect(r.lines.map((l) => l.key)).toEqual(["t:a", "p:x", "p:y"]);
    expect(r.lines[1]).toMatchObject({ place: ["tap1"], ai: { name: "Claude" } });
    expect(r.off).toEqual([{ key: "t:b", text: "Taps are done", why: "The screw line checks it", name: "Claude" }]);
  });
  it("waits with them for the last QA: a part in the middle can't pass them yet", () => {
    expect(checklist({ ctx: ctx({ final: false }), stage: "before P2", team, own, drawing: [] }).lines.map((l) => l.key)).toEqual(["t:a", "t:b", "p:y"]);
  });
});
