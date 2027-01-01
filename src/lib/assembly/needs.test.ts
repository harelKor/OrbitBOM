import { describe, expect, it } from "vitest";
import { stepNeeds, type NeedStep } from "./needs";

const step = (id: string, copies: number[], over: Partial<NeedStep> = {}): NeedStep => ({ id, copies, bench: false, job: null, ...over });

describe("what a step needs", () => {
  it("is what its parts go on, without what that already needs", () => {
    const got = stepNeeds([step("plate", [1]), step("tube", [2]), step("wheel", [3]), step("cap", [4])], [[1, 2], [2, 3], [1, 3], [1, 4]]);
    expect(Object.fromEntries(got)).toEqual({ plate: [], tube: ["plate"], wheel: ["tube"], cap: ["plate"] });
  });
  it("and what it would close the way to", () => {
    expect(stepNeeds([step("shaft", [1]), step("cover", [2])], [], [[0, 1]]).get("cover")).toEqual(["shaft"]);
  });
  it("is nothing for a sub-assembly, which the step that takes it waits for", () => {
    const got = stepNeeds([step("plate", [1]), step("box", [2], { bench: true }), step("screw it on", [3])], [[1, 2], [2, 3], [1, 3]]);
    expect([got.get("box"), got.get("screw it on")]).toEqual([[], ["plate", "box"]]);
  });
  it("puts work with no parts after its job, and before what goes on it", () => {
    const frame = { job: "Frame" };
    const got = stepNeeds([step("a", [1], frame), step("b", [2], frame), step("bench", [3], { job: "Wheel" }), step("square", [], frame), step("wheel on", [4], { job: "Wheel" })], [[1, 4], [3, 4]]);
    expect([got.get("square"), got.get("wheel on"), got.get("bench")]).toEqual([["a", "b"], ["bench", "square"], []]);
    expect(stepNeeds([step("a", [1]), step("check", [])], []).get("check")).toEqual(["a"]);
  });
});
