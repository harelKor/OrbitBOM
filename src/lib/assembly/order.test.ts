import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { describe, expect, it } from "vitest";
import type { Inst } from "@/lib/check/connections";
import { topology } from "@/lib/model/topology";
import type { V3 } from "./guide";
import { findOrder } from "./order";

const ready = (g: THREE.BufferGeometry) => {
  if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  g.boundsTree = new MeshBVH(g);
  g.userData.topology = topology(g.attributes.position.array as Float32Array, g.index!.array as Uint32Array);
  return g;
};
const box = (name: string, size: V3, at: V3, key = name): Inst => ({ key, name, geometry: ready(new THREE.BoxGeometry(...(size.map((n) => n / 1000) as V3))), matrix: new THREE.Matrix4().makeTranslation(at[0] / 1000, at[1] / 1000, at[2] / 1000) });

// A box: a floor, two walls and two ends standing on it, a block shut inside once the lid is on, a nut on
// the lid, and a bracket with two rollers on the outside of a wall.
const parts = [
  box("Floor", [100, 100, 10], [0, 0, 5]),
  box("Wall", [10, 100, 50], [-45, 0, 35], "wall"),
  box("Wall", [10, 100, 50], [45, 0, 35], "wall"),
  box("Block", [60, 60, 20], [0, 0, 20]),
  box("Lid", [100, 100, 10], [0, 0, 65]),
  box("End", [80, 10, 50], [0, -45, 35], "end"),
  box("End", [80, 10, 50], [0, 45, 35], "end"),
  box("Lock nut", [8, 8, 5], [20, 20, 72.5]),
  box("Bracket", [5, 40, 30], [52.5, 0, 35]),
  box("Roller", [10, 10, 10], [60, -10, 35], "roller"),
  box("Roller", [10, 10, 10], [60, 10, 35], "roller"),
];
const at = (name: string) => parts.findIndex((p) => p.name === name);

describe("the order a builder would use", () => {
  it("starts on the base, shuts the block in before the lid, and builds the bracket on the bench", async () => {
    const o = await findOrder(parts);
    expect(o.base).toBe(at("Floor"));
    const step = (i: number) => o.steps.findIndex((s) => s.parts.includes(i));
    expect(step(at("Floor"))).toBe(0);
    expect(step(at("Block"))).toBeLessThan(step(at("Lid")));
    // The nut goes on with the lid, not in a step of its own.
    expect(o.steps[step(at("Lid"))].fasteners).toContain(at("Lock nut"));
    expect(o.steps.every((s) => !s.parts.includes(at("Lock nut")))).toBe(true);
    // The bracket and its rollers hang on a wall by little and come off whole: a sub-assembly.
    expect(o.subs).toHaveLength(1);
    expect(o.subs[0].parts.sort()).toEqual([at("Bracket"), at("Roller"), at("Roller") + 1].sort());
    expect(o.subs[0].base).toBe(at("Bracket"));
    expect(o.steps.some((s) => s.sub === 0)).toBe(true);
    // The same part on both sides goes in together.
    expect(step(at("Wall"))).toBe(step(at("Wall") + 1));
    expect(o.steps.every((s) => !s.tight)).toBe(true);
    expect(o.steps[0].why.join()).toMatch(/base/);
  });
});
