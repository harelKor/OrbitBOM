import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "@/lib/inventory/categories";
import { acrossTips, boreLikes, boreShape, UNSEEN } from "./bore";
import { fitItems, NOTHING, type MatchItem } from "./match";
import type { Ring } from "./tips";

const cats = DEFAULT_CATEGORIES as unknown as InvCategory[];
const gear = (id: string, bore: string, teeth = "44"): MatchItem => ({ id, name: `${teeth}T Gear (${bore})`, category: "gears", specs: { teeth, dp: "20 DP", bore } });
const items = [gear("half", '1/2" Hex'), gear("small", '3/8" Hex'), gear("bearing", '1.125" Bearing'), gear("spline", "SplineXS"), gear("other", '1/2" Hex', "54")];

// A grey 44T face on a bench with one bore through it, seen at a slant: `half` is half its width in inches.
const SIZE = 320;
const RING: Ring = { x: 165, y: 150, a: 130, b: 108, turn: 0.5 };
function face(half: number, hex: boolean) {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4).fill(255);
  const across = acrossTips("gears", 44, { dp: "20 DP" })!;
  const [c, s] = [Math.cos(RING.turn), Math.sin(RING.turn)];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const [dx, dy] = [x - RING.x, y - RING.y];
      const [p, q] = [(dx * c + dy * s) / RING.a, (-dx * s + dy * c) / RING.b];
      // Back to the flat face, in inches, turned a little.
      const a = Math.atan2(p * s + q * c, p * c - q * s) + 0.3;
      const r = (Math.hypot(p, q) * across) / 2;
      const reach = hex ? r * Math.cos((((a % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) - Math.PI / 6) : r;
      const tone = r > across / 2 ? 110 : reach < half ? 60 : 190;
      rgba.set([tone, tone, tone], (y * SIZE + x) * 4);
    }
  return { rgba, size: SIZE, ring: RING };
}
const best = (likes: Record<string, number>) => Object.entries(likes).sort((a, b) => b[1] - a[1])[0][0];

describe("which bore a counted gear has", () => {
  it("knows how wide a gear is from its teeth", () => {
    expect(acrossTips("gears", 44, { dp: "20 DP" })).toBeCloseTo(2.3);
    expect(acrossTips("sprockets", 36, { chain: "#25" })!).toBeCloseTo(3.01, 1);
    expect(acrossTips("wheels", 44, {})).toBeNull();
  });
  it("reads a bore's shape, and leaves splines alone", () => {
    expect(boreShape('1/2" Hex')).toEqual({ hex: true, half: 0.25 });
    expect(boreShape('1.125" Bearing')).toEqual({ hex: false, half: 0.5625 });
    expect(boreShape("SplineXS")).toBeNull();
  });
  it("puts the bore that's really there first", () => {
    expect(best(boreLikes(face(0.25, true), 44, items, cats))).toBe("half");
    expect(best(boreLikes(face(0.1875, true), 44, items, cats))).toBe("small");
    expect(best(boreLikes(face(0.5625, false), 44, items, cats))).toBe("bearing");
  });
  it("only sorts items with that count: none is ruled out, and one it can't lay over stays between", () => {
    const likes = boreLikes(face(0.5625, false), 44, items, cats);
    expect(Object.keys(likes).sort()).toEqual(["bearing", "half", "small", "spline"]);
    expect(likes.spline).toBe(UNSEEN);
    const fit = fitItems({ ...NOTHING, categories: ["gears"], must: { teeth: ["44"] }, like: likes }, items, cats);
    expect(fit.items[0].id).toBe("bearing");
    expect(fit.items).toHaveLength(4);
  });
  it("says nothing on a picture with nothing in it", () => {
    const blank = { rgba: new Uint8ClampedArray(SIZE * SIZE * 4).fill(128), size: SIZE, ring: RING };
    expect(new Set(Object.values(boreLikes(blank, 44, items, cats)))).toEqual(new Set([UNSEEN]));
  });
});
