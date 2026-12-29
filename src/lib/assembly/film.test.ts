import { describe, expect, it } from "vitest";
import { filmOf, tracksOf, TURN, type Kind } from "./film";
import type { V3 } from "./guide";

const up: V3[] = [[0, 0, 50]];
const move = (keys: string[], start = 0, end = 1) => ({ keys, path: [...up], start, end, at: [] });
const kindOf = (k: string): Kind => (k.startsWith("screw") ? "screw" : k.startsWith("nut") ? "nut" : "other");

describe("tracksOf", () => {
  it("copies of one part, or screws and nuts, go in one by one; different parts together", () => {
    expect(tracksOf([move(["wheel#1", "wheel#2"])], kindOf).map((t) => t.keys)).toEqual([["wheel#1"], ["wheel#2"]]);
    expect(tracksOf([move(["screwA#1", "nut#1"])], kindOf).map((t) => t.kind)).toEqual(["screw", "nut"]);
    expect(tracksOf([move(["plate#1", "gear#1"])], kindOf)).toHaveLength(1);
    expect(tracksOf([move(Array.from({ length: 40 }, (_, i) => `ball#${i}`))], kindOf)).toHaveLength(1);
  });
});

describe("filmOf", () => {
  it("one hex key: a screw starts only once the one before it is in", () => {
    const { takes } = filmOf(tracksOf([move(["screw#1", "screw#2", "screw#3"])], kindOf));
    for (let i = 1; i < takes.length; i++) expect(takes[i].go[0]).toBeGreaterThan(takes[i - 1].go[1]);
  });
  it("a later move waits for the one before it, and everything lands before the end", () => {
    const f = filmOf(tracksOf([move(["plate#1"], 0, 0.5), move(["screw#1", "screw#2"], 0.5, 1)], kindOf));
    expect(f.takes[1].go[0]).toBeGreaterThan(f.takes[0].go[1]);
    for (const t of f.takes) {
      expect(t.fly[1]).toBe(t.go[0]);
      expect(t.go[1]).toBeLessThan(f.long);
    }
  });
  it("a picture with nothing moving is only the camera's way there", () => {
    expect(filmOf([])).toMatchObject({ takes: [] });
  });
  it("turned over first, the camera swings round before anything moves", () => {
    const tracks = tracksOf([move(["plate#1"])], kindOf);
    const plain = filmOf(tracks);
    const turned = filmOf(tracks, true);
    expect(turned.aim[0]).toBeCloseTo(plain.aim[0] + TURN);
    expect(turned.takes[0].fly[0]).toBeGreaterThanOrEqual(TURN);
    expect(turned.long).toBeCloseTo(plain.long + TURN);
  });
});
