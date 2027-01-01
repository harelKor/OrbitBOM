import { describe, expect, it, vi } from "vitest";
import {
  MOST_A_DAY,
  PACE_FLOOR_CALLS,
  PROTECTED_CALLS,
  YEARLY_CALLS,
  allowanceYearStart,
  dayLimit,
  daysLeftInYear,
  dayWeight,
  nextRenewal,
  pacedDailyCap,
  protectedOpen,
  weightLeftInYear,
  yearLimit,
} from "./onshapeBudget";

const nextDay = (day: string) => new Date(Date.parse(day) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const SHARED = YEARLY_CALLS - PROTECTED_CALLS;

// The caps of the days from `day` to the renewal when each day spends `spend` of its cap.
function run(day: string, used: number, spend: (cap: number, day: string) => number) {
  const end = nextRenewal(day);
  const caps: Record<string, number> = {};
  for (let d = day; d < end; d = nextDay(d)) {
    caps[d] = pacedDailyCap(used, d);
    used += spend(caps[d], d);
  }
  return { caps, used };
}

vi.unmock("@/config/onshapeBudget"); // the real pacing (src/test/onshapeBudget.ts)

describe("Onshape year pacing", () => {
  it("counts the days left to the next renewal, today included", () => {
    expect(allowanceYearStart("2027-08-06")).toBe("2027-08-06");
    expect(allowanceYearStart("2027-01-01")).toBe("2026-08-06"); // New Year doesn't start the count again
    expect(nextRenewal("2027-01-01")).toBe("2027-08-06");
    expect(daysLeftInYear("2026-08-06")).toBe(365);
    expect(daysLeftInYear("2027-01-01")).toBe(217);
    expect(daysLeftInYear("2027-08-05")).toBe(1);
  });

  it("weighs each day by the season, edges included", () => {
    const at = (days: string[]) => days.map((d) => dayWeight(d));
    expect(at(["2027-01-01", "2027-01-08"])).toEqual([1, 1]);
    expect(at(["2027-01-09", "2027-01-15", "2027-01-16", "2027-01-23", "2027-01-24", "2027-01-31"])).toEqual([10, 10, 28, 28, 10, 10]);
    expect(at(["2027-02-01", "2027-02-28", "2028-02-29"])).toEqual([4, 4, 4]);
    expect(at(["2027-03-01", "2027-04-25"])).toEqual([2, 2]);
    expect(at(["2027-04-26", "2027-12-31"])).toEqual([0.4, 0.4]);
    // 148×0.4 + 8×1 + 15×10 + 8×28 + 28×4 + 56×2 + 102×0.4
    expect(weightLeftInYear("2026-08-06")).toBeCloseTo(706);
    expect(weightLeftInYear("2027-01-01")).toBeCloseTo(646.8);
  });

  it("gives each day its weight's share of what's left before the protected calls", () => {
    expect(pacedDailyCap(2_487, "2027-01-01")).toBe(31); // 20,513 / 646.8, Onshape's own count that day
    // Every day using its whole cap: January the big days, then February, then competitions.
    const { caps } = run("2027-01-01", 2_487, (cap) => cap);
    // CAD week: about 890 a day.
    for (const d of ["2027-01-16", "2027-01-20", "2027-01-23"]) expect(Math.abs(caps[d] - 888)).toBeLessThanOrEqual(3);
    for (const [d, n] of [["2027-01-09", 317], ["2027-01-31", 317], ["2027-02-10", 127], ["2027-03-15", 63]] as const) expect(Math.abs(caps[d] - n)).toBeLessThanOrEqual(2);
  });

  it("rolls unused calls forward", () => {
    const quiet = run("2026-08-06", 0, (cap, day) => (day < "2027-01-20" ? 0 : cap));
    expect(quiet.caps["2027-01-20"]).toBeGreaterThan(1_000);
    expect(quiet.used).toBeLessThanOrEqual(SHARED);
  });

  it("starts over on the renewal day", () => {
    // The year's end hands what's left to its last days, up to the most a day gets; the new year
    // starts from its own calls.
    expect(pacedDailyCap(22_000, "2027-08-05")).toBe(1_000);
    expect(pacedDailyCap(2_000, "2027-08-05")).toBe(MOST_A_DAY);
    expect(pacedDailyCap(0, "2027-08-06")).toBe(PACE_FLOOR_CALLS);
    // Each year's weights stop at its own renewal: July never counts the next January's.
    expect(weightLeftInYear("2027-07-29")).toBeCloseTo(8 * 0.4);
  });

  it("keeps a small floor that is never added on top, and never passes what's left", () => {
    // Off season, with little left, the share (about 7) is under the floor.
    expect(pacedDailyCap(22_300, "2027-04-26")).toBe(PACE_FLOOR_CALLS);
    expect(pacedDailyCap(SHARED - 7, "2027-06-01")).toBe(7);
    expect(pacedDailyCap(SHARED, "2027-06-01")).toBe(0);
    expect(pacedDailyCap(YEARLY_CALLS + 500, "2027-06-01")).toBe(0);
    // A year that uses every day's whole cap never touches the protected calls.
    expect(run("2026-08-06", 0, (cap) => cap).used).toBeLessThanOrEqual(SHARED);
  });

  it("opens the protected calls on 1 March, for updates only", () => {
    expect(protectedOpen("2027-01-01")).toBe(false);
    expect(protectedOpen("2027-02-28")).toBe(false);
    expect(protectedOpen("2027-03-01")).toBe(true);
    expect(protectedOpen("2027-08-05")).toBe(true);
    expect(protectedOpen("2027-08-06")).toBe(false); // the new year's are kept for its own season
    expect(yearLimit("priority", "2027-02-28")).toBe(SHARED);
    expect(yearLimit("priority", "2027-03-01")).toBe(YEARLY_CALLS);
    for (const day of ["2027-02-28", "2027-03-01"]) {
      expect(yearLimit("normal", day)).toBe(SHARED);
      expect(yearLimit("background", day)).toBeLessThan(SHARED);
    }
  });

  it("lets updates go on once the shared calls are gone", () => {
    const cap = pacedDailyCap(SHARED, "2027-04-01");
    expect([dayLimit(cap, "background"), dayLimit(cap, "normal"), dayLimit(cap, "priority")]).toEqual([0, 0, MOST_A_DAY]);
  });

  it("stops automatic work first in a day", () => {
    expect([dayLimit(409, "background"), dayLimit(409, "normal"), dayLimit(409, "priority")]).toEqual([245, 409, MOST_A_DAY]);
    // What an admin added is for members' own work, not automatic work.
    expect([dayLimit(409, "background", 300), dayLimit(409, "normal", 300), dayLimit(409, "priority", 300)]).toEqual([245, 709, MOST_A_DAY]);
    expect(dayLimit(MOST_A_DAY, "priority", 300)).toBe(MOST_A_DAY + 300);
  });
});
