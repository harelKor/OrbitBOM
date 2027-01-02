import { describe, expect, it } from "vitest";
import { matchNames, nameScore } from "./nameMatch";

const team = (...names: string[]) => names.map((name) => ({ id: name, name }));

describe("names in Hebrew and English", () => {
  it("knows the same name in both", () => {
    const same: [string, string][] = [
      ["Dana Kornfeld", "דנה קורנפלד"],
      ["Aviv Levi", "אביב לוי"],
      ["Yonatan Tzadok", "יונתן צדוק"],
      ["Shira Ben Haim", "שירה בן חיים"],
      ["Noam Buchman", "נועם בוכמן"],
      ["Uri Fishman", "אורי פישמן"],
    ];
    for (const [en, he] of same) expect(nameScore(en, he), `${en} / ${he}`).toBeGreaterThan(0.5);
  });
  it("keeps different people apart", () => {
    expect(nameScore("Dana Kornfeld", "דנה לוי")).toBe(0);
    expect(nameScore("Dana Kornfeld", "גיל קורנפלד")).toBe(0);
  });
});

describe("matchNames", () => {
  it("matches each picture to its member, whatever the order", () => {
    expect(matchNames(["Gil Segal", "Dana Kornfeld"], team("דנה קורנפלד", "גיל סגל"))).toEqual(["גיל סגל", "דנה קורנפלד"]);
  });
  it("takes a first name alone only when it's one person's", () => {
    expect(matchNames(["Nitzan Bar Sela", "Dana Kornfeld"], team("nitzan", "dana"))).toEqual(["nitzan", "dana"]);
    expect(matchNames(["Dana Kornfeld", "Dana Levi"], team("dana"))).toEqual([null, null]);
    expect(matchNames(["Dana"], team("Dana Kornfeld", "Dana Levi"))).toEqual([null]);
  });
  it("leaves a stranger out", () => {
    expect(matchNames(["Omer Katz"], team("דנה קורנפלד"))).toEqual([null]);
  });
});
