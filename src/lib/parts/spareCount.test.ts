import { describe, expect, it } from "vitest";
import { sparesShort, unusedSpares } from "./spareCount";

describe("spares on hand", () => {
  it("counts the copies' pieces not in the robot", () => {
    expect(unusedSpares([])).toBe(0);
    expect(unusedSpares([{ quantity: 2, inRobot: 0 }, { quantity: 1, inRobot: null }])).toBe(3);
    expect(unusedSpares([{ quantity: 2, inRobot: 1 }])).toBe(1);
    expect(unusedSpares([{ quantity: 2, inRobot: 5 }])).toBe(0);
  });
  it("offers only the shortfall", () => {
    expect(sparesShort(2, [])).toBe(2);
    expect(sparesShort(2, [{ quantity: 2, inRobot: 0 }])).toBe(0);
    expect(sparesShort(3, [{ quantity: 2, inRobot: 0 }])).toBe(1);
    expect(sparesShort(2, [{ quantity: 2, inRobot: 1 }])).toBe(1);
    expect(sparesShort(1, [{ quantity: 3, inRobot: 0 }])).toBe(0);
  });
});
