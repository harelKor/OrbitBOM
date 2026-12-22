import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { sections } from "./section";

const of = (g: THREE.BufferGeometry, axis: "x" | "y" | "z") => sections(g.attributes.position.array, g.index!.array, axis, 10);

describe("sections", () => {
  it("reads a solid bar: b·h, h·b²/6 and b·h²/6", () => {
    const cuts = of(new THREE.BoxGeometry(0.1, 0.02, 0.01), "x");
    expect(cuts).toHaveLength(10);
    for (const c of cuts) {
      expect(c.area).toBeCloseTo(200, 2);
      expect(c.zu).toBeCloseTo((10 * 20 ** 2) / 6, 1);
      expect(c.zv).toBeCloseTo((20 * 10 ** 2) / 6, 1);
    }
  });

  it("takes a tube's inside away, wherever the part sits", () => {
    // A lathe profile going round a 20 mm / 16 mm tube, 50 mm long, moved off its origin.
    const pts = [[8, 0], [10, 0], [10, 50], [8, 50], [8, 0]].map(([r, z]) => new THREE.Vector2(r / 1000, z / 1000));
    const g = new THREE.LatheGeometry(pts, 256).translate(0.3, 0.1, -0.2);
    const [c] = of(g, "y");
    expect(c.area).toBeCloseTo(Math.PI * (100 - 64), 0);
    expect(c.zu / ((Math.PI * (10 ** 4 - 8 ** 4)) / 4 / 10)).toBeCloseTo(1, 2);
    expect(c.zv / c.zu).toBeCloseTo(1, 3);
  });
});
