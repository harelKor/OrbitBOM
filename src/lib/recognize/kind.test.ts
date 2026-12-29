import { describe, expect, it } from "vitest";
import { EYE_DIM } from "./eye";
import { categoryOf, groupOf, KINDS, kindOf, type Kind } from "./kind";
import { KIND_BIAS, KIND_MEAN, KIND_MEAN_SCALE, KIND_ROWS, KIND_SCALE } from "./kindWeights";

const bytes = (t: string) => Int8Array.from(Buffer.from(t, "base64"));
const rows = bytes(KIND_ROWS);
const mean = bytes(KIND_MEAN);
// A made-up look: the middle of all looks, leaning the way these kinds' rows point.
function look(lean: Partial<Record<Kind, number>>) {
  const v = Float32Array.from(mean, (m) => m * KIND_MEAN_SCALE);
  for (const [k, much] of Object.entries(lean)) {
    const at = KINDS.indexOf(k as Kind) * EYE_DIM;
    const row = rows.subarray(at, at + EYE_DIM);
    const long = Math.hypot(...row);
    for (let i = 0; i < EYE_DIM; i++) v[i] += (row[i] / long) * much;
  }
  return v;
}

describe("kindOf", () => {
  it("has a row, a scale and a shift for every kind", () => {
    expect(rows.length).toBe(KINDS.length * EYE_DIM);
    expect(mean.length).toBe(EYE_DIM);
    expect([KIND_SCALE.length, KIND_BIAS.length]).toEqual([KINDS.length, KINDS.length]);
  });
  it("names the kind a look clearly leans to, with its group", () => {
    for (const kind of KINDS) {
      const say = kindOf(look({ [kind]: 1 }));
      expect(say.next[0].kind).toBe(kind);
      expect(say.kind).toBe(kind);
      expect(say.group).toBe(groupOf(kind));
      expect(say.sure).toBeLessThanOrEqual(0.95);
    }
  });
  it("between two of a group it says the group, not the kind", () => {
    const say = kindOf([look({ gear: 1 }), look({ sprocket: 1 })]);
    expect(say.kind).toBeNull();
    expect(say.group).toBe("toothed");
    expect(say.next.slice(0, 2).map((x) => x.kind).sort()).toEqual(["gear", "sprocket"]);
  });
  it("looks that disagree wholly say nothing", () => {
    const say = kindOf([look({ gear: 1 }), look({ belt: 1 }), look({ motor: 1 })]);
    expect([say.kind, say.group]).toEqual([null, null]);
  });
  it("no look, or an empty one, says nothing", () => {
    for (const none of [[], new Float32Array(EYE_DIM), new Float32Array(3)]) expect(kindOf(none)).toEqual({ kind: null, sure: 0, group: null, groupSure: 0, next: [] });
  });
  it("chances never add up to more than 1", () => {
    expect(kindOf(look({ omni: 0.2, mecanum: 0.2 })).next.reduce((n, x) => n + x.p, 0)).toBeLessThanOrEqual(1.0001);
  });
});

it("a kind's inventory category, with the wheel's type", () => {
  expect(categoryOf("bevel gear")).toEqual({ category: "gears" });
  expect(categoryOf("silicone tube")).toEqual({ category: "wheels", type: "Silicone tubing" });
  expect(categoryOf("electronics")).toBeNull();
});
