// A measured section view for a drawing (Harel, 2026-12-23): the part cut by a plane, seen square to
// the cut. The cut faces come from the 3D model's mesh; the edges behind them are the kept geometry's
// exact ones, as far as they can be seen, with the outline of curved faces. Pure, so it is tested on
// its own; it runs in the browser (Add view) and the result is kept in the drawing's edits.
//
// Everything is in the part's own frame, mm. `w` points from the kept side to the side cut away
// (towards the viewer), `h` to the right on the sheet, `at` is where along w it cuts.

import type { DrawingOutline, DrawingSection } from "@/db/schema";
import { cross, dot, parallel, reach, sub, unit, type Body, type V3 } from "./brep";
import { holesOf } from "./read";

type P2 = [number, number];
type Shape = { positions: ArrayLike<number>; indices: ArrayLike<number> }; // metres, as the model's files

const IN = 0.001; // the cut sits this far into the kept side, so a face it lies on is cut too
const STEP = 0.05; // how far beside an edge it is looked at from, to see whether anything covers it
const SMOOTH = Math.cos((40 * Math.PI) / 180); // two triangles closer than this are one curved face
const MAX_POINTS = 8000; // kept in the drawing's row (the save route's limit)
const round = (n: number) => Math.round(n * 1000) / 1000;

