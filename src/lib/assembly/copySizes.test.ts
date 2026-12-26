import { describe, expect, it } from "vitest";
import { copyParts, partFinder, rowsOf, screwLength, sharedKeys } from "./copySizes";

const row = (id: string, name: string, key = "cap") => ({ id, name, key, systemId: "S" });
const parts = [row("c20", "Hex socket head cap screw M5x0.80 x 20"), row("c5", "Hex socket head cap screw M5x0.80 x 5"), row("c50", "Hex socket head cap screw M5x0.80 x 50 x 22"), row("plate", "Plate", "plate")];
const files = [[8.4, 8.5, 25], [8.4, 8.5, 10], [8.5, 55, 8.5], [8.5, 8.5, 40]];
const placements = [0, 0, 1, 2, 3].map((s, i) => ({ s, k: "cap", o: `n${i + 1}`, g: 0 }));

describe("screws that share a part key", () => {
  const copyPart = copyParts(sharedKeys(parts), placements, [{ systemIds: ["S"] }], (s) => files[s]);
  it("are told apart by their length", () => expect(copyPart).toEqual({ "cap#n1": "c20", "cap#n2": "c20", "cap#n3": "c5", "cap#n4": "c50" }));
  it("give a step one line per length", () => {
    expect(rowsOf({ parts, copyPart }, ["cap#n1", "cap#n3", "cap#n2", "plate"], "S").map((r) => [r.part.id, r.copies])).toEqual([["c20", 2], ["c5", 1], ["plate", null]]);
    expect(rowsOf({ parts, copyPart }, ["cap"], "S").map((r) => r.part.id)).toEqual(["c20", "c5", "c50"]);
  });
  it("one of no listed length keeps the key's part", () => expect(partFinder({ parts, copyPart })("cap#n5")?.id).toBe("c50"));
  it("a short button head is wider than it is long", () => expect(screwLength([9.5, 7.75, 9.5], 5, "Button")).toBeCloseTo(5));
});
