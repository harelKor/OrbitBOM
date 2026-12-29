import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { topology } from "@/lib/model/topology";
import { crossDepth, expectedOverlap, findClashes, type ClashInstance } from "./clash";
import { densityOf } from "./density";
import { buildEnvelope, crossingsAt, hull, minRect, outside, perimeter } from "./envelope";
import { meshVolume, weigh } from "./weight";

// A box of w × h × d metres centred at (x, y, z), with its BVH as load.ts gives it.
function box(key: string, w: number, h: number, d: number, x: number, y = 0, z = 0, name = key): ClashInstance {
  const geometry = new THREE.BoxGeometry(w, h, d);
  geometry.boundsTree = new MeshBVH(geometry);
  return { key, name, geometry, matrix: new THREE.Matrix4().makeTranslation(x, y, z), flat: () => true };
}

describe("interference", () => {
  it("finds two boxes overlapping by 2 mm, how deep and where", async () => {
    const c = await findClashes([box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.098)]);
    expect(c).toHaveLength(1);
    expect(c[0].depthMm).toBeLessThan(2.5);
    expect(c[0].at[0]).toBeGreaterThan(45);
    expect(c[0].at[0]).toBeLessThan(55);
    expect(c[0].expected).toBeNull();
  });

  it("leaves parts that only touch, or stand apart", async () => {
    expect(await findClashes([box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.1)])).toHaveLength(0);
    expect(await findClashes([box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.2)])).toHaveLength(0);
    // Face to face and offset sideways (a plate bolted on a tube).
    expect(await findClashes([box("a", 0.1, 0.1, 0.1, 0), box("b", 0.05, 0.05, 0.05, 0.075, 0.02, 0.01)])).toHaveLength(0);
  });

  it("leaves a bellypan touching a tube from below, their edges only meeting on a line", async () => {
    const belly = box("belly", 0.6, 0.6, 0.003, 0.35, 0.35, -0.0015);
    const tube = box("tube", 0.0508, 0.65, 0.0254, 0.05, 0.35, 0.0127);
    expect(await findClashes([belly, tube])).toHaveLength(0);
    expect(await findClashes([tube, belly])).toHaveLength(0);
    const tubeIn = box("tube", 0.0508, 0.65, 0.0254, 0.05, 0.35, 0.0117); // 1 mm into the bellypan
    const c = await findClashes([belly, tubeIn]);
    expect(c).toHaveLength(1);
    expect(c[0].depthMm).toBeGreaterThan(0.5);
  });

  it("finds a part poking into another and a part placed twice in one spot", async () => {
    const plate = box("plate", 0.2, 0.006, 0.1, 0);
    const pin = box("pin", 0.01, 0.05, 0.01, 0.02, 0.02); // goes into the plate 2 mm (its bottom at y = -0.005)
    const c = await findClashes([plate, pin]);
    expect(c).toHaveLength(1);
    expect(c[0].depthMm).toBeGreaterThan(1.5);
    const twice = box("x", 0.05, 0.05, 0.05, 0);
    const same = await findClashes([twice, { ...twice }]);
    expect(same[0].same).toBe(true);
  });

  it("measures how deep, whatever the triangles", async () => {
    const deep = async (a: ClashInstance, b: ClashInstance) => (await findClashes([a, b]))[0]?.depthMm;
    const roller = (key: string, r: number, x: number): ClashInstance => ({ key, name: key, geometry: round(new THREE.CylinderGeometry(r, r, 0.3, 64)), matrix: new THREE.Matrix4().makeTranslation(x, 0, 0) });
    expect(Math.abs((await deep(box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.06))) - 40)).toBeLessThan(1.3); // found to 3%
    expect(await deep(box("a", 0.3, 0.3, 0.006, 0), box("b", 0.3, 0.3, 0.006, 0.02, 0.03, 0.005))).toBeCloseTo(1, 1); // two plates, 1 mm into each other
    expect(await deep(box("plate", 0.2, 0.006, 0.1, 0), box("pin", 0.01, 0.05, 0.01, 0.02, 0.0265))).toBeCloseTo(1.5, 1);
    expect(Math.abs((await deep(roller("a", 0.025, 0), roller("b", 0.025, 0.049))) - 1)).toBeLessThan(0.15);
    // A Ø10 pin right through the middle of a plate: half its own width, not the length it sticks out.
    const thin = { ...holed("Plate", null), matrix: new THREE.Matrix4().makeScale(1, 1, 1) };
    expect(await deep(rod("Pin", 0.005), thin)).toBeCloseTo(5, 0);
    expect(await deep(rod("Pin", 0.0065), holed("Plate", 0.006))).toBeCloseTo(0.5, 0); // Ø13 in a Ø12 hole
  });

  it("gives no number for a mesh that doesn't close", async () => {
    const open = box("open", 0.1, 0.1, 0.1, 0);
    open.geometry.setIndex([...open.geometry.index!.array].slice(6));
    open.geometry.boundsTree = new MeshBVH(open.geometry);
    const c = await findClashes([open, box("b", 0.1, 0.1, 0.1, 0.03, 0.03, 0.03)]);
    expect(c[0].depthMm).toBe(0);
  });

  it("finds a part wholly inside another's material, not one in its bore", async () => {
    const c = await findClashes([box("big", 0.1, 0.1, 0.1, 0), box("small", 0.02, 0.02, 0.02, 0.01)]);
    expect(c).toHaveLength(1);
    expect(Math.abs(c[0].depthMm - 50)).toBeLessThan(1.6); // found to 3%
    const hub = holed("Hub", 0.03);
    const pin: ClashInstance = { ...rod("Pin", 0.005), geometry: round(new THREE.CylinderGeometry(0.005, 0.005, 0.004, 24)), matrix: new THREE.Matrix4().makeTranslation(0, -0.005, 0) };
    expect(await findClashes([hub, pin])).toHaveLength(0);
  });

  it("skips ignored pairs and knows screws and gears by name", async () => {
    const pair = [box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.098, 0, 0, "SHCS #10-32 x 1.0")];
    expect(await findClashes(pair, { ignored: new Set(["a|b"]) })).toHaveLength(0);
    expect(expectedOverlap("M5 x 12 button head")).toBe("screw or insert");
    expect(expectedOverlap("36T HTD pulley")).toBe("gear, belt or chain");
    expect(expectedOverlap("Side plate")).toBeNull();
  });

  // A rod of radius r along Y, and a 100 × 100 × 10 mm plate with a hole up its middle (or none).
  const round = (g: THREE.BufferGeometry) => {
    const m = mergeVertices(toCreasedNormals(g.deleteAttribute("uv").scale(1000, 1000, 1000), 0.6).scale(0.001, 0.001, 0.001), 1e-6); // a corner per face, as Onshape sends them
    m.boundsTree = new MeshBVH(m);
    m.userData.topology = topology(m.attributes.position.array, m.index!.array);
    return m;
  };
  const rod = (name: string, r: number, x = 0): ClashInstance => ({ key: "rod", name, geometry: round(new THREE.CylinderGeometry(r, r, 0.04, 24)), matrix: new THREE.Matrix4().makeTranslation(x, 0, 0) });
  const holed = (name: string, r: number | null): ClashInstance => {
    const s = new THREE.Shape().moveTo(-0.05, -0.05).lineTo(0.05, -0.05).lineTo(0.05, 0.05).lineTo(-0.05, 0.05).closePath();
    if (r) s.holes.push(new THREE.Path().absarc(0, 0, r, 0, Math.PI * 2, true));
    return { key: "plate", name, geometry: round(new THREE.ExtrudeGeometry(s, { depth: 0.01, bevelEnabled: false, curveSegments: 24 }).rotateX(Math.PI / 2)), matrix: new THREE.Matrix4() };
  };
  const kind = async (a: ClashInstance, b: ClashInstance) => {
    const c = await findClashes([a, b]);
    expect(c).toHaveLength(1);
    return c[0].expected;
  };

  it("calls a screw fine only in a hole on its axis", async () => {
    expect(await kind(rod("SHCS M10 x 40", 0.005), holed("Side plate", 0.0035))).toBe("screw or insert"); // tapped
    expect(await kind(rod("SHCS M10 x 40", 0.005), holed("Side plate", null))).toBeNull();
    expect(await kind(rod("SHCS M10 x 40", 0.005, 0.03), holed("Side plate", 0.0035))).toBeNull(); // beside its hole
    expect(await kind(rod("Shaft", 0.005), holed("Bolt-on bracket", 0.0035))).toBeNull();
  });

  it("calls gear and chain words fine only when both parts have one", async () => {
    const one = (name: string) => box("a", 0.1, 0.1, 0.1, 0, 0, 0, name);
    const two = (name: string) => box("b", 0.1, 0.1, 0.1, 0.09, 0, 0, name);
    expect(await kind(one("Chain tensioner plate"), two("Battery"))).toBeNull();
    expect(await kind(one("36T gear"), two("18T pinion"))).toBe("gear, belt or chain");
  });

  it("calls a belt fine on a round part turning with it, whatever that part is called", async () => {
    const belt: ClashInstance = { key: "belt", name: "36T 5mm belt", geometry: round(new THREE.CylinderGeometry(0.03, 0.03, 0.009, 48)), matrix: new THREE.Matrix4().makeTranslation(0.02, 0, 0) };
    expect(await kind(belt, rod("1690-26-421-06A", 0.012))).toBe("gear, belt or chain");
    expect(await kind(belt, box("a", 0.1, 0.004, 0.06, 0, 0, 0, "1690-26-421-07A"))).toBeNull();
  });

  it("only counts triangles going through each other", () => {
    const t = (a: number[], b: number[], c: number[]) => new THREE.Triangle(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c));
    expect(crossDepth(t([0, 0, 0], [1, 0, 0], [0, 1, 0]), t([0.2, 0.2, -0.1], [0.2, 0.2, 0.3], [0.3, 0.2, 0]))).toBeCloseTo(0.1);
    expect(crossDepth(t([0, 0, 0], [1, 0, 0], [0, 1, 0]), t([0.2, 0.2, 0], [0.2, 0.2, 0.3], [0.3, 0.2, 0]))).toBe(0);
  });
});

