import { describe, expect, it } from "vitest";
import { bomKeys } from "./bomKeys";

const at = (k: string, o: string) => ({ s: 0, k, o, t: [], g: 0 });
const model = { studios: ["s"], groups: [{ systemIds: ["S"], name: "400" }], placements: [at("d:e:RFBH", "a"), at("d:e:RFBH", "b"), at("x:y:P", "c")] };
const row = (key: string, qty: number) => ({ key, qty, systemId: "S" });

describe("a part the BOM names by another id than the 3D", () => {
  it("takes the BOM's key and keeps its mesh", () =>
    expect(bomKeys(model, [row("d:e:RWCH", 2), row("x:y:P", 1)]).placements.map((p) => [p.k, p.m, p.o])).toEqual([["d:e:RWCH", "RFBH", "a"], ["d:e:RWCH", "RFBH", "b"], ["x:y:P", undefined, "c"]]));
  it("is left alone when the count differs or two could be it", () => {
    expect(bomKeys(model, [row("d:e:RWCH", 3), row("x:y:P", 1)])).toBe(model);
    expect(bomKeys(model, [row("d:e:RWCH", 2), row("d:e:RXXH", 2), row("x:y:P", 1)])).toBe(model);
  });
});
