import { describe, expect, it } from "vitest";
import { changesBySystem, diffVersions, OLD } from "./versionDiff";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const at = (x: number) => [1, 0, 0, x, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe("diffVersions", () => {
  it("finds added, removed, moved, recounted and reshaped parts; leaves the rest", () => {
    const model = {
      keys: ["f1", "f2", "f3"],
      placements: [
        { s: 0, k: "d:e:same", t: I },
        { s: 0, k: `${OLD}d:e:same`, t: I },
        { s: 0, k: "d:e:moved", t: at(0.01) },
        { s: 0, k: `${OLD}d:e:moved`, t: I },
        { s: 0, k: "d:e:two", t: I },
        { s: 0, k: "d:e:two", t: at(1) },
        { s: 0, k: `${OLD}d:e:two`, t: I },
        { s: 1, k: "d:e:shape", t: I },
        { s: 2, k: `${OLD}d:e:shape`, t: I },
        { s: 1, k: "d:e:kept", t: I },
        { s: 2, k: `${OLD}d:e:kept`, t: I },
        { s: 1, k: "d:e:new", t: I },
        { s: 2, k: `${OLD}d:e:gone`, t: I },
      ],
    };
    const sig = (k: string) => (k === "d:e:shape" ? "B" : "A");
    const list = diffVersions(model, { "d:e:new": "New plate" }, sig);
    const by = new Map(list.map((c) => [c.key, c]));
    expect([...by.keys()].sort()).toEqual(["d:e:gone", "d:e:moved", "d:e:new", "d:e:shape", "d:e:two"]);
    expect(by.get("d:e:new")).toMatchObject({ change: "added", name: "New plate", after: { file: "f2" } });
    expect(by.get("d:e:gone")).toMatchObject({ change: "removed", before: { file: "f3", k: `${OLD}d:e:gone` } });
    expect(by.get("d:e:moved")).toMatchObject({ change: "modified", geometry: false, moved: true });
    expect(by.get("d:e:two")).toMatchObject({ change: "modified", count: { from: 1, to: 2 } });
    expect(by.get("d:e:shape")).toMatchObject({ change: "modified", geometry: true });
  });

  it("follows a part to its new Onshape id by its tab and name", () => {
    const model = { keys: ["f1", "f2"], placements: [{ s: 0, k: "d:e:A9", t: I, g: 0 }, { s: 0, k: "d:e:B9", t: I, g: 0 }, { s: 1, k: `${OLD}d:e:A`, t: I, g: 1 }, { s: 1, k: `${OLD}d:e:B`, t: I, g: 1 }], groups: [{ systemIds: ["s"], name: "Arm" }, { systemIds: ["s"], name: "Arm (older)" }] };
    const names = { "d:e:A": "Plate", "d:e:A9": "Plate", "d:e:B": "Spacer", "d:e:B9": "Spacer" };
    const sig = (k: string) => (k === "d:e:A9" ? "new" : "same");
    expect(diffVersions(model, names, sig)).toMatchObject([{ key: "d:e:A9", change: "modified", geometry: true, before: { k: `${OLD}d:e:A` } }]);
    expect(changesBySystem(model, [1], names, sig)).toMatchObject([{ rows: [{ key: "d:e:A9", old: "d:e:A", kind: "changed", copies: 1 }] }]);
  });

  it("marks a file change it can't compare as a shape change", () => {
    const model = { keys: ["f1", "f2"], placements: [{ s: 0, k: "a:b:c", t: I }, { s: 1, k: `${OLD}a:b:c`, t: I }] };
    expect(diffVersions(model, {})).toMatchObject([{ change: "modified", geometry: true, note: "Shape not compared" }]);
  });
});

describe("changesBySystem", () => {
  // Groups 0 and 1 now, 2 and 3 as they were.
  const groups = [
    { systemIds: ["i"], name: "Intake" },
    { systemIds: ["a"], name: "Arm" },
    { systemIds: ["i"], name: "Intake (older)" },
    { systemIds: ["a"], name: "Arm (older)" },
  ];
  const put = (k: string, g: number, x = 0, s = 0) => ({ s, k: g > 1 ? OLD + k : k, t: at(x), g });

  it("lists each system's own changes: a screw two systems share is under the one that changed", () => {
    const model = {
      keys: ["f1", "f2"],
      groups,
      placements: [
        // The screw: the same 2 in the Intake, 1 → 3 in the Arm.
        ...[0, 1].flatMap((x) => [put("d:e:screw", 0, x), put("d:e:screw", 2, x)]),
        ...[5, 6, 7].map((x) => put("d:e:screw", 1, x)),
        put("d:e:screw", 3, 5),
        // Three rollers, one of them moved.
        ...[0, 1, 2].map((x) => put("d:e:roller", 0, x)),
        ...[0, 1, 9].map((x) => put("d:e:roller", 2, x)),
        put("d:e:plate", 1, 0, 1),
        put("d:e:plate", 3, 0, 0),
        put("d:e:new", 1),
        put("d:e:new", 1, 1),
        put("d:e:gone", 3),
      ],
    };
    const names = { "d:e:screw": "Screw", "d:e:roller": "Roller", "d:e:plate": "Plate", "d:e:new": "New", "d:e:gone": "Gone" };
    const list = changesBySystem(model, [2, 3], names, (k) => (k === "d:e:plate" ? "B" : "A"));
    expect(list.map((s) => [s.name, s.whole])).toEqual([["Arm", null], ["Intake", null]]);
    expect(list[0].rows).toEqual([
      { key: "d:e:new", name: "New", kind: "added", copies: 2, shape: false },
      { key: "d:e:plate", name: "Plate", kind: "changed", copies: 1, shape: true },
      { key: "d:e:screw", name: "Screw", kind: "changed", copies: 3, was: 1, shape: false },
      { key: "d:e:gone", name: "Gone", kind: "removed", copies: 1, shape: false },
    ]);
    expect(list[1].rows).toEqual([{ key: "d:e:roller", name: "Roller", kind: "moved", copies: 3, shape: false, moved: 1 }]);
  });

  it("names a system that's only in one of the two, and leaves out one that didn't change", () => {
    const model = { keys: ["f1"], groups: [groups[0], groups[1], groups[2]], placements: [put("d:e:p", 0), put("d:e:p", 2), put("d:e:q", 1)] };
    const list = changesBySystem(model, [2], {}, () => "A");
    expect(list).toMatchObject([{ id: "a", whole: "added", rows: [{ kind: "added", copies: 1 }] }]);
  });

  it("says when the shapes couldn't be compared", () => {
    const model = { keys: ["f1", "f2"], groups: [groups[0], groups[2]], placements: [{ s: 0, k: "a:b:c", t: I, g: 0 }, { s: 1, k: `${OLD}a:b:c`, t: I, g: 1 }] };
    expect(changesBySystem(model, [1], {})[0].rows).toMatchObject([{ kind: "changed", shape: true, unsure: true }]);
  });
});
