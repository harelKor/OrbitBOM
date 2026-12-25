import { describe, expect, it } from "vitest";
import { usualDays } from "./usual";

const order = (vendor: string | null, from: string | null, to: string | null) => ({ vendor, inRouteAt: from && `${from}T10:00:00Z`, arrivedAt: to && `${to}T10:00:00Z` });

describe("how long a vendor usually takes", () => {
  it("is the middle of its past orders, so one late parcel doesn't move it", () => {
    expect(usualDays([order("REV", "2026-11-01", "2026-11-08"), order("REV", "2026-11-01", "2026-11-10"), order("REV", "2026-10-01", "2026-12-01")])).toEqual({ REV: 9 });
    expect(usualDays([order("WCP", "2026-11-01", "2026-11-05"), order("WCP", "2026-11-01", "2026-11-11")])).toEqual({ WCP: 7 });
  });

  it("leaves out orders with a date missing, no vendor, or both dates typed at once", () => {
    expect(usualDays([order("REV", null, "2026-11-08"), order("REV", "2026-11-01", null), order(null, "2026-11-01", "2026-11-08"), order("REV", "2026-11-01", "2026-11-01")])).toEqual({});
  });
});
