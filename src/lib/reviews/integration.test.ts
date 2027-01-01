import { describe, expect, it } from "vitest";
import { integrationName, isLate, kgChange, movedSince, numbersOf, overLimits, type RobotNumbers } from "./integration";

const size = { lengthMm: 700, widthMm: 700, heightMm: 900, perimeterMm: 2800 };
const board = (over: Partial<RobotNumbers> = {}): RobotNumbers => ({
  systems: [
    { id: "a", name: "Arm", linked: true, ref: null, updated: { at: "2027-01-18T10:00:00.000Z", by: "Dana", label: "V4" }, kg: 5.2, budgetKg: 5, leftOut: false, open: 2, toCheck: 1 },
    { id: "b", name: "Bumpers", linked: false, ref: null, updated: null, kg: null, budgetKg: null, leftOut: true, open: 0, toCheck: 0 },
  ],
  robotOpen: 1,
  totalKg: 50,
  wiringKg: null,
  limits: { weightKg: 52, perimeterMm: 2850, heightMm: 1000 },
  check: { at: "2027-01-18T11:00:00.000Z", by: "Dana", moved: false, size },
  last: null,
  base: null,
  next: 7,
  ...over,
});

describe("the Integration board's rules", () => {
  it("names an integration by its number, day and time in Israel", () => {
    expect(integrationName(7, "2027-01-18T11:00:00Z")).toMatch(/^R7 · Mon 18 Jan( 2027)? 13:00$/);
  });

  it("a system is late when nothing was updated after the last integration", () => {
    const last = { at: "2027-01-18T10:00:00.000Z" };
    expect(isLate({ at: "2027-01-18T10:00:00.001Z" }, last)).toBe(false);
    expect(isLate({ at: "2027-01-18T10:00:00.000Z" }, last)).toBe(true);
    expect(isLate(null, last)).toBe(true);
    expect(isLate(null, null)).toBe(false); // none saved: nothing to be late for
  });

  it("says a weight change only when both were weighed and it's not nothing", () => {
    expect(kgChange(5.2, 4.95)).toBe(0.25);
    expect(kgChange(4.9, 5)).toBe(-0.1);
    expect(kgChange(5, 5.001)).toBeNull();
    expect(kgChange(null, 5)).toBeNull();
    expect(kgChange(5, undefined)).toBeNull();
  });

  it("keeps the linked systems' numbers", () => {
    expect(numbersOf(board())).toEqual({ v: 1, totalKg: 50, limitKg: 52, checkAt: "2027-01-18T11:00:00.000Z", systems: { a: { kg: 5.2, updatedAt: "2027-01-18T10:00:00.000Z", open: 2 } } });
    expect(numbersOf(board({ check: null, totalKg: null, limits: {} }))).toMatchObject({ totalKg: null, limitKg: null, checkAt: null });
  });

  it("is over only a limit that's set", () => {
    expect(overLimits(board())).toEqual({ weight: false, size: false });
    expect(overLimits(board({ totalKg: 52.1 })).weight).toBe(true);
    expect(overLimits(board({ limits: { perimeterMm: 2700 }, totalKg: 90 }))).toEqual({ weight: false, size: true });
    expect(overLimits(board({ check: null, totalKg: null }))).toEqual({ weight: false, size: false });
  });

  it("lists the systems on another state than then", () => {
    const at = (owner: string, wvmid: string) => ({ owner, ref: { wvm: "v" as const, wvmid } });
    expect(movedSince([at("a", "1"), at("b", "2")], [at("a", "1"), at("b", "2")])).toEqual([]);
    expect(movedSince([at("a", "1"), at("b", "3"), at("c", "1")], [at("a", "1"), at("b", "2"), at("d", "1")])).toEqual(["b", "c", "d"]);
  });
});
