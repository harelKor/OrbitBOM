// A part's shadow on the sheet: everything its facets cover seen from above, as an outer loop and the
// holes that go right through. The back face alone isn't the part: a corner stepped back from it, or a
// chamfered edge, was missing from the outline, and so from the DXF (Harel, 2026-12-29).
import type { P2 } from "./flatten";

const SNAP = 0.02; // mm: corners this close are one
const CELL = 2; // mm, of the lookup grid
const LEAST = 0.05; // mm²: a smaller gap is rounding, not a hole

// Things by the grid cells they touch.
class Cells {
  private at = new Map<number, number[]>();
  private key = (i: number, j: number) => (i + 40000) * 100000 + (j + 40000);
  put(i: number, j: number, n: number) {
    const k = this.key(i, j);
    const list = this.at.get(k);
    if (list) list.push(n);
    else this.at.set(k, [n]);
  }
  get = (i: number, j: number) => this.at.get(this.key(i, j)) ?? [];
  all = () => this.at.values();
}
const cellOf = (v: number) => Math.floor(v / CELL);
// Column by column, the cells a facet or a line really passes: a long slanted one isn't in every cell of its box.
function spread(cells: Cells, n: number, shape: P2[]) {
  const xs = shape.map((p) => p[0]);
  for (let i = cellOf(Math.min(...xs) - SNAP); i <= cellOf(Math.max(...xs) + SNAP); i++) {
    const [l, r] = [i * CELL - SNAP, (i + 1) * CELL + SNAP];
    let [lo, hi] = [Infinity, -Infinity];
    shape.forEach((p, k) => {
      const q = shape[(k + 1) % shape.length];
      const [a, b] = p[0] <= q[0] ? [p, q] : [q, p];
      if (b[0] < l || a[0] > r) return;
      const y = (x: number) => (b[0] - a[0] < 1e-9 ? null : a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]));
      for (const v of [y(Math.max(l, a[0])) ?? a[1], y(Math.min(r, b[0])) ?? b[1]]) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    });
    if (lo <= hi) for (let j = cellOf(lo - SNAP); j <= cellOf(hi + SNAP); j++) cells.put(i, j, n);
  }
}

