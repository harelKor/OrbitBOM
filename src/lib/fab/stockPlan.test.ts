import { describe, expect, it } from "vitest";
import { batchCut, partCut } from "@/lib/fab";
import type { StatusInput } from "@/lib/status";
import { adviseStock, offcutsOf, stockQuestion, type BatchStockInfo, type SheetPart, type ShelfPiece, type StockLine } from "./stockPlan";

const plate = (size: string, count = 1): ShelfPiece => {
  const [x, y] = size.split("x").map(Number);
  return { size: `p${size}`, label: size.replace("x", "×"), share: "", x, y, count };
};
const bar = (mm: number, count = 1): ShelfPiece => ({ size: `m${mm}`, label: `${mm}mm`, share: "", x: mm, y: 0, count });
const part = (partId: string, w: number, h: number, quantity = 1) => ({ partId, w, h, quantity });

describe("which sheet a batch takes", () => {
  const parts = [part("a", 200, 150, 2)];
  it("suggests the smallest piece that holds everything, whichever way round", () => {
    const a = adviseStock({ kind: "plate", parts }, [plate("1000x2000", 3), plate("300x500"), plate("200x200", 4)]);
    expect(a.take).toEqual([{ size: "p300x500", count: 1 }]);
    expect([...a.fits]).toEqual(["p300x500", "p1000x2000"]);
    expect(a.over).toBe(0);
  });
  it("skips sizes the shelf has none of", () => {
    expect(adviseStock({ kind: "plate", parts }, [plate("300x500", 0), plate("1000x2000")]).take).toEqual([{ size: "p1000x2000", count: 1 }]);
  });
  it("takes the sheet picked in Auto Layout while the shelf has it", () => {
    const saved = { w: 440, h: 170, gap: 8, margin: 10, sheetKey: "p500x600" };
    expect(adviseStock({ kind: "plate", parts, saved }, [plate("300x500"), plate("500x600")]).take).toEqual([{ size: "p500x600", count: 1 }]);
    expect(adviseStock({ kind: "plate", parts, saved }, [plate("300x500"), plate("500x600", 0)]).take).toEqual([{ size: "p300x500", count: 1 }]);
  });
  it("splits over several pieces, never more than the shelf holds", () => {
    const many = [part("a", 200, 150, 9)];
    const a = adviseStock({ kind: "plate", parts: many }, [plate("300x500", 1), plate("400x600", 2)]);
    expect(a.take.find((t) => t.size === "p400x600")).toEqual({ size: "p400x600", count: 2 });
    expect(a.take.reduce((n, t) => n + t.count, 0)).toBeLessThanOrEqual(3);
    const short = adviseStock({ kind: "plate", parts: [part("a", 280, 280, 5)] }, [plate("300x300", 2)]);
    expect(short).toMatchObject({ take: [{ size: "p300x300", count: 2 }], over: 3 });
  });
  it("suggests nothing without a size or with nothing on the shelf", () => {
    expect(adviseStock({ kind: "plate", parts: [] }, [plate("300x500")]).take).toEqual([]);
    expect(adviseStock({ kind: "plate", parts }, [])).toMatchObject({ take: [], over: 2 });
  });
});

describe("tubes and bars", () => {
  const parts = [part("a", 380, 0, 2), part("b", 120, 0)];
  it("takes an old offcut before a new bar", () => {
    expect(adviseStock({ kind: "length", parts }, [bar(2000, 4), bar(900)]).take).toEqual([{ size: "m900", count: 1 }]);
    expect(adviseStock({ kind: "length", parts }, [bar(2000, 4), bar(800)]).take).toEqual([{ size: "m2000", count: 1 }]);
  });
  it("puts back the rest of each bar, less the saw cuts", () => {
    expect(offcutsOf({ kind: "length", parts }, [bar(2000)])).toEqual(["m1111"]);
    expect(offcutsOf({ kind: "length", parts }, [bar(900)])).toEqual([]);
    expect(offcutsOf({ kind: "length", parts: [part("a", 700, 0, 2)] }, [bar(1000), bar(1000)])).toEqual(["m297", "m297"]);
  });
});

