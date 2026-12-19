import { describe, expect, it } from "vitest";
import { baseCode, draftFromCodes, formatCode, guessSystemNumber, letterFor, nextLetter, parseCode, placeDraft, sectionNames, yearCode } from "./code";

describe("part codes", () => {
  it("formats and reads 1690-27-311-01A", () => {
    const code = formatCode({ year: yearCode(2027), system: 3, group: 1, sub: 1, n: 1, letter: "A" });
    expect(code).toBe("1690-27-311-01A");
    expect(parseCode(code)).toEqual({ team: "1690", year: "27", system: 3, group: 1, sub: 1, n: 1, letter: "A" });
    expect(parseCode("Drawing - 1690-26-400-12")).toMatchObject({ system: 4, group: 0, sub: 0, n: 12, letter: "" });
    expect(parseCode("Side plate")).toBeNull();
    expect(baseCode("1690-27-311-01B")).toBe("1690-27-311-01");
  });

  it("moves the letter on", () => {
    expect(["", "A", "B", "Z", "AZ"].map(nextLetter)).toEqual(["A", "B", "C", "AA", "BA"]);
  });

  it("guesses the system's digit from its parts", () => {
    expect(guessSystemNumber(["1690-27-311-01A", "1690-27-320-02A", "1690-27-401-01A", "Bolt"])).toBe(3);
    expect(guessSystemNumber(["Bolt"])).toBeNull();
  });

  it("numbers a draft: loose parts, groups and sub-groups each count from 01", () => {
    const draft = {
      loose: ["a", "b"],
      groups: [
        { id: "g1", name: "Intake", parts: ["c"], subs: [{ id: "s1", name: "Rollers", parts: ["d", "e"] }] },
        { id: "g2", name: "", parts: ["f"], subs: [] },
      ],
    };
    expect(placeDraft(draft).map((p) => `${p.partId}:${p.group}${p.sub}-${p.n}`)).toEqual(["a:00-1", "b:00-2", "c:10-1", "d:11-1", "e:11-2", "f:20-1"]);
    expect(sectionNames(draft, 3)).toEqual([
      { code: "31", name: "Intake" },
      { code: "311", name: "Rollers" },
    ]);
  });

  it("keeps a part's letter only at its own place", () => {
    const at = { team: "1690", year: "27", system: 3, group: 1, sub: 1, n: 1 };
    expect(letterFor("1690-27-311-01C", at)).toBe("C");
    expect(letterFor("1690-27-311-02C", at)).toBe("A");
    expect(letterFor("Side plate", at)).toBe("A");
  });

  it("rebuilds the draft from the codes parts already have", () => {
    const draft = draftFromCodes(
      [
        { id: "x", name: "1690-27-312-01A" },
        { id: "y", name: "1690-27-300-01A" },
        { id: "z", name: "1690-27-310-01B" },
        { id: "w", name: "1690-27-411-01A" },
        { id: "v", name: "Bolt" },
      ],
      3,
    );
    expect(draft.loose).toEqual(["y"]);
    expect(draft.groups.map((g) => [g.parts, g.subs.map((s) => s.parts)])).toEqual([[["z"], [[], ["x"]]]]);
  });
});
