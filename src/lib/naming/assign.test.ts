import { describe, expect, it } from "vitest";
import { assignCodes } from "./assign";

const at = { year: "27", system: 3 };

describe("assignCodes", () => {
  it("counts each section in order and keeps the words", () => {
    const names = assignCodes(
      [{ id: "a", section: "311", words: "Roller plate" }, { id: "b", section: "312" }, { id: "c", section: "311" }],
      [{ id: "a", name: "Part 1" }, { id: "b", name: "Part 2" }, { id: "c", name: "Part 3" }],
      at,
    );
    expect([...names.values()]).toEqual(["1690-27-311-01A Roller plate", "1690-27-312-01A", "1690-27-311-02A"]);
  });

  it("passes over numbers other parts hold, and keeps a part's letter at the same code", () => {
    const all = [{ id: "x", name: "1690-27-311-01A" }, { id: "a", name: "1690-27-311-02C" }, { id: "old", name: "1690-26-311-03A" }, { id: "b", name: "Part 9" }];
    const names = assignCodes([{ id: "a", section: "311" }, { id: "b", section: "311" }], all, at);
    expect([...names.values()]).toEqual(["1690-27-311-02C", "1690-27-311-03A"]);
  });

  it("refuses another system's section and a part given twice", () => {
    expect(() => assignCodes([{ id: "a", section: "411" }], [], at)).toThrow("300");
    expect(() => assignCodes([{ id: "a", section: "311" }, { id: "a", section: "312" }], [], at)).toThrow("twice");
  });
});
