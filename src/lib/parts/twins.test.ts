import { describe, expect, it } from "vitest";
import { isTwinLink, matchTwinParts, setupToCopy, type SetupRow, type TwinPart } from "./twins";

let n = 0;
const part = (p: Partial<TwinPart>): TwinPart => ({
  id: `p${++n}`,
  isManual: false,
  classification: "inhouse",
  sourceEid: "e1",
  onshapePartId: null,
  onshapeName: null,
  displayName: null,
  shapeSig: null,
  removedFromCadAt: null,
  spareOf: null,
  ...p,
});

describe("isTwinLink", () => {
  const url = (w: string, e = "c".repeat(24)) => `https://cad.onshape.com/documents/${"a".repeat(24)}/w/${w}/e/${e}`;
  it("is the same document and tab on another workspace", () => {
    expect(isTwinLink(url("1".repeat(24)), url("2".repeat(24)))).toBe(true);
    expect(isTwinLink(url("1".repeat(24)), url("1".repeat(24)))).toBe(false);
    expect(isTwinLink(url("1".repeat(24)), url("2".repeat(24), "d".repeat(24)))).toBe(false);
    expect(isTwinLink(null, url("2".repeat(24)))).toBe(false);
  });
});

describe("matchTwinParts", () => {
  it("matches the same Onshape part with the same shape as unchanged, another shape as changed", () => {
    const a = part({ onshapePartId: "JHD", onshapeName: "Plate", shapeSig: "s1" });
    const b = part({ onshapePartId: "JKD", onshapeName: "Gusset", shapeSig: "s2" });
    const ta = part({ onshapePartId: "JHD", onshapeName: "Plate", shapeSig: "s1" });
    const tb = part({ onshapePartId: "JKD", onshapeName: "Gusset", shapeSig: "s9" });
    const m = matchTwinParts([a, b], [ta, tb]);
    expect(m.unchanged).toEqual([{ partId: a.id, twinId: ta.id }]);
    expect(m.changed).toEqual([{ partId: b.id, twinId: tb.id }]);
    expect(m.unmatched).toEqual([]);
  });

  it("matches the same shape and name under a new part id", () => {
    const a = part({ onshapePartId: "NEW", onshapeName: "Plate", shapeSig: "s1" });
    const t = part({ onshapePartId: "OLD", onshapeName: "plate ", shapeSig: "s1" });
    const other = part({ onshapePartId: "X", onshapeName: "Other", shapeSig: "s1" });
    expect(matchTwinParts([a], [other, t]).unchanged).toEqual([{ partId: a.id, twinId: t.id }]);
  });

  it("leaves a new part of another shape unmatched", () => {
    const a = part({ onshapePartId: "NEW", onshapeName: "Plate", shapeSig: "s2" });
    const t = part({ onshapePartId: "OLD", onshapeName: "Plate", shapeSig: "s1" });
    expect(matchTwinParts([a], [t])).toEqual({ unchanged: [], changed: [], unmatched: [a.id] });
  });

  it("matches COTS by Onshape part and name, then by name", () => {
    const bearing = part({ classification: "cots", sourceEid: "lib", onshapePartId: "B", onshapeName: "Bearing 1/2 hex", shapeSig: "x" });
    const shaft = part({ sourceEid: "lib", onshapePartId: "S", onshapeName: "Hex shaft 3in" });
    const screw = part({ classification: "cots", sourceEid: "lib2", onshapePartId: "N", onshapeName: "10-32 screw" });
    const tBearing = part({ classification: "cots", sourceEid: "lib", onshapePartId: "B", onshapeName: "Bearing 1/2 hex", shapeSig: "y" });
    const tShaft = part({ classification: "cots", sourceEid: "lib", onshapePartId: "S", onshapeName: "Hex shaft 2in" });
    const tScrew = part({ classification: "cots", sourceEid: "lib3", onshapePartId: "M", onshapeName: "10-32 Screw" });
    const m = matchTwinParts([bearing, shaft, screw], [tBearing, tShaft, tScrew]);
    expect(m.unchanged).toEqual([
      { partId: bearing.id, twinId: tBearing.id },
      { partId: screw.id, twinId: tScrew.id },
    ]);
    // A configured library part: same part id, another size.
    expect(m.changed).toEqual([{ partId: shaft.id, twinId: tShaft.id }]);
  });

  it("matches manual parts by name, skips removed parts and spares, and uses each twin part once", () => {
    const manual = part({ isManual: true, sourceEid: null, displayName: "Zip ties" });
    const removed = part({ onshapePartId: "R", onshapeName: "Old plate", removedFromCadAt: new Date() });
    const a = part({ onshapePartId: "P", onshapeName: "Spacer", shapeSig: "s" });
    const b = part({ onshapePartId: "Q", onshapeName: "Spacer", shapeSig: "s" });
    const tManual = part({ isManual: true, sourceEid: null, displayName: "zip ties" });
    const tSpare = part({ isManual: true, sourceEid: null, displayName: "Zip ties", spareOf: "x" });
    const tRemoved = part({ onshapePartId: "R", onshapeName: "Old plate" });
    const tSpacer = part({ onshapePartId: "Z", onshapeName: "Spacer", shapeSig: "s" });
    const m = matchTwinParts([manual, removed, a, b], [tSpare, tManual, tRemoved, tSpacer]);
    expect(m.unchanged).toEqual([
      { partId: a.id, twinId: tSpacer.id },
      { partId: manual.id, twinId: tManual.id },
    ]);
    expect(m.unmatched).toEqual([b.id]);
  });

  it("falls back to the name when a shape isn't known", () => {
    const a = part({ onshapePartId: "P", onshapeName: "Plate" });
    const b = part({ onshapePartId: "Q", onshapeName: "Plate v2", shapeSig: "s" });
    const m = matchTwinParts([a, b], [part({ onshapePartId: "P", onshapeName: "Plate", shapeSig: "s" }), part({ onshapePartId: "Q", onshapeName: "Plate" })]);
    expect(m.unchanged.map((p) => p.partId)).toEqual([a.id]);
    expect(m.changed.map((p) => p.partId)).toEqual([b.id]);
  });
});