// `at`: every corner seen from above, corners at one place sharing an index. `tris`: the facets as
// corners, with which way each faces (0: a wall, seen edge on). The outer loop first, counter-clockwise,
// then the holes, clockwise. Null when there's no outline to find.
export function shadowLoops(at: P2[], tris: { v: [number, number, number]; up: number }[]): P2[][] | null {
  // Corners of different heights that lie over each other are one point here.
  const points: P2[] = [];
  const near = new Map<string, number[]>();
  const point = (p: P2): number => {
    const [i, j] = [Math.round(p[0] / SNAP), Math.round(p[1] / SNAP)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++)
        for (const n of near.get(`${a},${b}`) ?? []) if (Math.hypot(points[n][0] - p[0], points[n][1] - p[1]) <= SNAP) return n;
    const n = points.push(p) - 1;
    near.set(`${i},${j}`, [...(near.get(`${i},${j}`) ?? []), n]);
    return n;
  };
  const id = at.map(point);

  // The rim can only run along an edge where the surface turns over or meets a wall.
  const sides = new Map<string, { a: number; b: number; ups: number[] }>();
  for (const { v, up } of tris)
    for (const [a, b] of [[v[0], v[1]], [v[1], v[2]], [v[2], v[0]]]) {
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      const s = sides.get(k);
      if (s) s.ups.push(up);
      else sides.set(k, { a, b, ups: [up] });
    }
  const lines = new Map<string, [number, number]>();
  const line = (a: number, b: number) => a !== b && lines.set(a < b ? `${a}|${b}` : `${b}|${a}`, [a, b]);
  for (const { a, b, ups } of sides.values()) if (!(ups.length === 2 && ups[0] * ups[1] > 0)) line(id[a], id[b]);

  // Cut where they cross or touch, so each piece has the same thing beside it all along.
  type Line = { a: number; b: number; on: number[] };
  const all: Line[] = [...lines.values()].map(([a, b]) => ({ a, b, on: [] }));
  const cells = new Cells();
  all.forEach((l, n) => spread(cells, n, [points[l.a], points[l.b]]));
  const touches = (n: number, l: Line) => {
    if (n === l.a || n === l.b) return;
    const [p, a, b] = [points[n], points[l.a], points[l.b]];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
    if (t > 0 && t < 1 && Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]) <= SNAP) l.on.push(n);
  };
  const seen = new Set<number>();
  for (const list of cells.all())
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const pair = list[i] * all.length + list[j];
        if (seen.has(pair)) continue;
        seen.add(pair);
        const [l, m] = [all[list[i]], all[list[j]]];
        touches(m.a, l);
        touches(m.b, l);
        touches(l.a, m);
        touches(l.b, m);
        const [a, b, c, d] = [points[l.a], points[l.b], points[m.a], points[m.b]];
        const det = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
        if (Math.abs(det) < 1e-9) continue;
        const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / det;
        const u = ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / det;
        if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
        const n = point([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        if (n !== l.a && n !== l.b) l.on.push(n);
        if (n !== m.a && n !== m.b) m.on.push(n);
      }

  // What's left is a map: corners, and who each is joined to. Loose ends lead nowhere and go.
  const joined = new Map<number, Set<number>>();
  const join = (a: number, b: number) => (joined.get(a) ?? joined.set(a, new Set()).get(a)!).add(b);
  for (const l of all) {
    const from = points[l.a];
    const far = (n: number) => Math.hypot(points[n][0] - from[0], points[n][1] - from[1]);
    const stops = [l.a, ...[...new Set(l.on)].sort((p, q) => far(p) - far(q)), l.b];
    for (let i = 0; i + 1 < stops.length; i++) if (stops[i] !== stops[i + 1]) for (const [a, b] of [[i, i + 1], [i + 1, i]]) join(stops[a], stops[b]);
  }
  const loose = [...joined].filter(([, to]) => to.size === 1).map(([n]) => n);
  for (let n = loose.pop(); n !== undefined; n = loose.pop())
    for (const to of joined.get(n) ?? []) {
      joined.delete(n);
      const rest = joined.get(to);
      rest?.delete(n);
      if (rest?.size === 1) loose.push(to);
    }

  // Its regions, walked with the region on the left: counter-clockwise round one, clockwise round the
  // outside of everything joined together.
  const around = new Map<number, number[]>();
  for (const [n, to] of joined) {
    const angle = (m: number) => Math.atan2(points[m][1] - points[n][1], points[m][0] - points[n][0]);
    around.set(n, [...to].sort((a, b) => angle(a) - angle(b)));
  }
  const walked = new Set<number>();
  const regions: P2[][] = [];
  const most = points.length;
  for (const [n, to] of around)
    for (const m of to) {
      if (walked.has(n * most + m)) continue;
      const loop: P2[] = [];
      let [a, b] = [n, m];
      while (!walked.has(a * most + b)) {
        walked.add(a * most + b);
        loop.push(points[a]);
        const out = around.get(b)!;
        [a, b] = [b, out[(out.indexOf(a) - 1 + out.length) % out.length]];
      }
      regions.push(loop);
    }
  const area = (l: P2[]) => l.reduce((s, p, i) => s + p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1], 0) / 2;
  const sized = regions.map((l) => ({ l, a: area(l) }));
  const outside = sized.reduce<{ l: P2[]; a: number } | null>((x, y) => (y.a < (x?.a ?? -LEAST) ? y : x), null);
  if (!outside) return null;

  // A region with nothing over it goes right through. Looked for just inside its longest sides, as
  // its middle can lie over something else.
  const facets = tris.filter((t) => t.up).map((t) => t.v.map((i) => at[i]) as [P2, P2, P2]);
  const over = new Cells();
  facets.forEach((f, n) => spread(over, n, f));
  const covered = (x: number, y: number) =>
    over.get(cellOf(x), cellOf(y)).some((n) => {
      const [a, b, c] = facets[n];
      const d1 = (x - b[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (y - b[1]);
      const d2 = (x - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (y - c[1]);
      const d3 = (x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1]);
      return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
    });
  const open = (l: P2[], a: number) => {
    const round = l.reduce((s, p, i) => s + Math.hypot(l[(i + 1) % l.length][0] - p[0], l[(i + 1) % l.length][1] - p[1]), 0);
    const inset = Math.min(0.1, a / round / 2);
    const sides = l
      .map((p, i) => ({ p, q: l[(i + 1) % l.length] }))
      .map((s) => ({ ...s, len: Math.hypot(s.q[0] - s.p[0], s.q[1] - s.p[1]) }))
      .sort((x, y) => y.len - x.len)
      .slice(0, 7);
    const clear = sides.filter(({ p, q, len }) => !covered((p[0] + q[0]) / 2 - (inset * (q[1] - p[1])) / len, (p[1] + q[1]) / 2 + (inset * (q[0] - p[0])) / len));
    return clear.length * 2 > sides.length;
  };
  return [[...outside.l].reverse(), ...sized.filter((r) => r.a > LEAST && open(r.l, r.a)).map((r) => [...r.l].reverse())];
}
