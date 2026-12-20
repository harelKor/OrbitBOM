import { describe, expect, it } from "vitest";
import { nextCode, parsePlace, placeKey, ROBOT, subColor } from "./groups";

describe("nextCode", () => {
  it("takes one more than the highest n code, ignoring part-number codes", () => {
    expect(nextCode([])).toBe("n1");
    expect(nextCode(["42", "n1", "n3"])).toBe("n4");
  });
});

describe("subColor", () => {
  it("is stable and differs between neighbours", () => {
    expect(subColor("42")).toBe(subColor("42"));
    expect(subColor("42")).not.toBe(subColor("43"));
    expect(subColor("42")).toMatch(/^#[0-9a-f]{6}$/);
    expect(subColor("n1")).not.toBe(subColor("n2"));
  });
});

describe("places", () => {
  const id = "0b5c2a4e-1111-4222-8333-944455556666";
  it("round-trips through the address", () => {
    expect(parsePlace(placeKey({ systemId: id, sub: "42" }))).toEqual({ systemId: id, sub: "42" });
    expect(parsePlace(id)).toEqual({ systemId: id, sub: null });
    expect(parsePlace("nope")).toBeNull();
    expect(parsePlace(null)).toBeNull();
    expect(parsePlace(placeKey({ systemId: id, sub: "n12" }))).toEqual({ systemId: id, sub: "n12" });
    expect(placeKey(ROBOT)).toBe("robot");
  });
});
