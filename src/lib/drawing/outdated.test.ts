import { describe, expect, it } from "vitest";
import type { ReleasedSnapshot } from "@/db/schema";
import { outdatedDrawing, shopPicture } from "./outdated";
import { OLD_VIEW, OUT_OF_DATE, packTitle, sheetWarning } from "./printed";

const lock = (over: Partial<ReleasedSnapshot> = {}): ReleasedSnapshot => ({
  name: "Plate",
  quantity: 4,
  material: null,
  thumbnailRev: "g-old",
  shapeSig: "sig-old",
  studio: "d/1/m/2/e/3",
  onshapePartId: "JHD",
  flatPartId: null,
  versionLabel: "V3",
  versionName: null,
  status: "Released",
  at: "2026-12-30T10:00:00.000Z",
  ...over,
});
const part: Parameters<typeof shopPicture>[0] = {
  classification: "inhouse",
  quantity: 4,
  designState: "Released",
  process1: "laser",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  thumbnailRev: "g-new",
  shapeSig: "sig-new",
  releasedSnapshot: lock(),
  releasedRowId: "row-3",
  versionRowId: "row-4",
};

describe("outdatedDrawing", () => {
  it("judges a released part's drawing against the shape its fab lock is at", () => {
    expect(shopPicture(part)).toBe("g-old");
    expect(outdatedDrawing("g-old", part)).toBe(false);
    expect(outdatedDrawing("g-new", part)).toBe(true);
    expect(outdatedDrawing("g-old~", part)).toBe(true); // an older view on it
  });
  it("goes by the part's own picture with no lock, a lock at CAD's shape, or a part back at Not Started", () => {
    for (const p of [{ ...part, releasedSnapshot: null }, { ...part, shapeSig: "sig-old" }, { ...part, designState: "Not Started" }]) {
      expect(shopPicture(p)).toBe("g-new");
      expect(outdatedDrawing("g-new", p)).toBe(false);
      expect(outdatedDrawing("g-old", p)).toBe(true);
    }
  });
  it("can't tell without a picture, and falls back to the part's when the lock has none", () => {
    expect(outdatedDrawing("g-old", { ...part, releasedSnapshot: null, thumbnailRev: null })).toBe(false);
    expect(shopPicture({ ...part, releasedSnapshot: lock({ thumbnailRev: null }) })).toBe("g-new");
  });
});

describe("the printed sheet", () => {
  it("says when it's out of date, before the sizes in doubt", () => {
    expect(sheetWarning(undefined, { outdated: false })).toBeUndefined();
    expect(sheetWarning("2 sizes not checked, ask CAD", { outdated: false })).toBe("2 sizes not checked, ask CAD");
    expect(sheetWarning(undefined, { outdated: true })).toBe(OUT_OF_DATE);
    expect(sheetWarning("1 size not checked, ask CAD", { outdated: true, oldViews: true })).toBe(`${OLD_VIEW} · 1 size not checked, ask CAD`);
  });
  it("prints the amount the pack ships", () => {
    expect(packTitle({ name: "Plate", quantity: 4, material: "6061" }, 1)).toEqual({ name: "Plate", quantity: 1, material: "6061" });
  });
});
