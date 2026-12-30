import { describe, expect, it } from "vitest";
import { heldBack, releaseBlockers, releaseReason, stopsRelease } from "./releaseReasons";
import type { CardPart } from "./types";

// Only what the reasons read; the rest of a card doesn't matter here.
const part = (p: Partial<CardPart> = {}): CardPart =>
  ({
    id: "p1",
    classification: "inhouse",
    quantity: 2,
    designState: "Not Started",
    process1: "cnc",
    doneProcess1: 0,
    addedProcesses: [],
    qaHeld: false,
    cotsQa: false,
    material: "Aluminium 6061",
    inventoryItemId: null,
    hasDrawing: true,
    drawingChecksLeft: 0,
    drawingOutdated: false,
    files: [],
    spareOf: null,
    ...p,
  }) as CardPart;

describe("why a part can't be released yet", () => {
  it("names the most pressing reason", () => {
    expect(releaseReason(part())).toBe("ready");
    expect(releaseReason(part({ classification: "cots", process1: null, material: null }))).toBe("notLinked");
    expect(releaseReason(part({ classification: "cots", process1: null, material: null, inventoryItemId: "i1" }))).toBe("ready");
    expect(releaseReason(part({ material: null }))).toBe("noSetup");
    expect(releaseReason(part({ process1: null }))).toBe("noSetup");
    // No machine and no drawing: the machine comes first.
    expect(releaseReason(part({ process1: null, hasDrawing: false }))).toBe("noSetup");
    expect(releaseReason(part({ hasDrawing: false }))).toBe("noDrawing");
    // A drawing file the team uploaded is a drawing.
    expect(releaseReason(part({ hasDrawing: false, files: [{ id: "f", type: "drawing", filename: "a.pdf" }] }))).toBe("ready");
    expect(releaseReason(part({ drawingOutdated: true }))).toBe("oldDrawing");
    // Prints get no drawing.
    expect(releaseReason(part({ process1: "3d-bambu", hasDrawing: false }))).toBe("ready");
  });

  it("stops a release only where the Release window does", () => {
    const lathe = part({ process1: "lathe", hasDrawing: false });
    expect(stopsRelease(releaseReason(lathe), lathe)).toBe(true);
    expect(heldBack(lathe)).toBe("Lathe: needs a drawing");
    const cnc = part({ hasDrawing: false });
    expect(stopsRelease(releaseReason(cnc), cnc)).toBe(false);
    expect(heldBack(cnc)).toBeNull();
    const bare = part({ material: null });
    expect(stopsRelease(releaseReason(bare), bare)).toBe(true);
    expect(heldBack(bare)).toBe("No machine or material");
  });

  it("counts only the parts still to release, spare copies left out", () => {
    const by = releaseBlockers([
      part({ id: "a" }),
      part({ id: "b", hasDrawing: false }),
      part({ id: "c", material: null }),
      part({ id: "d", designState: "Released" }),
      part({ id: "e", spareOf: "a" }),
    ]);
    expect(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v.map((p) => p.id)]))).toEqual({ notLinked: [], noSetup: ["c"], noDrawing: ["b"], oldDrawing: [], ready: ["a"] });
  });
});
