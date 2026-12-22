import { describe, expect, it } from "vitest";
import { letterBump, type BumpPart } from "./bumpRule";

const a = (extra: Partial<BumpPart> = {}): BumpPart => ({ id: "a", name: "1690-27-311-01A", shapeSig: "new", made: false, ...extra });
const b = (extra: Partial<BumpPart> = {}): BumpPart => ({ id: "b", name: "1690-27-311-01A", shapeSig: "old", made: true, ...extra });

describe("Robot A letter bump", () => {
  it("moves a changed part to the next letter once Robot B's copy is made", () => {
    expect(letterBump(a(), [b()])).toBe("1690-27-311-01B");
  });

  it("goes past the latest letter either robot has", () => {
    expect(letterBump(a(), [b({ name: "1690-27-311-01B" })])).toBe("1690-27-311-01C");
  });

  it("moves every named part once Robot B's copy is made, same shape or not (Harel, 2026-12-21)", () => {
    expect(letterBump(a({ shapeSig: "old" }), [b()])).toBe("1690-27-311-01B");
    expect(letterBump(a({ shapeSig: null }), [b({ shapeSig: null })])).toBe("1690-27-311-01B");
  });

  it("leaves it when nothing was made, it was rejected, or it's another code", () => {
    expect(letterBump(a(), [b({ made: false })])).toBeNull();
    expect(letterBump(a({ bumpDeclinedSig: "new" }), [b()])).toBeNull();
    expect(letterBump(a({ shapeSig: null, bumpDeclinedSig: "-" }), [b()])).toBeNull();
    expect(letterBump(a(), [b({ name: "1690-27-311-02A" })])).toBeNull();
  });

  it("leaves a part already past Robot B's letter", () => {
    expect(letterBump(a({ name: "1690-27-311-01B" }), [b()])).toBeNull();
  });
});
