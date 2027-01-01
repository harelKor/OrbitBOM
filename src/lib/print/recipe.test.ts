import { describe, expect, it } from "vitest";
import { BAMBU_PRINTERS } from "@/config/printPlates";
import { bambuProject } from "./bambu3mf";
import { features, featureText } from "./features";
import { lay, makePlates, type PlatePart } from "./plates";
import { cook, firstPlan, planSchema, PlanError, type Plan } from "./recipe";
import { block, join, pulley, ring } from "./samples";
import type { V3 } from "./side";
import type { Tris } from "./stl";

const DOWN: V3 = [0, 0, -1];
const turned = (m: Tris): Tris => ({ ...m, positions: m.positions.map((_, i, p) => p[i - (i % 3) + (((i % 3) + 1) % 3)]) }); // z → y
const cooked = (mesh: Tris, plan: Plan, down = DOWN) => cook(mesh, features(mesh), down, planSchema.parse(plan));
const size = (m: Tris) => {
  const out = { r0: Infinity, r: 0, z0: Infinity, z1: -Infinity };
  for (let i = 0; i < m.positions.length; i += 3) {
    const [x, y, z] = m.positions.slice(i, i + 3);
    out.r0 = Math.min(out.r0, Math.hypot(x, y));
    out.r = Math.max(out.r, Math.hypot(x, y));
    out.z0 = Math.min(out.z0, z);
    out.z1 = Math.max(out.z1, z);
  }
  return out;
};
// Positive only when every face looks outwards and the shell is closed.
const volume = ({ positions: P, indices: I }: Tris) => {
  let v = 0;
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [...P.slice(I[t + k] * 3, I[t + k] * 3 + 3)]);
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
};

describe("what a part has", () => {
  it("finds a pulley's teeth, flanges and bore", () => {
    const got = features(pulley());
    expect(got.map((f) => f.kind)).toEqual(["teeth", "boss", "boss", "bore"]);
    expect(got[0]).toMatchObject({ n: 1, teeth: 24 });
    expect(got[0].r).toBeCloseTo(18.53, 1);
    expect(got[0].r - got[0].r0).toBeCloseTo(2.06, 1);
    expect([got[0].a[2], got[0].b[2]].sort()).toEqual([1.5, 10.5]);
    expect(featureText(got[0])).toContain("24 teeth, Ø37.1 over the tips");
  });
  it("finds them whichever way the part lies", () => {
    const got = features(turned(pulley({ teeth: 36 })));
    expect(got[0]).toMatchObject({ kind: "teeth", teeth: 36 });
    expect(Math.abs(got[0].b[1] - got[0].a[1])).toBeCloseTo(9, 2);
  });
  it("knows a screw hole from a bore, and names the team's sizes", () => {
    const [outside, hole] = features(ring(8, 2.6, 6));
    expect([outside.kind, hole.kind]).toEqual(["boss", "hole"]);
    expect(hole.what).toContain("M5 clearance");
  });
  it("finds nothing round in a block", () => expect(features(block(20, 30, 5))).toEqual([]));
  it("doesn't take a hex bore for a round one", () => {
    const hex = features(ring(15, 13.75 / 2 / Math.cos(Math.PI / 6), 10, 6)).find((f) => f.kind === "hex")!;
    expect(hex.r0 * 2).toBeCloseTo(13.75, 1);
  });
});

