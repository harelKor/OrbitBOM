import { describe, expect, it } from "vitest";
import { cleanGuide, emptyGuide, newShot, sceneOf, stillSig, thereFor, type Scene } from "./guide";

const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const model = { studios: ["https://r2/one.bin?sig=1", "https://r2/two.bin?sig=1"], placements: [{ s: 0, k: "a#1", t: T, g: 0 }, { s: 1, k: "b#1", t: T, g: 0 }] };
const none = new Map<string, string>();
const scene = (own: string[], before: string[], copies = ["a#1", "b#1"]) => sceneOf(copies, before, own, [{ ...newShot(null), id: "s" }], 0, "en");

describe("what a still shows", () => {
  const sig = stillSig(model, scene(["b"], ["a"]), none);
  it("is the same with other signed links, another order and parts that aren't drawn", () => {
    const more = {
      studios: ["https://r2/three.bin?sig=2", "https://r2/two.bin?sig=2", "https://r2/one.bin?sig=2"],
      placements: [{ s: 0, k: "c#1", t: T, g: 1 }, { s: 1, k: "b#1", t: T, g: 1 }, { s: 2, k: "a#1", t: T, g: 1 }],
    };
    expect(stillSig(more, scene(["b"], ["a"], ["c#1", "b#1", "a#1"]), new Map([["a#1", ""]]))).toBe(sig);
  });
  it("changes with the steps before it, a part's shape, its place and its colour", () => {
    expect(stillSig(model, scene(["b"], []), none)).not.toBe(sig);
    expect(stillSig({ ...model, studios: ["https://r2/new.bin", model.studios[1]] }, scene(["b"], ["a"]), none)).not.toBe(sig);
    expect(stillSig({ ...model, placements: [{ ...model.placements[0], t: [...T.slice(0, 3), 0.05, ...T.slice(4)] }, model.placements[1]] }, scene(["b"], ["a"]), none)).not.toBe(sig);
    expect(stillSig(model, scene(["b"], ["a"]), new Map([["b#1", "#f80"]]))).not.toBe(sig);
  });
  it("is kept with the picture", () => {
    expect(cleanGuide({ ...emptyGuide(), shots: [{ ...newShot(null), sig }] })!.shots[0].sig).toBe(sig);
    expect(cleanGuide({ ...emptyGuide(), shots: [{ ...newShot(null), sig: "<b>" }] })!.shots[0].sig).toBeUndefined();
  });
});

it("a part going in meets what is there, not those moving with it or after it", () => {
  const s = { hidden: ["far"], moves: [{ keys: ["a"], start: 0 }, { keys: ["b"], start: 0.5 }, { keys: ["c"], start: 0.5 }] } as unknown as Scene;
  const all = ["base", "far", "a", "b", "c"];
  expect(thereFor(s, all, 0)).toEqual(["base"]);
  expect(thereFor(s, all, 1)).toEqual(["base", "a"]);
});
