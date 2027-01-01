import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";
import { smallestGap } from "./gap";
import { apart, boxOf, frameOf, IDENTITY, inverse, lookAt, multiply, roomFor } from "./near";

const at = (x: number, y = 0, z = 0) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
// A quarter turn about z, then a move.
const turned = (x: number, y: number) => [0, -1, 0, x, 1, 0, 0, y, 0, 0, 1, 0, 0, 0, 0, 1];

describe("frameOf", () => {
  it("finds where the robot stands in a Part Studio whose parts were put in by one motion", () => {
    const put = turned(0.1, 0.2);
    const robot = [
      { k: "a", t: put, g: 2 },
      { k: "b", t: put, g: 2 },
      { k: "c", t: at(5), g: 2 }, // mated somewhere else
      { k: "other", t: IDENTITY, g: 0 },
    ];
    const f = frameOf([{ k: "a", t: IDENTITY }, { k: "b", t: IDENTITY }, { k: "c", t: IDENTITY }], robot)!;
    expect(f.groups).toEqual([2]);
    multiply(f.at, put).forEach((x, i) => expect(x).toBeCloseTo(IDENTITY[i], 9));
  });
  it("says it can't when the parts don't agree, and when none is in the robot", () => {
    const robot = [{ k: "a", t: at(1) }, { k: "b", t: at(2) }, { k: "c", t: at(3) }];
    expect(frameOf(["a", "b", "c"].map((k) => ({ k, t: IDENTITY })), robot)).toBeNull();
    expect(frameOf([{ k: "new", t: IDENTITY }], robot)).toBeNull();
  });
  it("isn't led by a screw with many copies", () => {
    const robot = [{ k: "plate", t: at(1) }, { k: "tube", t: at(1) }, ...[1, 2, 3, 4, 5, 6].map((x) => ({ k: "screw", t: at(x) }))];
    expect(frameOf(["plate", "tube", "screw"].map((k) => ({ k, t: IDENTITY })), robot)?.at[3]).toBeCloseTo(-1);
  });
});

it("inverse undoes a place", () => multiply(inverse(turned(3, 4)), turned(3, 4)).forEach((x, i) => expect(x).toBeCloseTo(IDENTITY[i])));

describe("smallestGap", () => {
  const cube = (size: number) => {
    const g = new THREE.BoxGeometry(size, size, size);
    g.boundsTree = new MeshBVH(g);
    return g;
  };
  it("measures between two placed parts, with the points in the tab's frame", () => {
    const g = smallestGap(cube(0.02), turned(0.1, 0), cube(0.02), turned(0.124, 0))!;
    expect(g.mm).toBeCloseTo(4, 3);
    expect(g.a[0]).toBeCloseTo(110, 3);
    expect(g.b[0]).toBeCloseTo(114, 3);
  });
  it("is 0 for parts in each other and nothing for far ones", () => {
    expect(smallestGap(cube(0.02), at(0), cube(0.02), at(0.015, 0.003))!.mm).toBeCloseTo(0);
    expect(smallestGap(cube(0.02), at(0), cube(0.02), at(1))).toBeNull();
  });
  it("is never less than the boxes say", () => {
    const pos = cube(0.02).attributes.position.array;
    expect(apart(boxOf(pos, at(0)), boxOf(pos, at(0.05)))).toBeCloseTo(30);
    expect(lookAt(boxOf(pos, at(0.05))).at[0]).toBeCloseTo(50);
  });
});

it("roomFor follows the team's rule", () => {
  expect(roomFor(["Plate 3", "Intake tube"], 7)?.level).toBe("warn");
  expect(roomFor(["Plate 3", "Intake tube"], 4)?.level).toBe("bad");
  expect(roomFor(["GT2 36T Pulley", null], 3.2)?.level).toBe("ok");
  expect(roomFor(["Plate", "Bracket"], 1)).toBeNull();
  expect(roomFor(["Plate", "Bracket"], 0)?.level).toBe("bad");
});
