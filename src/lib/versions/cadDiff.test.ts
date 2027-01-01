import { describe, expect, it } from "vitest";
import { comparePlans, settleCandidates, sortChanges } from "./cadDiff";
import { followIds } from "./sameParts";

const job = (key: string, path = `d/a/m/mv/e/${key}`) => ({ key, path, state: `st-${key}` });

describe("Update CAD's changes", () => {
  const old = {
    jobs: [job("f1"), job("f2")],
    placements: [
      { j: 0, k: "d:e1:A" },
      { j: 0, k: "d:e1:B" },
      { j: 1, k: "d:e2:C" },
      { j: 1, k: "d:e2:C" },
      { j: 1, k: "d:e2:D" },
    ],
    names: { "d:e1:A": "Plate", "d:e1:B": "Spacer", "d:e2:C": "Bolt", "d:e2:D": "Nut" },
  };
  const now = {
    // Part Studio e1 changed (new file); e2 didn't.
    jobs: [job("f1b"), job("f2")],
    placements: [
      { j: 0, k: "d:e1:A" },
      { j: 0, k: "d:e1:B" },
      { j: 1, k: "d:e2:C" },
      { j: 1, k: "d:e2:E" },
    ],
    names: { "d:e1:A": "Plate", "d:e1:B": "Spacer", "d:e2:C": "Bolt", "d:e2:E": "Washer" },
  };

  it("lists added, removed and count changes, and asks for shapes where a file changed", () => {
    const { changes, candidates } = comparePlans(old, now);
    expect(changes.map((c) => [c.name, c.change, c.count ?? null])).toEqual([
      ["Bolt", "modified", { from: 2, to: 1 }],
      ["Washer", "added", null],
      ["Nut", "removed", null],
    ]);
    expect(candidates.map((c) => [c.k, c.before.key, c.after.key])).toEqual([
      ["d:e1:A", "f1", "f1b"],
      ["d:e1:B", "f1", "f1b"],
    ]);
  });

  it("keeps a part whose shape is the same though its Part Studio changed", () => {
    const { changes, candidates } = comparePlans(old, now);
    const settled = settleCandidates(old, now, candidates, { before: { "d:e1:A": "s1", "d:e1:B": "s2" }, after: { "d:e1:A": "s1x", "d:e1:B": "s2" } });
    expect(settled.map((c) => [c.name, c.geometry, c.before?.file, c.after?.file])).toEqual([["Plate", true, "f1", "f1b"]]);
    expect(sortChanges([...changes, ...settled]).map((c) => c.name)).toEqual(["Bolt", "Plate", "Washer", "Nut"]);
  });

  it("shows a part it can't compare, marked as such", () => {
    const { candidates } = comparePlans(old, now);
    const settled = settleCandidates(old, now, candidates, { before: {}, after: { "d:e1:A": "s1", "d:e1:B": "s2" } });
    expect(settled.map((c) => c.note)).toEqual(["Shape not compared before", "Shape not compared before"]);
  });

  it("lists every part as added when the model was never built", () => {
    expect(comparePlans(null, now).changes.every((c) => c.change === "added")).toBe(true);
  });

  it("keeps a part Onshape gave another id, as a newer version of a Derive does to its whole tab", () => {
    const was = { jobs: [job("f1")], placements: [{ j: 0, k: "d:e1:A" }, { j: 0, k: "d:e1:B" }, { j: 0, k: "d:e1:X1" }, { j: 0, k: "d:e1:X2" }], names: { "d:e1:A": "Plate", "d:e1:B": "Spacer", "d:e1:X1": "Part 1", "d:e1:X2": "Part 1" } };
    const is = { jobs: [job("f2")], placements: [{ j: 0, k: "d:e1:A9" }, { j: 0, k: "d:e1:B9" }, { j: 0, k: "d:e1:X8" }, { j: 0, k: "d:e1:X9" }], names: { "d:e1:A9": "Plate", "d:e1:B9": "Spacer", "d:e1:X8": "Part 1", "d:e1:X9": "Part 1" } };
    const { old, ids } = followIds(was, is);
    expect([...ids]).toEqual([["d:e1:A", "d:e1:A9"], ["d:e1:B", "d:e1:B9"]]); // the two alike can't be told apart
    const { changes, candidates } = comparePlans(old, is);
    expect(changes.map((c) => c.change).sort()).toEqual(["added", "added", "removed", "removed"]);
    expect(candidates.map((c) => [c.k, c.was])).toEqual([["d:e1:A9", "d:e1:A"], ["d:e1:B9", "d:e1:B"]]);
    expect(settleCandidates(old, is, candidates, { before: { "d:e1:A9": "1", "d:e1:B9": "1" }, after: { "d:e1:A9": "2", "d:e1:B9": "1" } })).toMatchObject([
      { key: "d:e1:A9", name: "Plate", change: "modified", geometry: true, before: { file: "f1", k: "d:e1:A" }, after: { file: "f2", k: "d:e1:A9" } },
    ]);
  });
});
