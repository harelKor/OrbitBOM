// Which side of a part goes on the bed: the flat side that leaves the least to support, then the lowest.
// It knows nothing of how the part is loaded, so the window shows each part's side and lets a member pick
// another. Pure.
import type { Tris } from "./stl";

export type V3 = [number, number, number];
export type Side = {
  down: V3; // outward normal of the side on the bed, the part's own axes
  contact: number; // mm² on the bed
  support: number; // mm³ under what hangs over, were it all filled: to compare sides, not a real amount
  height: number;
};

const FLAT = 0.05; // mm: on the bed
const SAME = 0.9995;
const MAX_SIDES = 40;

// Best first. `hang`: OVERHANG in config/printPlates.ts.
export function sidesOf({ positions: P, indices: I }: Tris, hang: number): Side[] {
  const tris: { n: V3; area: number; c: V3; i: number }[] = [];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3];
    const [ux, uy, uz, vx, vy, vz] = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2], P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n: V3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n);
    if (l < 1e-9) continue;
    tris.push({ n: [n[0] / l, n[1] / l, n[2] / l], area: l / 2, c: [0, 1, 2].map((k) => (P[a + k] + P[b + k] + P[c + k]) / 3) as V3, i: t });
  }
  const dirs: { n: V3; area: number }[] = [];
  for (const t of [...tris].sort((x, y) => y.area - x.area)) {
    const hit = dirs.find((d) => dot(d.n, t.n) > SAME);
    if (hit) hit.area += t.area;
    else if (dirs.length < 400) dirs.push({ n: t.n, area: t.area });
  }
  const out: Side[] = [];
  for (const { n } of dirs.sort((x, y) => y.area - x.area).slice(0, MAX_SIDES)) {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) {
      const d = -(P[i] * n[0] + P[i + 1] * n[1] + P[i + 2] * n[2]); // up from the bed
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    let [contact, support] = [0, 0];
    for (const t of tris) {
      const d = dot(t.n, n);
      if (d < hang) continue;
      const up = -dot(t.c, n) - lo;
      if (up < FLAT) contact += t.area;
      else support += t.area * d * up;
    }
    // A side the part doesn't rest on (the floor of a pocket) is no side.
    if (contact > 1) out.push({ down: n, contact, support, height: hi - lo });
  }
  return out.sort((a, b) => cost(a) - cost(b));
}
const cost = (s: Side) => s.support + 20 * s.height + (5 * s.height * s.height) / s.contact + 2 * Math.max(0, 50 - s.contact) - 0.001 * s.contact;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