const row = (r: Partial<SetupRow>): SetupRow => ({
  displayName: null,
  partNumber: null,
  description: null,
  classification: "undefined",
  material: null,
  inventoryItemId: null,
  process1: null,
  addedProcesses: [],
  dxfFace: null,
  boxQty: null,
  cotsLinks: [],
  unitPrice: null,
  cotsCategory: null,
  designerName: null,
  note: null,
  drawingUrl: null,
  overriddenFields: [],
  ...r,
});

describe("setupToCopy", () => {
  const twin = row({
    displayName: "Intake side plate",
    partNumber: "1690-27-421-01",
    classification: "inhouse",
    material: "Aluminium 6061 3mm",
    inventoryItemId: "item-1",
    process1: "laser",
    addedProcesses: [
      { machine: "cnc", qa: true, done: 4, qaDone: true },
      { machine: "anodize", qa: false, done: 2 },
    ],
    note: "deburr",
    designerName: "Noa",
    drawingUrl: "https://example.com/d.pdf",
    dxfFace: "top",
    overriddenFields: ["material", "process2"],
  });

  it("copies a fresh part's setup, with nothing done", () => {
    const { changes, extra } = setupToCopy(row({ material: "6061", process1: "laser", addedProcesses: [{ machine: "cnc", qa: false, done: 0 }] }), twin);
    expect(changes).toEqual({
      displayName: "Intake side plate",
      partNumber: "1690-27-421-01",
      designerName: "Noa",
      note: "deburr",
      drawingUrl: "https://example.com/d.pdf",
      classification: "inhouse",
      material: "Aluminium 6061 3mm",
      inventoryItemId: "item-1",
      addedProcesses: [
        { machine: "cnc", qa: true },
        { machine: "anodize", qa: false },
      ],
    });
    expect(extra).toEqual({ dxfFace: "top" });
  });

  it("never overwrites what the part has set", () => {
    const mine = row({ displayName: "My plate", classification: "cots", material: "Steel", inventoryItemId: null, note: "mine", addedProcesses: [{ machine: "bend", qa: false, done: 0 }], overriddenFields: ["material", "process2"] });
    const { changes } = setupToCopy(mine, twin);
    expect(changes.displayName).toBeUndefined();
    expect(changes.classification).toBeUndefined();
    expect(changes.material).toBeUndefined();
    expect(changes.inventoryItemId).toBeUndefined(); // the item goes with a material the part doesn't have
    expect(changes.note).toBeUndefined();
    expect(changes.addedProcesses).toBeUndefined();
  });

  it("keeps Robot A's Onshape value where the twin's is only Onshape's too", () => {
    const { changes } = setupToCopy(row({ description: "Rev B", process1: "cnc" }), row({ description: "Rev A", process1: "laser" }));
    expect(changes).toEqual({});
  });

  it("takes processes the twin only added after the part's own", () => {
    const t = row({ addedProcesses: [{ machine: "cnc", qa: false, done: 1 }, { machine: "tap", qa: true, done: 0 }] });
    expect(setupToCopy(row({ addedProcesses: [{ machine: "cnc", qa: false, done: 0 }] }), t).changes.addedProcesses).toEqual([
      { machine: "cnc", qa: false },
      { machine: "tap", qa: true },
    ]);
    expect(setupToCopy(row({ addedProcesses: [{ machine: "bend", qa: false, done: 0 }] }), t).changes.addedProcesses).toBeUndefined();
  });
});
