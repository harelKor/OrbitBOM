import { describe, expect, it } from "vitest";
import { buildOld, buildProblem, buildTotal, hoursText, type BuildPart, type PackPart } from "./build";

const now = (over: Partial<PackPart> = {}): PackPart => ({ id: "a", name: "Hub", quantity: 10, made: 0, again: false, shape: { file: "s1", sig: "x" }, material: "PLA", high: false, down: null, ...over });
const was = (over: Partial<BuildPart> = {}): BuildPart => ({ id: "a", name: "Hub", quantity: 10, made: 0, shape: { file: "s1", sig: "x" }, material: "PLA", high: false, down: null, special: "", why: "", ...over });
const old = (b: BuildPart[], p: PackPart[], printer: string | null = "a1") => buildOld({ printer: "a1", parts: b }, { printer, parts: p }, (id) => id.toUpperCase()).map((r) => [r.part, r.text].filter(Boolean).join(" "));

describe("a print build that's out of date", () => {
  it("fits while its own pieces are printed", () => {
    expect(old([was()], [now()])).toEqual([]);
    expect(old([was()], [now({ quantity: 4, made: 6 })])).toEqual([]);
    expect(old([was()], [now({ quantity: 0, made: 10, shape: { file: "s2", sig: "y" } })])).toEqual([]);
    expect(old([was({ quantity: 7, made: 3 })], [now({ quantity: 5, made: 5 })])).toEqual([]);
  });
  it("says when the amount moved", () => {
    expect(old([was()], [now({ quantity: 12 })])).toEqual(["Hub 12 to print, the build has 10"]);
    expect(old([was()], [now({ quantity: 6 })])).toEqual(["Hub 6 to print, the build has 10"]);
    // QA sent three of the ten back: the build would print all ten again.
    expect(old([was()], [now({ quantity: 3, made: 7, again: true })])).toEqual(["Hub 3 to print, the build has 10"]);
    expect(old([was({ quantity: 3, made: 7 })], [now({ quantity: 3, made: 10, again: true })])).toEqual([]);
  });
  it("says when a shape changed, not when only its version did", () => {
    expect(old([was()], [now({ shape: { file: "s2", sig: "x" } })])).toEqual([]);
    expect(old([was()], [now({ shape: { file: "s2", sig: "y" } })])).toEqual(["Hub changed shape"]);
    expect(old([was()], [now({ shape: { file: "s2", sig: null } })])).toEqual(["Hub changed shape"]);
  });
  it("says when the pack changed around it", () => {
    expect(old([was()], [now(), now({ id: "b", name: "Cap" })])).toEqual(["Cap joined the pack"]);
    expect(old([was()], [now({ id: "b", name: "Cap", quantity: 0 })])).toEqual(["Hub isn't in the pack any more"]);
    expect(old([was()], [now({ material: "PA612", high: true, down: [0, 0, 1] })])).toHaveLength(3);
    expect(old([was()], [now()], "p2s")).toEqual(["The pack is on the P2S now"]);
    expect(old([was()], [now()], null)).toEqual([]);
    // Left out from the start: nothing of it is on the plates.
    expect(old([was({ out: "No file" })], [now({ quantity: 20 })])).toEqual([]);
  });
});

describe("a build as it's sent", () => {
  const plate = (n: number, id = "a") => ({ material: "PLA", seconds: 3600, grams: 10, parts: [{ id, n }] });
  it("must hold what it says", () => {
    expect(buildProblem([plate(6), plate(4)], [was()])).toBeNull();
    expect(buildProblem([plate(6)], [was()])).toContain("hold 6, not 10");
    expect(buildProblem([plate(10), plate(1, "z")], [was()])).toContain("isn't in the build");
    expect(buildProblem([plate(10)], [was({ out: "No file" })])).toContain("not 0");
  });
  it("adds its plates up, unless one wasn't sliced", () => {
    expect(buildTotal([plate(1), plate(1)])).toEqual({ seconds: 7200, grams: 20 });
    expect(buildTotal([plate(1), { ...plate(1), seconds: null }])).toBeNull();
    expect([hoursText(7200), hoursText(3599), hoursText(1500)]).toEqual(["2 h 0 min", "1 h 0 min", "25 min"]);
  });
});
