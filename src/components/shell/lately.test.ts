import { describe, expect, it } from "vitest";
import { type Recent, withNewest } from "./lately";

const part = (id: string): Recent => ({ kind: "part", id, name: `Part ${id}` });

describe("what was opened lately", () => {
  it("puts the newest first, each once", () => {
    const list = [part("a"), part("b"), part("a")].reduce(withNewest, [] as Recent[]);
    expect(list.map((r) => r.id)).toEqual(["a", "b"]);
  });
  it("keeps six", () => {
    const list = "abcdefgh".split("").map(part).reduce(withNewest, [] as Recent[]);
    expect(list.map((r) => r.id)).toEqual(["h", "g", "f", "e", "d", "c"]);
  });
});
