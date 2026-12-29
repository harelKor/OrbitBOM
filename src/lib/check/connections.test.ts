import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeGeometries, mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { sandboxStudio } from "@/lib/model/sandbox";
import { topology } from "@/lib/model/topology";
import { contacts, floating, holeOffsets, nominalOf, screwChecks, screwOf, screwThrough, touchArea, worldBoxes, type Inst } from "./connections";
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

// A mesh prepared as the viewer does.
const ready = (g: THREE.BufferGeometry) => {
  g.boundsTree = new MeshBVH(g);
  g.userData.topology = topology(g.attributes.position.array, g.index!.array);
  return g;
};
// Corners shared inside a face, split along its sharp edges, as Onshape's meshes come. (In mm
// meanwhile: three.js joins corners less than a hundredth of a unit apart.)
const weld = (g: THREE.BufferGeometry) => mergeVertices(toCreasedNormals(g.deleteAttribute("normal").deleteAttribute("uv").scale(1000, 1000, 1000), 0.6).scale(1e-3, 1e-3, 1e-3), 1e-7);
const slabShape = () => new THREE.Shape([new THREE.Vector2(-0.03, -0.03), new THREE.Vector2(0.03, -0.03), new THREE.Vector2(0.03, 0.03), new THREE.Vector2(-0.03, 0.03)]);
// A slab lying on z = 0..t with holes [x, y, r], outlined by `edge` or 60 × 60 round the middle.
const slab = (t: number, holes: [number, number, number][] = [], s = slabShape()) => {
  for (const [x, y, r] of holes) s.holes.push(new THREE.Path().absarc(x, y, r, 0, 2 * Math.PI, true));
  return weld(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 24 }));
};
const disc = (r: number) => new THREE.Shape().absarc(0, 0, r, 0, 2 * Math.PI, false) as THREE.Shape;
// A screw pointing down, the underside of its head at z = 0.
const screw = (d: number, len: number, head: THREE.BufferGeometry) => {
  const shaft = new THREE.CylinderGeometry(d / 2, d / 2, len, 32).rotateX(Math.PI / 2).translate(0, 0, -len / 2);
  return ready(mergeGeometries([shaft, head].map(weld))!);
};
const cap = (r: number, h: number) => new THREE.CylinderGeometry(r, r, h, 32).rotateX(Math.PI / 2).translate(0, 0, h / 2);

describe("a screw longer than its blind hole", () => {
  // A 4 mm plate on a block with an M5 thread 8 mm deep: 12 mm under the head.
  const plate = ready(slab(0.004, [[0, 0, 0.00275]]));
  const block = ready(mergeGeometries([slab(0.01).translate(0, 0, -0.022), slab(0.008, [[0, 0, 0.0021]]).translate(0, 0, -0.012)])!);
  it.each([
    [10, null],
    [12, null],
    [14, "2.0 mm longer"],
    [20, "8.0 mm longer"],
  ])("M5 × %i: %s", (len, says) => {
    const list = [inst("p", "Plate", plate, at(0, 0, -0.004)), inst("b", "Block", block, at(0, 0, 0)), inst("s", `SHCS M5x0.80 x ${len}`, screw(0.005, len / 1000, cap(0.00425, 0.005)), at(0, 0, 0))];
    const { findings } = screwChecks(list, worldBoxes(list));
    const f = findings.find((x) => x.text.includes("blind hole"));
    if (!says) return expect(f).toBeUndefined();
    expect(f).toMatchObject({ kind: "screw-length", level: "warn", names: [expect.any(String), "Block"] });
    expect(f!.text).toContain(says);
  });
});

