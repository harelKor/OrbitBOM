import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { mergeGeometries, mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import type { Inst } from "@/lib/check/connections";
import { topology } from "@/lib/model/topology";
import { cameBack, cameraFor, canJoin, changeSub, copiesOfGroup, emptyColumn, fold, hanging, inOrder, join, newStep, putBack, readKept, rename, setDir, shortName, split, stillThere, swap, takeOff, takeSub, takenOf, titleOf, toolFor, turnRound, withRest, type ApartStep, type Box, type Column, type Take, type Turning } from "./apart";
import { holdsOf, makePlanner } from "./apartPlan";
import { makeBuild, type BuildStep } from "./check";
import { copyItem, covers, itemKey } from "./copies";
import { cleanGuide, projector, type V3 } from "./guide";

const take = (id: string, ...copies: string[]): Take => ({ id, moves: [{ copies, out: [[0, 0, 50]] }], by: [], dir: null });
const ids = (c: Column) => c.groups.map((g) => `${g.id}:${copiesOfGroup(g).join("+")}`);

describe("the list of what came off", () => {
  const three = () => takeOff(newStep(takeOff(takeOff(emptyColumn(), take("1", "a#1"), "A"), take("2", "b#1"), "B"))!, take("3", "c#1"), "C");
  it("gathers things into a step until the next one is started", () => {
    expect(ids(three())).toEqual(["A:a#1+b#1", "C:c#1"]);
    expect(inOrder(three()).map((g) => g.id)).toEqual(["C", "A"]);
    expect(newStep(emptyColumn())).toEqual(emptyColumn());
  });
  it("makes each part a step when asked, with more of the same part in it", () => {
    let c = takeOff(emptyColumn(), take("1", "a#1"), "A", true);
    c = takeOff(c, take("2", "a#2"), "B", true);
    c = takeOff(c, take("3", "b#1"), "C", true);
    expect(ids(c)).toEqual(["A:a#1+a#2", "C:b#1"]);
  });
  it("puts back the last thing, down to nothing", () => {
    let c = three();
    c = putBack(c);
    expect(ids(c)).toEqual(["A:a#1+b#1"]);
    c = putBack(c);
    expect(ids(c)).toEqual(["A:a#1"]);
    expect(c.fresh).toBe(false);
    c = putBack(putBack(c));
    expect(c).toEqual(emptyColumn());
  });
  it("joins, splits, renames and changes places", () => {
    const c = three();
    expect(ids(join(c, "A"))).toEqual(["A:a#1+b#1+c#1"]);
    expect(canJoin(c, "C")).toBe(false); // nothing was built before it
    expect(ids(split(c, "A", 1, "N"))).toEqual(["A:a#1", "N:b#1", "C:c#1"]);
    expect(split(c, "A", 2, "N")).toBe(c);
    expect(ids(swap(c, "A"))).toEqual(["C:c#1", "A:a#1+b#1"]);
    expect(rename(c, "A", "  Wheels ").groups[0].title).toBe("Wheels");
    expect(rename(rename(c, "A", "x"), "A", " ").groups[0].title).toBeNull();
  });
  it("keeps a sub-assembly whole and by itself", () => {
    let c = takeSub(three(), take("4", "d#1", "e#1"), "S", "Gearbox");
    c = takeOff(c, take("5", "f#1"), "F");
    expect(ids(c)).toEqual(["A:a#1+b#1", "C:c#1", "S:d#1+e#1", "F:f#1"]);
    expect(canJoin(c, "S")).toBe(false);
    expect(canJoin(c, "C")).toBe(false);
    c = changeSub(c, "S", (own) => takeOff(own, take("6", "e#1"), "E"));
    expect(takenOf(c.groups[2].sub!.column)).toEqual(new Set(["e#1"]));
  });
  it("comes back from the device without what left meanwhile", () => {
    const kept = readKept(JSON.stringify({ v: 1, column: three(), alone: false, at: 1 }));
    expect(kept && ids(stillThere(kept.column, new Set(["b#1", "c#1"])))).toEqual(["A:b#1", "C:c#1"]);
    expect(kept && ids(stillThere(kept.column, new Set(["a#1"])))).toEqual(["A:a#1"]);
    for (const bad of [null, "", "{", "{}", '{"v":1,"column":{"groups":[{}]}}', '{"v":2}']) expect(readKept(bad)).toBeNull();
  });
  it("knows what Undo brings back, and where a picture is taken from once that is known", () => {
    const c = takeSub(three(), take("4", "d#1", "e#1"), "S", "Gearbox");
    expect(cameBack(c, three()).flatMap((m) => m.copies)).toEqual(["d#1", "e#1"]);
    expect(cameBack(c, c)).toEqual([]);
    const inner = changeSub(c, "S", (own) => takeOff(own, take("6", "e#1"), "E"));
    const dirs = setDir(setDir(inner, "6", [1, 0, 0]), "2", [0, 1, 0]);
    expect(dirs.groups[2].sub!.column.groups[0].takes[0].dir).toEqual([1, 0, 0]);
    expect(dirs.groups[0].takes.map((t) => t.dir)).toEqual([null, [0, 1, 0]]);
  });
  it("finds what nothing holds any more", () => {
    const touching = new Map([["frame", ["plate"]], ["plate", ["frame", "wheel"]], ["wheel", ["plate", "hub"]], ["hub", ["wheel"]], ["lost", []]]);
    expect(hanging(new Set(["frame", "wheel", "hub", "lost"]), touching, new Set(["frame"]), ["plate"]).sort()).toEqual(["hub", "wheel"]);
    // With no steps yet the biggest piece is what stays.
    expect(hanging(new Set(["frame", "wheel", "hub"]), touching, new Set(), ["plate"])).toEqual(["frame"]);
  });
});

describe("names and tools", () => {
  it("calls parts as a step's title would", () => {
    expect(shortName("Hex socket head cap screw M5x0.80 x 16")).toBe("M5x16");
    expect(shortName("Plain washer normal grade A M5")).toBe("M5 washer");
    expect(shortName("1690-26-411-05A Bearing Plate")).toBe("Bearing Plate");
    expect(shortName("1690-26-411-05A")).toBe("411-05A");
    expect(shortName('1/2" Hex Bore Bearing (1.125" OD, 0.313" WD, Shielded, Flanged)')).toBe('1/2" Hex Bore Bearing');
  });
  it("makes a plain title from the parts", () => {
    const name = (c: string) => ({ s: "Socket button head screw M5x0.8 x 16", p: "1690-26-411-05A Bearing Plate", w: "Wheel", g: "Gear", h: "Hub" })[itemKey(c)]!;
    expect(titleOf(["s#1", "s#2", "s#3", "s#4", "p#1"], name)).toBe("4 × M5x16 and Bearing Plate");
    expect(titleOf(["p#1"], name)).toBe("Bearing Plate");
    expect(titleOf(["w#1", "p#1", "g#1", "h#1", "s#1"], name)).toBe("Wheel, Bearing Plate and 3 more");
    expect(titleOf(["s#1", "p#1"], name, "he")).toBe("M5x16 ו-Bearing Plate");
  });
  it("knows the key from the screw's size and head", () => {
    expect(toolFor("Hex socket head cap screw M5x0.80 x 12")).toBe("4 mm hex key");
    expect(toolFor("Socket button head screw M5x0.8 x 35")).toBe("3 mm hex key");
    expect(toolFor('#10-32 x 1/2" SHCS')).toBe('5/32" hex key');
    expect(toolFor("M5 nut")).toBe("8 mm wrench");
    expect(toolFor("M5x12")).toBeNull(); // the head isn't said
    expect(toolFor("Bearing Plate")).toBeNull();
  });
  it("folds single copies into their part when all are there", () => {
    const all = new Map([["a", ["1", "2"]], ["b", ["1", "2"]]]);
    expect(fold(["a#1", "a#2", "b#1"], all)).toEqual(["a", "b#1"]);
  });
  it("aims the camera so that every point is in the picture", () => {
    const pts: V3[] = [[0, 0, 0], [300, 0, 0], [0, 80, 0], [300, 80, 40], [150, 40, 200]];
    for (const dir of [[1, -1, 1], [0, 0, 1], [0, 0, -1], [-1, 0.2, 0]] as V3[]) {
      const project = projector(cameraFor(dir, pts)!, 800, 500);
      for (const p of pts) {
        const [x, y] = project(p)!;
        expect(x > 0 && x < 800 && y > 0 && y < 500).toBe(true);
      }
    }
    expect(cameraFor([1, 0, 0], [])).toBeNull();
  });
});

// ---------- A box taken apart and built again ----------

const ready = (g: THREE.BufferGeometry) => {
  g.boundsTree = new MeshBVH(g);
  g.userData.topology = topology(g.attributes.position.array as Float32Array, g.index!.array as Uint32Array);
  return g;
};
const weld = (g: THREE.BufferGeometry) => mergeVertices(toCreasedNormals(g.deleteAttribute("normal").deleteAttribute("uv").scale(1000, 1000, 1000), 0.6).scale(1e-3, 1e-3, 1e-3), 1e-7);
const HOLES = [[-0.02, -0.02], [0.02, -0.02], [-0.02, 0.02], [0.02, 0.02]];
const slab = (t: number, r: number) => {
  const s = new THREE.Shape([[-0.03, -0.03], [0.03, -0.03], [0.03, 0.03], [-0.03, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const [x, y] of HOLES) s.holes.push(new THREE.Path().absarc(x, y, r, 0, 2 * Math.PI, true));
  return ready(weld(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 24 })));
};
const rod = (r: number, len: number, z: number) => new THREE.CylinderGeometry(r, r, len, 32).rotateX(Math.PI / 2).translate(0, 0, z);
const SCREW = ready(mergeGeometries([weld(rod(0.0025, 0.012, -0.006)), weld(rod(0.00425, 0.005, 0.0025))])!);
const put = (key: string, name: string, geometry: THREE.BufferGeometry, x: number, y: number, z: number): Inst => ({ key, name, geometry, matrix: new THREE.Matrix4().makeTranslation(x, y, z) });
const M5 = "Hex socket head cap screw M5x0.80 x 12";
// A block with four threads, a plate on it, a second plate with a puck under it, screwed from above.
const list: Inst[] = [
  put("block#1", "Block", slab(0.02, 0.0021), 0, 0, 0),
  put("plate#1", "1690-26-411-05A Bearing Plate", slab(0.004, 0.00275), 0, 0, 0.02),
  ...HOLES.map(([x, y], i) => put(`m5#${i + 1}`, M5, SCREW, x, y, 0.024)),
  put("puck#1", "Puck", ready(weld(new THREE.BoxGeometry(0.02, 0.02, 0.006))), 0, 0, 0.027),
];
const at = new Map(list.map((c, i) => [c.key, i]));
const build = makeBuild(list);
const planner = makePlanner(list, build, holdsOf(list, build.boxes));
const all = new Map<string, string[]>();
for (const c of list) all.set(itemKey(c.key), [...(all.get(itemKey(c.key)) ?? []), c.key.split("#")[1]]);
const turning: Turning = {
  all,
  nameOf: (c) => list[at.get(c)!].name,
  boxOf: (c): Box => {
    const b = build.boxes[at.get(c)!];
    return { min: b.min.toArray().map((n) => n * 1000) as V3, max: b.max.toArray().map((n) => n * 1000) as V3 };
  },
};
const plan = (there: ReadonlySet<number>, ...parts: string[]) => planner.plan(parts.map((p) => at.get(p)!), there);
const asTake = (p: ReturnType<typeof plan>, id: string): Take => ({ id, moves: p.moves.map((m) => ({ copies: m.copies.map((c) => list[c].key), out: m.out })), by: p.by.map((c) => list[c].key), dir: [1, -1, 1] });
// As scripts/cad/steps.ts reads kept steps for the check.
const buildSteps = (steps: readonly ApartStep[], column = "Box"): BuildStep[] =>
  steps.flatMap((s, i) => {
    const copies = (items: readonly string[]) => list.flatMap((c, k) => (items.some((x) => covers(x, c.key)) ? [k] : []));
    const guide = cleanGuide(s.guide)!;
    return [...buildSteps(s.inner, `sub ${i}`), { name: `${column} ${i + 1}`, column, adds: copies(s.partKeys), moves: guide.shots.flatMap((x) => x.moves.map((m) => ({ copies: copies(m.items), path: m.path }))) }];
  });

describe("a box with real screws", () => {
  const everything = new Set(list.keys());
  it("offers the screws that hold a part, and takes them out head first", () => {
    const p = plan(everything, "plate#1");
    expect(p.screws).toBe(4);
    expect(p.moves[0].copies.map((c) => list[c].name)).toEqual([M5, M5, M5, M5]);
    expect(p.moves[0].out[0][2]).toBeGreaterThan(20);
    expect(p.by).toEqual([]); // under the puck there is still the way to the side
  });
  // A puck shut in by six walls.
  const wall = ready(weld(new THREE.BoxGeometry(0.06, 0.06, 0.004)));
  const walls = (): Inst[] => {
    const turned = (x: number, y: number, z: number, m: THREE.Matrix4): THREE.Matrix4 => m.setPosition(x, y, z);
    const flat = () => new THREE.Matrix4();
    return [
      put("puck#1", "Puck", list[6].geometry, 0, 0, 0),
      ...[0.02, -0.02].flatMap((d, i) => [
        { key: `z${i}#1`, name: `Lid ${i}`, geometry: wall, matrix: turned(0, 0, d, flat()) },
        { key: `x${i}#1`, name: `Side ${i}`, geometry: wall, matrix: turned(d, 0, 0, flat().makeRotationY(Math.PI / 2)) },
        { key: `y${i}#1`, name: `End ${i}`, geometry: wall, matrix: turned(0, d, 0, flat().makeRotationX(Math.PI / 2)) },
      ]),
    ];
  };
  const puckOut = (parts: Inst[]) => {
    const b = makeBuild(parts);
    return makePlanner(parts, b, holdsOf(parts, b.boxes)).plan([0], new Set(parts.keys()));
  };
  it("says what is in the way when nothing lets a part out", () => {
    const p = puckOut(walls());
    expect(p.by).toHaveLength(1);
    expect(p.with).toEqual([]);
    expect(p.moves).toHaveLength(1); // it can be taken all the same
  });
  it("takes along the small part that shuts it in, never a belt", () => {
    const cap = (name: string) => walls().map((w) => (w.key === "z0#1" ? { ...w, name, geometry: ready(weld(new THREE.BoxGeometry(0.008, 0.008, 0.004))) } : w));
    const p = puckOut(cap("Cap"));
    expect(p.by).toEqual([]);
    expect(p.with.map((c) => cap("Cap")[c].name)).toEqual(["Cap"]);
    expect(p.moves.at(-1)!.copies).toEqual([0, ...p.with]);
    expect(p.moves.at(-1)!.out[0][2]).toBeGreaterThan(20);
    expect(puckOut(cap("36T 5M 9mm Wide Belt"))).toMatchObject({ with: [] });
  });
  it("takes a screw or a loose part straight out", () => {
    expect(plan(everything, "m5#1")).toMatchObject({ screws: 0, by: [] });
    expect(plan(everything, "puck#1")).toMatchObject({ screws: 0, by: [] });
  });
  it("takes the other copies one after the other, each out of the way of the next", () => {
    const p = planner.others([...everything].filter((c) => list[c].name === M5), everything);
    expect(p.moves.flatMap((m) => m.copies)).toHaveLength(4);
    expect(p.by).toEqual([]);
  });
  it("adds the screws that hold only a bunch's own parts", () => {
    const both = [at.get("block#1")!, at.get("plate#1")!];
    expect(planner.bunch(both, everything).map((c) => list[c].name).sort()).toEqual(["1690-26-411-05A Bearing Plate", "Block", M5, M5, M5, M5]);
    expect(planner.bunch([both[1]], everything)).toEqual([both[1]]); // they hold the block too
    expect(planner.plan(planner.bunch(both, everything), everything)).toMatchObject({ screws: 0 });
  });
  it("leaves the screws in when told to, and says they are in the way", () => {
    const p = planner.plan([at.get("block#1")!], new Set([0, 1, 2, 3, 4, 5]), false);
    expect(p.screws).toBe(0);
    expect(p.moves).toHaveLength(1);
  });
  it("lets steps change places only when the later one can come off first", () => {
    const [plate, puck] = [at.get("plate#1")!, at.get("puck#1")!];
    const off = plan(new Set([...everything].filter((c) => c !== puck)), "plate#1");
    expect(planner.swap([puck], off.moves, [0])).not.toBeNull(); // the puck lies on the plate
    const screw = plan(everything, "m5#1");
    expect(planner.swap([puck], screw.moves, [0, plate])).toBeNull();
  });
  it("comes back together: the steps it makes pass the build check", async () => {
    const there = new Set(everything);
    let c = emptyColumn();
    for (const part of ["puck#1", "plate#1", "block#1"]) {
      const p = plan(there, part);
      expect(p.by).toEqual([]);
      c = newStep(takeOff(c, asTake(p, part), part));
      p.moves.forEach((m) => m.copies.forEach((x) => there.delete(x)));
    }
    expect(there.size).toBe(0);
    const steps = turnRound(c, turning);
    expect(steps.map((s) => s.title)).toEqual(["Block", "4 × M5x12 and Bearing Plate", "Puck"]);
    expect(steps[1].partKeys.sort()).toEqual(["m5", "plate"]);
    expect(steps[1].guide.tools).toEqual(["4 mm hex key"]);
    // The part goes in first, then its screws.
    const [shot] = steps[1].guide.shots;
    expect(shot.moves.map((m) => m.items)).toEqual([["plate"], ["m5"]]);
    expect(shot.moves[0].end).toBeLessThanOrEqual(shot.moves[1].start);
    expect(shot.camera).not.toBeNull();
    expect(await build.check(buildSteps(steps), [{ name: "Box", copies: [...everything] }])).toEqual([]);
  });
  it("builds a sub-assembly by itself first, and what was left on as the first step", async () => {
    const there = new Set(everything);
    const whole = plan(there, "plate#1", "puck#1");
    expect(whole.screws).toBe(4);
    let c = emptyColumn();
    // The screws come off as a step, then the two parts whole.
    c = takeOff(c, asTake({ ...whole, moves: whole.moves.slice(0, -1) }, "screws"), "screws");
    c = takeSub(c, asTake({ ...whole, moves: whole.moves.slice(-1) }, "top"), "top", "Top");
    const inside = plan(new Set([at.get("plate#1")!, at.get("puck#1")!]), "puck#1");
    c = changeSub(c, "top", (own) => takeOff(own, asTake(inside, "puck"), "puck"));
    c = withRest(c, list.map((x) => x.key), "rest");
    const steps = turnRound(c, turning);
    expect(steps.map((s) => s.kind + s.name + s.title)).toEqual(["stepBlock", "subTop", "step4 × M5x12"]);
    expect(steps[1].inner.map((s) => s.title)).toEqual(["Bearing Plate", "Puck"]);
    const issues = await build.check(buildSteps(steps), [{ name: "Box", copies: [...everything] }, { name: "sub 1", copies: [at.get("plate#1")!, at.get("puck#1")!] }]);
    expect(issues).toEqual([]);
  });
  it("picks a side the part can be seen from", () => {
    const from: V3 = [0, 0, -1]; // from below the block hides the puck
    const dir = planner.look([at.get("puck#1")!], [0, 1], [0, 0, 40], from);
    expect(dir[2]).toBeGreaterThan(0);
    expect(planner.look([at.get("puck#1")!], [0, 1], [0, 0, 40], [1, -1, 1])[0]).toBeGreaterThan(0.5);
  });
  it("names copies as the page does", () => expect(copyItem("m5", "1")).toBe("m5#1"));
});