// The sheet's right for a view along w: of the four square ways to turn it, the one nearest the
// camera's own right.
export function sectionRight(w: V3, camera: V3): V3 {
  const axis = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).find((a) => Math.abs(dot(a, w)) < 1e-3);
  const a = unit(axis ?? cross(w, Math.abs(w[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const u = unit(sub(a, [w[0] * dot(a, w), w[1] * dot(a, w), w[2] * dot(a, w)]));
  const v = cross(w, u);
  const neg = (p: V3): V3 => [-p[0], -p[1], -p[2]];
  return [u, v, neg(u), neg(v)].reduce((best, c) => (dot(c, camera) > dot(best, camera) + 1e-6 ? c : best));
}

export function sectionView(mesh: Shape, body: Body, w: V3, h: V3, at: number): Omit<DrawingSection, "name" | "rev"> {
  const { cut, ...view } = visible(mesh, body, w, h, at, 0.004);
  return { at: round(at), ...view, cut };
}

// The whole part seen along -w from any direction, only the edges that can be seen: an isometric, the
// back, a side of a part with steps (Harel, 2026-12-23). `iso`: seen at an angle, so nothing on it is
// a true size. An isometric is drawn small, so it keeps fewer points.
export function outlineView(mesh: Shape, body: Body, w: V3, h: V3, iso = false, fine = 0.004): Omit<DrawingOutline, "rev"> {
  const xs = body.edges.flat();
  const size = Math.max(...[0, 1, 2].map((i) => xs.reduce((m, p) => Math.max(m, p[i]), -Infinity) - xs.reduce((m, p) => Math.min(m, p[i]), Infinity)));
  const { w: width, h: height, o, lines, holes } = visible(mesh, body, w, h, null, iso ? size / 600 : fine);
  return { w: width, h: height, o, lines, holes: iso ? [] : holes, ...(iso ? { iso: true as const } : {}) };
}
// The isometric's direction and right for a part drawn face on along w with h to the right: from the
// front, a little to the right and above.
export function isoAxes(w: V3, h: V3): { dir: V3; right: V3 } {
  const v = cross(w, h);
  const mix = (a: number, b: number, c: number): V3 => unit([0, 1, 2].map((i) => w[i] * a + h[i] * b + v[i] * c) as V3);
  return { dir: mix(1, 1, 1), right: mix(-1, 1, 0) };
}

// `at` null: nothing is cut away. `fine`: how far a kept point may sit from its line, mm.
function visible(mesh: Shape, body: Body, w: V3, h: V3, at: number | null, fine: number): Omit<DrawingSection, "name" | "rev" | "at"> {
  const v = cross(w, h);
  const flat = (p: V3): P2 => [dot(p, h), dot(p, v)];

  // The mesh with one vertex per point (faces have their own copies in the file).
  const ids = new Map<string, number>();
  const pts: V3[] = [];
  const own: number[] = [];
  for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
    const p: V3 = [mesh.positions[i] * 1000, mesh.positions[i + 1] * 1000, mesh.positions[i + 2] * 1000];
    const key = p.map((c) => Math.round(c * 1000)).join();
    let id = ids.get(key);
    if (id === undefined) {
      id = pts.push(p) - 1;
      ids.set(key, id);
    }
    own.push(id);
  }
  const tris: [number, number, number][] = [];
  for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const t: [number, number, number] = [own[mesh.indices[i]], own[mesh.indices[i + 1]], own[mesh.indices[i + 2]]];
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) tris.push(t);
  }
  const depth = pts.map((p) => dot(p, w));
  const on = pts.map(flat);
  const level = at === null ? Infinity : at - IN;

  // The cut: where each triangle crosses the plane, joined into closed outlines through the mesh
  // edges two triangles share.
  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const cutAt = new Map<string, P2>();
  const next = new Map<string, string[]>();
  for (const t of at === null ? [] : tris) {
    const hit: string[] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k], t[(k + 1) % 3]];
      if (depth[a] >= level === depth[b] >= level) continue;
      const key = edgeKey(a, b);
      if (!cutAt.has(key)) {
        const f = (level - depth[a]) / (depth[b] - depth[a]);
        cutAt.set(key, [on[a][0] + (on[b][0] - on[a][0]) * f, on[a][1] + (on[b][1] - on[a][1]) * f]);
      }
      hit.push(key);
    }
    if (hit.length === 2) for (const [a, b] of [hit, [...hit].reverse()]) next.set(a, [...(next.get(a) ?? []), b]);
  }
  const exact = at === null ? (p: P2) => p : roundSnap(body, w, h, v, level);
  const cut: P2[][] = [];
  const used = new Set<string>();
  for (const start of next.keys()) {
    if (used.has(start)) continue;
    const loop: P2[] = [];
    for (let key: string | undefined = start; key; key = next.get(key)!.find((k) => !used.has(k))) {
      used.add(key);
      loop.push(exact(cutAt.get(key)!));
    }
    const tidy = simplify([...loop, loop[0]], fine);
    if (tidy.length > 3) cut.push(tidy);
  }
  const inCut = (p: P2) => cut.reduce((odd, loop) => odd !== inside(loop, p), false);

  // What covers a point of the kept part, seen from the cut: the cut faces, or a triangle between.
  const covers = coverage(tris, on, depth);
  const hidden = (p: P2, d: number) => (d < level - 0.002 && inCut(p)) || covers(p, d + 0.01, level + 0.0005); // Infinity: any depth in front

  // The edges behind the cut, then the curved faces' outlines; each only where it can be seen.
  const lines: P2[][] = [];
  const drawn = new Set<string>();
  const sharp = body.edges;
  for (const edge of [...sharp, ...silhouettes(tris, pts, w)]) {
    let run: P2[] = [];
    const end = () => {
      if (run.length > 1) {
        const line = simplify(run, fine);
        const name = (l: P2[]) => l.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
        const key = [name(line), name([...line].reverse())].sort()[0];
        const long = line.some((p) => Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) > 0.02);
        if (long && !drawn.has(key)) lines.push(line);
        drawn.add(key);
      }
      run = [];
    };
    for (let i = 1; i < edge.length; i++) {
      const [a, b] = [edge[i - 1], edge[i]];
      const [da, db] = [dot(a, w), dot(b, w)];
      const [pa, pb] = [flat(a), flat(b)];
      const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      if (len < 1e-6) continue; // runs along the view: a point
      const side: P2 = [(-(pb[1] - pa[1]) / len) * STEP, ((pb[0] - pa[0]) / len) * STEP];
      const point = (f: number): P2 => [pa[0] + (pb[0] - pa[0]) * f, pa[1] + (pb[1] - pa[1]) * f];
      const seen = (f: number) => {
        const d = da + (db - da) * f;
        if (d > level - 0.002) return false; // cut away, or on the cut, whose outline is drawn
        const p = point(f);
        return !hidden([p[0] + side[0], p[1] + side[1]], d) || !hidden([p[0] - side[0], p[1] - side[1]], d);
      };
      const n = Math.min(200, Math.max(1, Math.ceil(len / 0.75)));
      const states = Array.from({ length: n }, (_, k) => seen((k + 0.5) / n));
      let from = 0;
      for (let k = 0; k < n; k++) {
        if (k + 1 < n && states[k + 1] === states[k]) continue;
        let to = 1;
        if (k + 1 < n) {
          let [lo, hi] = [(k + 0.5) / n, (k + 1.5) / n];
          for (let s = 0; s < 14; s++) {
            const mid = (lo + hi) / 2;
            if (seen(mid) === states[k]) lo = mid;
            else hi = mid;
          }
          to = (lo + hi) / 2;
        }
        if (states[k]) {
          if (!run.length) run.push(point(from));
          run.push(point(to));
        }
        if (!states[k] || to < 1) end();
        from = to;
      }
    }
    end();
  }

  const all = [...cut, ...lines].flat();
  if (at !== null && !cut.length) throw new Error("The section doesn't cut the part.");
  if (!all.length) throw new Error("There's nothing to see from there.");
  if (all.length > MAX_POINTS) throw new Error("This view has too many lines for a drawing.");
  // As wide as the kept part is: a round edge's outermost place falls between two of its points.
  const whole = body.edges.filter((e) => e.every((p) => dot(p, w) <= level));
  const [[ex0, ex1], [ey0, ey1]] = whole.length ? [reach(whole, h), reach(whole, v)] : [[Infinity, -Infinity], [Infinity, -Infinity]];
  const x0 = Math.min(ex0, ...all.map((p) => p[0]));
  const y0 = Math.min(ey0, ...all.map((p) => p[1]));
  const place = ([x, y]: P2): P2 => [round(x - x0), round(y - y0)];
  const shown = [...cut, ...lines];
  return {
    w: round(Math.max(ex1, ...all.map((p) => p[0])) - x0),
    h: round(Math.max(ey1, ...all.map((p) => p[1])) - y0),
    o: [round(x0), round(y0)],
    lines: lines.map((l) => l.map(place)),
    cut: cut.map((l) => l.map(place)),
    // Holes seen end on, where (most of) the circle shows.
    holes: holesOf(body)
      .filter((f) => parallel(f.dir!, w) && isDrawn(shown, flat(f.center), f.radius!))
      .map((f) => ({ faceId: f.id, at: place(flat(f.center)), d: round(2 * f.radius!) }))
      .filter((x, i, list) => list.findIndex((y) => y.d === x.d && Math.hypot(y.at[0] - x.at[0], y.at[1] - x.at[1]) < 0.05) === i),
  };
}

