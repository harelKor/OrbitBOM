import { describe, expect, it } from "vitest";
import { bomCheckCost, callsText, exactWhy, modelCheckCost } from "./updateCostMath";

describe("bomCheckCost", () => {
  it("a workspace system: state, BOM, the Part Studio list, then 1 per changed Part Studio", () => {
    const c = bomCheckCost({ follows: false, fixed: false, branched: false, studios: 15, workspaceContexts: 1, linkedDocs: 0 });
    expect([c.low, c.high]).toEqual([3, 18]);
    expect(c.exactCost).toEqual({ low: 3, high: 3 });
  });

  it("a Manufacture document: parts from a linked version, +2 if that version moves", () => {
    const c = bomCheckCost({ follows: false, fixed: false, branched: false, studios: 10, workspaceContexts: 0, linkedDocs: 1 });
    expect([c.low, c.high]).toEqual([2, 14]);
    expect(c.exactCost).toEqual({ low: 2, high: 3 });
  });

  it("a fixed version link: only the BOM", () => {
    const c = bomCheckCost({ follows: false, fixed: true, branched: false, studios: 8, workspaceContexts: 0, linkedDocs: 1 });
    expect([c.low, c.high]).toEqual([1, 1]);
  });

  it("following versions on a branch reads the version list, maybe its workspaces", () => {
    const c = bomCheckCost({ follows: true, fixed: true, branched: true, studios: 4, workspaceContexts: 0, linkedDocs: 1 });
    expect([c.low, c.high]).toEqual([2, 2 + 4 + 2 + 1]);
  });
});

describe("modelCheckCost", () => {
  it("an assembly with mates: state, definition, limits, then 2–3 per changed Part Studio", () => {
    const c = modelCheckCost({ assembly: true, studios: 5, joints: 3, linkedDocs: 0, what: "system" });
    expect(c.low).toBe(3);
    expect(c.high).toBe(3 + 2 + 1 + 15);
  });

  it("a Part Studio Basepart: no definition or mates", () => {
    const c = modelCheckCost({ assembly: false, studios: 1, joints: 0, linkedDocs: 0, what: "Basepart" });
    expect([c.low, c.high]).toEqual([1, 5]);
  });
});

it("texts", () => {
  expect(callsText({ low: 4, high: 4 })).toBe("4 Onshape calls");
  expect(callsText({ low: 1, high: 1 })).toBe("1 Onshape call");
  expect(callsText({ low: 3, high: 18 })).toBe("3–18 Onshape calls");
  expect(exactWhy(0, 15, true)).toEqual(["Nothing changed in Onshape since the last check."]);
  expect(exactWhy(2, 15, false)[0]).toBe("2 Part Studios changed of 15.");
  expect(exactWhy(0, 15, false, 6)).toEqual(["6 parts only moved."]);
});