describe("weight", () => {
  it("measures a mesh's volume and weighs it by material", () => {
    const g = new THREE.BoxGeometry(0.1, 0.1, 0.1); // 1000 cm³
    const v = meshVolume(g.attributes.position.array, g.index!.array) * 1e6;
    expect(v).toBeCloseTo(1000, 3);
    const facts = new Map([
      ["al", { material: "6061 Aluminum Plate 1/4\"", onshapeMaterial: null, printed: false, setG: null }],
      ["pla", { material: "PLA", onshapeMaterial: null, printed: true, setG: null }],
      ["motor", { material: null, onshapeMaterial: "Aluminum - 6061", printed: false, setG: 540 }],
    ]);
    const w = weigh(
      [
        { key: "al", name: "Plate", systemId: "s1", count: 2, volumeCm3: 100 },
        { key: "pla", name: "Bracket", systemId: "s1", count: 1, volumeCm3: 10 },
        { key: "motor", name: "Kraken", systemId: "s2", count: 1, volumeCm3: 300 },
        { key: "x", name: "Mystery", systemId: null, count: 1, volumeCm3: 1 },
      ],
      facts,
    );
    expect(w.parts.find((p) => p.key === "al")).toMatchObject({ eachG: 270, source: "material" });
    expect(w.parts.find((p) => p.key === "pla")?.source).toBe("printed");
    expect(w.parts.find((p) => p.key === "motor")).toMatchObject({ eachG: 540, source: "set" });
    expect(w.parts.find((p) => p.key === "x")?.source).toBe("guess");
    expect(w.parts[0].key).toBe("al"); // 540 g in all, before the 540 g motor (sorted stable) or equal
    expect(w.totalG).toBe(Math.round(540 + 10 * 1.24 * 0.6 + 540 + 2.7));
    expect(w.bySystem.find((s) => s.systemId === "s2")?.g).toBe(540);
  });

  it("knows the usual materials", () => {
    expect(densityOf("Aluminum - 7075")).toBe(2.81);
    expect(densityOf("Stainless Steel")).toBe(8.0);
    expect(densityOf("Polycarbonate 1/8\"")).toBe(1.2);
    expect(densityOf("Aluminum plate")).toBe(2.7);
    expect(densityOf("Unknown", "Steel")).toBe(7.85);
    expect(densityOf("plate")).toBeNull();
  });
});

