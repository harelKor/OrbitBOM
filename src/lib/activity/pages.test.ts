import { describe, expect, it } from "vitest";
import { dayStart, pageLabel, queryLabel, todayIn } from "./pages";

describe("activity pages", () => {
  it("names pages", () => {
    expect(pageLabel("/")).toBe("Home");
    expect(pageLabel("/robots/r1/fab?show=post")).toBe("Shop Fab");
    expect(pageLabel("/robots/r1/systems/s1", { s1: "Shooter" })).toBe("Shooter");
    expect(pageLabel("/robots/r1/systems/s1/cad-review", { s1: "Shooter" })).toBe("Shooter · CAD");
    expect(pageLabel("/cots/order-list")).toBe("Order List");
    expect(pageLabel("/weird")).toBe("/weird");
  });
  it("says a page's filters", () => {
    expect(queryLabel("/robots/r1/fab?mat=3mm%20alu&mode=work")).toBe("3mm alu · work");
    expect(queryLabel("/x")).toBeNull();
  });
  it("finds a day's midnight in Israel", () => {
    expect(dayStart("2026-12-31", "Asia/Jerusalem").toISOString()).toBe("2026-12-30T22:00:00.000Z");
    expect(dayStart("2027-07-01", "Asia/Jerusalem").toISOString()).toBe("2027-06-30T21:00:00.000Z");
    expect(todayIn("Asia/Jerusalem", new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });
});
