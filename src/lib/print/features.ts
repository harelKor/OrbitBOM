// What a printed part has that wants settings of its own, read from its mesh: teeth, bores, screw holes, hex
// and spline bores, round bosses (Harel, 2027-01-01: "more infill in the teeth area of pulleys and similar
// stuff"). Works on any STL, no CAD needed. mm, in the part's own axes. Pure.
import { HOLE_MATCH_MM, HOLE_SIZES } from "@/config/holeSizes";
import type { V3 } from "./side";
import type { Tris } from "./stl";

export type Feature = {
  n: number; // its number, as a plan names it
  // teeth: a pulley's or gear's; bore: bearings, shafts, motors; hole: screws, inserts
  kind: "teeth" | "bore" | "hole" | "hex" | "spline" | "boss";
  a: V3; // its axis from here…
  b: V3; // …to here
  r: number; // the outside of it: tips of teeth, corners of a hex
  r0: number; // the inside of it: roots of teeth, flats of a hex; = r when round
  teeth?: number;
  what?: string; // the team's size it is (config/holeSizes.ts)
};

const BORE_MM = 10; // wider than any screw or insert hole of the team's

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
// Two directions across `u`.
export function across(u: V3): [V3, V3] {
  const e = unit(cross(u, Math.abs(u[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]));
  return [e, cross(u, e)];
}

export function features(mesh: Tris): Feature[] {
  const { positions: P, indices: I } = mesh;
  const nt = I.length / 3;
  const at = (i: number): V3 => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const N: V3[] = [];
  const area: number[] = [];
  for (let t = 0; t < nt; t++) {
    const [a, b, c] = [at(I[t * 3]), at(I[t * 3 + 1]), at(I[t * 3 + 2])];
    const n = cross(sub(b, a), sub(c, a));
    area.push(Math.hypot(...n) / 2);
    N.push(unit(n));
  }
  const sharing = new Map<number, number[]>();
  const nv = P.length / 3;
  for (let t = 0; t < nt; t++)
    for (let k = 0; k < 3; k++) {
      const [i, j] = [I[t * 3 + k], I[t * 3 + ((k + 1) % 3)]];
      const key = Math.min(i, j) * nv + Math.max(i, j);
      const s = sharing.get(key);
      if (s) s.push(t);
      else sharing.set(key, [t]);
    }

  // Which ways things go through it: the seams between a round face's facets run along its axis.
  const ways: { u: V3; sum: number }[] = [];
  const vote = (d: V3, w: number) => {
    const u = unit(d);
    const same = ways.find((v) => Math.abs(dot(v.u, u)) > 0.9998);
    if (same) same.sum += w;
    else if (ways.length < 400) ways.push({ u, sum: w });
  };
  for (const [key, ts] of sharing) {
    if (ts.length !== 2) continue;
    const c = dot(N[ts[0]], N[ts[1]]);
    if (c > 0.99999 || c < 0.45) continue;
    const d = sub(at(key % nv), at(Math.floor(key / nv)));
    const l = Math.hypot(...d);
    if (l > 0.3) vote(d, l);
  }
  const most = Math.max(0, ...ways.map((w) => w.sum));
  const axes = ways.filter((w) => w.sum > most * 0.02).sort((a, b) => b.sum - a.sum).slice(0, 12);

  const found: Omit<Feature, "n">[] = [];
  for (const { u } of axes) {
    // The walls along this way, joined into loops.
    const wall = N.map((n) => Math.abs(dot(n, u)) < 0.02);
    const parent = new Int32Array(nt).map((_, i) => i);
    const root = (x: number): number => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (const ts of sharing.values()) if (ts.length === 2 && wall[ts[0]] && wall[ts[1]]) parent[root(ts[0])] = root(ts[1]);
    const loops = new Map<number, number[]>();
    for (let t = 0; t < nt; t++) if (wall[t]) loops.set(root(t), [...(loops.get(root(t)) ?? []), t]);
    const [e, f] = across(u);
    for (const ts of loops.values()) {
      if (ts.length < 12) continue;
      const got = loop(ts, e, f, u);
      if (got) found.push(got);
    }
  }
  return found
    .sort((a, b) => Number(b.kind === "teeth") - Number(a.kind === "teeth") || b.r - a.r)
    .map((x, i) => ({ n: i + 1, ...x }));

  function loop(ts: number[], e: V3, f: V3, u: V3): Omit<Feature, "n"> | null {
    const seen = new Map<number, [number, number]>();
    let [lo, hi] = [Infinity, -Infinity];
    for (const t of ts)
      for (let k = 0; k < 3; k++) {
        const i = I[t * 3 + k];
        const p = at(i);
        seen.set(i, [dot(p, e), dot(p, f)]);
        lo = Math.min(lo, dot(p, u));
        hi = Math.max(hi, dot(p, u));
      }
    if (hi - lo < 0.5) return null;
    const pts = [...seen.values()];
    const c = middle(pts);
    if (!c) return null;
    const rs = pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]));
    const r = rs.reduce((a, b) => Math.max(a, b));
    let r0 = rs.reduce((a, b) => Math.min(a, b));
    if (r < 0.8 || r > 400) return null;
    // All the way around, or it's a rounded corner.
    const turns = pts.map((p) => Math.atan2(p[1] - c[1], p[0] - c[0])).sort((a, b) => a - b);
    const gap = turns.reduce((g, x, i) => Math.max(g, i ? x - turns[i - 1] : x - turns[turns.length - 1] + 2 * Math.PI), 0);
    if (gap > 1.06) return null;
    // Outwards (a boss) or inwards (a hole).
    const out = ts.reduce((s, t) => {
      const p = at(I[t * 3]);
      return s + area[t] * (dot(N[t], e) * (dot(p, e) - c[0]) + dot(N[t], f) * (dot(p, f) - c[1]));
    }, 0);
    const mid = add([e[0] * c[0] + f[0] * c[1], e[1] * c[0] + f[1] * c[1], e[2] * c[0] + f[2] * c[1]], u, 0);
    // Every corner on one circle: round, or the few corners of a hex, whose flats are nearer than its corners.
    const even = r - r0 < Math.max(0.05, r * 0.012);
    const corners = turns.filter((x, i) => !i || x - turns[i - 1] > 0.01).length;
    if (even && corners <= 8) r0 = r * Math.cos(gap / 2);
    const base = { a: add(mid, u, lo), b: add(mid, u, hi), r, r0 };
    if (even && corners > 8) {
      if (out > 0) return { ...base, r0: r, kind: "boss" };
      const mm = r * 2;
      const size = HOLE_SIZES.reduce<(typeof HOLE_SIZES)[number] | null>((b, s) => (Math.abs(s.mm - mm) <= HOLE_MATCH_MM && (!b || Math.abs(s.mm - mm) < Math.abs(b.mm - mm)) ? s : b), null);
      return { ...base, r0: r, kind: mm > BORE_MM ? "bore" : "hole", ...(size && { what: size.what }) };
    }
    const lobes = lobesOf(ts, c, (r + r0) / 2, e, f);
    if (out > 0) return lobes >= 8 && r - r0 > 0.4 && r - r0 < r * 0.5 ? { ...base, kind: "teeth", teeth: lobes } : null;
    if ((lobes === 6 || corners === 6) && Math.abs(r0 / r - 0.866) < 0.06) return { ...base, kind: "hex" };
    return lobes >= 5 ? { ...base, kind: "spline", teeth: lobes } : null;
  }

  // How many times the loop goes out and back in, when it does so evenly; 0 when it doesn't.
  function lobesOf(ts: number[], c: [number, number], mid: number, e: V3, f: V3): number {
    const hits: number[] = [];
    for (const t of ts) {
      const p = [0, 1, 2].map((k) => at(I[t * 3 + k])).map((q) => [dot(q, e) - c[0], dot(q, f) - c[1]]);
      for (let k = 0; k < 3; k++) {
        const [a, b] = [p[k], p[(k + 1) % 3]];
        const [ra, rb] = [Math.hypot(a[0], a[1]), Math.hypot(b[0], b[1])];
        if (ra < mid === rb < mid) continue;
        const s = (mid - ra) / (rb - ra);
        hits.push(Math.atan2(a[1] + (b[1] - a[1]) * s, a[0] + (b[0] - a[0]) * s));
      }
    }
    hits.sort((a, b) => a - b);
    const once = hits.filter((h, i) => !i || h - hits[i - 1] > 0.004);
    if (once.length > 2 && once[0] + 2 * Math.PI - once[once.length - 1] < 0.004) once.pop();
    if (once.length < 6 || once.length % 2) return 0;
    const n = once.length / 2;
    const pitch = (2 * Math.PI) / n;
    return once.every((h, i) => Math.abs((once[(i + 2) % once.length] - h + 4 * Math.PI) % (2 * Math.PI) - pitch) < pitch * 0.2) ? n : 0;
  }
}

