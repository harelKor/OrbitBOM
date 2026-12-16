import { describe, expect, it } from "vitest";
import { PACE_FLOOR_CALLS, TEAM_DAILY_CALLS, allowanceYearStart, daysLeftInYear, nextRenewal, pacedDailyCap } from "./onshapeBudget";

describe("Onshape year pacing", () => {
  it("counts the days left to the next renewal, today included", () => {
    expect(allowanceYearStart("2027-01-01")).toBe("2027-01-01");
    expect(nextRenewal("2027-01-01")).toBe("2028-01-01");
    expect(daysLeftInYear("2027-01-01")).toBe(365);
    expect(daysLeftInYear("2027-12-31")).toBe(1);
  });

  it("spreads what's left over the days left, between the floor and the old cap", () => {
    // A fresh year: 10,000 / 365 ≈ 28 a day, under the floor.
    expect(pacedDailyCap(0, "2027-01-01")).toBe(PACE_FLOOR_CALLS);
    // A quiet year saves calls for the end: 6,000 left over 10 days.
    expect(pacedDailyCap(4_000, "2027-12-22")).toBe(TEAM_DAILY_CALLS);
    expect(pacedDailyCap(8_000, "2027-12-22")).toBe(200);
    // Nothing left: still the floor (the year's own limit stops calls at 10,000).
    expect(pacedDailyCap(10_000, "2027-06-01")).toBe(PACE_FLOOR_CALLS);
  });
});
