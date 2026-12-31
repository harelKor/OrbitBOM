import { describe, expect, it } from "vitest";
import { clusterPins } from "./pinClusters";

const at = (id: string, x: number, y: number, off = false) => ({ id, x, y, off });

describe("clusterPins", () => {
  it("joins tags that would overlap and keeps the others apart", () => {
    const g = clusterPins([at("a", 100, 100), at("b", 110, 105), at("c", 300, 100), at("d", 0, 0, true)], { w: 26, h: 24 });
    expect([...g.entries()]).toEqual([
      ["a", ["a", "b"]],
      ["c", ["c"]],
    ]);
  });

  it("lets the open comment lead its own bubble", () => {
    const g = clusterPins([at("a", 100, 100), at("b", 105, 100)], { w: 26, h: 24 }, ["b", null]);
    expect(g.get("b")).toEqual(["b", "a"]);
    expect(g.has("a")).toBe(false);
  });
});
