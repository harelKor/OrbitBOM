import { describe, expect, it } from "vitest";
import { checkBadge, hasLimits, overBudget } from "./badge";
import { unreadFinding } from "./unread";

describe("Design check badge", () => {
  it("counts a system over its weight budget", () => {
    const bySystem = [
      { systemId: "shooter", g: 9000 },
      { systemId: "intake", g: 3000 },
      { systemId: null, g: 500 },
    ];
    expect(overBudget(bySystem, { shooter: 8, intake: 4 })).toBe(1);
    expect(overBudget(bySystem, {})).toBe(0);
    expect(overBudget(bySystem, undefined)).toBe(0);
  });

  it("takes system budgets as limits", () => {
    expect(hasLimits({}, null)).toBe(false);
    expect(hasLimits({ budgets: { shooter: 8 } }, null)).toBe(true);
    expect(hasLimits({ weightKg: 52 }, null)).toBe(true);
    expect(hasLimits({ weightKg: 52 }, "shooter")).toBe(false);
    expect(hasLimits({ budgets: { shooter: 8 } }, "shooter")).toBe(true);
  });

  it("shows OK only for a run of the model on screen with nothing over its limits", () => {
    expect(checkBadge(0, true, false)).toEqual({ text: "OK", tone: "green" });
    expect(checkBadge(0, true, true)).toEqual({ text: "Out of date", tone: "amber" });
    expect(checkBadge(2, true, true)?.text).toBe("Out of date");
    expect(checkBadge(0, true, null)).toBeNull(); // the model isn't loaded yet
    expect(checkBadge(0, false, false)).toEqual({ text: "No limits set", tone: "amber" });
    expect(checkBadge(3, true, false)).toEqual({ text: "3 to look at", tone: "red" });
  });
});

describe("parts not read in time", () => {
  it("says which parts the hole checks couldn't look at, once each", () => {
    const f = unreadFinding([
      { key: "a", name: "Plate A", read: false },
      { key: "a", name: "Plate A", read: false },
      { key: "b", name: "Plate B", read: true },
      { key: "c", name: "Bracket", read: false },
    ]);
    expect(f?.kind).toBe("unread");
    expect(f?.level).toBe("warn");
    expect(f?.keys).toEqual(["a", "c"]);
    expect(f?.text).toMatch(/^2 parts' holes couldn't be read/);
  });

  it("says nothing when every part was read", () => {
    expect(unreadFinding([{ key: "a", name: "A", read: true }])).toBeNull();
    expect(unreadFinding([])).toBeNull();
  });
});
