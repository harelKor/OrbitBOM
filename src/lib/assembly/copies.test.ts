import { describe, expect, it } from "vitest";
import { byPart, copiesIn, countOf, dropAll, forCopy, holds, lostItems, perCopy, splitModel, toggleAll, toggleCopy, withCopies } from "./copies";
import { childOf, makeBook, piecesModel } from "./view";

const model = {
  studios: ["s"],
  placements: [
    { s: 0, k: "bolt", t: [], g: 0, o: "a" },
    { s: 0, k: "bolt", t: [], g: 0, o: "b" },
    { s: 0, k: "bolt", t: [], g: 1, o: "c" },
    { s: 0, k: "plate", t: [], g: 0, o: "p" },
  ],
  groups: [
    { systemIds: ["intake"], name: "Intake" },
    { systemIds: ["drive"], name: "Drivetrain" },
  ],
};

describe("single copies (Harel, 2026-12-21)", () => {
  it("numbers copies of a model built before occurrence ids", () => {
    const m = withCopies({ studios: ["s"], placements: [{ s: 0, k: "bolt", t: [] }, { s: 0, k: "nut", t: [] }, { s: 0, k: "bolt", t: [] }] });
    expect(m.placements.map((p) => p.o)).toEqual(["n1", "n1", "n2"]);
    expect(withCopies(model)).toBe(model);
  });

  it("lists a system's copies and splits a model per copy", () => {
    expect(copiesIn(model, "intake").get("bolt")).toEqual(["a", "b"]);
    expect(copiesIn(model, null).get("bolt")).toEqual(["a", "b", "c"]);
    const split = splitModel(model);
    expect(split.split).toBe(true);
    expect(split.placements.map((p) => p.k)).toEqual(["bolt#a", "bolt#b", "bolt#c", "plate#p"]);
    // A copy's own entry wins over its part's.
    expect(perCopy(split, new Map([["bolt", "grey"], ["bolt#b", "orange"]]))).toEqual(
      new Map([
        ["bolt#a", "grey"],
        ["bolt#b", "orange"],
        ["bolt#c", "grey"],
      ]),
    );
    expect(forCopy(new Map([["bolt", 2]]), "bolt#a")).toBe(2);
  });

  it("draws only the copies a step holds", () => {
    const m = piecesModel(model, [{ keys: ["bolt#b", "plate"], systemId: "intake" }]);
    expect(m.placements.map((p) => `${p.k}#${p.o}`)).toEqual(["bolt#b", "plate#p"]);
  });

  it("picks one copy, every copy, and folds all singles back into the part", () => {
    const all = ["a", "b", "c"];
    let s = toggleCopy(new Set(), "bolt#a", all);
    expect([...s]).toEqual(["bolt#a"]);
    s = toggleCopy(s, "bolt#b", all);
    expect(countOf(s, "bolt", 3)).toBe(2);
    s = toggleCopy(s, "bolt#c", all);
    expect([...s]).toEqual(["bolt"]);
    // Dropping one copy of the whole part keeps the others.
    s = toggleCopy(s, "bolt#b", all);
    expect([...s].sort()).toEqual(["bolt#a", "bolt#c"]);
    expect([...toggleAll(s, "bolt")]).toEqual(["bolt"]);
    expect([...toggleAll(new Set(["bolt"]), "bolt")]).toEqual([]);
    expect([...dropAll(new Set(["bolt#a", "plate"]), "bolt")]).toEqual(["plate"]);
    expect(byPart(["bolt#a", "plate", "bolt#c"])).toEqual([
      { key: "bolt", copies: 2 },
      { key: "plate", copies: null },
    ]);
    expect(holds("bolt", "bolt#a") && holds("bolt#a", "bolt#a") && holds("bolt#a", "bolt") && !holds("bolt#b", "bolt#a")).toBe(true);
  });

  it("puts single copies in sub-assemblies", () => {
    const book = makeBook({
      systems: [{ id: "intake", name: "Intake" }],
      parts: [{ key: "bolt", id: "1", systemId: "intake", name: "Bolt", number: null, qty: 2, sub: null, cots: true, thumbUrl: null }],
      subs: [
        { systemId: "intake", code: "n1", name: "Arm" },
        { systemId: "intake", code: "n2", name: "Wrist" },
      ],
      subItems: [
        { systemId: "intake", item: "bolt", code: "n1" },
        { systemId: "intake", item: "bolt#b", code: "n2" },
        { systemId: "intake", item: "gone#x", code: "n2" },
      ],
      steps: [],
    });
    const at = { systemId: "intake", sub: null };
    expect(childOf(book, at, "bolt#a")?.sub).toBe("n1");
    expect(childOf(book, at, "bolt#b")?.sub).toBe("n2");
    expect(book.keys({ systemId: "intake", sub: "n2" })).toEqual(["bolt#b"]);
  });
});

describe("items that left CAD", () => {
  const copies = copiesIn(model, "intake");
  const inBom = new Set(["bolt", "plate", "id:manual"]);
  it("a part that left the BOM, or a copy that left the 3D model", () => {
    expect(lostItems(["bolt", "bolt#a", "bolt#gone", "old", "old#a", "id:manual"], inBom, copies)).toEqual(["bolt#gone", "old", "old#a"]);
  });
  it("says nothing about copies with no 3D model, or a part it doesn't draw", () => {
    expect(lostItems(["bolt#gone", "old"], inBom)).toEqual(["old"]);
    expect(lostItems(["bolt#gone"], inBom, new Map())).toEqual([]);
  });
});
