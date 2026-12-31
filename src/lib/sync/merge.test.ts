import { describe, expect, it } from "vitest";
import type { BomRow } from "@/lib/onshape/bom";
import { moreToMake, otherItem, planMerge, type ExistingPart } from "./merge";

const row = (partId: string, name: string, extra: Partial<BomRow> = {}): BomRow => ({
  sourceDid: "d",
  sourceWid: "w",
  sourceWvm: "w",
  sourceEid: "e",
  onshapePartId: partId,
  onshapeName: name,
  partNumber: null,
  description: null,
  material: "3mm 6061-T6",
  onshapeMaterial: "Aluminum - 6061",
  quantity: 1,
  process1: "cnc",
  process2: null,
  ...extra,
});

const part = (id: string, partId: string, name: string, extra: Partial<ExistingPart> = {}): ExistingPart => ({
  id,
  isManual: false,
  sourceDid: "d",
  sourceEid: "e",
  onshapePartId: partId,
  onshapeName: name,
  removedFromCadAt: null,
  overriddenFields: [],
  description: null,
  material: "3mm 6061-T6",
  quantity: 1,
  process1: "cnc",
  addedProcesses: [],
  ...extra,
});

describe("planMerge", () => {
  it("inserts new parts and refreshes changed Onshape fields", () => {
    const plan = planMerge([part("p1", "A", "Plate")], [row("A", "Plate", { quantity: 4 }), row("B", "Tube")]);
    expect(plan.insert.map((r) => r.onshapeName)).toEqual(["Tube"]);
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0]).toMatchObject({ id: "p1", changes: { quantity: 4 }, restore: false, relinked: false });
    expect(plan.remove).toEqual([]);
  });

  it("keeps fields the team overrode", () => {
    const plan = planMerge(
      [part("p1", "A", "Plate", { material: "2mm 6061-T6", overriddenFields: ["material"] })],
      [row("A", "Plate", { material: "5mm 6061-T6" })],
    );
    expect(plan.update[0].changes).toEqual({});
  });

  it("hides parts that left CAD and leaves manual parts alone", () => {
    const plan = planMerge(
      [part("p1", "A", "Plate"), part("m1", "", "Spacer", { isManual: true })],
      [],
    );
    expect(plan.remove).toEqual(["p1"]);
  });

  it("restores a removed part that comes back", () => {
    const plan = planMerge([part("p1", "A", "Plate", { removedFromCadAt: new Date() })], [row("A", "Plate")]);
    expect(plan.update[0]).toMatchObject({ id: "p1", restore: true });
    expect(plan.remove).toEqual([]);
  });

  it("re-links a re-keyed part by name instead of inserting a new one", () => {
    const plan = planMerge([part("p1", "A", "Plate")], [row("ZZ", "Plate")]);
    expect(plan.insert).toEqual([]);
    expect(plan.update[0]).toMatchObject({ id: "p1", relinked: true, identity: { onshapePartId: "ZZ" } });
    expect(plan.remove).toEqual([]);
  });

  // A new part under a deleted one's name used to take its status, counts and files.
  it("starts a new part as new when a deleted one had its name, unless it's the same shape", () => {
    const gone = part("p1", "A", "Plate", { removedFromCadAt: new Date(), shapeSig: "s1" });
    const sig = (s?: string) => () => s;
    for (const s of ["s2", undefined]) {
      const plan = planMerge([gone], [row("ZZ", "Plate")], sig(s));
      expect([plan.insert.length, plan.update.length]).toEqual([1, 0]);
    }
    expect(planMerge([gone], [row("ZZ", "Plate")], sig("s1")).update[0]).toMatchObject({ id: "p1", restore: true, relinked: true });
    // Dismissed is still in CAD: it stays that part, out of use.
    expect(planMerge([{ ...gone, dismissedAt: new Date() }], [row("ZZ", "Plate")], sig("s2")).update[0]).toMatchObject({ id: "p1", restore: false });
  });

  it("survives a version bump (workspace/version id changes)", () => {
    const plan = planMerge([part("p1", "A", "Plate")], [row("A", "Plate", { sourceWid: "v9", sourceWvm: "v" })]);
    expect(plan.update[0]).toMatchObject({ relinked: false, identity: { sourceWid: "v9", sourceWvm: "v" } });
  });

  it("re-links each existing part at most once", () => {
    const plan = planMerge([part("p1", "A", "Bolt")], [row("X", "Bolt"), row("Y", "Bolt")]);
    expect(plan.update).toHaveLength(1);
    expect(plan.insert).toHaveLength(1);
  });
});

