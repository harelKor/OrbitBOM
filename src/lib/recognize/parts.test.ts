import { describe, expect, it } from "vitest";
import { EYE_DIM } from "./eye";
import { packLooks, type Look } from "./looks";
import { goodViews, madeLikelier, judgeParts, levelOf, MAX_PARTS, packViews, PART_VIEWS, partShelf, partViews, shapeOf, sidesOf, type ScanPart } from "./parts";

let seed = 11;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
const look = (): Look => Float32Array.from({ length: EYE_DIM }, rnd);
const near = (v: Look, by: number): Look => v.map((x) => x + rnd() * by);

// A tilted plate as an outline: w × h, turned by `deg`, its middle at (cx, cy).
function plate(W: number, H: number, w: number, h: number, deg: number, cx: number, cy: number) {
  const a = (deg * Math.PI) / 180;
  const m = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      if (Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) <= w / 2 && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) <= h / 2) m[y * W + x] = 1;
    }
  return m;
}

describe("the shapes' names", () => {
  it("reads a picture's name, old and new, and nothing else", () => {
    expect(shapeOf("h0123456789abcdef")).toBe("0123456789abcdef");
    expect(shapeOf("g0123456789abcdef")).toBe("0123456789abcdef");
    for (const no of [null, undefined, "", "0123456789abcdef", "h0123", "h0123456789abcdefa"]) expect(shapeOf(no)).toBeNull();
  });
});

describe("the sides a mesh is drawn from", () => {
  it("looks at both wide faces most, whichever way the part lies in CAD", () => {
    const views = partViews([200, 6, 80]);
    expect(views).toHaveLength(PART_VIEWS);
    for (const v of views) expect(Math.hypot(...v)).toBeCloseTo(1, 5);
    expect(views.filter((v) => v[1] > 0.6)).toHaveLength(9); // the plate is thin along y
    expect(views.filter((v) => v[1] < -0.6)).toHaveLength(9);
    expect(new Set(views.map((v) => v.map((x) => x.toFixed(3) + 0).join())).size).toBe(PART_VIEWS);
  });
});

describe("a part's sides", () => {
  it("measures one lying askew in CAD along itself", () => {
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return [[0, 0], [160, 0], [160, 90], [0, 90]].flatMap(([x, y]) => [0, 6].flatMap((z) => [x * Math.cos(a) - y * Math.sin(a), z, x * Math.sin(a) + y * Math.cos(a)]));
    };
    const box = (p: number[]) => [0, 1, 2].map((i) => { const v = p.filter((_, k) => k % 3 === i); return Math.max(...v) - Math.min(...v); }) as [number, number, number];
    for (const deg of [0, 24, 90]) sidesOf([at(deg)], box(at(deg))).forEach((v, i) => expect(v).toBeCloseTo([160, 90, 6][i], 3));
  });
});

describe("laying a part level", () => {
  it("finds the turn, the middle and the size of a tilted plate", () => {
    const l = levelOf(plate(96, 72, 50, 14, 30, 45, 34), 96, 72, 1)!;
    expect((l.angle * 180) / Math.PI).toBeCloseTo(30, 0);
    expect(Math.abs(l.cx - 45)).toBeLessThan(0.7);
    expect(Math.abs(l.cy - 34)).toBeLessThan(0.7);
    expect(Math.abs(l.side - 50)).toBeLessThan(2.5);
    expect(Math.abs(l.aspect - 14 / 50)).toBeLessThan(0.05);
  });

  it("gives up on a speck", () => {
    expect(levelOf(new Float32Array(100), 10, 10)).toBeNull();
    expect(levelOf(plate(20, 20, 2, 2, 0, 10, 10), 20, 20)).toBeNull();
  });
});

describe("a shape's views, stored", () => {
  it("takes only a whole set from a browser", () => {
    const views = Array.from({ length: PART_VIEWS }, look);
    expect(goodViews(packViews(views))).toBe(true);
    expect(goodViews(packViews(views.slice(1)))).toBe(false);
    expect(goodViews("<".repeat(packViews(views).length))).toBe(false);
  });
});

