import { describe, expect, it } from "vitest";
import { corners, eyeSquare, findPart } from "./find";

const W = 96;
const H = 72;
let seed = 5;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
function scene(bench: (x: number, y: number) => number[], part?: (x: number, y: number) => number[] | null) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const c = part?.(x, y) ?? bench(x, y);
      for (let k = 0; k < 3; k++) d[(y * W + x) * 4 + k] = c[k] + (rnd() - 0.5) * 12;
      d[(y * W + x) * 4 + 3] = 255;
    }
  return d;
}
const wood = (x: number, y: number) => [170 + 20 * Math.sin(y / 3), 125 + 15 * Math.sin(y / 3), 85 + (x % 7)];

describe("findPart", () => {
  it("boxes a black wheel on a wooden bench, its bore filled", () => {
    const f = findPart(scene(wood, (x, y) => { const r = Math.hypot(x - 55, y - 34); return r < 18 && r > 6 ? [30, 30, 34] : null; }), W, H)!;
    expect(f.box.x * W).toBeCloseTo(37, -1);
    expect((f.box.x + f.box.w) * W).toBeCloseTo(73, -1);
    expect(f.box.h * H).toBeGreaterThan(30);
    expect(f.box.h * H).toBeLessThan(44);
    expect(f.mask[34 * W + 55]).toBeGreaterThan(0.9);
    expect(f.mask[5 * W + 5]).toBeLessThan(0.1);
  });

  it("hangs its points on the part only, spread out", () => {
    const d = scene(wood, (x, y) => (Math.abs(x - 50) < 15 && Math.abs(y - 36) < 12 ? ((x >> 3) + (y >> 3)) % 2 ? [240, 240, 240] : [20, 20, 25] : null));
    const f = findPart(d, W, H)!;
    const at = corners(d, W, H, f.mask);
    expect(at.length).toBeGreaterThan(5);
    expect(at.every((p) => p.x > 0.33 && p.x < 0.72 && p.y > 0.28 && p.y < 0.72)).toBe(true);
  });

  it("takes the object that was tapped, not the biggest", () => {
    const w = 96;
    const h = 72;
    const px = new Uint8ClampedArray(w * h * 4).fill(255);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const big = Math.hypot(x - 40, y - 36) < 16;
        const small = Math.hypot(x - 76, y - 20) < 6;
        px.set(big ? [20, 20, 24] : small ? [30, 60, 170] : [150, 115, 80], (y * w + x) * 4);
      }
    const x = (f: ReturnType<typeof findPart>) => Math.round((f!.box.x + f!.box.w / 2) * w);
    expect(Math.abs(x(findPart(px, w, h)) - 40)).toBeLessThan(3);
    expect(Math.abs(x(findPart(px, w, h, null, { x: 78 / w, y: 22 / h })) - 76)).toBeLessThan(3);
    expect(findPart(px, w, h, null, { x: 0.1, y: 0.9 })).toBeNull();
  });

  it("finds nothing on an empty bench", () => {
    expect(findPart(scene(() => [120, 120, 124]), W, H)).toBeNull();
  });

  it("follows the eye's map when colours say little", () => {
    const grid = new Float32Array(256);
    for (let y = 5; y < 11; y++) for (let x = 6; x < 12; x++) grid[y * 16 + x] = 1;
    const f = findPart(scene(() => [120, 120, 124]), W, H, { grid, size: 16, box: { x: 0, y: 0, w: 1, h: 1 } })!;
    expect(f.box.x).toBeGreaterThan(0.25);
    expect(f.box.x + f.box.w).toBeLessThan(0.85);
  });
});

describe("a bare bench the eye sees something in", () => {
  it("has no part on it when that's a small spot with no colour or edge of its own", () => {
    const spot = (n: number) => {
      const grid = new Float32Array(256);
      for (let y = 7; y < 7 + n; y++) for (let x = 7; x < 7 + n; x++) grid[y * 16 + x] = 1;
      return { grid, size: 16, box: { x: 0.125, y: 0, w: 0.75, h: 1 } };
    };
    expect(findPart(scene(() => [120, 120, 124]), W, H, spot(2))).toBeNull();
    expect(findPart(scene(() => [120, 120, 124]), W, H, spot(6))).not.toBeNull();
    expect(findPart(scene(() => [120, 120, 124], (x, y) => (Math.hypot(x - 50, y - 36) < 6 ? [20, 20, 25] : null)), W, H, spot(2))).not.toBeNull();
  });
});

describe("eyeSquare", () => {
  it("goes round the part with room, or takes the middle", () => {
    expect(eyeSquare(null, 200, 100)).toEqual({ x: 50, y: 0, side: 100 });
    const s = eyeSquare({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, 200, 100);
    expect(s.side).toBeCloseTo(40 * 1.22);
    expect(s.x + s.side / 2).toBeCloseTo(100);
  });
});
