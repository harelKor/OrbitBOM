import { describe, expect, it } from "vitest";
import { systemOfPart } from "./partSystem";

const model = {
  groups: [{ systemIds: ["intake"] }, { systemIds: ["shooter"] }, { systemIds: ["arm", "wrist"] }, { systemIds: [] }],
  placements: [
    { k: "plate", g: 0 },
    { k: "bearing", g: 0 },
    { k: "bearing", g: 1 },
    { k: "tube", g: 2 },
    { k: "frame", g: 3 },
  ],
  sketches: [{ key: "sketch", g: 1 }],
};

describe("systemOfPart", () => {
  it("takes the picked copy's system, whatever the BOM lists", () => {
    expect(systemOfPart(model, "bearing", 1, ["intake", "shooter"])).toBe("shooter");
    expect(systemOfPart(model, "bearing", 0, ["shooter"])).toBe("intake");
  });

  it("knows a part with no BOM row, and a sketch", () => {
    expect(systemOfPart(model, "plate", 0, [])).toBe("intake");
    expect(systemOfPart(model, "plate", undefined, [])).toBe("intake");
    expect(systemOfPart(model, "sketch", undefined, [])).toBe("shooter");
  });

  it("asks the BOM when one assembly holds several systems or the part is the robot's own", () => {
    expect(systemOfPart(model, "tube", 2, ["wrist"])).toBe("wrist");
    expect(systemOfPart(model, "frame", 3, ["arm"])).toBe("arm");
    expect(systemOfPart(null, "plate", undefined, ["intake"])).toBe("intake");
  });

  it("doesn't guess between systems", () => {
    expect(systemOfPart(model, "tube", 2, [])).toBeNull();
    expect(systemOfPart(model, "bearing", undefined, ["intake", "shooter"])).toBeNull();
    expect(systemOfPart(model, "frame", 3, [])).toBeNull();
  });
});
