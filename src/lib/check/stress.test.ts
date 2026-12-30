import { describe, expect, it } from "vitest";
import type { Loop } from "./plates";
import { acrossArm, MATERIAL_LIST, materialOf, solveStress, verdict, widths } from "./stress";

const DEFAULT_MATERIAL = materialOf("6061")!;
const ring = (cx: number, cy: number, r: number): Loop => ({
  pts: Array.from({ length: 32 }, (_, i) => [cx + r * Math.cos((-i * 2 * Math.PI) / 32), cy + r * Math.sin((-i * 2 * Math.PI) / 32)] as [number, number]),
  area: Math.PI * r * r,
  circle: { cx, cy, r },
});
const rect = (w: number, h: number): Loop => ({ pts: [[0, 0], [w, 0], [w, h], [0, h]], area: w * h, circle: null });

describe("plate stress", () => {
  // A 220 × 40 × 5 mm aluminium bar bolted at its left end by two holes, pulled down 100 N by a
  // pin at its right end: a cantilever. Beam theory at the inner bolt: M = 100 × 170 N·mm,
  // σ = 6M / (t·H²) = 12.75 MPa, more round the bolt holes.
  const plate = { outer: rect(220, 40), inner: [ring(10, 20, 3), ring(30, 20, 3), ring(210, 20, 3)], t: 5 };
  it("finds the cantilever's stress near the bolts, the size beam theory gives", async () => {
    const r = await solveStress({ plate, held: [0, 1], load: { hole: 2, N: 100, deg: -90 }, material: DEFAULT_MATERIAL, maxCells: 4000 });
    expect(r.converged).toBe(true);
    expect(r.max).toBeGreaterThan(10);
    expect(r.max).toBeLessThan(45);
    expect(r.at[0]).toBeLessThan(60);
    // Tip deflection: PL³/3EI with L = 177 mm, I = tH³/12 is about 0.10 mm; shear and the
    // bolt holes give a little more.
    expect(r.dispMax).toBeGreaterThan(0.08);
    expect(r.dispMax).toBeLessThan(0.4);
    expect(r.safety).toBeCloseTo(276 / r.max);
  });

  // A square plate bolted at its corners with an arm out of its right side, pushed at the end:
  // at the arm's root σ = 6·F·L / (t·b²), L from the push to the root.
  const arm = (b: number, reach = 150) => {
    const y0 = 100 - b / 2, y1 = 100 + b / 2, x = 200 + reach;
    const outer: Loop = { pts: [[0, 0], [200, 0], [200, y0], [x, y0], [x, y0 - 8], [x + 20, y0 - 8], [x + 20, y1 + 8], [x, y1 + 8], [x, y1], [200, y1], [200, 200], [0, 200]], area: 1, circle: null };
    return { outer, inner: [ring(20, 20, 3), ring(20, 180, 3), ring(180, 20, 3), ring(180, 180, 3), ring(x + 10, 100, 3)], t: 6 };
  };
  const push = (plate: ReturnType<typeof arm> & { filled?: number }, held: number[], N: number, maxCells?: number) => solveStress({ plate, held, load: { hole: 4, N, deg: -90 }, material: DEFAULT_MATERIAL, maxCells });

  it.each([8, 16, 30])("a %i mm arm: the hand figure, or no verdict", { timeout: 60000 }, async (b) => {
    const r = await push(arm(b), [0, 1, 2, 3], 30);
    const hand = 276 / ((6 * 30 * 160) / (6 * b * b));
    if (b >= 16) expect(r.doubt).toBeNull();
    if (r.doubt) return;
    expect(r.safety).toBeLessThan(hand * 1.2); // hardly ever safer than by hand: the grid can be a square wider than the arm
    expect(r.safety).toBeGreaterThan(hand * 0.6); // the root's sharp corners add some
  });

  it("won't judge an arm thinner than its grid can show, a pocketed plate, or one bolt", { timeout: 60000 }, async () => {
    expect((await push(arm(3), [0, 1, 2, 3], 30)).doubt).toBe("too-thin");
    expect((await push({ ...arm(30), filled: 0.6 }, [0, 1, 2, 3], 30, 4000)).doubt).toBe("pocketed");
    expect((await push(arm(30), [0], 30, 4000)).doubt).toBe("one-bolt");
  });

  // A 4 mm arm reaching 120 mm with 30 N at its tip is 1.13 by hand: too thin for the grid to say,
  // and it bends, so its middle carries next to nothing while its edges carry the most.
  it("won't give a thin arm in bending a safety factor", { timeout: 60000 }, async () => {
    const r = await push(arm(4, 120), [0, 1, 2, 3], 30);
    expect(r.doubt).toBe("too-thin");
    // 4.5 mm is 1.43 by hand: no verdict, or not a green one.
    const wider = await push(arm(4.5, 120), [0, 1, 2, 3], 30);
    expect(wider.doubt !== null || verdict(wider.safety) !== "ok").toBe(true);
  });

  it("reads an arm's highest stress across its width, not its middle", () => {
    // 1 mm squares, 10 wide: a bending profile, high at both edges and zero in the middle.
    const nx = 10, ny = 1;
    const vm = new Float32Array(nx * ny);
    for (let i = 0; i < nx; i++) vm[i] = Math.abs(i + 0.5 - 5) * 20;
    const g = { vm, x0: 0, y0: 0, nx, ny, h: 1 };
    expect(acrossArm(g, { w: 10, from: [0, 0.5], dir: [1, 0] })).toBeCloseTo(90);
    expect(acrossArm(g, { w: 10, from: [10, 0.5], dir: [-1, 0] })).toBeCloseTo(90);
    expect(acrossArm({ ...g, vm: new Float32Array(nx).fill(NaN) }, { w: 10, from: [0, 0.5], dir: [1, 0] })).toBeNaN();
  });

  it("answers for an ordinary side plate, far from its limit", { timeout: 60000 }, async () => {
    const side = { outer: rect(300, 200), inner: [ring(20, 20, 2.6), ring(280, 20, 2.6), ring(20, 180, 2.6), ring(280, 180, 2.6), ring(150, 100, 14)], t: 6 };
    const r = await solveStress({ plate: side, held: [0, 1, 2, 3], load: { hole: 4, N: 500, deg: -90 }, material: DEFAULT_MATERIAL });
    expect(r.doubt).toBeNull();
    expect(r.safety).toBeGreaterThan(10);
  });

  it("measures how wide the plate is between facing sides", () => {
    const w = widths(arm(8).outer.pts, [], 5).map((x) => x.w);
    expect(Math.min(...w)).toBeCloseTo(8);
  });

  it("knows the usual materials' strength", () => {
    expect(materialOf("Aluminum - 7075")?.yield).toBe(503);
    expect(materialOf("6061 Aluminum Plate")?.name).toBe("6061-T6 aluminium");
    expect(materialOf("Polycarbonate 1/8")?.E).toBe(2400);
    expect(materialOf("6063 tube")?.yield).toBe(145);
    expect(DEFAULT_MATERIAL.name).toBe("6061-T6 aluminium");
    expect(materialOf("mystery")).toBeNull();
    expect(new Set(MATERIAL_LIST.map((m) => m.name)).size).toBe(MATERIAL_LIST.length); // the window picks by name
  });

  it.each([
    ["ASA", "ASA / ABS"],
    ["ABS Black", "ASA / ABS"],
    ["PLA Carbon", "PLA"],
    ["PLA-CF", "PLA"],
    ["PLA High", "PLA"],
    ["Nylon Carbon Fiber", "nylon"],
    ["PA-612 Low", "nylon"],
    ["Nylon SLS", "nylon"],
    ["Markforged", "Onyx"],
    ["TPU 95A", "TPU"],
    ["PC sheet 6mm", "polycarbonate"],
    ["Carbon Fiber Plate 3mm", "carbon fibre"],
    ["Brass Rod", "brass"],
    ["SRPP", null],
  ])("tests %s as %s", (name, want) => {
    expect(materialOf(name)?.name ?? null).toBe(want);
  });
});
