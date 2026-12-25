import { describe, expect, it } from "vitest";
import { closest, measure, type Picked } from "./measure";
import type { Face, V3 } from "./topology";

// Picks in metres; every answer worked out by hand.
const plane = (normal: V3, a: V3, b: V3, c: V3, d: V3): Picked => ({ type: "face", name: "", face: { kind: "plane", normal, point: a, area: 1, tris: [] } as unknown as Face, tris: [[a, b, c], [a, c, d]] });
const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => plane([0, 0, 1], [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
const wall = (z0: number, z1: number) => plane([1, 0, 0], [0, -0.01, z0], [0, 0.01, z0], [0, 0.01, z1], [0, -0.01, z1]);
const line = (a: V3, b: V3): Picked => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  return { type: "edge", name: "", edge: { kind: "line", points: [a, b], length: l, dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l], closed: false } } as unknown as Picked;
};
const axis = (dir: V3): Picked => ({ type: "face", name: "", face: { kind: "cylinder", axis: dir, point: [0, 0, 0], radius: 0.01, area: 1, tris: [] } as unknown as Face, tris: [[[0, 0, 0.1], [0.01, 0, 0.1], [0, 0.01, 0.1]]] });
const circle = (normal: V3): Picked => ({ type: "edge", name: "", edge: { kind: "circle", points: [[0.01, 0, 0.1], [0, 0.01, 0.1], [-0.01, 0, 0.1]], length: 1, normal, center: [0, 0, 0.1], radius: 0.01, closed: true } }) as unknown as Picked;
const row = (x: Picked, y: Picked, label: string) => measure([x, y]).rows.find((r) => r.label === label)?.value;

describe("minimum distance", () => {
  const strip = flat(-0.2, -0.01, 0.2, 0.01, 0);
  it("is 10 mm between two long strips crossing 10 mm apart", () => {
    const f = closest(strip, flat(-0.01, -0.2, 0.01, 0.2, 0.01));
    expect(f.d).toBeCloseTo(0.01, 9);
    expect(row(strip, flat(-0.01, -0.2, 0.01, 0.2, 0.01), "Minimum distance")).toBe("10.00 mm");
  });
  it("is 0 where a face goes through another, or a line through a face", () => {
    const big = flat(-0.2, -0.2, 0.2, 0.2, 0);
    expect(closest(big, wall(-0.1, 0.1)).d).toBeCloseTo(0, 9);
    expect(closest(big, line([0.1, 0.05, -0.05], [0.1, 0.05, 0.05])).d).toBeCloseTo(0, 9);
    expect(closest(line([0.1, 0.05, -0.05], [0.1, 0.05, 0.05]), big).d).toBeCloseTo(0, 9);
  });
  it("still reads side by side, over an edge and point to point", () => {
    expect(closest(strip, flat(-0.2, 0.03, 0.2, 0.05, 0)).d).toBeCloseTo(0.02, 9);
    expect(closest(strip, wall(0.004, 0.1)).d).toBeCloseTo(0.004, 9);
    expect(closest({ type: "point", p: [0, 0, 0], name: "" }, { type: "point", p: [0.03, 0.04, 0], name: "" }).d).toBeCloseTo(0.05, 9);
  });
  it("gives the points in the order picked", () => {
    const f = closest(line([0, 0, 0.02], [0, 0, 0.05]), strip);
    expect(f.a[2]).toBeCloseTo(0.02);
    expect(f.b[2]).toBeCloseTo(0);
  });
  it("finds the closest spot of two big bumpy faces quickly", () => {
    // 80 × 80 squares each, 50 mm apart; one dips to 20 mm at a single corner.
    const sheet = (z: number, dip: boolean): Picked => {
      const at = (i: number, j: number): V3 => [i / 1000, j / 1000, dip && i === 37 && j === 52 ? z - 0.03 : z];
      const tris: [V3, V3, V3][] = [];
      for (let i = 0; i < 80; i++) for (let j = 0; j < 80; j++) tris.push([at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]);
      return { type: "face", name: "", face: { kind: "other", area: 1 } as unknown as Face, tris };
    };
    const t0 = performance.now();
    expect(closest(sheet(0, false), sheet(0.05, true)).d).toBeCloseTo(0.02, 9);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe("angle", () => {
  const floor = flat(-0.1, -0.1, 0.1, 0.1, 0);
  it("measures a line and a shaft from the face", () => {
    expect(row(floor, line([0, 0, 0.01], [0, 0, 0.05]), "Angle")).toBe("90.00°");
    expect(row(line([0, 0, 0.01], [0.05, 0, 0.01]), floor, "Angle")).toBe("0° (parallel)");
    expect(row(floor, line([0, 0, 0.01], [0.05, 0, 0.06]), "Angle")).toBe("45.00°");
    expect(row(floor, axis([0, 0, 1]), "Angle")).toBe("90.00°");
    expect(row(axis([0, 0, 1]), line([0, 0, 0], [0, 0, 1]), "Angle")).toBe("0° (parallel)");
  });
  it("keeps face to face, and takes a circle as the flat it lies in", () => {
    expect(row(floor, wall(0, 0.1), "Angle")).toBe("90.00°");
    expect(row(floor, flat(0, 0, 1, 1, 0.1), "Angle")).toBe("0° (parallel)");
    expect(row(floor, circle([0, 0, 1]), "Angle")).toBe("0° (parallel)");
    expect(row(circle([0, 0, 1]), line([0, 0, 0], [0, 0, 1]), "Angle")).toBe("90.00°");
  });
});