describe("the offcut", () => {
  it("is the biggest rectangle beside or above the parts, in whole 10 mm", () => {
    expect(offcutsOf({ kind: "plate", parts: [part("a", 280, 150)] }, [plate("300x500")])).toEqual(["p330x300"]);
  });
  it("isn't asked about when it's small", () => {
    expect(offcutsOf({ kind: "plate", parts: [part("a", 280, 380)] }, [plate("300x500")])).toEqual([]);
  });
  it("follows the saved layout when there is one", () => {
    const saved = { w: 300, h: 210, gap: 8, margin: 10, sheetKey: "auto" };
    expect(offcutsOf({ kind: "plate", parts: [part("a", 280, 190)], saved }, [plate("300x500")])).toEqual(["p300x290"]);
  });
  it("comes off the last of several sheets", () => {
    expect(offcutsOf({ kind: "plate", parts: [part("a", 280, 480, 1), part("b", 280, 180)] }, [plate("300x500"), plate("300x500")])).toEqual(["p300x300"]);
  });
});

const made = (over: Partial<StatusInput>): StatusInput =>
  ({ classification: "inhouse", quantity: 2, process1: "laser", doneProcess1: 0, addedProcesses: [], designState: "Released", ...over }) as StatusInput;
const bend = [{ machine: "bending", done: 0, qa: false, qaDone: false }] as unknown as StatusInput["addedProcesses"];

describe("where a batch's parts are at its machine", () => {
  it("reads one part", () => {
    expect(partCut(made({}), "laser")).toBe("waiting");
    expect(partCut(made({ designState: "Gcoded" }), "laser")).toBe("waiting");
    expect(partCut(made({ designState: "Reproduction" }), "laser")).toBe("waiting");
    expect(partCut(made({ designState: "In Process 1" }), "laser")).toBe("cutting");
    expect(partCut(made({ doneProcess1: 1 }), "laser")).toBe("cutting");
    expect(partCut(made({ doneProcess1: 2 }), "laser")).toBe("cut");
    expect(partCut(made({ designState: "Post Processing" }), "laser")).toBe("cut");
    expect(partCut(made({ designState: "In Stock" }), "laser")).toBe("cut");
  });
  it("is past the laser while it waits at bending", () => {
    const p = made({ doneProcess1: 2, addedProcesses: bend });
    expect(partCut(p, "laser")).toBe("cut");
    expect(partCut(p, "bending")).toBe("waiting");
  });
  it("adds up a batch", () => {
    const [w, c, d] = [made({}), made({ designState: "In Process 1" }), made({ doneProcess1: 2 })];
    expect(batchCut("laser", [w, w])).toBe("waiting");
    expect(batchCut("laser", [w, c])).toBe("cutting");
    expect(batchCut("laser", [w, d])).toBe("cutting");
    expect(batchCut("laser", [d, d])).toBe("cut");
    expect(batchCut(null, [d])).toBe("waiting");
    expect(batchCut("laser", [])).toBe("waiting");
    // Its last part left while its sheet is out: that sheet is cut.
    expect(batchCut("laser", [], true)).toBe("cut");
    expect(batchCut("laser", [w], true)).toBe("waiting");
  });
});

