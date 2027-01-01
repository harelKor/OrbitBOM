import { describe, expect, it } from "vitest";
import { planPartUpdate, type Saved } from "@/lib/parts/changes";
import { planQaFail } from "@/lib/qa/fail";
import { batchChangedSince } from "./stale";
import { batchPieces, piecesToPrint, type OpenFail } from "./toMake";

const part = (id: string, over: Partial<Saved> = {}): Saved & { id: string } => ({
  id, displayName: id, partNumber: null, classification: "inhouse", description: null, material: "3mm", quantity: 10, process1: "laser", addedProcesses: [],
  designState: null, doneProcess1: 0, postDone: 0, qaHeld: false, cotsQa: false, priority: "normal", deadline: null, designerName: null, fabricators: {}, note: null,
  estMinutes: null, actualMinutes: null, drawingUrl: null, inventoryItemId: null, cotsLinks: [], unitPrice: null, cotsCategory: null, stockCount: 0, cotsSentBack: null,
  cotsDeliveryDate: null, orderName: null, orderMerge: null, orderQty: null, assemblySentAt: null, inRobot: 0, spareQty: 0, overriddenFields: [], ...over,
});
const does = <P extends Saved>(p: P, changes: Parameters<typeof planPartUpdate>[1]): P => ({ ...p, ...planPartUpdate(p, changes, "ui").set });
const failed = <P extends Saved>(p: P, n: number): P => ({ ...p, ...planQaFail(p, "Reproduction", n, "QA: cracked").set });
const none = new Map<string, OpenFail>();

describe("what a batch still has to make", () => {
  // A laser batch of three plates, all cut and checked.
  const cut = (id: string) => part(id, { doneProcess1: 10 });
  const approved = (id: string) => does(cut(id), { qa: "approve" });

  it("keeps every part at its amount while the batch is cut, so a saved layout still fits", () => {
    const list = [part("a"), does(part("b"), { status: "In Process 1" }), cut("c")];
    expect([...batchPieces("laser", list, none).values()]).toEqual([10, 10, 10]);
  });

  it("drops the parts already made once QA sends some back, and asks only for the failed pieces", () => {
    const back = failed(cut("a"), 3);
    const list = [back, approved("b"), cut("c")];
    const fails = new Map([["a", { pieces: { failed: 3 } }]]);
    expect(Object.fromEntries(batchPieces("laser", list, fails))).toEqual({ a: 3, b: 0, c: 0 });
    // Still 3 while they're cut and counted in, until the QA passes.
    const counted = does(does(back, { status: "In Process 1", atProcess: true }), { add: { doneProcess1: 3 } });
    expect(Object.fromEntries(batchPieces("laser", [counted, approved("b"), cut("c")], fails))).toEqual({ a: 3, b: 0, c: 0 });
    // A part that joined the batch and waits to be cut is made with them.
    expect(batchPieces("laser", [back, approved("b"), part("d")], fails).get("d")).toBe(10);
    // A batch with no machine (an old group) drops nothing.
    expect(batchPieces(null, list, fails).get("b")).toBe(10);
  });

  it("asks for every piece of a part made again from zero", () => {
    const again = failed(cut("a"), 10);
    const list = [again, approved("b")];
    expect(Object.fromEntries(batchPieces("laser", list, new Map([["a", { pieces: null }]])))).toEqual({ a: 10, b: 0 });
    // Sent back from the status menu, with no QA: the same.
    expect(Object.fromEntries(batchPieces("laser", [does(cut("a"), { status: "Reproduction" }), approved("b")], none))).toEqual({ a: 10, b: 0 });
  });

  it("doesn't count a part that's In Stock again as sent back", () => {
    const list = [approved("a"), approved("b")];
    expect(batchPieces("laser", list, new Map([["a", { pieces: { failed: 3 } }]])).get("b")).toBe(10);
  });
});

describe("what a print pack's plates hold", () => {
  const made = part("b", { doneProcess1: 10 });
  it("leaves out the pieces already printed", () => {
    expect([...piecesToPrint("laser", [part("a"), made, part("c", { doneProcess1: 4 })], none).values()]).toEqual([10, 0, 6]);
  });
  it("prints the ones QA failed again", () => {
    expect([...piecesToPrint("laser", [failed(part("a", { doneProcess1: 10 }), 3), made], new Map([["a", { pieces: { failed: 3 } }]])).values()]).toEqual([3, 0]);
  });
});

describe("a batch's file older than its parts", () => {
  const at = new Date("2026-12-30T10:00:00Z");
  const after = new Map([["b", new Date("2026-12-30T11:00:00Z")]]);
  it("names parts that joined or left after it, and parts QA sent back after it", () => {
    expect(batchChangedSince(at, ["a", "b"], ["a", "b"], new Map())).toEqual([]);
    expect(batchChangedSince(at, ["a", "b", "c"], ["a", "b", "x"], new Map())).toEqual(["c", "x"]);
    expect(batchChangedSince(at, ["a", "b"], ["a", "b"], after)).toEqual(["b"]);
    // Sent back before it: the file was made for the remake.
    expect(batchChangedSince(new Date("2026-12-30T12:00:00Z"), ["a", "b"], ["a", "b"], after)).toEqual([]);
    // A file from before the parts were kept knows only QA.
    expect(batchChangedSince(at, ["a", "b", "c"], null, after)).toEqual(["b"]);
  });
});
