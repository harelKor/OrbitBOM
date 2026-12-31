import { describe, expect, it } from "vitest";
import { madeParts, type MadeRow } from "./madeParts";

const part = (over: Partial<MadeRow>): MadeRow => ({
  id: over.name ?? "p",
  name: "Plate",
  inBatch: false,
  classification: "inhouse",
  quantity: 2,
  designState: "Not Started",
  process1: "cnc",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  ...over,
});

describe("madeParts", () => {
  it("leaves out parts nothing was made of yet, and bought parts", () => {
    expect(madeParts([part({ name: "A" }), part({ name: "B", designState: "Released" }), part({ name: "C", designState: "Secondary Production" }), part({ name: "D", classification: "cots", designState: "In Stock" }), part({ name: "E", process1: "cots", designState: "Released", inBatch: true })])).toEqual([]);
  });

  it("names a Released part in a fab batch Batched", () => {
    expect(madeParts([part({ name: "A", designState: "Released", inBatch: true })])).toEqual([{ id: "A", name: "A", status: "Batched", done: false }]);
  });

  it("lists parts at work and made ones, the ones still being made first", () => {
    const out = madeParts([
      part({ name: "Z made", doneProcess1: 2 }),
      part({ name: "Y gcoded", designState: "Gcoded" }),
      part({ name: "X half", doneProcess1: 1 }),
      part({ name: "W stock", designState: "In Stock" }),
    ]);
    expect(out.map((p) => [p.name, p.status, p.done])).toEqual([
      ["X half", "In Process 1", false],
      ["Y gcoded", "Gcoded", false],
      ["W stock", "In Stock", true],
      ["Z made", "Ready QA", true],
    ]);
  });
});
