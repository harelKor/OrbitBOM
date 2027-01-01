import { describe, expect, it } from "vitest";
import { HOLE_SIZES } from "@/config/holeSizes";
import { diameterIn, holeNote, oddHoles } from "./holes";

describe("hole sizes in Onshape", () => {
  it("reads the diameter Onshape writes, in any unit", () => {
    expect(diameterIn("Diameter:7.200mm")).toBe(7.2);
    expect(diameterIn("Diameter: 1,060.5 mm")).toBe(1060.5);
    expect(diameterIn("Radius: 0.1 in")).toBeCloseTo(5.08);
    expect(diameterIn("Area:2786.718mm2")).toBeNull();
    expect(diameterIn("Length: 12 mm")).toBeNull();
  });

  it("names our sizes, asks about near ones and leaves the rest alone", () => {
    expect(holeNote(5.2)?.fits?.what).toContain("M5 clearance");
    expect(holeNote(5.24)?.fits?.mm).toBe(5.2);
    expect(holeNote(5.35)?.near?.[0].mm).toBe(5.2);
    expect(holeNote(16)?.near?.[0].mm).toBe(16.1); // the bearing's own size, with no room
    expect(holeNote(28.575)?.near?.[0].mm).toBe(28.7);
    expect(holeNote(12)).toBeNull();
    expect(holeNote(60)).toBeNull();
    for (const s of HOLE_SIZES) expect(holeNote(s.mm)?.fits?.mm).toBe(s.mm);
  });

  it("finds a part's near misses, not its corners or its outside", () => {
    const v = (x: number, y: number, z: number) => ({ x, y, z });
    const face = (d: number, orientation: boolean, loops: number, x = 0) => ({ id: "f", orientation, surface: { type: "CYLINDER", radius: d / 2000 }, loops: Array(loops).fill({}), box: { minCorner: v(x, 0, 0), maxCorner: v(x + 0.002, 0.002, 0.004) } });
    const r = oddHoles({ bodies: [{ id: "JHD", faces: [face(16, false, 2), face(16, false, 2, 0.1), face(5.2, false, 2), face(16, false, 1), face(16, true, 2), face(40, false, 2)] }] });
    expect(r.seen).toBe(4);
    expect(r.odd).toHaveLength(1);
    expect(r.odd[0]).toMatchObject({ partId: "JHD", d: 16 });
    expect(r.odd[0].at[1].map(Math.round)).toEqual([101, 1, 2]);
  });
});
