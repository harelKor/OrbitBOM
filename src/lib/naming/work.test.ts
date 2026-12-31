import { describe, expect, it } from "vitest";
import { namingWork } from "./work";

const named = (...names: (string | null)[]) => names.map((name, i) => ({ id: `p${i}`, name }));

describe("Naming's work on a system", () => {
  it("has none when every part has its code in order", () => {
    expect(namingWork(named("1690-27-300-01A", "1690-27-300-02A Side", "1690-27-310-01A"), "300 Intake")).toEqual({ unnamed: 0, outOfOrder: 0 });
    expect(namingWork([], "300")).toEqual({ unnamed: 0, outOfOrder: 0 });
  });

  it("counts parts with no code of this system", () => {
    expect(namingWork(named("1690-27-300-01A", "Side plate", "1690-27-400-01A"), "300")).toEqual({ unnamed: 2, outOfOrder: 0 });
    // No digit in the name and none in the codes: every part is to name.
    expect(namingWork(named("Plate", "Shaft"), "Intake")).toEqual({ unnamed: 2, outOfOrder: 0 });
  });

  it("counts numbers that skip and codes used twice", () => {
    expect(namingWork(named("1690-27-300-01A", "1690-27-300-03A"), "300")).toEqual({ unnamed: 0, outOfOrder: 1 });
    expect(namingWork(named("1690-27-300-01A", "1690-27-300-01B"), "300")).toEqual({ unnamed: 0, outOfOrder: 2 });
  });

  it("reads a prototype's own codes", () => {
    expect(namingWork(named("1690-27-Arm-01", "1690-27-Arm-02", "Bracket"), "Arm", true)).toEqual({ unnamed: 1, outOfOrder: 0 });
    expect(namingWork(named("1690-27-Arm-02"), "Arm", true)).toEqual({ unnamed: 0, outOfOrder: 1 });
  });
});