describe("what the app asks", () => {
  const line = (over: Partial<StockLine> = {}): StockLine => ({ id: "s", sheet: "s", answer: "taken", open: true, shared: false, plate: true, taken: [], kept: [], by: null, at: "2026-12-10T08:00:00Z", cutFor: null, ...over });
  const stock = (lines: StockLine[], undone = false): BatchStockInfo => ({ itemId: "i", lines, undone, stamp: "" });
  const ask = (cut: "waiting" | "cutting" | "cut", s: BatchStockInfo | null, others: Parameters<typeof stockQuestion>[1] = [], parts: SheetPart[] = []) => {
    const b = { id: "b", cut, stock: s, parts };
    return stockQuestion(b, [b, ...others]);
  };
  it("follows the parts and the saved answer", () => {
    expect(ask("waiting", stock([]))).toBeNull();
    expect(ask("cutting", stock([]))).toBe("take");
    expect(ask("cut", stock([]))).toBeNull();
    expect(ask("cut", stock([], true))).toBe("take");
    expect(ask("cutting", stock([line()]))).toBeNull();
    expect(ask("cut", stock([line()]))).toBe("keep");
    expect(ask("waiting", stock([line()]))).toBe("putBack");
    expect(ask("cut", stock([line({ open: false })]))).toBeNull();
    expect(ask("cutting", stock([line({ answer: "not_ours" })]))).toBeNull();
    expect(ask("cutting", null)).toBeNull();
  });
  it("asks about a shared sheet once, when the last batch on it is done", () => {
    const other = (cut: "waiting" | "cutting" | "cut") => [{ id: "o", cut, stock: stock([line({ id: "o", shared: true })]), parts: [] }];
    expect(ask("cut", stock([line()]), other("cutting"))).toBeNull();
    expect(ask("cut", stock([line()]), other("cut"))).toBe("keep");
    expect(ask("waiting", stock([line()]), other("cut"))).toBeNull();
    expect(ask("waiting", stock([line()]), other("waiting"))).toBe("putBack");
  });
  const p = (id: string, making = false, failedAt: string | null = null): SheetPart => ({ id, making, failedAt });
  const cutFor = { parts: ["a", "b"], at: "2026-12-10T08:00:00Z" };
  const later = "2026-12-11T08:00:00Z";
  it("asks again when what failed QA is being cut again, not before", () => {
    const gone = stock([line({ open: false, cutFor })]);
    expect(ask("cutting", gone, [], [p("a"), p("b", false, later)])).toBeNull();
    expect(ask("cutting", gone, [], [p("a"), p("b", true, later)])).toBe("take");
    expect(ask("cut", gone, [], [p("a"), p("b", false, later)])).toBeNull();
    // An answer from before cut_for was kept asks too; a bar and "Not from our shelf" the same.
    expect(ask("cutting", stock([line({ open: false })]), [], [p("b", true, later)])).toBe("take");
    expect(ask("cutting", stock([line({ open: false, plate: false, cutFor })]), [], [p("b", true, later)])).toBe("take");
    expect(ask("cutting", stock([line({ open: false, answer: "not_ours", cutFor })]), [], [p("b", true, later)])).toBe("take");
    // Answered since: a new sheet, or the same one again.
    expect(ask("cutting", stock([line({ open: false, cutFor: { ...cutFor, at: "2026-12-11T09:00:00Z" } })]), [], [p("b", true, later)])).toBeNull();
    // Its sheet is still out.
    expect(ask("cutting", stock([line({ cutFor })]), [], [p("a"), p("b", true, later)])).toBe("same");
  });
  it("asks whether parts that joined are cut from the same sheet", () => {
    const open = stock([line({ cutFor })]);
    expect(ask("cutting", open, [], [p("a", true), p("b")])).toBeNull();
    expect(ask("cutting", open, [], [p("a", true), p("c")])).toBe("same");
    expect(ask("waiting", open, [], [p("a"), p("c")])).toBe("putBack");
    expect(ask("cut", open, [], [p("a"), p("c")])).toBe("keep");
    // Nothing says what an older answer was for.
    expect(ask("cutting", stock([line()]), [], [p("c", true)])).toBeNull();
    // The plate is finished: another one. A bar may still hold them. Not ours: neither are these.
    expect(ask("cutting", stock([line({ open: false, cutFor })]), [], [p("c", true)])).toBe("take");
    expect(ask("cutting", stock([line({ open: false, plate: false, cutFor })]), [], [p("c", true)])).toBe("same");
    expect(ask("cutting", stock([line({ open: false, answer: "not_ours", cutFor })]), [], [p("c", true)])).toBeNull();
  });
});