describe("planMerge: bought parts, and rows sharing a key", () => {
  const cots = (name: string, extra: Partial<ExistingPart> = {}) => part("p1", "JHD", name, { classification: "cots", shapeSig: "s", ...extra });
  it("takes another length of a screw as another part, though its place and shape read the same", () => {
    const plan = planMerge([cots("SHCS M5 x 12")], [row("JHD", "SHCS M5 x 45")], () => "s");
    expect(plan.insert.map((r) => r.onshapeName)).toEqual(["SHCS M5 x 45"]);
    expect(plan.remove).toEqual(["p1"]);
  });
  it("keeps a bought part renamed in words, and a made part whose code changed", () => {
    expect(planMerge([cots("Bearing R8")], [row("JHD", "R8 flanged bearing")], () => "s").update[0]).toMatchObject({ id: "p1", renamed: "hand" });
    const made = part("p1", "JHD", "1690-26-411-01A", { classification: "inhouse", shapeSig: "s" });
    expect(planMerge([made], [row("JHD", "1690-26-411-07A")], () => "s").update[0]).toMatchObject({ id: "p1", renamed: "hand" });
    expect(planMerge([cots("SHCS M5 x 12", { pushedName: "SHCS M5 x 45" })], [row("JHD", "SHCS M5 x 45")], () => "s").update[0]).toMatchObject({ id: "p1", renamed: "pushed" });
  });
  it("tells another size or part number from a name only written differently", () => {
    const others = [["SHCS M5 x 12", "SHCS M5 x 45"], ['1/4-20 x 1"', '1/4-20 x 1.5"'], ["REV-21-1651", "REV-21-1652"], ["91251A542", "91251A545"], ["GT2 belt 60T", "GT2 belt 72T"], ["R8", "R10"]];
    const same = [["Kraken X60 rev 1", "Kraken X60 rev 2"], ["Kraken X60 v1", "Kraken X60 v1.1"], ["Bearing R8", "Bearing R8 (2)"], ["Bearing R8", "Bearing R8 WCP-0783"], ["Shaft .5 in", "Shaft 0.50 in"], ['1/2" hex', '0.5" hex'], ["Motor", "Falcon"], ["12 x M5", "M5 x 12"]];
    expect(others.filter(([a, b]) => !otherItem(a, b))).toEqual([]);
    expect(same.filter(([a, b]) => otherItem(a, b))).toEqual([]);
  });
  it("gives a key to the part still on the board, not to one that left CAD", () => {
    const live = part("live", "JX", "Plate", { shapeSig: "s1" });
    const gone = part("gone", "JX", "Plate", { shapeSig: "s0", removedFromCadAt: new Date() });
    for (const list of [[live, gone], [gone, live]]) {
      const plan = planMerge(list, [row("JX", "Plate")], () => "s2");
      expect(plan.update.map((u) => u.id)).toEqual(["live"]);
      expect(plan.remove).toEqual([]);
    }
  });
});

