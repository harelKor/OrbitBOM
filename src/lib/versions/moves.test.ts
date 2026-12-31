import { describe, expect, it } from "vitest";
import { movedChanges, onlyMoved } from "./cadDiff";
import { centreKey, centreOf, centreShift, copiesMoved, movedParts, samePlace, shifted } from "./moves";

const at = (x: number, y = 0, z = 0) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
// A quarter turn about Z, then a move.
const turned = (x: number, y = 0) => [0, -1, 0, x, 1, 0, 0, y, 0, 0, 1, 0, 0, 0, 0, 1];
const p = (k: string, t: number[]) => ({ k, t });

describe("places", () => {
  it("takes float noise for the same place, also on a rounding edge, and a twentieth of a mm for a move", () => {
    expect(samePlace(at(0.012345), at(0.012345 + 1e-9))).toBe(true);
    expect(samePlace(at(0.000005), at(0.00000499999))).toBe(true);
    expect(samePlace(at(0), at(0.00005))).toBe(false);
  });

  it("counts the copies that sit elsewhere, whatever their order", () => {
    expect(copiesMoved([at(1), at(2), at(3)], [at(3), at(1), at(2)])).toBe(0);
    expect(copiesMoved([at(1), at(2), at(3)], [at(3), at(1), at(2.05)])).toBe(1);
    expect(copiesMoved([at(1), at(1)], [at(1), at(2)])).toBe(1);
  });

  it("puts a move inside the Part Studio on the copy as it's turned", () => {
    expect(samePlace(shifted(turned(1), [0.05, 0, 0]), turned(1, 0.05))).toBe(true);
  });
});

describe("movedParts", () => {
  const old = [p("plate", at(0)), p("tube", at(0.1)), p("screw", at(0.01)), p("screw", at(0.02))];

  it("lists parts that only moved, not the ones the window lists already", () => {
    const now = [p("plate", at(0.05)), p("tube", at(0.15)), p("screw", at(0.02)), p("screw", at(0.03)), p("new", at(1))];
    const r = movedParts(old, now, new Set(["new", "tube"]));
    expect(r.moved).toEqual([{ key: "plate", moved: 1, of: 1 }, { key: "screw", moved: 1, of: 2 }]);
    expect(r.together).toBeNull(); // the plate went 50 mm, the screws 10
    const rows = movedChanges(r.moved, { plate: "Plate" });
    expect(rows.map((c) => [c.name, onlyMoved(c), c.copies])).toEqual([["Plate", true, { moved: 1, of: 1 }], ["screw", true, { moved: 1, of: 2 }]]);
  });

  it("says nothing when nothing moved, and nothing against a model never built", () => {
    expect(movedParts(old, old, new Set())).toEqual({ moved: [], together: null });
    expect(movedParts([], old, new Set())).toEqual({ moved: [], together: null });
  });

  it("knows a whole system shifted, or turned, from its parts moving", () => {
    const shift = old.map((x) => p(x.k, at(x.t[3], 0.05)));
    const r = movedParts(old, [...shift, p("new", at(1))], new Set(["new"]));
    expect(r.moved).toHaveLength(3);
    expect(r.together!.mm).toBeCloseTo(50);
    // Turned about Z: a part at (x, 0) comes to (0, x).
    expect(movedParts(old, old.map((x) => p(x.k, turned(0, x.t[3]))), new Set()).together).toEqual({ mm: null });
    // One part stayed: not the whole system.
    expect(movedParts(old, [old[0], ...shift.slice(1)], new Set())).toMatchObject({ moved: [{ key: "tube" }, { key: "screw" }], together: null });
  });

  it("takes a move inside the Part Studio, unless the assembly undid it", () => {
    expect(movedParts(old, old, new Set(), { tube: [0, 0, 0.05] }).moved).toEqual([{ key: "tube", moved: 1, of: 1 }]);
    const back = old.map((x) => (x.k === "tube" ? p("tube", at(0.1, 0, -0.05)) : x));
    expect(movedParts(old, back, new Set(), { tube: [0, 0, 0.05] }).moved).toEqual([]);
  });
});

describe("a part's place in its Part Studio", () => {
  it("comes from the kept centre of mass, when both answers have one", () => {
    const kept = (c: number[], hasMass = true) => {
      const at = centreOf({ centroid: c, hasMass });
      return at ? { P1: "sig", [centreKey("P1")]: at } : { P1: "sig" };
    };
    const d = centreShift(kept([0.1, 0, 0]), kept([0.1, 0.05, 0]), "P1")!;
    expect(d[1]).toBeCloseTo(0.05);
    expect(centreShift(kept([0.1, 0, 0]), kept([0.1 + 1e-9, 0, 0]), "P1")).toBeNull();
    expect(centreShift({ P1: "sig" }, kept([0.1, 0, 0]), "P1")).toBeNull(); // kept before centres were
    expect(centreOf({ centroid: [0, 0, 0], hasMass: false })).toBeNull();
  });
});
