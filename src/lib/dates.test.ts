import { describe, expect, it } from "vitest";
import { dayAndTime, shortDay } from "./dates";

const now = new Date("2026-12-25T10:00:00Z");

describe("dates", () => {
  it("leaves this year's year out", () => {
    expect(shortDay("2026-12-04T10:00:00Z", undefined, now)).toBe("4 Dec");
    expect(shortDay("2025-09-04T10:00:00Z", undefined, now)).toBe("4 Sep 2025");
  });
  it("goes by Israel's day and clock", () => {
    expect(shortDay("2026-12-04T23:30:00Z", undefined, now)).toBe("5 Dec");
    expect(dayAndTime("2026-12-04T22:05:00Z", undefined, now)).toBe("5 Dec, 00:05");
  });
});
