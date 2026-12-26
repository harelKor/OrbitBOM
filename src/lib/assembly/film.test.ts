import { describe, expect, it } from "vitest";
import { filmOf, layOut, tracksOf, type Kind } from "./film";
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
      expect(t.lift[1]).toBe(t.go[0]);
      expect(t.go[1]).toBeLessThan(f.long);
    }
  });
  it("a picture with nothing moving is only the camera's way there", () => {
    expect(filmOf([])).toMatchObject({ takes: [], long: 1 });
  });
});

describe("layOut", () => {
  it("puts nothing on top of anything else", () => {
    const things = Array.from({ length: 14 }, (_, id) => ({ id, w: 0.02 + (id % 4) * 0.03, d: 0.01 + (id % 3) * 0.02 }));
    const { at } = layOut(things, 0.2);
    for (const a of things)
      for (const b of things) {
        if (a.id >= b.id) continue;
        const [p, q] = [at.get(a.id)!, at.get(b.id)!];
        expect(Math.abs(p[0] - q[0]) >= (a.w + b.w) / 2 || Math.abs(p[1] - q[1]) >= (a.d + b.d) / 2).toBe(true);
      }
  });
});