describe("frame perimeter", () => {
  it("hulls, measures and finds what sticks out", () => {
    const sq = hull([0, 0, 700, 0, 700, 700, 0, 700, 350, 350, 100, 0]);
    expect(sq).toHaveLength(8);
    expect(perimeter(sq)).toBeCloseTo(2800);
    expect(minRect(hull([0, 0, 800, 0, 800, 600, 0, 600]))).toEqual({ length: 800, width: 600 });
    expect(outside(sq, 750, 350)).toBeCloseTo(50);
    expect(outside(sq, 350, 350)).toBeLessThan(0);
    const env = buildEnvelope(
      [
        { key: "frame", name: "Frame", outline: [0, 0, 700, 0, 700, 700, 0, 700], frame: [0, 0, 700, 0, 700, 700, 0, 700] },
        { key: "intake", name: "Intake", outline: [100, 650, 600, 650, 600, 800, 100, 800], frame: [] },
      ],
      900,
    )!;
    expect(env.perimeterMm).toBeCloseTo(2800);
    expect(env.out).toEqual([{ key: "intake", name: "Intake", mm: 100 }]);
    expect(env.outlineMm).toBeGreaterThan(2800);
    expect(env.heightMm).toBe(900);
  });
});

describe("the frame measured up to a height", () => {
  const at = (g: THREE.BufferGeometry, height: number) => {
    const pos = g.attributes.position.array;
    const corners: number[] = [];
    for (let k = 0; k < pos.length; k += 3) corners.push(pos[k], pos[k + 2], pos[k + 1]); // y is up here
    return { cross: crossingsAt(corners, g.index!.array, height), corners };
  };
  it("counts a sloping arm as far out as it is there", () => {
    // 600 long and 40 thick, leaning 45° out of the corner at the floor.
    const arm = new THREE.BoxGeometry(600, 40, 40).translate(300, 0, 0).rotateZ(Math.PI / 4);
    const { cross } = at(arm, 200);
    const xs = cross.filter((_, i) => i % 2 === 0);
    // Its underside crosses 200 mm up at x = 200 + 40 / √2 · 1 = 228.3, its top at 171.7.
    expect(Math.max(...xs)).toBeCloseTo(200 + 20 * Math.SQRT2, 3);
    expect(Math.min(...xs)).toBeCloseTo(200 - 20 * Math.SQRT2, 3);
  });
  it("adds nothing for a part wholly under or over it", () => {
    expect(at(new THREE.BoxGeometry(700, 100, 700).translate(0, 50, 0), 200).cross).toEqual([]);
    expect(at(new THREE.BoxGeometry(700, 100, 700).translate(0, 500, 0), 200).cross).toEqual([]);
  });
});

