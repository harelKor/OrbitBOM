import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { sandboxStudio } from "@/lib/model/sandbox";
import { topology } from "@/lib/model/topology";
import { contacts, floating, holeOffsets, screwChecks, screwThrough, touchArea, worldBoxes, type Inst } from "./connections";
import { cylinders } from "./features";
import { accessChecks } from "./access";

// The sandbox's parts, prepared as the viewer does: BVH and topology on each mesh.
const meshes = sandboxStudio();
const geo = (id: string) => {
  const m = meshes.find((x) => x.partId === id)!;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
  g.setIndex(new THREE.BufferAttribute(m.indices, 1));
  g.boundsTree = new MeshBVH(g);
  g.userData.topology = topology(g.attributes.position.array, g.index!.array);
  return g;
};
const PLATE = geo("PLATE"); // 240 × 90 × 4 mm, 16 mm holes every 30 mm from 15 mm
const STANDOFF = geo("STANDOFF"); // Ø12.7 outside, Ø5 hole, 100 mm long along Z
const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
const inst = (key: string, name: string, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): Inst => ({ key, name, geometry, matrix });

describe("round features", () => {
  it("finds the plate's holes and the standoff's bore and outside", () => {
    const holes = cylinders(PLATE).filter((c) => c.hole);
    expect(holes).toHaveLength(24);
    expect(holes[0].r).toBeCloseTo(0.008, 4);
    const so = cylinders(STANDOFF);
    expect(so.find((c) => c.hole)?.r).toBeCloseTo(0.0025, 4);
    expect(so.find((c) => !c.hole)?.r).toBeCloseTo(0.00635, 4);
  });
});

describe("touch area", () => {
  it("measures the faces two parts share", () => {
    // Stacked face to face: the plate's face less its 24 holes; end to end: one 90 × 4 mm end.
    const face = 0.24 * 0.09 - 24 * Math.PI * 0.008 ** 2;
    const stacked = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0, 0, 0.004))];
    expect(touchArea(stacked, 0, 1) / face).toBeGreaterThan(0.85);
    expect(touchArea(stacked, 0, 1) / face).toBeLessThan(1.15);
    const ends = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0.24, 0, 0))];
    expect(touchArea(ends, 0, 1)).toBeGreaterThan(0.5 * 0.09 * 0.004);
    expect(touchArea(ends, 0, 1)).toBeLessThan(2 * 0.09 * 0.004);
    const apart = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0, 0, 0.01))];
    expect(touchArea(apart, 0, 1)).toBe(0);
  });
});

describe("connections", () => {
  it("finds a part that touches nothing", async () => {
    const list = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0, 0, 0.004)), inst("c", "Lost plate", PLATE, at(1, 0, 0))];
    const boxes = worldBoxes(list);
    const touching = await contacts(list, boxes);
    expect(touching).toHaveLength(1);
    const f = floating(list, boxes, touching);
    expect(f).toHaveLength(1);
    expect(f[0].names).toEqual(["Lost plate"]);
  });

  it("finds holes of stacked plates half a millimetre apart, not lined-up ones", async () => {
    const off = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0.0005, 0, 0.004))];
    const f = holeOffsets(off, await contacts(off, worldBoxes(off)));
    expect(f).toHaveLength(1);
    expect(f[0].copies).toBe(24);
    expect(f[0].text).toContain("0.5 mm off");
    const lined = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0, 0, 0.004))];
    expect(holeOffsets(lined, await contacts(lined, worldBoxes(lined)))).toHaveLength(0);
  });

  it("says which screw still goes through two holes off each other", () => {
    // Two Ø5.5 clearance holes 0.3 mm apart leave 5.5 - 0.3 = 5.2 mm: an M5 passes. 0.7 mm: 4.8, it doesn't.
    expect(screwThrough(0.00275, 0.00275, 0.0003)).toEqual({ most: expect.closeTo(5.2), wants: 5 });
    expect(screwThrough(0.00275, 0.00275, 0.0007).most).toBeCloseTo(4.8);
    // An M5 thread (Ø4.2) under a Ø5.5 hole: the M5 has 0.25 mm to give each way.
    expect(screwThrough(0.0021, 0.00275, 0.0002)).toEqual({ most: expect.closeTo(5.1), wants: 5 });
    expect(screwThrough(0.0021, 0.00275, 0.0004).most).toBeLessThan(5);
  });

  it("checks a screw against its holes, its length, and joints held by one screw", () => {
    // A 12.7 mm "screw" (the standoff shape) through two plates' 16 mm holes: loose; sticking out.
    const list = [inst("a", "Plate A", PLATE, at(0, 0, 0)), inst("b", "Plate B", PLATE, at(0, 0, 0.004)), inst("s", "SHCS 1/2-13 x 4", STANDOFF, at(0.015, 0.015, -0.002))];
    const { findings, screws } = screwChecks(list, worldBoxes(list));
    expect(screws).toHaveLength(1);
    const kinds = findings.map((f) => f.kind);
    expect(kinds.filter((k) => k === "hole-size")).toHaveLength(2);
    expect(findings.find((f) => f.kind === "hole-size")?.text).toContain("loose");
    expect(findings.some((f) => f.kind === "screw-length" && f.text.includes("sticks out"))).toBe(true);
    expect(findings.find((f) => f.kind === "one-screw")?.names.sort()).toEqual(["Plate A", "Plate B"]);
  });
});

describe("access", () => {
  // A #10-ish screw standing up: Ø4.8 shaft 20 mm long under a Ø8 head 5 mm tall, head on top.
  const screwGeo = (() => {
    const shaft = new THREE.CylinderGeometry(0.0024, 0.0024, 0.02, 24, 1);
    shaft.translate(0, 0.01, 0);
    const head = new THREE.CylinderGeometry(0.004, 0.004, 0.005, 24, 1);
    head.translate(0, 0.0225, 0);
    const g = mergeGeometries([shaft, head])!;
    g.boundsTree = new MeshBVH(g);
    g.userData.topology = topology(g.attributes.position.array, g.index!.array);
    return g;
  })();
  const lid = (y: number) => {
    const g = new THREE.BoxGeometry(0.1, 0.004, 0.1);
    g.boundsTree = new MeshBVH(g);
    g.userData.topology = topology(g.attributes.position.array, g.index!.array);
    return inst("lid", "Cover plate", g, at(0, y, 0));
  };
  const run = (y: number) => {
    const list = [inst("s", "SHCS #10-32 x 0.75", screwGeo, at(0, 0, 0)), lid(y)];
    const boxes = worldBoxes(list);
    return accessChecks(list, boxes, screwChecks(list, boxes).screws);
  };
  it("finds no room for a key, a short key only, or nothing", () => {
    // The head's top is at y = 25 mm; the lid's underside at y - 2 mm.
    expect(run(0.025 + 0.007)[0]).toMatchObject({ kind: "access", level: "warn" });
    expect(run(0.025 + 0.032)[0]).toMatchObject({ kind: "access", level: "info" });
    expect(run(0.025 + 0.2)).toHaveLength(0);
  });
});
