import { describe, expect, it } from "vitest";
import { ALL_NEW, emptyGuide, newShot } from "./guide";
import { movedKeys, rekeyGuide, rekeyItem, rekeyItems } from "./rekey";

describe("steps follow a part Onshape gave another id", () => {
  it("moves a key only when every part with it moves to the same one", () => {
    expect([...movedKeys([{ was: "a", now: "b" }, { was: "c", now: "c" }, { was: null, now: "d" }])]).toEqual([["a", "b"]]);
    // Two lengths of one screw: one got another id, the other still has the key.
    expect(movedKeys([{ was: "screw", now: "new" }, { was: "screw", now: "screw" }]).size).toBe(0);
    expect(movedKeys([{ was: "screw", now: "x" }, { was: "screw", now: "y" }]).size).toBe(0);
    expect(movedKeys([{ was: "screw", now: "x" }, { was: "screw", now: "x" }]).get("screw")).toBe("x");
  });
  it("swaps two ids, and keeps the copy", () => {
    const swap = new Map([["a", "b"], ["b", "a"]]);
    expect(rekeyItems(["a", "b#1", "c"], swap)).toEqual(["b", "a#1", "c"]);
    expect(rekeyItem("a#2", swap)).toBe("b#2");
  });
  it("moves everything in the pictures, and leaves All new parts", () => {
    const g = {
      ...emptyGuide(),
      shots: [{ ...newShot(null), clear: ["a"], hidden: ["a#1"], moves: [{ items: ["a", ALL_NEW], path: [], start: 0, end: 1, at: [] }], labels: [{ item: "a#1", at: [0, 0, 0] as [number, number, number], d: [0, 0] as [number, number], text: { en: "x", he: "" } }] }],
      flip: { item: "a", axis: "x" as const, camera: null, cut: null, text: { en: "", he: "" }, okKey: null, badKey: null },
    };
    const to = rekeyGuide(g as never, new Map([["a", "z"]]));
    expect(to.shots[0]).toMatchObject({ clear: ["z"], hidden: ["z#1"], moves: [{ items: ["z", ALL_NEW] }], labels: [{ item: "z#1" }] });
    expect(to.flip?.item).toBe("z");
  });
});
