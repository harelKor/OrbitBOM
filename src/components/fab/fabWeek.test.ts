import { describe, expect, it } from "vitest";
import { finishedSince, weekStartDay } from "./fabModel";

describe("Finished this week", () => {
  it("starts the week on Sunday in Israel", () => {
    // Wed 23 Dec 2026, noon in Israel.
    expect(weekStartDay(new Date("2026-12-23T10:00:00Z"))).toBe("2026-12-20");
    // Sunday 00:30 in Israel is still Saturday in UTC: already the new week.
    expect(weekStartDay(new Date("2026-12-19T22:30:00Z"))).toBe("2026-12-20");
    // Saturday night in Israel: the week before.
    expect(weekStartDay(new Date("2026-12-19T21:30:00Z"))).toBe("2026-12-13");
    // Across a month.
    expect(weekStartDay(new Date("2027-01-02T10:00:00Z"))).toBe("2026-12-27");
  });
  it("splits finished parts at the week's start", () => {
    const week = "2026-12-20";
    expect(finishedSince({ fabFinishedAt: new Date("2026-12-19T22:30:00Z") }, week)).toBe(true);
    expect(finishedSince({ fabFinishedAt: new Date("2026-12-19T21:30:00Z") }, week)).toBe(false);
    expect(finishedSince({ fabFinishedAt: null }, week)).toBe(false);
  });
});
