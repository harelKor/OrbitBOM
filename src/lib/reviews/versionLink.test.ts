import { describe, expect, it } from "vitest";
import { hashWithLink, linkFromHash, linkText } from "./versionLink";

const id = "0b4c6d1e-1111-4222-8333-444455556666";
const pick = (key: string, ...owners: string[]) => ({ key, entries: owners.map((owner) => ({ owner })) });

describe("a version in the address", () => {
  it("comes back as it was written", () => {
    expect(linkFromHash(`#${"ver=" + linkText("final", { mode: "visit", a: pick("aabbccddeeff001122334455", id), b: pick("bom:x", id) })}`)).toEqual({ model: "final", mode: "visit", owner: id, a: "aabbccddeeff001122334455", b: null });
    expect(linkFromHash(`#v=abc&ver=${linkText("basepart", { mode: "compare", a: pick("current", "robot"), b: pick(`sub:${id}`, "robot") })}`)).toEqual({ model: "basepart", mode: "compare", owner: "robot", a: "current", b: `sub:${id}` });
  });

  it("knows the whole robot's versions, which hold every system", () => {
    expect(linkFromHash(`#ver=${linkText("final", { mode: "compare", a: pick("current", "s1", "s2"), b: pick(`rv:${id}`, "s1", "s2") })}`)).toMatchObject({ owner: "robot", b: `rv:${id}` });
  });

  it("keeps the view beside it, and goes when the version is closed", () => {
    expect(hashWithLink("final.visit.s1.k", "#v=abc")).toBe("#v=abc&ver=final.visit.s1.k");
    expect(hashWithLink("final.visit.s1.k2", "#ver=final.visit.s1.k&v=abc")).toBe("#v=abc&ver=final.visit.s1.k2");
    expect(hashWithLink(null, "#ver=final.visit.s1.k")).toBe("");
  });

  it("refuses anything else", () => {
    for (const h of ["", "#v=abc", "#ver=final.compare.s1.k", "#ver=final.visit.s1.a.b", "#ver=other.visit.s1.a", "#ver=final.visit.s1.<b>"]) expect(linkFromHash(h)).toBeNull();
  });
});