describe("moreToMake", () => {
  const made = {
    classification: "inhouse" as const,
    quantity: 2,
    designState: "In Stock",
    process1: "cnc",
    doneProcess1: 0,
    addedProcesses: [{ machine: "bend", done: 0, qa: false }],
    qaHeld: false,
    cotsQa: false,
    note: null,
  };

  it("keeps what was made and reopens a finished part when CAD raises its quantity", () => {
    const extra = moreToMake(made, { quantity: 4 });
    expect(extra).toMatchObject({ doneProcess1: 2, addedDone: [2] });
    expect(extra?.note).toContain("2 more to make");
  });

  it("uses Secondary Production for a finished part without machines", () => {
    const extra = moreToMake({ ...made, process1: null, addedProcesses: [] }, { quantity: 3 });
    expect(extra?.status).toBe("Secondary Production");
  });

  it("only adds a note when the counters already show what was made", () => {
    const extra = moreToMake({ ...made, designState: null, doneProcess1: 2, addedProcesses: [{ machine: "bend", done: 2, qa: false }] }, { quantity: 4 });
    expect(extra).toEqual({ note: expect.stringContaining("2 → 4") });
  });

  it("keeps a released part finished and only notes the extra (Harel, 2026-12-16)", () => {
    const released = { ...made, releasedSnapshot: { quantity: 2 } };
    expect(moreToMake(released, { quantity: 4 })).toEqual({ note: expect.stringContaining("2 more to make (2 already made; release it again") });
    // CAD went 2 → 1 → 2 after the release: nothing more to make than was released.
    expect(moreToMake({ ...released, quantity: 1 }, { quantity: 2 })).toBeNull();
  });

  it("notes on a bought part in stock how many more are needed, and leaves its status", () => {
    const bought = { ...made, classification: "cots" as const, process1: null, addedProcesses: [], quantity: 4 };
    expect(moreToMake(bought, { quantity: 10 })).toEqual({ note: "CAD quantity 4 → 10: 6 more needed." });
    expect(moreToMake({ ...bought, note: "Blue ones" }, { quantity: 10 })?.note).toBe("Blue ones\nCAD quantity 4 → 10: 6 more needed.");
    expect(moreToMake(bought, { quantity: 3 })).toBeNull();
    // Arrived and waiting for its QA: it's here all the same.
    expect(moreToMake({ ...bought, cotsQa: true }, { quantity: 10 })).toEqual({ note: "CAD quantity 4 → 10: 6 more needed." });
    // Still on its way, the sync leaves the order alone: the rest goes back to the Order List when it
    // arrives (parts/apply.ts, Harel 2026-12-31).
    expect(moreToMake({ ...bought, designState: "In Route" }, { quantity: 10 })).toBeNull();
  });

  it("leaves unfinished parts and lower quantities alone", () => {
    expect(moreToMake({ ...made, designState: "Released" }, { quantity: 4 })).toBeNull();
    expect(moreToMake(made, { quantity: 1 })).toBeNull();
    expect(moreToMake(made, { material: "x" })).toBeNull();
  });
});

describe("planMerge: parts renamed in Onshape (plan/part-naming.md)", () => {
  const sig = (sigs: Record<string, string>) => (r: BomRow) => sigs[r.onshapeName];

  it("keeps a part OrbitParts renamed in Onshape, even when its shape changed too", () => {
    const plan = planMerge([part("p1", "A", "Plate", { pushedName: "1690-27-311-01A", shapeSig: "s1" })], [row("A", "1690-27-311-01A")], sig({ "1690-27-311-01A": "s2" }));
    expect(plan.insert).toEqual([]);
    expect(plan.remove).toEqual([]);
    expect(plan.update[0]).toMatchObject({ id: "p1", renamed: "pushed", identity: { onshapeName: "1690-27-311-01A" } });
  });

  it("keeps a part renamed by hand in Onshape when its shape is the same or unknown", () => {
    const same = planMerge([part("p1", "A", "Plate", { shapeSig: "s1" })], [row("A", "Side plate")], sig({ "Side plate": "s1" }));
    expect(same.update[0]).toMatchObject({ id: "p1", renamed: "hand" });
    const unknown = planMerge([part("p1", "A", "Plate")], [row("A", "Side plate")]);
    expect(unknown.update[0]).toMatchObject({ id: "p1", renamed: "hand" });
    expect(unknown.insert).toEqual([]);
  });

  it("doesn't take a part with another shape under a new name as a rename", () => {
    const plan = planMerge([part("p1", "A", "Plate", { shapeSig: "s1" })], [row("A", "Side plate")], sig({ "Side plate": "s9" }));
    expect(plan.insert.map((r) => r.onshapeName)).toEqual(["Side plate"]);
    expect(plan.remove).toEqual(["p1"]);
  });

  it("prefers the same-named part over a rename", () => {
    const plan = planMerge([part("p1", "A", "Plate"), part("p2", "B", "Side plate", { removedFromCadAt: new Date() })], [row("A", "Plate"), row("B", "Side plate")]);
    expect(plan.update.map((u) => [u.id, u.renamed])).toEqual([["p1", undefined], ["p2", undefined]]);
  });
});