describe("a screw's size and shape", () => {
  it("reads the size its name gives", () => {
    expect(nominalOf("SHCS M5x0.80 x 12")).toBeCloseTo(0.005);
    expect(nominalOf("M3 Button Head")).toBeCloseTo(0.003);
    expect(nominalOf("Screw #10-32 x 0.75")).toBeCloseTo(0.00483);
    expect(nominalOf("1/4-20 x 1")).toBeCloseTo(0.00635);
    expect(nominalOf("1690-27-411-01A")).toBeNull();
  });
  const cone = new THREE.CylinderGeometry(0.005, 0.0025, 0.0028, 32).rotateX(Math.PI / 2).translate(0, 0, 0.0014);
  const dome = new THREE.SphereGeometry(0.00475, 32, 12, 0, 2 * Math.PI, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.58);
  it.each([
    ["cap", cap(0.00425, 0.005), 0.012, 0.012],
    ["button", dome, 0.012, 0.012],
    ["flat", cone, 0.0092, 0.012], // sold by its whole length, its head sits in the part
    ["short cap", cap(0.00425, 0.005), 0.005, 0.005], // its head is as long as its shaft
  ])("%s head: Ø5, its own length, its head up", (_, head, shaft, len) => {
    const s = screwOf([inst("s", "M5 x 0.8 screw", screw(0.005, shaft, head.clone()), at(0, 0, 0))], 0)!;
    expect(s.d * 1000).toBeCloseTo(5, 1);
    expect(s.head).not.toBeNull();
    expect(s.dir.z).toBeCloseTo(-1);
    expect(s.len * 1000).toBeCloseTo(len * 1000, 1);
  });
});

describe("one screw", () => {
  const plate = ready(slab(0.004, [[0, 0, 0.00275]]));
  const joint = async (g: THREE.BufferGeometry) => {
    const list = [inst("p", "Plate", plate, at(0, 0, -0.004)), inst("x", "1690-27-411-02A", ready(g), at(0, 0, 0)), inst("s", "SHCS M5 x 16", screw(0.005, 0.016, cap(0.00425, 0.005)), at(0, 0, 0))];
    return screwChecks(list, worldBoxes(list)).findings.filter((f) => f.kind === "one-screw");
  };
  const hex = () => new THREE.Shape(Array.from({ length: 6 }, (_, i) => new THREE.Vector2(Math.cos((i * Math.PI) / 3) * 0.0073, Math.sin((i * Math.PI) / 3) * 0.0073)));
  it("says nothing of a standoff, round or hex, whatever its name", async () => {
    expect(await joint(slab(0.04, [[0, 0, 0.0021]], disc(0.0065)).translate(0, 0, -0.044))).toEqual([]);
    expect(await joint(slab(0.04, [[0, 0, 0.0021]], hex()).translate(0, 0, -0.044))).toEqual([]);
  });
  it("still names a plate or block that can turn", async () => {
    expect(await joint(slab(0.012, [[0, 0, 0.0021]]).translate(0, 0, -0.016))).toHaveLength(1);
  });
});

describe("holes that aren't for a screw", () => {
  it("leaves out bores and rounded corners half a millimetre off", async () => {
    const pair = async (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const list = [inst("a", "Gear A", ready(a), at(0, 0, 0)), inst("b", "Gear B", ready(b), at(0.0005, 0, 0.004))];
      return holeOffsets(list, await contacts(list, worldBoxes(list)));
    };
    expect(await pair(slab(0.004, [[0, 0, 0.0025]]), slab(0.004, [[0, 0, 0.0025]]))).toHaveLength(1);
    expect(await pair(slab(0.004, [[0, 0, 0.011]]), slab(0.004, [[0, 0, 0.011]]))).toEqual([]);
    // A slot: its two ends are half circles.
    const slot = () => {
      const s = slabShape();
      const p = new THREE.Path().moveTo(-0.01, -0.0025).lineTo(0.01, -0.0025).absarc(0.01, 0, 0.0025, -Math.PI / 2, Math.PI / 2, false).lineTo(-0.01, 0.0025).absarc(-0.01, 0, 0.0025, Math.PI / 2, (3 * Math.PI) / 2, false);
      s.holes.push(p as THREE.Path);
      return slab(0.004, [], s);
    };
    expect(await pair(slot(), slot())).toEqual([]);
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
