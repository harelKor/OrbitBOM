import { describe, expect, it } from "vitest";
import { groupBoxes, placedBox, shifted, spreadGroups, type Box } from "./layout";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const at = (x: number, y = 0, z = 0) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
// A box w wide, centred on x, from z0 up.
const box = (x: number, w: number, z0 = 0, y = 0): Box => [x - w / 2, y - 0.1, z0, x + w / 2, y + 0.1, z0 + 0.5];

describe("Prototypes 3D layout", () => {
  it("places a part's box", () => {
    expect(placedBox([0, 0, 0, 1, 1, 1], at(2, 3, 4))).toEqual([2, 3, 4, 3, 4, 5]);
    // Turned 90° about Z: x → y.
    expect(placedBox([0, 0, 0, 1, 2, 1], [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).toEqual([-2, 0, 0, 0, 1, 1]);
  });

  it("measures each group from its placements", () => {
    const boxes = groupBoxes(2, [{ s: 0, k: "a:p1", t: I, g: 0 }, { s: 0, k: "a:p1", t: at(5), g: 1 }, { s: 1, k: "b:p2", t: I, g: 1 }], (s, id) => (s === 0 && id === "p1" ? [0, 0, 0, 1, 1, 1] : s === 1 ? [-1, 0, 0, 0, 1, 1] : null));
    expect(boxes).toEqual([[0, 0, 0, 1, 1, 1], [-1, 0, 0, 6, 1, 1]]);
  });

  it("keeps the main where it is and puts the others right, left, right", () => {
    // All four designed around the origin, piled on top of each other.
    const groups = [{ systemIds: ["intake"] }, { systemIds: ["a"] }, { systemIds: ["b"] }, { systemIds: ["c"] }];
    const boxes = [box(0, 1), box(0, 0.5, 0.2), box(0, 0.5), box(0, 0.5)];
    const shifts = spreadGroups(groups, boxes, (s) => (s === "intake" ? "m1" : null), ["m1"]);
    expect(shifts[0]).toBeNull();
    const gap = 0.2; // a fifth of the widest (1 m) is 0.2
    // a: right of the main, its bottom down on the main's floor.
    expect(shifts[1]![0]).toBeCloseTo(0.5 + gap + 0.25);
    expect(shifts[1]![2]).toBeCloseTo(-0.2);
    // b: left of the main.
    expect(shifts[2]![0]).toBeCloseTo(-(0.5 + gap + 0.25));
    // c: right again, past a.
    expect(shifts[3]![0]).toBeCloseTo(0.5 + gap + 0.5 + gap + 0.25);
  });

  it("draws a main's prototypes together and puts a second main beside the first", () => {
    const groups = [{ systemIds: ["p1"] }, { systemIds: ["p2"] }, { systemIds: ["p3"] }];
    const boxes = [box(0, 1), box(0.3, 0.4), box(0, 1)];
    const shifts = spreadGroups(groups, boxes, (s) => (s === "p3" ? "m2" : "m1"), ["m1", "m2"]);
    // p1 and p2 are the first main: unmoved, as designed in place.
    expect(shifts[0]).toBeNull();
    expect(shifts[1]).toBeNull();
    // The second main to its right, its middle lined up.
    expect(shifts[2]![0]).toBeCloseTo(0.5 + 0.2 + 0.5);
    expect(shifts[2]![1]).toBeCloseTo(0);
  });

  it("with no main, the first prototype stays and the others go beside it", () => {
    const shifts = spreadGroups([{ systemIds: ["a"] }, { systemIds: ["b"] }], [box(0, 1), box(0, 1, 0, 3)], () => null, []);
    expect(shifts[0]).toBeNull();
    expect(shifts[1]).toEqual([expect.closeTo(1.2), expect.closeTo(-3), 0]);
  });

  it("moves nothing with one prototype or none measured", () => {
    expect(spreadGroups([{ systemIds: ["a"] }], [box(0, 1)], () => null, [])).toEqual([null]);
    expect(spreadGroups([{ systemIds: ["a"] }, { systemIds: ["b"] }], [box(0, 1), null], () => null, [])).toEqual([null, null]);
  });

  it("ignores a main that was removed", () => {
    const shifts = spreadGroups([{ systemIds: ["a"] }, { systemIds: ["b"] }], [box(0, 1), box(0, 1)], () => "gone", ["m1"]);
    expect(shifts[0]).toBeNull();
    expect(shifts[1]![0]).toBeCloseTo(1.2);
  });

  it("moves a matrix's translation only", () => {
    expect(shifted(at(1, 2, 3), [1, 1, 1])).toEqual(at(2, 3, 4));
  });
});
