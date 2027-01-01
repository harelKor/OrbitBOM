import { describe, expect, it } from "vitest";
import { STEADY_SIZE, steadyWatch } from "./steady";

const N = STEADY_SIZE * STEADY_SIZE;
// Stripes `w` wide: a scene with something in it. `noise`: a hand's small shake.
const scene = (w: number, noise = 0) => Uint8Array.from({ length: N }, (_, i) => (Math.floor((i % STEADY_SIZE) / w) % 2 ? 180 : 60) + (i % 3) * noise);
const feed = (watch: ReturnType<typeof steadyWatch>, frames: Uint8Array[]) => frames.map((f) => watch.push(f));

describe("when Scan looks by itself", () => {
  it("waits until the picture is still", () => {
    const w = steadyWatch();
    expect(feed(w, [scene(4), scene(8), scene(4), scene(8), scene(4)]).some(Boolean)).toBe(false);
    expect(feed(w, [scene(4, 1), scene(4), scene(4, 2), scene(4)]).at(-1)).toBe(true);
  });

  it("asks once about a scene, and again when something else is held up", () => {
    const w = steadyWatch();
    feed(w, Array(5).fill(scene(4)));
    w.asked();
    expect(feed(w, Array(10).fill(scene(4, 2))).some(Boolean)).toBe(false);
    expect(feed(w, Array(6).fill(scene(8))).at(-1)).toBe(true);
  });

  it("doesn't ask about a bare wall", () => {
    expect(feed(steadyWatch(), Array(10).fill(new Uint8Array(N).fill(120))).some(Boolean)).toBe(false);
  });

  it("asks about a small part on a plain table, and again when another one takes its place", () => {
    const table = (at: number, grey: number) => Uint8Array.from({ length: N }, (_, i) => (Math.abs((i % STEADY_SIZE) - at) < 4 && Math.abs(Math.floor(i / STEADY_SIZE) - 16) < 4 ? grey : 120));
    const w = steadyWatch();
    expect(feed(w, Array(6).fill(table(16, 40))).some(Boolean)).toBe(true);
    w.asked();
    expect(feed(w, Array(6).fill(table(16, 45))).some(Boolean)).toBe(false);
    expect(feed(w, Array(6).fill(table(16, 220))).some(Boolean)).toBe(true);
  });
});
