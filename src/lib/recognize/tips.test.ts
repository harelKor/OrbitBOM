import { describe, expect, it } from "vitest";
import { countTips, settle, TIPS_MAP } from "./tips";

// The network's two maps as it draws them for a gear with n teeth, seen `tilt`° from flat and `near`: how
// much of the view it fills (closer = more slanted by perspective), with the teeth from `hide[0]` to
// `hide[1]` (0..1 of the round) under a hand.
function maps(n: number, { tilt = 0, near = 0.3, way = 0.4, hide = [0, 0], ghosts = 0 }: { tilt?: number; near?: number; way?: number; hide?: number[]; ghosts?: number } = {}) {
  const N = TIPS_MAP;
  const t = (tilt * Math.PI) / 180;
  const at = (angle: number, r: number) => {
    const x = r * Math.cos(angle);
    const y = r * Math.sin(angle) * Math.cos(t);
    const z = 1 + near * r * Math.sin(angle) * Math.sin(t);
    const [u, v] = [x / z, y / z];
    return [N / 2 + 62 * (u * Math.cos(way) - v * Math.sin(way)), N / 2 + 62 * (u * Math.sin(way) + v * Math.cos(way))];
  };
  const tips = new Float32Array(N * N);
  const disc = new Float32Array(N * N);
  const edge = Array.from({ length: 180 }, (_, i) => at((i / 180) * 2 * Math.PI, 1));
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let inside = false;
      for (let i = 0, j = edge.length - 1; i < edge.length; j = i++) {
        const [a, b] = [edge[i], edge[j]];
        if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      }
      disc[y * N + x] = inside ? 1 : 0;
    }
  // `ghosts`: a faint mark between every two teeth, this strong.
  for (let k = 0; k < (ghosts ? n * 2 : n); k++) {
    const strong = !ghosts || k % 2 === 0 ? 1 : ghosts;
    const share = k / (ghosts ? n * 2 : n);
    if (share >= hide[0] && share < hide[1]) continue;
    const [cx, cy] = at(share * 2 * Math.PI + 0.1, 1);
    for (let y = Math.max(0, Math.floor(cy - 4)); y < Math.min(N, cy + 5); y++)
      for (let x = Math.max(0, Math.floor(cx - 4)); x < Math.min(N, cx + 5); x++) tips[y * N + x] = Math.max(tips[y * N + x], strong * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 2));
  }
  return { tips, disc };
}
const count = (n: number, o = {}) => {
  const m = maps(n, o);
  return countTips(m.tips, m.disc, TIPS_MAP);
};

describe("counting teeth from the network's maps", () => {
  it("counts every size face on", () => {
    for (const n of [12, 18, 24, 36, 44, 45, 54, 60, 72]) expect(count(n).teeth, `${n}T`).toBe(n);
  });
  it("a 44T held at a slant, close to the camera, is still 44", () => {
    for (const tilt of [15, 25, 35]) expect(count(44, { tilt }).teeth, `${tilt}°`).toBe(44);
  });
  it("counts the teeth under a finger by the room they leave", () => {
    expect(count(44, { hide: [0.2, 0.4] }).teeth).toBe(44);
    expect(count(54, { tilt: 20, hide: [0.6, 0.75] }).teeth).toBe(54);
  });
  it("a pinion with faint marks between its teeth isn't twice as many", () => {
    for (const n of [12, 14, 15, 18]) expect(count(n, { ghosts: 0.38, tilt: 15 }).teeth, `${n}T`).toBe(n);
    for (const n of [24, 28, 30, 36]) expect(count(n, { tilt: 15, hide: [0.1, 0.3] }).teeth, `${n}T`).toBe(n);
  });
  it("doesn't guess from a small piece of the round, or with no teeth", () => {
    expect(count(44, { hide: [0, 0.75] }).teeth).toBeNull();
    const { disc } = maps(44);
    expect(countTips(new Float32Array(TIPS_MAP * TIPS_MAP), disc, TIPS_MAP)).toMatchObject({ teeth: null, toothed: 0 });
  });
});

describe("the count the frames agree on", () => {
  const f = (teeth: number | null, confidence = 0.8) => ({ teeth, confidence });
  it("takes one clear count seen twice", () => expect(settle([f(44), null, f(44)])).toBe(44));
  it("waits while there's only one frame, or two that differ", () => {
    expect(settle([f(44, 1)])).toBeNull();
    expect(settle([f(44), f(45), f(44, 0.3), f(45, 0.4)])).toBeNull();
  });
  it("one wrong frame doesn't change it", () => expect(settle([f(44), f(54), f(44), f(44)])).toBe(44));
  it("a doubtful count has to come back more often", () => {
    expect(settle([f(44, 0.32), f(44, 0.32)])).toBeNull();
    expect(settle([f(44, 0.32), f(44, 0.32), f(44, 0.32)])).toBe(44);
  });
});