describe("a plan", () => {
  it("fills the rim behind the teeth, tips and all, for as long as they are", () => {
    const { areas } = cooked(pulley(), { areas: [{ at: "teeth", wide: 5, settings: { sparse_infill_density: "100%" } }] });
    expect(areas).toMatchObject([{ name: "Teeth #1", type: "modifier_part", settings: { sparse_infill_density: "100%", sparse_infill_pattern: "zig-zag" } }]);
    const s = size(areas[0].mesh);
    expect(s.r0).toBeCloseTo(18.53 - 2.06 - 5, 1);
    expect(s.r).toBeGreaterThan(18.53);
    expect([s.z0, s.z1]).toEqual([1.5, 10.5]);
  });
  it("keeps supports out of the grooves, not out from under the flange", () => {
    const { areas } = cooked(pulley(), { areas: [{ at: "teeth", supports: "none" }, { at: "bores", supports: "none" }] });
    expect(areas.map((a) => a.type)).toEqual(["support_blocker", "support_blocker"]);
    expect(size(areas[0].mesh).r).toBeCloseTo(18.53, 1);
    expect(size(areas[1].mesh).r0).toBeCloseTo(0);
  });
  it("makes closed areas, their faces outwards", () => {
    const { areas } = cooked(pulley(), { areas: [{ at: "teeth", supports: "none", settings: { wall_loops: 8 } }, { at: "bores", supports: "none" }, { box: [[0, 0, 0], [2, 3, 4]], settings: { wall_loops: 2 } }] });
    for (const a of areas) expect(volume(a.mesh)).toBeGreaterThan(1);
    expect(volume(areas[3].mesh)).toBeCloseTo(24);
    expect(volume(pulley())).toBeGreaterThan(1);
  });
  it("finds the teeth's heights above the bed", () => {
    expect(cooked(pulley(), { layers: [{ at: "teeth", settings: { layer_height: 0.12 } }] }).layers).toEqual([{ from: 1.5, to: 10.5, settings: { layer_height: "0.12" } }]);
    // On its side they take their whole width.
    expect(cooked(pulley(), { layers: [{ at: "teeth", settings: { layer_height: 0.12 } }] }, [1, 0, 0]).layers[0]).toMatchObject({ from: 2.5 });
  });
  it("starts a pulley with a solid rim and no supports in its grooves and bore", () => {
    expect(firstPlan(features(pulley()), DOWN).areas).toEqual([{ at: [1], settings: { sparse_infill_density: "100%" }, supports: "none" }, { at: [4], supports: "none" }]);
    // Lying down, the top of a wide bore needs them.
    expect(firstPlan(features(pulley()), [1, 0, 0]).areas).toHaveLength(1);
    expect(planSchema.safeParse(firstPlan(features(pulley()), DOWN)).success).toBe(true);
  });
  it("says what's wrong in words", () => {
    const bad = (plan: unknown) => planSchema.safeParse(plan).error?.issues[0].message;
    expect(bad({ settings: { infill: "50%" } })).toContain("infill isn't a setting we know");
    expect(bad({ settings: { sparse_infill_density: "50" } })).toContain("can't be 50");
    expect(bad({ areas: [{ at: "teeth", settings: { layer_height: 0.1 } }] })).toContain("only be set for a whole part");
    expect(() => cooked(block(9, 9, 9), { areas: [{ at: "teeth", settings: { wall_loops: 2 } }] })).toThrow(PlanError);
    expect(() => cooked(pulley(), { areas: [{ at: [9], supports: "none" }] })).toThrow("no feature #9");
    expect(() => cooked(pulley(), { layers: [{ from: 0, to: 5, settings: { wall_loops: 2 } }, { from: 4, settings: { wall_loops: 3 } }] })).toThrow("overlap");
  });
});

describe("the project with areas", () => {
  const mesh = pulley();
  const plain: PlatePart = { id: "z", name: "Plate", quantity: 1, material: "PLA", mesh: join(block(30, 30, 4)) };
  const part: PlatePart = {
    ...{ id: "a", name: "24T HTD", quantity: 2, material: "PLA", mesh, down: DOWN },
    recipe: cooked(mesh, { settings: { brim_type: "no_brim" }, areas: [{ at: "teeth", settings: { sparse_infill_density: "100%" } }, { at: "bores", supports: "none" }], layers: [{ at: "teeth", settings: { wall_loops: 4 } }] }),
  };
  const printer = BAMBU_PRINTERS.p2s;
  const files = new Map(bambuProject([plain, part], makePlates([plain, part].map((p) => lay(p, false)!), printer).plates, printer));

  it("writes each area beside its part", () => {
    const settings = files.get("Metadata/model_settings.config")!;
    expect([...settings.matchAll(/<object id="(\d+)"/g)].map((m) => m[1])).toEqual(["2", "6"]);
    expect([...settings.matchAll(/<part id="(\d+)" subtype="(\w+)"/g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["1 normal_part", "3 normal_part", "4 modifier_part", "5 support_blocker"]);
    expect(settings).toContain('<metadata key="brim_type" value="no_brim"/><part id="3"');
    expect(files.get("3D/3dmodel.model")!.match(/<component /g)).toHaveLength(4);
    expect(files.get("3D/Objects/parts.model")!.match(/<object /g)).toHaveLength(4);
  });
  it("gives the second part its height range", () => {
    expect(files.get("Metadata/layer_config_ranges.xml")).toContain('<object id="2"><range min_z="1.5" max_z="10.5"><option opt_key="layer_height">0.2</option><option opt_key="wall_loops">4</option></range></object>');
  });
});
