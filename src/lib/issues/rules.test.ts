import { describe, expect, it } from "vitest";
import { bestFix, brokeBefore, canCloseIssue, canDeleteIssue, closeProblem, fixOptions, groupByPart, hasIssues, lessonsOf, lessonsText, type LessonRow } from "./rules";

const row = (id: string, more: Partial<LessonRow> = {}): LessonRow => ({
  id,
  kind: "broke",
  partId: null,
  partKey: null,
  partCode: null,
  systemName: "Intake",
  partName: "Plate",
  about: "part",
  state: "closed",
  what: "Bent",
  causeKind: "weak",
  cause: null,
  change: "stronger",
  lesson: null,
  ...more,
});

describe("robot issues' rules", () => {
  it("are only for a robot in the Playing phase", () => {
    expect(hasIssues({ kind: "robot_a", phase: "playing" })).toBe(true);
    for (const phase of ["cad", "fab", "assembly", null]) expect(hasIssues({ kind: "robot_a", phase })).toBe(false);
    // Prototypes have no phases.
    expect(hasIssues({ kind: "prototypes", phase: "playing" })).toBe(false);
  });

  it("offers what there's enough of, a spare first", () => {
    const place = { bought: true, spares: 1, shelf: 3, makeDenied: null };
    expect(bestFix(place, 1)).toBe("spare");
    expect(bestFix(place, 2)).toBe("shelf");
    expect(bestFix(place, 4)).toBe("make");
    expect(bestFix({ bought: false, spares: 0, shelf: null, makeDenied: "No" }, 1)).toBeNull();
    expect(fixOptions({ bought: false, spares: 0, shelf: null, makeDenied: null }, 1).map((o) => [o.key, o.ok])).toEqual([["spare", false], ["make", true], ["repair", true]]);
  });

  it("finds the same part on either robot", () => {
    const rows = [
      row("a", { partId: "p1", partKey: "k1", partCode: "1690-27-421-01" }),
      row("b", { partId: "p2", partKey: "k1" }),
      row("c", { partId: "p3", partCode: "1690-27-421-01" }),
      row("d", { partId: "p1", kind: "change" }),
      row("e", { partId: "p9" }),
    ];
    expect(brokeBefore({ partId: "p1", partKey: "k1", partCode: "1690-27-421-01" }, rows, "a").map((r) => r.id)).toEqual(["b", "c"]);
    // Two parts with no code or key aren't the same part.
    expect(brokeBefore({ partId: "x", partKey: null, partCode: null }, rows)).toEqual([]);
    expect(groupByPart(rows).map((g) => g.map((r) => r.id))).toEqual([["a", "b", "c", "d"], ["e"]]);
  });

  it("closes only with a cause and what changes", () => {
    const c = { causeKind: null, cause: "", change: "stronger" as const, lesson: "" };
    expect(closeProblem("broke", c)).not.toBeNull();
    expect(closeProblem("change", c)).toBeNull();
    expect(closeProblem("broke", { ...c, causeKind: "unknown" })).toBeNull();
    expect(closeProblem("broke", { ...c, causeKind: "hit", change: "nothing" })).not.toBeNull();
    expect(closeProblem("broke", { ...c, causeKind: "hit", change: "nothing", lesson: "Drive better" })).toBeNull();
  });

  it("lets CAD, mentors and admins close, and a reporter delete while nobody has it", () => {
    expect(canCloseIssue({ mode: "build", isMentor: false })).toBe(false);
    expect(canCloseIssue({ mode: "none", isMentor: true })).toBe(true);
    expect(canCloseIssue({ mode: "cad", isMentor: false })).toBe(true);
    const me = { mode: "build" as const, memberId: "m1", isMentor: false };
    expect(canDeleteIssue(me, { state: "open", reportedBy: "m1" })).toBe(true);
    expect(canDeleteIssue(me, { state: "on_it", reportedBy: "m1" })).toBe(false);
    expect(canDeleteIssue(me, { state: "open", reportedBy: "m2" })).toBe(false);
    expect(canDeleteIssue({ ...me, mode: "edit" }, { state: "closed", reportedBy: null })).toBe(true);
  });

  it("lists the season's lessons by system, the most broken part first", () => {
    const rows = [
      row("a", { partId: "p1", partName: "Roller" }),
      row("b", { partId: "p2", cause: "Too thin" }),
      row("c", { partId: "p2", state: "open" }),
      row("d", { about: "wiring", partName: null, systemName: null, change: "other", lesson: "Tie wires down" }),
      row("e", { partId: "p7", state: "fixed" }),
    ];
    const out = lessonsOf(rows);
    expect(out.map((s) => [s.system, s.lessons.map((l) => [l.name, l.times])])).toEqual([
      ["Intake", [["Plate", 2], ["Roller", 1]]],
      [null, [[null, 1]]],
    ]);
    expect(lessonsText(out)).toBe(
      "Intake\n- Plate (broke 2 times)\n  Bent. Why: Too weak: Too thin. Now: Make it stronger\n- Roller\n  Bent. Why: Too weak. Now: Make it stronger\n\nRobot\n- Wiring\n  Bent. Why: Too weak. Now: Tie wires down",
    );
  });
});