describe("weighing a part with no known material", () => {
  it("counts a printed one as printed plastic, anything else as aluminium", async () => {
    const { weighOne } = await import("./weight");
    const printed = weighOne(100, { material: null, onshapeMaterial: null, printed: true, setG: null });
    expect(printed.source).toBe("guess");
    expect(printed.g).toBeCloseTo(100 * 1.24 * 0.6);
    expect(weighOne(100, { material: null, onshapeMaterial: null, printed: false, setG: null }).g).toBeCloseTo(270);
  });
});

describe("weighing a part in a team print material", () => {
  it("uses its effective density, with no printed share", async () => {
    const { weighOne } = await import("./weight");
    const { teamPrintMaterial } = await import("@/config/printMaterials");
    const { densityOf } = await import("./density");
    for (const name of ["PLA High", "PLA Low", "PA-612 High", "PA-612 Low", "Markforged", "Nylon SLS"]) {
      const w = weighOne(100, { material: teamPrintMaterial(name)!.material, onshapeMaterial: name, printed: true, setG: null });
      expect(w).toMatchObject({ source: "material", material: name });
      expect(w.g).toBeCloseTo(100 * teamPrintMaterial(name)!.density);
    }
    // The team's material wins over Onshape's; Onshape's fills in when the team's isn't known.
    expect(weighOne(100, { material: "Steel plate", onshapeMaterial: "Aluminum - 6061", printed: false, setG: null })).toMatchObject({ g: 785, material: "Steel plate" });
    expect(weighOne(100, { material: "6061 Aluminum", onshapeMaterial: "PLA High", printed: false, setG: null }).g).toBeCloseTo(270);
    expect(weighOne(100, { material: "Mystery", onshapeMaterial: "Aluminum - 6061", printed: false, setG: null })).toMatchObject({ material: "Aluminum - 6061", source: "material" });
    // Plain PLA still gets solid density × the printed share; a weight set by hand still wins.
    expect(weighOne(100, { material: "PLA", onshapeMaterial: "PLA", printed: true, setG: null }).g).toBeCloseTo(100 * 1.24 * 0.6);
    expect(weighOne(100, { material: "PLA", onshapeMaterial: "PLA High", printed: true, setG: 42 }).g).toBe(42);
    // Solid density (plates, stress) reads them as their base material.
    expect(densityOf("PA-612 Low")).toBeCloseTo(1.14);
    expect(densityOf("Markforged")).toBeCloseTo(1.2);
  });
});

