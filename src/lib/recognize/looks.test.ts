import { describe, expect, it } from "vitest";
import { EYE_DIM } from "./eye";
import { goodLooks, judge, packLooks, shelfOf, sureness, unpackLooks, type Look } from "./looks";

let seed = 3;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) - 0.5;
const look = (): Look => Float32Array.from({ length: EYE_DIM }, rnd);
const near = (v: Look, by: number): Look => v.map((x) => x + rnd() * by);
const row = (itemId: string, v: Look, learned: Look[] = []) => ({ itemId, picture: "p", looks: packLooks([v]), learned: learned.map((l) => packLooks([l])) });

describe("looks", () => {
  it("survives being stored", () => {
    const v = look();
    const [back] = unpackLooks(packLooks([v]));
    const size = Math.hypot(...v);
    expect(back.reduce((s, x, i) => s + (x * v[i]) / size, 0)).toBeGreaterThan(0.999);
  });

  it("takes only whole looks from a browser", () => {
    expect(goodLooks(packLooks([look(), look()]), 3)).toBe(true);
    expect(goodLooks(packLooks([look(), look()]), 1)).toBe(false);
    expect(goodLooks(btoa("abc"), 3)).toBe(false);
    expect(goodLooks("<script>", 3)).toBe(false);
    expect(goodLooks(5, 3)).toBe(false);
  });

  it("finds the item, alone when nothing else is close, and nothing when it isn't ours", () => {
    const items = Array.from({ length: 30 }, look);
    const shelf = shelfOf(items.map((v, i) => row(`i${i}`, v)));
    const v = judge(shelf.ids, [shelf.compare(near(items[7], 0.8)), shelf.compare(near(items[7], 0.8))]);
    expect(v.best[0].itemId).toBe("i7");
    expect(v.alone).toBe(true);
    expect(sureness(v)).toBeGreaterThan(0.6);
    expect(judge(shelf.ids, [shelf.compare(look())]).best).toEqual([]);
  });

  it("offers lookalikes together, and learns from scans which is which", () => {
    const gear = look();
    const items = [near(gear, 0.2), near(gear, 0.2), ...Array.from({ length: 28 }, look)];
    const seen = near(items[1], 0.9);
    const before = shelfOf(items.map((v, i) => row(`i${i}`, v)));
    const both = judge(before.ids, [before.compare(near(items[0], 0.7))]);
    expect(both.best.map((m) => m.itemId).sort()).toEqual(["i0", "i1"]);
    expect(both.alone).toBe(false);
    const after = shelfOf(items.map((v, i) => row(`i${i}`, v, i === 1 ? [seen] : [])));
    const v = judge(after.ids, [after.compare(near(seen, 0.3))]);
    expect(v.best[0].itemId).toBe("i1");
    expect(v.alone).toBe(true);
  });

  it("keeps to the items the tooth count allows", () => {
    const gear = look();
    const shelf = shelfOf([gear, near(gear, 0.1), look()].map((v, i) => row(`i${i}`, v)));
    expect(judge(shelf.ids, [shelf.compare(gear)], (id) => id === "i1").best.map((m) => m.itemId)).toEqual(["i1"]);
  });
});