function isDrawn(lines: P2[][], c: P2, r: number): boolean {
  const around = new Set<number>();
  for (const l of lines)
    for (let i = 1; i < l.length; i++)
      for (const f of [0, 0.25, 0.5, 0.75, 1]) {
        const [x, y] = [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f - c[0], l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f - c[1]];
        if (Math.abs(Math.hypot(x, y) - r) < 0.05 + r * 0.01) around.add(Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 8) % 8);
      }
  return around.size >= 6;
}

// The mesh's round faces are flat strips, so a cut between two of their vertices lies a little
// inside the true size (a Ø5 hole reads 4.98). This puts such points on the exact round face.
function roundSnap(body: Body, w: V3, h: V3, v: V3, level: number): (p: P2) => P2 {
  const holes = holesOf(body);
  const rounds = [...holes, ...body.faces.filter((f) => f.type === "CYLINDER" && !f.concave && f.dir && f.radius && f.loops >= 2)].map((f) => ({
    a: unit(f.dir!),
    c: f.center,
    r: f.radius!,
    half: f.area / (4 * Math.PI * f.radius!),
  }));
  return (p) => {
    const q: V3 = [0, 1, 2].map((i) => h[i] * p[0] + v[i] * p[1] + w[i] * level) as V3;
    for (const { a, c, r, half } of rounds) {
      const from = (x: V3) => {
        const d = sub(x, c);
        const t = dot(d, a);
        return { t, d: sub(d, [a[0] * t, a[1] * t, a[2] * t]) };
      };
      const first = from(q);
      const off = Math.hypot(...first.d) - r;
      if (Math.abs(first.t) > half + 0.05 || off > 0.002 || off < -(0.02 + r * 0.035)) continue;
      const x: V3 = [...q];
      for (let s = 0; s < 4; s++) {
        const { d } = from(x);
        const len = Math.hypot(...d);
        const g: V3 = [d[0] / len, d[1] / len, d[2] / len];
        const out = dot(g, w);
        const slope = 1 - out * out; // moving along the plane changes the distance this much
        if (slope < 0.05) return p;
        for (let i = 0; i < 3; i++) x[i] += ((g[i] - w[i] * out) * (r - len)) / slope;
      }
      return [dot(x, h), dot(x, v)];
    }
    return p;
  };
}

