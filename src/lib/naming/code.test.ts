import { describe, expect, it } from "vitest";
import { baseCode, draftFromCodes, formatCode, formatPrototypeCode, guessSystemNumber, letterFor, nextLetter, parseCode, parsePrototypeCode, placeDraft, prototypeDraftFromCodes, prototypeTextOf, prototypeToken, swapCode, systemDigit, textOf, withText, yearCode } from "./code";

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
        { id: "g1", parts: ["c"], subs: [{ id: "s1", parts: ["d", "e"] }] },
        { id: "g2", parts: ["f"], subs: [] },
      ],
    };
    expect(placeDraft(draft).map((p) => `${p.partId}:${p.group}${p.sub}-${p.n}`)).toEqual(["a:00-1", "b:00-2", "c:10-1", "d:11-1", "e:11-2", "f:20-1"]);
    // A typed number sticks; the others count on past it.
    expect(placeDraft(draft, { b: 1, e: 7 }).map((p) => `${p.partId}:${p.n}`)).toEqual(["a:2", "b:1", "c:1", "d:1", "e:7", "f:1"]);
  });

  it("reads the system's digit from its name", () => {
    expect(["300", "200 Intake", "Intake 400", "3", "Climber", "1000", ""].map(systemDigit)).toEqual([3, 2, 4, 3, null, null, null]);
  });

  it("keeps a name's words beside its code", () => {
    expect(textOf("1690-27-311-01A Roller plate")).toBe("Roller plate");
    expect(textOf("1690-27-311-01A")).toBe("");
    expect(textOf("Side plate")).toBe("Side plate");
    expect(swapCode("1690-27-311-01A Roller plate", "1690-27-311-01B")).toBe("1690-27-311-01B Roller plate");
    expect(swapCode("Side plate", "1690-27-300-01A")).toBe("1690-27-300-01A Side plate");
    expect(withText("1690-27-300-01A", " Hook ")).toBe("1690-27-300-01A Hook");
    expect(withText("1690-27-300-01A", "")).toBe("1690-27-300-01A");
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

describe("prototype codes (Harel, 2026-12-20)", () => {
  it("formats 1690-27-<name>-nn with no letter and the name in one word", () => {
    expect(prototypeToken("Intake Roller v2")).toBe("IntakeRollerv2");
    expect(prototypeToken("אינטייק 2")).toBe("אינטייק2");
    expect(formatPrototypeCode("27", "Intake", 3)).toBe("1690-27-Intake-03");
    expect(formatPrototypeCode("27", "Intake", 104)).toBe("1690-27-Intake-104");
  });

  it("reads a prototype code and the words beside it, not a season code", () => {
    expect(parsePrototypeCode("1690-27-Intake-03 Side plate")).toEqual({ year: "27", token: "Intake", n: 3 });
    expect(prototypeTextOf("1690-27-Intake-03 Side plate")).toBe("Side plate");
    expect(parsePrototypeCode("1690-27-311-01A")).toBeNull();
    expect(parseCode("1690-27-Intake-03")).toBeNull();
    expect(prototypeTextOf("Side plate")).toBe("Side plate");
  });

  it("lists this prototype's coded parts by count", () => {
    const parts = [
      { id: "a", name: "1690-27-Intake-02" },
      { id: "b", name: "1690-27-Shooter-01" },
      { id: "c", name: "1690-27-intake-01 Plate" },
      { id: "d", name: "Bracket" },
    ];
    expect(prototypeDraftFromCodes(parts, "Intake")).toEqual({ loose: ["c", "a"], groups: [] });
  });
});