describe("reweigh", () => {
  it("puts a set weight in and takes it out again", async () => {
    const { reweigh } = await import("./weight");
    const facts = { material: "Aluminum", onshapeMaterial: null, printed: false, setG: null };
    const w = weigh([{ key: "m", name: "Motor", systemId: "s", count: 2, volumeCm3: 100 }], new Map([["m", facts]]));
    expect(w.totalG).toBe(540);
    const set = reweigh(w, "m", 500, facts);
    expect(set.totalG).toBe(1000);
    expect(set.parts[0].source).toBe("set");
    expect(reweigh(set, "m", null, facts).totalG).toBe(540);
  });
});

describe("overlap shape (the red in Show)", () => {
  it("draws the overlap's surface and crossing lines where the parts overlap, nothing for touching ones", async () => {
    const { overlapShape } = await import("./overlap");
    const plate = box("plate", 0.2, 0.006, 0.1, 0);
    const pin = box("pin", 0.01, 0.05, 0.01, 0.02, 0.02); // 2 mm into the plate's top
    const s = overlapShape(plate, pin)!;
    expect(s.tris.length).toBeGreaterThan(0);
    expect(s.lines.length).toBeGreaterThan(0);
    // The red stays in the overlap: x 15–25 mm, y -5 to 3 mm, z -5 to 5 mm.
    expect(s.box.min.x).toBeGreaterThan(0.0149);
    expect(s.box.max.x).toBeLessThan(0.0251);
    expect(s.box.min.y).toBeGreaterThan(-0.0051);
    expect(s.box.max.y).toBeLessThan(0.0031);
    expect(overlapShape(box("a", 0.1, 0.1, 0.1, 0), box("b", 0.1, 0.1, 0.1, 0.2))).toBeNull();
    // Side by side, same thickness: the shared faces are red.
    const flush = overlapShape(box("a", 0.1, 0.01, 0.1, 0), box("b", 0.1, 0.01, 0.1, 0.09))!;
    expect(flush.tris.length).toBeGreaterThan(0);
    expect(flush.box.min.x).toBeGreaterThan(0.0399);
    expect(flush.box.max.x).toBeLessThan(0.0501);
  });
});
