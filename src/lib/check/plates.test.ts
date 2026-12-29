import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { sandboxStudio } from "@/lib/model/sandbox";
import { topology } from "@/lib/model/topology";
import { loopGap, plateChecks, plateOf, sharpCorners, type Loop } from "./plates";
import { printedChecks, printFacts } from "./printed";

const prep = (g: THREE.BufferGeometry) => {
  g.userData.topology = topology(g.attributes.position.array, g.index!.array);
  return g;
};
const sandbox = (id: string) => {
  const m = sandboxStudio().find((x) => x.partId === id)!;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  return prep(g);
};
const loop = (pts: [number, number][]): Loop => ({ pts, area: 0, circle: null });
const inst = (key: string, name: string, geometry: THREE.BufferGeometry) => ({ key, name, geometry, matrix: new THREE.Matrix4() });

describe("plates", () => {
  it("reads the sandbox gusset: 4 mm thick, its outline and 24 round holes", () => {
    const p = plateOf(sandbox("PLATE"))!;
    expect(p.t).toBeCloseTo(4, 1);
    expect(p.outer.area).toBeCloseTo(240 * 90, -1);
    expect(p.inner).toHaveLength(24);
    expect(p.inner.every((l) => l.circle && Math.abs(l.circle.r - 8) < 0.1)).toBe(true);
    expect(plateOf(sandbox("TUBE_L"))).toBeNull(); // a tube isn't a plate
  });

  it("tells a pocketed plate from a flat one", () => {
    expect(plateOf(sandbox("PLATE"))!.filled).toBeCloseTo(1, 1);
    // A 100 × 60 × 6 mm plate with a 60 × 40 pocket 4 mm deep: 26,400 of 36,000 mm³.
    const v: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]) => v.push(...[a, b, c, a, c, d].flat().map((x) => x / 1000));
    const ring = (o: number[][], i: number[][]) => o.forEach((_, k) => quad(o[k], o[(k + 1) % 4], i[(k + 1) % 4], i[k]));
    const at = (x0: number, y0: number, x1: number, y1: number, z: number) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]];
    const [low, top, rim, floor] = [at(0, 0, 100, 60, 0), at(0, 0, 100, 60, 6), at(20, 10, 80, 50, 6), at(20, 10, 80, 50, 2)];
    quad(low[3], low[2], low[1], low[0]);
    ring(low, top);
    ring(top, rim);
    ring(rim, floor);
    quad(floor[0], floor[1], floor[2], floor[3]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(v), 3));
    const p = plateOf(prep(mergeVertices(toCreasedNormals(g, 0.6), 1e-6)))!;
    expect(p.t).toBeCloseTo(6);
    expect(p.filled).toBeCloseTo(26400 / 36000, 2);
  });

  it("calls out a solid aluminium plate, not a lightened one", () => {
    const solid = prep(new THREE.BoxGeometry(0.3, 0.2, 0.006));
    const facts = { s: { material: "6061 Aluminum", onshapeMaterial: null, printed: false, setG: null }, g: { material: "6061 Aluminum", onshapeMaterial: null, printed: false, setG: null } };
    const f = plateChecks([inst("s", "Side plate", solid), inst("g", "Gusset", sandbox("PLATE"))], facts);
    expect(f.map((x) => x.id)).toEqual(["plate-solid|s|"]);
    expect(f[0].text).toContain("isn't lightened");
    // A bought one is the maker's: nothing to change on it.
    expect(plateChecks([inst("s", "Solid", solid)], { s: { ...facts.s, cots: true } })).toEqual([]);
  });

  it("measures webs and finds sharp inside corners", () => {
    const a = loop([[0, 0], [10, 0], [10, 10], [0, 10]]);
    const b = loop([[13, 0], [20, 0], [20, 10], [13, 10]]);
    expect(loopGap(a, b).d).toBeCloseTo(3);
    // A square pocket walked clockwise (material on its left): all four corners are sharp.
    expect(sharpCorners(loop([[0, 0], [0, 10], [10, 10], [10, 0]]))).toHaveLength(4);
    // The plate's own outline, counter-clockwise: convex corners are fine.
    expect(sharpCorners(loop([[0, 0], [10, 0], [10, 10], [0, 10]]))).toHaveLength(0);
  });
});

describe("printed parts", () => {
  const bvh = (g: THREE.BufferGeometry) => {
    g.boundsTree = new MeshBVH(g);
    return g;
  };
  const pla = { material: "PLA", onshapeMaterial: null, printed: true, setG: null };
  it("finds thin walls, and stands a standoff on its end (hole upright)", () => {
    const sheet = bvh(prep(new THREE.BoxGeometry(0.05, 0.05, 0.001)));
    expect(printFacts(sheet).minWallMm).toBeCloseTo(1, 1);
    const f = printedChecks([inst("s", "Shim", sheet)], { s: pla });
    expect(f.map((x) => x.id)).toContain("print-thin|s|");
    const so = bvh(sandbox("STANDOFF"));
    const p = printFacts(so);
    expect(p.minWallMm).toBeGreaterThan(3);
    expect(p.sideways).toBe(0);
    expect(printedChecks([inst("x", "Not printed", sheet)], { x: { ...pla, printed: false } })).toHaveLength(0);
  });
});
