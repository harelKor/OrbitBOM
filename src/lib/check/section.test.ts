import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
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

  it("bends a fork's prongs one by one, not as one deep beam", () => {
    // Two prongs 100 × 5 × 20 mm, 60 mm apart, on a 20 mm thick back. Pushed along y each is
    // b·h²/6 = 20·5²/6 = 83.3 mm³; along z 5·20²/6 = 333.3.
    const s = new THREE.Shape([[0, 0], [0.12, 0], [0.12, 0.005], [0.02, 0.005], [0.02, 0.06], [0.12, 0.06], [0.12, 0.065], [0, 0.065]].map(([x, y]) => new THREE.Vector2(x, y)));
    const fork = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
    fork.setIndex([...Array(fork.attributes.position.count).keys()]);
    const cut = of(fork, "x")[6];
    expect(cut.area).toBeCloseTo(200, 2);
    expect(cut.zu).toBeCloseTo(166.7, 1);
    expect(cut.zv).toBeCloseTo(666.7, 1);
  });

  it("takes a frame's two bars, joined at both ends, as one section", () => {
    // 100 mm bars 5 × 20 at y = ±30, ends 65 mm wide.
    const s = new THREE.Shape().moveTo(0, 0).lineTo(0.14, 0).lineTo(0.14, 0.065).lineTo(0, 0.065).closePath();
    s.holes.push(new THREE.Path().moveTo(0.02, 0.005).lineTo(0.02, 0.06).lineTo(0.12, 0.06).lineTo(0.12, 0.005).closePath());
    const g = mergeVertices(new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false }));
    const cut = of(g, "x")[5];
    expect(cut.area).toBeCloseTo(200, 1);
    expect(cut.zu).toBeCloseTo((20 * (65 ** 3 - 55 ** 3)) / 12 / 32.5, 0);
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
