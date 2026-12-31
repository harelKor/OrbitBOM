import { describe, expect, it } from "vitest";
import { lendMessage } from "./share";

const row = (id: string, name: string, count: number, returnedAt: string | null = null) => ({ id, itemId: null, name, thumbUrl: null, count, sheet: false, returnedAt });

describe("lendMessage", () => {
  it("names the team, the days and each item still out", () => {
    const text = lendMessage({ team: "Team 5654", direction: "out", kind: "team", lentOn: "2026-12-04", returnBy: "2027-01-10", rows: [row("a", "Falcon 500", 2), row("b", "Bearing", 4, "2026-12-20")] }, (d) => d);
    expect(text).toBe("*Lent to Team 5654*\nLent 2026-12-04 · Back by 2027-01-10\n\n• 2 × Falcon 500");
  });

  it("lists everything once all came back", () => {
    const text = lendMessage({ team: "Team 1", direction: "in", kind: "team", lentOn: "2026-12-04", returnBy: null, rows: [row("a", "Gear", 1, "2026-12-05")] }, (d) => d);
    expect(text).toBe("*Borrowed from Team 1*\nCame 2026-12-04\n\n• 1 × Gear\n\nAll given back");
  });
});
