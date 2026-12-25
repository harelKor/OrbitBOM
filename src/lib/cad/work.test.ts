import { describe, expect, it } from "vitest";
import type { CardPart } from "@/components/bom/types";
import { drawingNeed, partsByStep, setupMissing, stepOfPart } from "./work";

const part = (over: Partial<CardPart>) =>
  ({ id: "p", systemId: "s", classification: "inhouse", quantity: 2, material: "6061", process1: "laser", addedProcesses: [], doneProcess1: 0, postDone: 0, designState: "Not Started", files: [], groups: [], inRobot: 0, qaHeld: false, cotsQa: false, stockCount: 0, ...over }) as unknown as CardPart;

describe("setupMissing", () => {
  it("asks for the type first, then what that type needs", () => {
    expect(setupMissing(part({ classification: "undefined", material: null, process1: null }))).toEqual(["type"]);
    expect(setupMissing(part({ material: null, process1: null }))).toEqual(["machine", "material"]);
    expect(setupMissing(part({ classification: "cots", inventoryItemId: null }))).toEqual(["item"]);
    expect(setupMissing(part({}))).toEqual([]);
    expect(setupMissing(part({ review: true }))).toEqual(["suggested"]);
  });
});

it("wants a drawing that is made, up to date and checked, but not for prints or bought parts", () => {
  expect(drawingNeed(part({}))).toBe("none");
  expect(drawingNeed(part({ hasDrawing: true, drawingChecksLeft: 2 }))).toBe("check");
  expect(drawingNeed(part({ hasDrawing: true, drawingChecksLeft: null }))).toBe("check");
  expect(drawingNeed(part({ hasDrawing: true, drawingChecksLeft: 0 }))).toBeNull();
  expect(drawingNeed(part({ hasDrawing: true, drawingChecksLeft: 0, drawingOutdated: true }))).toBe("old");
  expect(drawingNeed(part({ files: [{ id: "f", type: "drawing", filename: "a.pdf" }] }))).toBeNull();
  expect(drawingNeed(part({ classification: "cots" }))).toBeNull();
});

it("puts each part at one step, and moves it on when that's done", () => {
  expect(stepOfPart(part({ material: null }))).toBe("setup");
  expect(stepOfPart(part({}))).toBe("draw");
  expect(stepOfPart(part({ hasDrawing: true, drawingChecksLeft: 0 }))).toBe("release");
  expect(stepOfPart(part({ designState: "Released" }))).toBeNull();
  expect(stepOfPart(part({ designState: "Released", fabLock: { outdated: true } as never }))).toBe("changed");
  expect(stepOfPart(part({ designState: "Ready for QA" }))).toBe("qa");
  expect(stepOfPart(part({ designState: "In Stock" }))).toBeNull();
});

it("checks the part that has waited longest first", () => {
  const { qa } = partsByStep([part({ id: "new", designState: "Ready for QA", stageAt: "2026-12-24" }), part({ id: "old", designState: "Ready for QA", stageAt: "2026-12-20" })]);
  expect(qa.map((p) => p.id)).toEqual(["old", "new"]);
});
