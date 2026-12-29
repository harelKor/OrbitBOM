import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";
import type { Inst } from "@/lib/check/connections";
import { topology } from "@/lib/model/topology";
import { makeBuild, wayName, type BuildStep } from "./check";
import type { V3 } from "./guide";

const ready = (g: THREE.BufferGeometry) => {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  g.boundsTree = new MeshBVH(g);
  g.userData.topology = topology(g.attributes.position.array as Float32Array, g.index!.array as Uint32Array);
  return g;
};
// Sizes and places in mm.
const box = (name: string, size: V3, at: V3): Inst => ({ key: name, name, geometry: ready(new THREE.BoxGeometry(...(size.map((n) => n / 1000) as V3))), matrix: new THREE.Matrix4().makeTranslation(at[0] / 1000, at[1] / 1000, at[2] / 1000) });

// A channel open at the top: a floor, two walls, and a lid; a block that goes in it.
const parts = [
  box("Floor", [100, 100, 10], [0, 0, 5]),
  box("Wall A", [10, 100, 50], [-45, 0, 35]),
  box("Wall B", [10, 100, 50], [45, 0, 35]),
  box("Block", [60, 60, 20], [0, 0, 20]),
  box("Lid", [100, 100, 10], [0, 0, 65]),
  box("End A", [80, 10, 50], [0, -45, 35]),
  box("End B", [80, 10, 50], [0, 45, 35]),
];
const [floor, a, b, block, lid, endA, endB] = parts.keys();
const build = makeBuild(parts);
const step = (name: string, adds: number[], way?: V3): BuildStep => ({ name, column: "Arm", adds, moves: way ? [{ copies: adds, path: [way] }] : [] });
const kinds = async (steps: BuildStep[], copies = [...parts.keys()]) => (await build.check(steps, [{ name: "Arm", copies }])).map((i) => `${i.kind}:${i.step ?? ""}`);

describe("ways in", () => {
  it("lets a block out of an open channel upwards and along it, not through its walls", () => {
    expect(build.inTheWay([block], [floor, a, b], [[0, 0, 100]])).toBeNull();
    expect(build.inTheWay([block], [floor, a, b], [[0, 150, 0]])).toBeNull(); // slides on the floor it rests on
    expect(build.inTheWay([block], [floor, a, b], [[150, 0, 0]])?.by).toBe(b);
    expect(build.inTheWay([block], [floor, a, b], [[0, 0, -100]])?.by).toBe(floor);
  });
  it("finds the free ways, and none from a closed box", () => {
    expect(build.waysOut([block], [floor, a, b, endA, endB]).filter((w) => w.by === null).map((w) => wayName(w.way))).toEqual(["above"]);
    expect(build.waysOut([block], [floor, a, b, lid, endA, endB]).every((w) => w.by !== null)).toBe(true);
  });
  it("follows a path with a corner", () => {
    // Along the channel first and then up, past a lid that covers it.
    expect(build.inTheWay([block], [floor, a, b, lid], [[0, 150, 0], [0, 150, 200]])).toBeNull();
    expect(build.inTheWay([block], [floor, a, b, lid], [[0, 0, 100]])?.by).toBe(lid);
  });
});

describe("what only looks shut in", () => {
  // Round things along z, mm: the outline turned about it.
  const turned = (name: string, outline: [number, number][], z = 0): Inst => ({
    key: name,
    name,
    geometry: ready(new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r / 1000, y / 1000)), 48).rotateX(Math.PI / 2)),
    matrix: new THREE.Matrix4().makeTranslation(0, 0, z / 1000),
  });
  const ring = (name: string, inner: number, outer: number, half: number, z = 0) => turned(name, [[inner, -half], [outer, -half], [outer, half], [inner, half], [inner, -half]], z);
  it("lets a belt over the edge of the pulley it is on, not a ring of anything else", () => {
    const pulley = turned("Pulley", [[0, -8], [20, -8], [20, -6], [17, -6], [17, 6], [20, 6], [20, 8], [0, 8]]);
    const stopped = (name: string) => makeBuild([ring(name, 17.2, 19, 4.5), pulley]).inTheWay([0], [1], [[0, 0, 60]]);
    expect(stopped("24T 5M 9mm Wide Belt")).toBeNull();
    expect(stopped("Snap ring")?.by).toBe(1);
  });
  it("lets a shaft a hair bigger than its bore through, not one that is too big", () => {
    const shaft = (r: number) => turned("Shaft", [[0, -60], [r, -60], [r, 60], [0, 60]]);
    const stopped = (r: number) => makeBuild([shaft(r), ring("Wheel", 6, 25, 10, 80)]).inTheWay([0], [1], [[0, 0, 200]]);
    expect(stopped(6.2)).toBeNull();
    expect(stopped(9)?.by).toBe(1);
  });
});

describe("the steps against each other", () => {
  it("has nothing to say about a good order", async () => {
    expect(await kinds([step("1", [floor]), step("2", [a, b, endA, endB]), step("3", [block], [0, 0, 100]), step("4", [lid], [0, 0, 60])])).toEqual([]);
  });
  it("finds forgotten and repeated parts", async () => {
    expect(await kinds([step("1", [floor, a, b, endA, endB]), step("2", [block, a], [0, 0, 100])])).toEqual(["forgotten:", "twice:"]);
  });
  it("finds a part that comes too late, and one that comes from the wrong side", async () => {
    const shell = [floor, a, b, endA, endB];
    expect(await kinds([step("1", [...shell, lid]), step("2", [block])])).toEqual(["shut-in:2"]);
    expect(await kinds([step("1", [...shell, lid]), step("2", [block], [0, 0, 100])])).toEqual(["shut-in:2"]);
    const issues = await build.check([step("1", shell), step("2", [block], [150, 0, 0]), step("3", [lid])], [{ name: "Arm", copies: [...parts.keys()] }]);
    expect(issues.map((i) => i.kind)).toEqual(["blocked"]);
    expect(issues[0].text).toContain("from above");
  });
  it("finds a part nothing holds yet", async () => {
    expect(await kinds([step("1", [floor]), step("2", [lid]), step("3", [a, b, endA, endB, block])])).toContain("loose:2");
  });
  it("keeps a sub-assembly's bench apart from the system's", async () => {
    const steps: BuildStep[] = [{ name: "in", column: "Box", adds: [floor, a], moves: [] }, step("1", [floor, a, b]), step("2", [block, endA, endB], [0, 0, 100]), step("3", [lid])];
    expect((await build.check(steps, [{ name: "Arm", copies: [...parts.keys()] }, { name: "Box", copies: [floor, a] }])).map((i) => i.kind)).toEqual([]);
  });
});
