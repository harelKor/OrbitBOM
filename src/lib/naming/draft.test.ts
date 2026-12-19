import { describe, expect, it } from "vitest";
import type { NamingDraft } from "./code";
import { addGroup, addSub, allIds, insertParts, LOOSE, removeSection, togglePart } from "./draft";

const base = (): NamingDraft => ({ loose: ["a", "b"], groups: [{ id: "g1", name: "Intake", parts: ["c"], subs: [{ id: "s1", name: "", parts: ["d", "e"] }] }] });

describe("naming draft edits", () => {
  it("adds a picked part to the open section and takes it out on a second tap", () => {
    let d = togglePart(base(), "s:s1", "x");
    expect(d.groups[0].subs[0].parts).toEqual(["d", "e", "x"]);
    d = togglePart(d, LOOSE, "x");
    expect(allIds(d)).not.toContain("x");
  });

  it("moves a part by dragging, within and across sections", () => {
    expect(insertParts(base(), LOOSE, ["b"], 0).loose).toEqual(["b", "a"]);
    expect(insertParts(base(), "s:s1", ["e"], 0).groups[0].subs[0].parts).toEqual(["e", "d"]);
    const moved = insertParts(base(), "g:g1", ["a"], 1);
    expect([moved.loose, moved.groups[0].parts]).toEqual([["b"], ["c", "a"]]);
  });

  it("adds and removes groups and sub-groups without losing parts", () => {
    const { draft, key } = addGroup(base());
    expect(key).toMatch(/^g:/);
    const withSub = addSub(draft, "g1").draft;
    expect(withSub.groups[0].subs).toHaveLength(2);
    const noSub = removeSection(base(), "s:s1");
    expect(noSub.groups[0].parts).toEqual(["c", "d", "e"]);
    const noGroup = removeSection(base(), "g:g1");
    expect([noGroup.loose, noGroup.groups]).toEqual([["a", "b", "c", "d", "e"], []]);
  });
});
