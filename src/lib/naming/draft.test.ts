import { describe, expect, it } from "vitest";
import type { NamingDraft } from "./code";
import { addGroup, addSub, allIds, insertParts, LOOSE, moveGroup, moveSub, placeGroup, placeSub, removeSection, togglePart } from "./draft";

const base = (): NamingDraft => ({ loose: ["a", "b"], groups: [{ id: "g1", parts: ["c"], subs: [{ id: "s1", parts: ["d", "e"] }] }] });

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

  it("drags whole groups and sub-groups, which renumbers them", () => {
    const d: NamingDraft = {
      loose: [],
      groups: [
        { id: "g1", parts: ["a"], subs: [{ id: "s1", parts: ["b"] }, { id: "s2", parts: ["c"] }] },
        { id: "g2", parts: ["d"], subs: [] },
        { id: "g3", parts: ["e"], subs: [] },
      ],
    };
    expect(moveGroup(d, "g3", 0).groups.map((g) => g.id)).toEqual(["g3", "g1", "g2"]);
    expect(moveGroup(d, "g1", 3).groups.map((g) => g.id)).toEqual(["g2", "g3", "g1"]);
    expect(moveGroup(d, "g1", 1).groups.map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
    expect(moveSub(d, "s2", "g1", 0).groups[0].subs.map((s) => s.id)).toEqual(["s2", "s1"]);
    const across = moveSub(d, "s1", "g2", 0);
    expect([across.groups[0].subs.map((s) => s.id), across.groups[1].subs.map((s) => s.id)]).toEqual([["s2"], ["s1"]]);
  });

  it("places a dragged group or sub-group among the others", () => {
    const three: NamingDraft = { loose: [], groups: ["a", "b", "c"].map((id) => ({ id, parts: [], subs: [] })) };
    expect(placeGroup(three, "c", 0).groups.map((g) => g.id)).toEqual(["c", "a", "b"]);
    expect(placeGroup(three, "a", 2).groups.map((g) => g.id)).toEqual(["b", "c", "a"]);
    const two: NamingDraft = { loose: [], groups: [{ id: "g1", parts: [], subs: [{ id: "s1", parts: [] }, { id: "s2", parts: [] }] }, { id: "g2", parts: [], subs: [] }] };
    expect(placeSub(two, "s2", "g1", 0).groups[0].subs.map((s) => s.id)).toEqual(["s2", "s1"]);
    const moved = placeSub(two, "s1", "g2", 0);
    expect([moved.groups[0].subs.map((s) => s.id), moved.groups[1].subs.map((s) => s.id)]).toEqual([["s2"], ["s1"]]);
  });
});