// The middle of the circle nearest to all the points (least squares).
function middle(pts: [number, number][]): [number, number] | null {
  const n = pts.length;
  const [mx, my] = [pts.reduce((s, p) => s + p[0], 0) / n, pts.reduce((s, p) => s + p[1], 0) / n];
  let [xx, yy, xy, xz, yz] = [0, 0, 0, 0, 0];
  for (const p of pts) {
    const [x, y] = [p[0] - mx, p[1] - my];
    const z = x * x + y * y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
    xz += x * z;
    yz += y * z;
  }
  const d = 2 * (xx * yy - xy * xy);
  return Math.abs(d) < 1e-9 ? null : [mx + (xz * yy - yz * xy) / d, my + (yz * xx - xz * xy) / d];
}

const mm = (x: number) => String(Math.round(x * 10) / 10);
// In words, for whoever plans the print.
export function featureText(f: Feature): string {
  const long = mm(Math.hypot(...sub(f.b, f.a)));
  const size = {
    teeth: `${f.teeth} teeth, Ø${mm(f.r * 2)} over the tips, ${mm(f.r - f.r0)} deep (tips ${mm((2 * Math.PI * f.r) / (f.teeth ?? 1))} apart)`,
    hex: `hex bore ${mm(f.r0 * 2)} across flats`,
    spline: `spline bore, ${f.teeth} teeth, Ø${mm(f.r * 2)}`,
    bore: `bore Ø${mm(f.r * 2)}`,
    hole: `hole Ø${mm(f.r * 2)}`,
    boss: `round outside Ø${mm(f.r * 2)}`,
  }[f.kind];
  return `#${f.n} ${size}, ${long} long${f.what ? ` (${f.what})` : ""}`;
}
