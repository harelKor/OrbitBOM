// Cutting a part across, for hand strength sums (plan/claude-setup.md, Harel 2026-12-22): the area of
// material a cut goes through and how well that cut resists bending, at places along the part. The
// thinnest cut under the load is where a bracket, tube or printed part breaks. From the mesh alone
// (part frame, metres in, mm out): each triangle the cut crosses gives one bit of its outline,
// turned so the material is on its left, and the sums run over those bits (Green's theorem), so the
// outline never has to be chained in order. Pieces the part doesn't join on both sides of the cut (a
// fork's prongs) each bend on their own, so they're summed one by one (2026-12-25); pieces joined on
// both sides (the bars either side of a pocket cut through) count as one section. scripts/cad uses it; the plate stress test is stress.ts.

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
  const bits: Bit[][] = cuts.map(() => []);
  // The mesh's corners by place (a corner is there once per face that meets at it), to follow what's joined.
  const spot = new Map<string, number>();
  const at = Array.from({ length: idx.length }, (_, i) => {
    const key = p(idx[i]).map((x) => Math.round(x * 1e4)).join();
    return spot.get(key) ?? (spot.set(key, spot.size), spot.size - 1);
  });
  const height = new Float64Array(spot.size);
  for (let i = 0; i < idx.length; i++) height[at[i]] = dot(p(idx[i]), n);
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
      const low = [0, 1, 2].find((e) => h[e] < c)!;
      const high = [0, 1, 2].find((e) => h[e] >= c)!;
      bits[k].push({ x1, y1, x2, y2, low: at[t + low], high: at[t + high] });
    }
  }
  return bits.flatMap((list, k) => {
    const loops = loopsOf(list);
    if (!loops.length) return [];
    // What's joined below the cut, and above it, along the mesh's sides.
    const side = (below: boolean) => {
      const join = union(spot.size);
      for (let t = 0; t < at.length; t += 3)
        for (const [a, b] of [[at[t], at[t + 1]], [at[t + 1], at[t + 2]], [at[t + 2], at[t]]]) if (height[a] < cuts[k] === below && height[b] < cuts[k] === below) join.add(a, b);
      return join;
    };
    const outer = loops.filter((l) => l.a > 0).sort((l, m) => l.a - m.a);
    if (!outer.length) return [];
    // A hollow belongs to the smallest outline round it, and joins what's inside its walls.
    const group = union(loops.length);
    const n = new Map(loops.map((l, i) => [l, i]));
    for (const l of loops) if (l.a < 0) group.add(n.get(l)!, n.get(outer.find((o) => holds(o, l)) ?? outer[outer.length - 1])!);
    if (outer.length > 1) {
      const [below, above] = [side(true), side(false)];
      for (const l of loops) for (const bit of l.bits) {
        below.add(bit.low, l.bits[0].low);
        above.add(bit.high, l.bits[0].high);
      }
      for (const l of loops) for (const m of loops) if (group.of(n.get(l)!) === group.of(n.get(m)!)) {
        below.add(l.bits[0].low, m.bits[0].low);
        above.add(l.bits[0].high, m.bits[0].high);
      }
      for (const l of outer) for (const m of outer) if (below.of(l.bits[0].low) === below.of(m.bits[0].low) && above.of(l.bits[0].high) === above.of(m.bits[0].high)) group.add(n.get(l)!, n.get(m)!);
    }
    const pieces = new Map<number, Bit[]>();
    for (const [i, l] of loops.entries()) pieces.set(group.of(i), [...(pieces.get(group.of(i)) ?? []), ...l.bits]);
    // Side by side, the pieces bend alike and share the load by their stiffness: the whole's
    // modulus is their stiffnesses together over the furthest fibre of any one.
    let [area, iu, iv, fu, fv] = [0, 0, 0, 0, 0];
    for (const piece of pieces.values()) {
      const m = sumOf(piece);
      if (!(m.a > 1e-6)) continue;
      const cu = m.mu / m.a;
      const cv = m.mv / m.a;
      area += m.a;
      iu += m.uu - m.a * cu * cu;
      iv += m.vv - m.a * cv * cv;
      fu = Math.max(fu, m.u1 - cu, cu - m.u0);
      fv = Math.max(fv, m.v1 - cv, cv - m.v0);
    }
    return area > 1e-6 ? [{ at: cuts[k] - lo, area, zu: iu / fu, zv: iv / fv }] : [];
  });
}

// One bit of a cut's outline, the material on its left, with a mesh corner just below and above it.
type Bit = { x1: number; y1: number; x2: number; y2: number; low: number; high: number };

function union(size: number) {
  const up = Int32Array.from({ length: size }, (_, i) => i);
  const of = (i: number) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  return { of, add: (a: number, b: number) => void (up[of(a)] = of(b)) };
}

// The outline's bits as closed loops (bits whose ends meet), each with its area: hollows negative.
function loopsOf(bits: Bit[]): { a: number; bits: Bit[] }[] {
  const join = union(bits.length);
  const ends = new Map<string, number>();
  bits.forEach((b, i) => {
    // Rounded two ways, so two ends a hair apart always agree in one of them.
    for (const [x, y] of [[b.x1, b.y1], [b.x2, b.y2]])
      for (const sx of [0, 0.5]) for (const sy of [0, 0.5]) {
        const key = `${sx}${sy}|${Math.floor(x * 1000 + sx)}|${Math.floor(y * 1000 + sy)}`;
        const was = ends.get(key);
        if (was === undefined) ends.set(key, i);
        else join.add(i, was);
      }
  });
  const by = new Map<number, Bit[]>();
  bits.forEach((b, i) => by.set(join.of(i), [...(by.get(join.of(i)) ?? []), b]));
  return [...by.values()].map((list) => ({ a: sumOf(list).a, bits: list })).filter((l) => Math.abs(l.a) > 1e-6);
}

// Whether loop `o` goes round loop `l` (a corner of `l` is inside it).
function holds(o: { bits: Bit[] }, l: { bits: Bit[] }) {
  const { x1: x, y1: y } = l.bits[0];
  let c = false;
  for (const b of o.bits) if (b.y1 > y !== b.y2 > y && x < ((b.x2 - b.x1) * (y - b.y1)) / (b.y2 - b.y1) + b.x1) c = !c;
  return c;
}

function sumOf(bits: Bit[]) {
  const m = { a: 0, mu: 0, mv: 0, uu: 0, vv: 0, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity };
  for (const { x1, y1, x2, y2 } of bits) {
    const w = x1 * y2 - x2 * y1;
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
  return m;
}
