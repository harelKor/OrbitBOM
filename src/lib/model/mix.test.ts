import { describe, expect, it } from "vitest";
import type { ViewerModel } from "@/components/viewer/types";
import { mixModels } from "./mix";

const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const joint = (id: string, a: number, b: number, g: number) => ({ id, name: id, type: "revolute" as const, a, b, f: t, g });
const model = (v: string): ViewerModel => ({
  studios: [`${v}-arm`, `${v}-drive`],
  keys: [`${v}-arm`, `${v}-drive`],
  groups: [{ systemIds: ["arm"], name: "Arm" }, { systemIds: ["drive"], name: "Drive" }],
  placements: [{ s: 0, k: `${v}:arm`, t, g: 0, b: 0 }, { s: 0, k: `${v}:arm2`, t, g: 0, b: 1 }, { s: 1, k: `${v}:drive`, t, g: 1, b: 2 }, { s: 1, k: `${v}:drive2`, t, g: 1, b: 3 }],
  joints: [joint(`${v}-ja`, 0, 1, 0), joint(`${v}-jd`, 2, 3, 1)],
  relations: [{ from: 1, by: "turn", to: 1, dof: "turn", k: 2 }],
  fixed: [0, 2],
});

describe("a model with some systems from another build", () => {
  const mixed = mixModels(model("final"), model("bom"), new Set(["drive"]));
  it("draws only that system from the other one, with its own files", () => {
    expect(mixed.placements.map((p) => p.k)).toEqual(["final:arm", "final:arm2", "bom:drive", "bom:drive2"]);
    expect(mixed.placements.map((p) => mixed.studios[p.s])).toEqual(["final-arm", "final-arm", "bom-drive", "bom-drive"]);
    expect(mixed.placements.map((p) => mixed.groups![p.g!].systemIds)).toEqual([["arm"], ["arm"], ["drive"], ["drive"]]);
  });
  it("keeps its joints on its own parts", () => {
    expect(mixed.joints!.map((j) => j.id)).toEqual(["final-ja", "bom-jd"]);
    const jd = mixed.joints![1];
    expect(mixed.placements.filter((p) => p.b === jd.a || p.b === jd.b).map((p) => p.k)).toEqual(["bom:drive", "bom:drive2"]);
    expect(mixed.relations).toEqual([{ from: 1, by: "turn", to: 1, dof: "turn", k: 2 }]);
  });
  it("is the model as it was when the other one hasn't that system", () => {
    const base = model("final");
    expect(mixModels(base, model("bom"), new Set(["climb"]))).toBe(base);
  });
});
