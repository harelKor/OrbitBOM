import { describe, expect, it } from "vitest";
import type { CardPart } from "./types";
import { leftCounts, managing, nextStep, whatsLeft } from "./whatsLeft";

let n = 0;
// A made part with nothing left to do but its release; only what the counts read.
const part = (p: Partial<CardPart> = {}): CardPart =>
  ({
    id: `p${n++}`,
    displayName: "1690-27-300-01A",
    onshapeName: null,
    isManual: false,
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
const by = { systemName: "300" };
const count = (parts: CardPart[], naming: Parameters<typeof whatsLeft>[1] = by) => leftCounts(whatsLeft(parts, naming));

describe("what's left on a system", () => {
  it("only the release when all the rest is done", () => {
    const c = count([part()]);
    expect(c).toEqual({ setup: 0, name: 0, draw: 0, release: 1 });
    expect(nextStep(c)).toBe("release");
  });

  it("a part waits in Set up until its type, machine, material and suggestion are settled", () => {
    expect(count([part({ classification: "undefined" })])).toMatchObject({ setup: 1, release: 0 });
    expect(count([part({ material: null })])).toMatchObject({ setup: 1, release: 0 });
    expect(count([part({ review: true })])).toMatchObject({ setup: 1, release: 0 });
    const bearing = { classification: "cots", process1: null, material: null, displayName: "Bearing" } as const;
    expect(count([part(bearing)])).toMatchObject({ setup: 1, name: 0, draw: 0, release: 0 });
    expect(count([part({ ...bearing, inventoryItemId: "i1" })])).toMatchObject({ setup: 0, name: 0, draw: 0, release: 1 });
  });

  it("a drawing nobody looked through is work, and doesn't hold the release", () => {
    expect(count([part({ drawingChecksLeft: 3 })])).toMatchObject({ draw: 1, release: 1 });
    expect(count([part({ hasDrawing: false })])).toMatchObject({ draw: 1, release: 0 });
    expect(count([part({ drawingOutdated: true })])).toMatchObject({ draw: 1, release: 0 });
  });

  it("a released part still needs its drawing, but no new name, until it's made", () => {
    expect(count([part({ designState: "Released", displayName: "Plate", hasDrawing: false })])).toEqual({ setup: 0, name: 0, draw: 1, release: 0 });
    expect(count([part({ designState: "Released", displayName: "Plate", hasDrawing: false, doneProcess1: 2 })]).draw).toBe(0);
  });

  it("names count where the system has codes", () => {
    expect(count([part({ displayName: "Plate" })]).name).toBe(1);
    expect(count([part({ displayName: "Plate" })], null).name).toBe(0);
    expect(count([part({ displayName: "Bracket", isManual: true })]).name).toBe(0);
  });

  it("leaves out spare copies and parts no longer in CAD", () => {
    const c = count([part({ spareOf: "p0", hasDrawing: false }), part({ removedFromCadAt: new Date(), material: null })]);
    expect(c).toEqual({ setup: 0, name: 0, draw: 0, release: 0 });
    expect(nextStep(c)).toBeNull();
  });
});

describe("once it's in the shop", () => {
  it("counts what is being made, what waits for QA, and orders past their day", () => {
    const made = part({ designState: "Released" });
    const order = { classification: "cots" as const, process1: null, designState: "In Route" };
    const late = part({ ...order, cotsDeliveryDate: "2027-01-03" });
    const m = managing([made, part(), late, part({ ...order, cotsDeliveryDate: "2027-01-09" }), part({ ...order, designState: "In Stock", cotsDeliveryDate: "2027-01-03" })], "2027-01-05");
    expect(m.shop).toEqual([made]);
    expect(m.qa).toEqual([]);
    expect(m.late).toEqual([late]);
  });
});