// Mesh edges where a smooth face turns away from the viewer.
function silhouettes(tris: [number, number, number][], pts: V3[], w: V3): V3[][] {
  const sides = new Map<string, V3[]>();
  for (const t of tris) {
    const n = cross(sub(pts[t[1]], pts[t[0]]), sub(pts[t[2]], pts[t[0]]));
    if (Math.hypot(...n) < 1e-9) continue;
    const u = unit(n);
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k], t[(k + 1) % 3]];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      sides.set(key, [...(sides.get(key) ?? []), u]);
    }
  }
  const out: V3[][] = [];
  for (const [key, n] of sides) {
    if (n.length !== 2 || dot(n[0], n[1]) < SMOOTH || dot(n[0], w) > 1e-4 === dot(n[1], w) > 1e-4) continue;
    const [a, b] = key.split(",").map(Number);
    out.push([pts[a], pts[b]]);
  }
  return out;
}

// Whether a triangle lies over a point between two depths; the triangles sorted into a grid.
function coverage(tris: [number, number, number][], on: P2[], depth: number[]): (p: P2, lo: number, hi: number) => boolean {
  const N = 64;
  const xs = on.map((p) => p[0]);
  const ys = on.map((p) => p[1]);
  const min = (l: number[]) => l.reduce((a, b) => Math.min(a, b), Infinity);
  const max = (l: number[]) => l.reduce((a, b) => Math.max(a, b), -Infinity);
  const [x0, y0] = [min(xs), min(ys)];
  const cell = Math.max(max(xs) - x0, max(ys) - y0, 1e-6) / N;
  const box = (n: number, from: number) => Math.min(N - 1, Math.max(0, Math.floor((n - from) / cell)));
  const grid: number[][] = Array.from({ length: N * N }, () => []);
  tris.forEach((t, i) => {
    const [a, b, c] = t.map((k) => on[k]);
    if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-9) return; // edge on
    for (let x = box(Math.min(a[0], b[0], c[0]), x0); x <= box(Math.max(a[0], b[0], c[0]), x0); x++)
      for (let y = box(Math.min(a[1], b[1], c[1]), y0); y <= box(Math.max(a[1], b[1], c[1]), y0); y++) grid[y * N + x].push(i);
  });
  return (p, lo, hi) =>
    grid[box(p[1], y0) * N + box(p[0], x0)].some((i) => {
      const [ia, ib, ic] = tris[i];
      const [a, b, c] = [on[ia], on[ib], on[ic]];
      const all = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const fb = ((p[0] - a[0]) * (c[1] - a[1]) - (p[1] - a[1]) * (c[0] - a[0])) / all;
      const fc = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / all;
      if (fb < -1e-9 || fc < -1e-9 || fb + fc > 1 + 1e-9) return false;
      const d = depth[ia] + (depth[ib] - depth[ia]) * fb + (depth[ic] - depth[ia]) * fc;
      return d > lo && d <= hi;
    });
}

function inside(loop: P2[], [x, y]: P2): boolean {
  let odd = false;
  for (let i = 1; i < loop.length; i++) {
    const [a, b] = [loop[i - 1], loop[i]];
    if (a[1] > y !== b[1] > y && x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])) odd = !odd;
  }
  return odd;
}

// Points that lie on the line between their neighbours go (Ramer-Douglas-Peucker). A closed outline
// starts at a corner of it, so no straight side is left in two halves.
function simplify(line: P2[], tol: number): P2[] {
  const closed = line.length > 3 && Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < 1e-6;
  if (!closed) return rdp(line, tol);
  const ring = line.slice(0, -1);
  const far = ring.reduce((best, p, i) => (p[0] + p[1] * 1e-3 < ring[best][0] + ring[best][1] * 1e-3 - 1e-9 ? i : best), 0);
  const turned = [...ring.slice(far), ...ring.slice(0, far)];
  const mid = turned.reduce((best, p, i) => (Math.hypot(p[0] - turned[0][0], p[1] - turned[0][1]) > Math.hypot(turned[best][0] - turned[0][0], turned[best][1] - turned[0][1]) ? i : best), 0);
  return [...rdp(turned.slice(0, mid + 1), tol).slice(0, -1), ...rdp([...turned.slice(mid), turned[0]], tol)];
}

function rdp(line: P2[], tol: number): P2[] {
  const keep = new Set([0, line.length - 1]);
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const [a, b] = [line[i], line[j]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let [worst, at] = [tol, -1];
    for (let k = i + 1; k < j; k++) {
      const p = line[k];
      const f = len < 1e-9 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (len * len)));
      const d = Math.hypot(p[0] - a[0] - (b[0] - a[0]) * f, p[1] - a[1] - (b[1] - a[1]) * f);
      if (d > worst) [worst, at] = [d, k];
    }
    if (at < 0) continue;
    keep.add(at);
    stack.push([i, at], [at, j]);
  }
  return line.filter((_, i) => keep.has(i));
}
