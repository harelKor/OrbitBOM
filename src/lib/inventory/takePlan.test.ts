import { describe, expect, it } from "vitest";
import { COTS_IN_STOCK, COTS_IN_ROUTE } from "@/config/cots";
import { leftOnShelf, planTake, type TakeLine } from "./takePlan";

const line = (id: string, quantity: number, designState: string | null = null, byTake = false): TakeLine => ({ id, quantity, designState, byTake });

describe("what taking an item does to the system's BOM", () => {
  it("adds a line when the BOM has none", () => {
    expect(planTake([], 3)).toEqual({ fill: [], grow: null, rest: 3, counted: 0, already: 0, shelved: 0 });
  });

  it("fills the lines waiting for it first, and only the rest is extra", () => {
    expect(planTake([line("a", 2)], 2)).toEqual({ fill: ["a"], grow: null, rest: 0, counted: 0, already: 0, shelved: 0 });
    expect(planTake([line("a", 2), line("b", 4)], 7)).toEqual({ fill: ["b", "a"], grow: null, rest: 1, counted: 0, already: 0, shelved: 0 });
  });

  it("adds nothing when a line needs more than was taken: its need counts them already", () => {
    expect(planTake([line("a", 4)], 3)).toEqual({ fill: [], grow: null, rest: 0, counted: 3, already: 0, shelved: 0 });
  });

  it("grows the line of what was taken before, never one of the CAD's or one on its way", () => {
    expect(planTake([line("mine", 1, COTS_IN_STOCK, true)], 2)).toMatchObject({ grow: "mine", rest: 2, already: 0 });
    expect(planTake([line("cad", 1, COTS_IN_STOCK)], 2)).toMatchObject({ grow: null, rest: 2 });
    expect(planTake([line("way", 2, COTS_IN_ROUTE)], 2)).toMatchObject({ fill: [], grow: null, rest: 2 });
  });

  it("says how many may be the ones the BOM has already, and adds none of those once told", () => {
    const four = [line("cad", 4, COTS_IN_STOCK)];
    expect(planTake(four, 4)).toMatchObject({ rest: 4, already: 4, shelved: 4 });
    expect(planTake(four, 4, "same")).toMatchObject({ fill: [], grow: null, rest: 0 });
    expect(planTake(four, 6, "same")).toMatchObject({ rest: 2 });
    expect(planTake(four, 4, "extra")).toMatchObject({ rest: 4 });
    expect(planTake([line("way", 2, COTS_IN_ROUTE)], 3)).toMatchObject({ already: 2, shelved: 0 });
  });
});

it("the shelf has less than the count by what systems hold", () => {
  const usage = { parts: [{ status: COTS_IN_STOCK, quantity: 3 }, { status: "Released", quantity: 9 }] } as never;
  expect(leftOnShelf({ inStock: 10, usage })).toBe(7);
  expect(leftOnShelf({ inStock: 2, usage })).toBe(0);
  expect(leftOnShelf({ inStock: 2 })).toBe(2);
});