describe("which part it is", () => {
  const looks = Array.from({ length: 30 }, look);
  const name = (i: number) => i.toString(16).padStart(16, "0");
  const shelf = partShelf(looks.map((v, i) => ({ shape: name(i), size: [10 * (i + 1), 5, 2], looks: packViews([look(), v]), learned: [] })));
  const part = (i: number, more: Partial<ScanPart> = {}): ScanPart => ({ id: `p${i}`, shape: name(i), robotId: i < 15 ? "A" : "B", itemId: null, ...more });
  const parts = looks.map((_, i) => part(i));
  // Upside down it looks like something else: the other way up counts.
  const seen = (i: number, by = 0.6) => shelf.compare([[look(), near(looks[i], by)], [near(looks[i], by), look()]]);

  it("knows the part, whichever way up it's held, and is sure when nothing else is close", () => {
    const v = judgeParts(shelf, parts, [seen(7), seen(7)]);
    expect(v.best[0]).toMatchObject({ partIds: ["p7"], itemId: null });
    expect(v.sure).toBe(true);
  });

  it("says nothing for what isn't one of them, or before a frame", () => {
    expect(judgeParts(shelf, parts, [shelf.compare([[look(), look()]])])).toEqual({ best: [], sure: false });
    expect(judgeParts(shelf, parts, [])).toEqual({ best: [], sure: false });
  });

  it("keeps to the robot and to the measured size", () => {
    expect(judgeParts(shelf, parts, [seen(20)], { robotId: "A" }).best).toEqual([]);
    expect(judgeParts(shelf, parts, [seen(20)], { robotId: "B" }).best[0].partIds).toEqual(["p20"]);
    expect(judgeParts(shelf, parts, [seen(20)], { longest: 200 }).best[0].partIds).toEqual(["p20"]); // it's 210
    expect(judgeParts(shelf, parts, [seen(20)], { longest: 120 }).best).toEqual([]);
  });

  it("offers parts of one shape together, this robot's first, and is sure of none", () => {
    const twins = [part(16, { id: "other" }), part(16, { id: "here", robotId: "A" })];
    const v = judgeParts(shelf, [...parts.filter((p) => p.id !== "p16"), ...twins], [seen(16)], { first: "A" });
    expect(v.best.slice(0, 2).map((h) => h.partIds)).toEqual([["here"], ["other"]]);
    expect(v.sure).toBe(false);
  });

  it("lists a robot of the Old folder after the others that have the same part", () => {
    const twins = [part(16, { id: "old", robotId: "O" }), part(16, { id: "now" })];
    const order = (o: object) => judgeParts(shelf, [...parts.filter((p) => p.id !== "p16"), ...twins], [seen(16)], { last: new Set(["O"]), ...o }).best.slice(0, 2).map((h) => h.partIds[0]);
    expect(order({})).toEqual(["now", "old"]);
    expect(order({ first: "O" })).toEqual(["old", "now"]);
  });

  it("answers a bought part once, as its item, wherever it's used", () => {
    const bought = [part(3, { itemId: "bearing" }), part(3, { id: "again", itemId: "bearing", robotId: "B" })];
    const v = judgeParts(shelf, [...parts.filter((p) => p.id !== "p3"), ...bought], [seen(3)]);
    expect(v.best[0]).toMatchObject({ itemId: "bearing", partIds: ["p3", "again"] });
    expect(v.sure).toBe(true);
    expect(v.best.length).toBeLessThanOrEqual(MAX_PARTS);
  });

  it("is harder to convince when there's little to compare with", () => {
    // A part that isn't one of them, somewhat like one: ahead of a handful by as much as of many.
    const among = (n: number) => {
      const few = partShelf(looks.slice(0, n).map((v, i) => ({ shape: name(i), size: [100, 5, 2], looks: packViews([v]), learned: [] })));
      const shown = few.compare([[near(looks[0], 1.6)]]);
      const v = judgeParts(few, parts.slice(0, n), [{ ...shown, sure: shown.sure.map((_, i) => (i ? 0.35 : 0.6)) }]);
      return v.best[0]?.partIds[0] === "p0" && v.sure;
    };
    expect([1, 5, 30].map(among)).toEqual([false, false, true]);
  });

  it("lists the robots' parts before the items only when they're about as like", () => {
    expect(madeLikelier(undefined, 0)).toBe(false);
    expect(madeLikelier(0.45, 0)).toBe(true);
    expect(madeLikelier(0.45, 0.5)).toBe(true);
    expect(madeLikelier(0.45, 0.75)).toBe(false); // a sensor with its own picture isn't a plate
  });

  it("learns from a pick", () => {
    const odd = look(); // how the camera really sees part 5: like none of its drawings
    const taught = partShelf(looks.map((v, i) => ({ shape: name(i), size: [100, 5, 2], looks: packViews([v]), learned: i === 5 ? [packLooks([odd])] : [] })));
    const v = judgeParts(taught, parts, [taught.compare([[near(odd, 0.5)]])]);
    expect(v.best[0].partIds).toEqual(["p5"]);
    expect(v.sure).toBe(false); // one pick could have been a wrong one
  });

  it("opens by itself on what it learned only once it was picked a few times", () => {
    const odd = look();
    const with3 = (n: number) => partShelf(looks.map((v, i) => ({ shape: name(i), size: [100, 5, 2], looks: packViews([v]), learned: i === 5 ? Array.from({ length: n }, () => packLooks([odd])) : [] })));
    const sure = (n: number) => judgeParts(with3(n), parts, [with3(n).compare([[near(odd, 0.5)]])]).sure;
    expect([sure(1), sure(2), sure(3)]).toEqual([false, false, true]);
  });
});
