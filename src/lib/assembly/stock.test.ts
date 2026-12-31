import { describe, expect, it } from "vitest";
import { stockOf, type StockRow } from "./stock";

const row = (over: Partial<StockRow>): StockRow => ({
  classification: "inhouse",
  quantity: 4,
  designState: "In Stock",
  process1: "cnc",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  inRobot: 0,
  stockCount: 0,
  cotsDeliveryDate: null,
  assemblySentAt: null,
  ...over,
});
const cots = (over: Partial<StockRow>) => row({ classification: "cots", process1: null, ...over });

describe("a made part", () => {
  it("is here once QA passed it, up to the quantity it was released at", () => {
    expect(stockOf(row({}), null, "d1")).toMatchObject({ have: 4, place: "d1" });
    expect(stockOf(row({ quantity: 6, releasedQuantity: 4 }), null, null)).toMatchObject({ have: 4, where: { kind: "unreleased" } });
    expect(stockOf(row({ quantity: 2, releasedQuantity: 4 }), null, null).have).toBe(2);
  });

  it("isn't here while it waits for QA (Harel, 2026-12-24)", () => {
    expect(stockOf(row({ designState: "Ready for QA" }), null, null)).toMatchObject({ have: 0, where: { kind: "qa" } });
  });

  it("says where it is until then", () => {
    const where = (over: Partial<StockRow>) => stockOf(row(over), null, null).where;
    expect(where({ designState: "Not Started" })).toEqual({ kind: "unreleased" });
    expect(where({ designState: "Released" })).toEqual({ kind: "machine", name: "CNC", factory: false });
    expect(where({ designState: "In Factory", process1: "zivudim" })).toEqual({ kind: "machine", name: "Zivudim", factory: true });
    expect(where({ designState: "Post Processing" })).toEqual({ kind: "post" });
    expect(where({ designState: "Reproduction" })).toEqual({ kind: "remade" });
    expect(where({ designState: "In Route", process1: "cots" })).toEqual({ kind: "route" });
    expect(where({ designState: "Released", process1: "cots" })).toEqual({ kind: "unordered" });
  });

  it("shows how many are finished without counting them", () => {
    expect(stockOf(row({ designState: null, doneProcess1: 3 }), null, null)).toMatchObject({ have: 0, made: 3 });
  });
});

describe("a bought part", () => {
  const shelf = (covered: number, order: { status: string; due: string | null } | null = null) => ({ itemId: "i", covered, order });

  it("has what the shelf covers, never less than its In Robot count", () => {
    expect(stockOf(cots({ designState: "Not Started" }), shelf(4), null).have).toBe(4);
    expect(stockOf(cots({}), shelf(1), null)).toMatchObject({ have: 1, where: { kind: "shelf" }, item: "i" });
    expect(stockOf(cots({ inRobot: 3 }), shelf(1), null)).toMatchObject({ have: 3, inRobot: 3 });
  });

  it("without a shelf goes by its status, else its own count", () => {
    expect(stockOf(cots({}), null, null).have).toBe(4);
    expect(stockOf(cots({ designState: "Released", stockCount: 1 }), null, null)).toMatchObject({ have: 1, where: { kind: "unordered" } });
  });

  it("shows its order's date, or its item's refill's", () => {
    expect(stockOf(cots({ designState: "In Route", cotsDeliveryDate: "2027-02-12" }), shelf(0), null)).toMatchObject({ where: { kind: "route" }, due: "2027-02-12" });
    expect(stockOf(cots({}), shelf(1, { status: "In Route", due: "2027-02-14" }), null)).toMatchObject({ where: { kind: "route" }, due: "2027-02-14" });
    expect(stockOf(cots({ designState: "Arrived", cotsDeliveryDate: "2027-02-12" }), shelf(0), null)).toMatchObject({ where: { kind: "arrived" }, due: null });
  });

  it("waits for QA when it needs one", () => {
    expect(stockOf(cots({ cotsQa: true }), shelf(4), null)).toMatchObject({ have: 0, where: { kind: "qa" } });
  });
});

describe("what brings the rest", () => {
  const made = (over: Partial<StockRow>) => stockOf(row(over), null, null).coming;
  it("is the last QA, or the shop finishing it, at the amount it was released", () => {
    expect(made({ designState: "Ready for QA" })).toEqual({ copies: 4, how: "qa" });
    expect(made({ designState: "Ready for QA", quantity: 6, releasedQuantity: 4 })).toEqual({ copies: 4, how: "qa" });
    expect(made({ designState: "Released" })).toEqual({ copies: 4, how: "made" });
    expect(made({ designState: "Post Processing" })).toEqual({ copies: 4, how: "made" });
    // A QA before its next process isn't the last.
    expect(made({ designState: null, doneProcess1: 4, addedProcesses: [{ machine: "lathe", done: 0, qa: true }] })).toEqual({ copies: 4, how: "made" });
  });
  it("is nothing while it isn't released, its material isn't here, or it is here", () => {
    expect(made({ designState: "Not Started" })).toBeUndefined();
    expect(made({ designState: "Secondary Production" })).toBeUndefined();
    expect(made({ designState: "In Route", process1: "cots" })).toBeUndefined();
    expect(made({})).toBeUndefined();
  });
  it("is a bought part's order, by its vendor and date", () => {
    const due = "2027-02-12";
    expect(stockOf(cots({ designState: "In Route", cotsDeliveryDate: due, vendor: "WCP" }), null, null).coming).toEqual({ copies: 4, how: "order", vendor: "WCP", order: `WCP|${due}` });
    expect(stockOf(cots({ designState: "In Route" }), null, null).coming).toEqual({ copies: 4, how: "order", vendor: null, order: null });
    expect(stockOf(cots({ designState: "Arrived" }), null, null).coming).toEqual({ copies: 4, how: "arrived" });
    expect(stockOf(cots({ designState: "In Order List" }), null, null).coming).toBeUndefined();
  });
  it("counts what an order brings on top of the shelf, another card's only what is spare", () => {
    const shelf = { itemId: "i1", covered: 1, order: { status: "In Route", due: null, vendor: "WCP" } };
    expect(stockOf(cots({ designState: "In Route" }), { ...shelf, ordered: 2 }, null).coming).toMatchObject({ copies: 3 });
    expect(stockOf(cots({ designState: "Released" }), shelf, null).coming).toBeUndefined();
    expect(stockOf(cots({ designState: "Released" }), { ...shelf, refill: 3 }, null).coming).toMatchObject({ copies: 4, how: "order", vendor: "WCP" });
  });
});
