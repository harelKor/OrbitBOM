// Cutting a part across, for hand strength sums (plan/claude-setup.md, Harel 2026-12-22): the area of
// material a cut goes through and how well that cut resists bending, at places along the part. The
// thinnest cut under the load is where a bracket, tube or printed part breaks. From the mesh alone
// (part frame, metres in, mm out): each triangle the cut crosses gives one bit of its outline,
// turned so the material is on its left, and the sums run over those bits (Green's theorem), so the
// outline never has to be chained. scripts/cad uses it; the plate stress test is stress.ts.

type V3 = [number, number, number];

export type Section = {
  at: number; // mm along the axis, from the part's low end
  area: number; // mm²
  // Bending section moduli (I / the furthest fibre), mm³: `zu` for a load pushing along `u`, `zv` along `v`.
  zu: number;
  zv: number;
};

const AXES: Record<"x" | "y" | "z", { n: V3; u: V3; v: V3 }> = {
  x: { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] },
  y: { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] },
  z: { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
};
// The directions `zu` and `zv` are for, in the part's own axes.
export const loadAxes = { x: ["y", "z"], y: ["z", "x"], z: ["x", "y"] } as const;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function sections(pos: ArrayLike<number>, idx: ArrayLike<number>, axis: "x" | "y" | "z", count = 40): Section[] {
  const { n, u, v } = AXES[axis];
  const p = (i: number): V3 => [pos[i * 3] * 1000, pos[i * 3 + 1] * 1000, pos[i * 3 + 2] * 1000];
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < idx.length; i++) {
    const h = dot(p(idx[i]), n);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  const cuts = Array.from({ length: count }, (_, k) => lo + ((k + 0.5) / count) * (hi - lo) + 1e-5); // never through a flat face
  const sums = cuts.map(() => ({ a: 0, mu: 0, mv: 0, uu: 0, vv: 0, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity }));
  for (let t = 0; t < idx.length; t += 3) {
    const tri = [p(idx[t]), p(idx[t + 1]), p(idx[t + 2])];
    const h = tri.map((q) => dot(q, n));
    const from = Math.min(...h);
    const to = Math.max(...h);
    if (to - from < 1e-9) continue;
    const e1: V3 = [tri[1][0] - tri[0][0], tri[1][1] - tri[0][1], tri[1][2] - tri[0][2]];
    const e2: V3 = [tri[2][0] - tri[0][0], tri[2][1] - tri[0][1], tri[2][2] - tri[0][2]];
    const out: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ou = dot(out, u);
    const ov = dot(out, v);
    const first = Math.max(0, Math.floor(((from - lo) / (hi - lo)) * count - 1));
    for (let k = first; k < count && cuts[k] < to; k++) {
      const c = cuts[k];
      if (c <= from) continue;
      const ends: [number, number][] = [];
      for (let e = 0; e < 3; e++) {
        const f = (e + 1) % 3;
        if (h[e] < c === h[f] < c) continue;
        const s = (c - h[e]) / (h[f] - h[e]);
        const q: V3 = [tri[e][0] + (tri[f][0] - tri[e][0]) * s, tri[e][1] + (tri[f][1] - tri[e][1]) * s, tri[e][2] + (tri[f][2] - tri[e][2]) * s];
        ends.push([dot(q, u), dot(q, v)]);
      }
      if (ends.length !== 2) continue;
      let [[x1, y1], [x2, y2]] = ends;
      // Material on the left: the outward normal points to the right of the way along.
      if ((y2 - y1) * ou - (x2 - x1) * ov < 0) [x1, y1, x2, y2] = [x2, y2, x1, y1];
      const w = x1 * y2 - x2 * y1;
      const m = sums[k];
      m.a += w / 2;
      m.mu += ((x1 + x2) * w) / 6;
      m.mv += ((y1 + y2) * w) / 6;
      m.uu += ((x1 * x1 + x1 * x2 + x2 * x2) * w) / 12;
      m.vv += ((y1 * y1 + y1 * y2 + y2 * y2) * w) / 12;
      m.u0 = Math.min(m.u0, x1, x2);
      m.u1 = Math.max(m.u1, x1, x2);
      m.v0 = Math.min(m.v0, y1, y2);
      m.v1 = Math.max(m.v1, y1, y2);
    }
  }
  return sums.flatMap((m, k) => {
    if (!(m.a > 1e-6)) return [];
    const cu = m.mu / m.a;
    const cv = m.mv / m.a;
    return [{ at: cuts[k] - lo, area: m.a, zu: (m.uu - m.a * cu * cu) / Math.max(m.u1 - cu, cu - m.u0), zv: (m.vv - m.a * cv * cv) / Math.max(m.v1 - cv, cv - m.v0) }];
  });
}
