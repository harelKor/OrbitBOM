import { describe, expect, it } from "vitest";
import { readLimit, writeLimit } from "./limits";

describe("limits as typed", () => {
  it("reads both units, whichever is chosen", () => {
    expect(readLimit("115", "weight", "us")).toBeCloseTo(52.163, 3);
    expect(readLimit("115", "weight", "si")).toBe(115);
    expect(readLimit("52.2 kg", "weight", "us")).toBe(52.2);
    expect(readLimit("78 in", "length", "si")).toBeCloseTo(1981.2);
    expect(readLimit('78"', "length", "si")).toBeCloseTo(1981.2);
    expect(readLimit("6.5 ft", "length", "us")).toBeCloseTo(1981.2);
    expect(readLimit("1,200", "length", "si")).toBe(1200);
    expect(readLimit("1,5", "length", "us")).toBeCloseTo(38.1);
  });
  it("tells empty from unreadable", () => {
    expect(readLimit("  ", "length", "us")).toBeNull();
    for (const bad of ["abc", "0", "-5", "12 kg", "12,34,5", "78 78", "999999999"]) expect(readLimit(bad, "length", "us")).toBeUndefined();
    expect(readLimit("78 in", "weight", "us")).toBeUndefined();
  });
  it("comes back as typed", () => {
    for (const [t, q] of [["115", "weight"], ["125.5", "weight"], ["120", "length"], ["29.75", "length"]] as const) expect(writeLimit(readLimit(t, q, "us"), q, "us")).toBe(t);
    expect(writeLimit(null, "weight", "us")).toBe("");
  });
});
