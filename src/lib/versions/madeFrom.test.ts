import { describe, expect, it } from "vitest";
import { movedSince } from "@/lib/fab/stale";
import { madeFrom } from "./madeFrom";
import { oldPieces, piecesMade } from "./oldPieces";

type Part = Parameters<typeof madeFrom>[0];
const D = "0123456789abcdef01234567";
const snapshot = { name: "P", quantity: 2, material: null, thumbnailRev: "g1", shapeSig: "1", studio: `d/${D}/v/v1/e/s`, onshapePartId: "A", flatPartId: null, versionLabel: "V1", versionName: null, status: "Released", at: "2026-12-01T10:00:00Z" };
const part = (over: object = {}) => ({ id: "p", sourceDid: D, sourceWvm: "v", sourceWid: "v2", sourceEid: "s", onshapePartId: "A", thumbnailRev: "g1", shapeSig: "2", versionRowId: "r2", releasedRowId: "r1", geometry: null, releasedSnapshot: snapshot, ...over }) as unknown as Part;

describe("what a file is made from", () => {
  it("is named by the state itself, not by the part's picture", () => {
    const old = madeFrom(part(), true)!;
    const updated = madeFrom(part({ releasedSnapshot: { ...snapshot, studio: `d/${D}/v/v2/e/s`, shapeSig: "2" } }), true)!;
    // The picture (g1) is the same, not redrawn yet.
    expect(updated.rev).not.toBe(old.rev);
    // The BOM's own file is that state too, and a redrawn picture doesn't make it again.
    expect(madeFrom(part({ thumbnailRev: "g2" }), false)!.rev).toBe(updated.rev);
  });
  it("in a workspace takes the shape into account, and has no name when nothing is known", () => {
    const w = (over: object) => madeFrom(part({ sourceWvm: "w", releasedSnapshot: null, ...over }), true)!.rev;
    expect(w({ shapeSig: "1" })).not.toBe(w({ shapeSig: "2" }));
    expect(w({ shapeSig: null, thumbnailRev: null })).toBeNull();
  });
});

describe("a file older than its part", () => {
  const upload = new Date("2026-12-10T10:00:00Z");
  const first = { at: new Date("2026-12-01T10:00:00Z"), rowId: "r1", sig: "1", quantity: 2 };
  const now = (over: object) => ({ at: "2026-12-12T10:00:00Z", rowId: "r1", sig: "1", quantity: 2, ...over });
  it("only when its shape or amount moved after it", () => {
    expect(movedSince(now({ rowId: "r2", sig: "2" }), [first], upload)).toBe(true);
    expect(movedSince(now({ rowId: "r2", quantity: 3 }), [first], upload)).toBe(true);
    expect(movedSince(now({}), [first], upload)).toBe(false); // released again as it was
    expect(movedSince(now({ rowId: "r2" }), [first], upload)).toBe(false); // only renamed
    expect(movedSince(now({ at: "2026-12-09T10:00:00Z", sig: "2" }), [first], upload)).toBe(false); // changed before it
    expect(movedSince(now({}), [], upload)).toBe(true); // released after it
    expect(movedSince(null, [first], upload)).toBe(false);
  });
});

describe("pieces already made", () => {
  const made = { classification: "inhouse", quantity: 4, process1: "laser", doneProcess1: 4, addedProcesses: [], designState: "Released", postDone: 0 } as unknown as Parameters<typeof oldPieces>[0];
  const lock = { shape: true, quantity: 4 };
  it("are all of a finished part's, or what its first machine counted", () => {
    expect(piecesMade({ ...made, designState: "In Stock" })).toBe(4);
    expect(piecesMade({ ...made, doneProcess1: 1 })).toBe(1);
    expect(piecesMade({ ...made, doneProcess1: 0 })).toBe(0);
  });
  it("are asked about only once nobody makes the part and its shape changed", () => {
    expect(oldPieces({ ...made, designState: "In Stock", fabLock: lock })).toBe(4);
    expect(oldPieces({ ...made, designState: "In Stock", fabLock: { ...lock, shape: false } })).toBe(0);
    expect(oldPieces({ ...made, doneProcess1: 1, fabLock: lock })).toBe(0); // on Shop Fab: its own warning
  });
});
