// Whether a part is the same shape in another place (Harel, 2026-12-24). A part's picture is named by a
// hash of its mesh as it stands in its Part Studio, so one that only slid along with the rest of the
// studio gets a new name and its drawing read "out of date" though no size changed. These compare the
// geometry itself. They answer only when sure: anything they can't vouch for counts as changed. A part
// that was turned does too, since its drawing's views are kept in the studio's own directions. Pure.

import type { DrawingEdits } from "@/db/schema";
import { dot, cross, sub, type Body, type V3 } from "./brep";
import { readPart, type Part, type View } from "./read";

type Points = { positions: ArrayLike<number>; indices: ArrayLike<number> }; // metres, as the model's files

const TIGHT = 0.006; // two copies of one point, mm (kept geometry is rounded to 0.001, a mesh is 32-bit)

const near = (a: V3, b: V3, off: number) => Math.abs(a[0] - b[0]) < off && Math.abs(a[1] - b[1]) < off && Math.abs(a[2] - b[2]) < off;
const plus = (a: V3, t: V3): V3 => [a[0] + t[0], a[1] + t[1], a[2] + t[2]];

function boxOf(points: Iterable<V3>): [V3, V3] {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let i = 0; i < 3; i++) {
      if (p[i] < lo[i]) lo[i] = p[i];
      if (p[i] > hi[i]) hi[i] = p[i];
    }
  return [lo, hi];
}

// Points found again within `off` of a place, from a grid of cells that size.
class Near {
  private cells = new Map<string, number[]>();
  constructor(private points: V3[], private off: number) {
    points.forEach((p, i) => {
      const k = p.map((c) => Math.floor(c / off)).join();
      const at = this.cells.get(k);
      if (at) at.push(i);
      else this.cells.set(k, [i]);
    });
  }
  find(p: V3, ok: (i: number) => boolean = () => true): number {
    const c = p.map((x) => Math.floor(x / this.off));
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++)
          for (const i of this.cells.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) ?? []) if (near(this.points[i], p, this.off) && ok(i)) return i;
    return -1;
  }
}

// How far `b` sits from `a` when both are one shape, else null: every face has its twin (kind, size,
// direction, place) and every edge its own.
export function movedBody(a: Body, b: Body): V3 | null {
  if (a.faces.length !== b.faces.length || a.edges.length !== b.edges.length || !a.edges.length) return null;
  const [[la, ha], [lb, hb]] = [boxOf(a.edges.flat()), boxOf(b.edges.flat())];
  const t = sub(lb, la);
  if (!near(plus(ha, t), hb, TIGHT)) return null;
  const free = new Set(b.faces.keys());
  const centres = new Near(b.faces.map((f) => f.center), 0.01);
  for (const f of a.faces) {
    const i = centres.find(plus(f.center, t), (k) => {
      const g = b.faces[k];
      return (
        free.has(k) && g.type === f.type && g.concave === f.concave && g.loops === f.loops &&
        Math.abs(g.area - f.area) < 0.02 + f.area * 2e-5 && Math.abs((g.radius ?? 0) - (f.radius ?? 0)) < 0.002 &&
        !g.dir === !f.dir && (!g.dir || Math.hypot(...cross(g.dir, f.dir!)) < 1e-4) && (!g.out || !f.out || dot(g.out, f.out) > 0)
      );
    });
    if (i < 0) return null;
    free.delete(i);
  }
  const middle = (e: V3[]): V3 => e.reduce((s, p) => plus(s, p), [0, 0, 0] as V3).map((x) => x / e.length) as V3;
  const left = new Set(b.edges.keys());
  const middles = new Near(b.edges.map(middle), 0.01);
  for (const e of a.edges) {
    const [first, last] = [plus(e[0], t), plus(e[e.length - 1], t)];
    const i = middles.find(plus(middle(e), t), (k) => {
      const g = b.edges[k];
      const [x, y] = [g[0], g[g.length - 1]];
      return left.has(k) && g.length === e.length && ((near(first, x, 0.01) && near(last, y, 0.01)) || (near(first, y, 0.01) && near(last, x, 0.01)));
    });
    if (i < 0) return null;
    left.delete(i);
  }
  return t.map((x) => (Math.abs(x) < 1e-6 ? 0 : x)) as V3;
}

// The same from the 3D model's mesh, whose round edges are coarser than the kept geometry's: the ends of
// every kept edge are corners of the mesh (or corners go round its circle), every corner of the mesh lies on a kept edge, and their
// surfaces are the same size. A mesh with corners off the edges (a freeform face) can't be vouched for.
export function movedMesh(body: Body, mesh: Points): V3 | null {
  const [corners, edges] = [cornersOf(mesh), edgesOf(body)];
  if (!body.edges.length || corners.length < 4 || corners.length > 60_000) return null;

  const [[lb, hb], [lm, hm]] = [boxOf(body.edges.flat()), boxOf(corners)];
  if ([0, 1, 2].some((i) => Math.abs(hb[i] - lb[i] - (hm[i] - lm[i])) > 1.1)) return null;
  const about: V3 = [0, 1, 2].map((i) => (lm[i] + hm[i] - lb[i] - hb[i]) / 2) as V3;
  const grid = new Near(corners, 0.01);
  const cells = new Cells(corners);
  const all = (t: V3) => holds(edges, cells, grid, t);
  // Where one point went, among the mesh's corners about there: an open edge's end, or on a part with
  // none the seam of one of its circles.
  const point = edges.ends[0] ?? body.edges[0][0];
  const from = plus(point, about);
  let t: V3 | null = null;
  const still: V3 = [0, 0, 0];
  if (all(still)) t = still;
  else
    for (const c of corners.filter((p) => near(p, from, 0.8)).slice(0, 200)) {
      const way = sub(c, point);
      if (!all(way)) continue;
      t = way;
      break;
    }
  return t && curvesKept(body, corners, t) && onEdges(corners, body, t) && sameArea(body, mesh) ? t : null;
}

// Whether a mesh is this geometry, where it stands: the model kept in R2 may be a version ahead or
// behind. Looser than movedMesh (a fillet's own corners are let by), so not enough to call a drawing
// current with, but enough to draw a view from.
export const agrees = (body: Body, mesh: Points): boolean => {
  const corners = cornersOf(mesh);
  return body.edges.length > 0 && holds(edgesOf(body), new Cells(corners), new Near(corners, 0.01), [0, 0, 0]) && sameArea(body, mesh);
};

// Whether a drawing was made from this geometry: its views are as big as it is, seen their way, and every
// hole on them is one of its faces at the same size. The geometry is kept beside the drawing and each is
// saved on its own, so one can be a version behind the other.
export function drawnFrom(part: Part, body: Body): boolean {
  if (!body.edges.length) return false;
  const views: View[] =
    part.kind === "plate" ? [part.front, part.side] : part.kind === "square-tube" ? [...part.long, part.end] : part.kind === "block" ? [part.front, part.side, ...(part.top ? [part.top] : [])] : [part.side, part.end];
  const points = body.edges.flat();
  const reach = (a: V3) => points.reduce(([lo, hi], p) => ((d) => [Math.min(lo, d), Math.max(hi, d)])(dot(p, a)), [Infinity, -Infinity]);
  // A curve's edge is drawn in short straight pieces, and an older reader took its size from those.
  const as = (size: number, a: V3) => ((r) => Math.abs(r[1] - r[0] - size) < 0.15)(reach(a));
  const faces = new Map(body.faces.map((f) => [f.id, f]));
  if (!views.every((v) => v.holes.every((h) => Math.abs(2 * (faces.get(h.faceId)?.radius ?? 0) - h.d) < 0.01))) return false;
  if (views.every((v) => v.axes)) return views.every((v) => as(v.w, v.axes!.h) && as(v.h, cross(v.axes!.w, v.axes!.h)));
  // Made before views kept their directions: against the geometry read now.
  const now = readPart(body);
  const sizes = (p: Part) => (p.kind === "plate" ? [p.front.w, p.front.h, p.thickness] : p.kind === "square-tube" ? [...p.size, p.length] : p.kind === "block" ? [...p.size] : [p.length, p.end.w, p.end.h]).sort((a, b) => a - b);
  if (!now || now.kind !== part.kind) return false;
  const [a, b] = [sizes(part), sizes(now)];
  return a.every((x, i) => Math.abs(x - b[i]) < 0.15);
}

// A mesh's corners in mm, each once (its faces have their own copies).
function cornersOf(mesh: Points): V3[] {
  const seen = new Set<string>();
  const out: V3[] = [];
  for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
    const p: V3 = [mesh.positions[i] * 1000, mesh.positions[i + 1] * 1000, mesh.positions[i + 2] * 1000];
    const k = p.map((c) => Math.round(c * 1000)).join();
    if (!seen.has(k)) out.push(p);
    seen.add(k);
  }
  return out;
}
// The kept edges a mesh is held against: the ends of the open ones, which are its corners too, and the
// circles, whose seam needn't be one. A closed edge of any other form counts by its seam.
type Circle = { c: V3; n: V3; r: number };
function edgesOf(body: Body): { ends: V3[]; circles: Circle[] } {
  const seen = new Set<string>();
  const ends: V3[] = [];
  const circles: Circle[] = [];
  for (const e of body.edges) {
    const circle = circleOf(e);
    if (circle) circles.push(circle);
    else
      for (const p of [e[0], e[e.length - 1]]) {
        const k = p.map((c) => Math.round(c * 100)).join();
        if (!seen.has(k)) ends.push(p);
        seen.add(k);
      }
  }
  return { ends, circles };
}
function circleOf(e: V3[]): Circle | null {
  if (e.length < 9 || !near(e[0], e[e.length - 1], 0.01)) return null;
  const [a, b, c] = [e[0], e[Math.floor(e.length / 3)], e[Math.floor((2 * e.length) / 3)]];
  const [ab, ac] = [sub(b, a), sub(c, a)];
  const n = cross(ab, ac);
  const area2 = dot(n, n);
  if (area2 < 1e-9) return null;
  const [x, y] = [cross(n, ab), cross(ac, n)];
  const to = [0, 1, 2].map((i) => (x[i] * dot(ac, ac) + y[i] * dot(ab, ab)) / (2 * area2)) as V3;
  const out = { c: plus(a, to), n: n.map((v) => v / Math.sqrt(area2)) as V3, r: Math.hypot(...to) };
  return e.every((p) => Math.abs(fromAxis(p, out).out - out.r) < 0.005 && Math.abs(fromAxis(p, out).up) < 0.005) ? out : null;
}
const fromAxis = (p: V3, { c, n }: Circle) => {
  const d = sub(p, c);
  const up = dot(d, n);
  return { up, out: Math.hypot(d[0] - n[0] * up, d[1] - n[1] * up, d[2] - n[2] * up) };
};
// The corners about a circle, without going over all of them for each: a plate can have hundreds of holes.
const CELL = 4; // mm
class Cells {
  private cells = new Map<string, V3[]>();
  constructor(private points: V3[]) {
    for (const p of points) {
      const k = p.map((c) => Math.floor(c / CELL)).join();
      const at = this.cells.get(k);
      if (at) at.push(p);
      else this.cells.set(k, [p]);
    }
  }
  about({ c, n, r }: Circle): V3[] {
    const half = n.map((x) => r * Math.sqrt(Math.max(0, 1 - x * x)) + 0.3);
    const [lo, hi] = [c.map((x, i) => Math.floor((x - half[i]) / CELL)), c.map((x, i) => Math.floor((x + half[i]) / CELL))];
    if ([0, 1, 2].reduce((t, i) => t * (hi[i] - lo[i] + 1), 1) > this.points.length) return this.points;
    const out: V3[] = [];
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (const p of this.cells.get(`${x},${y},${z}`) ?? []) out.push(p);
    return out;
  }
}
// Every end a corner of the mesh, and corners round every circle, none a little off it.
function holds({ ends, circles }: ReturnType<typeof edgesOf>, corners: Cells, grid: Near, t: V3): boolean {
  if (!ends.every((p) => grid.find(plus(p, t)) >= 0)) return false;
  return circles.every((o) => {
    const at = { ...o, c: plus(o.c, t) };
    let on = 0;
    for (const p of corners.about(at)) {
      const { up, out } = fromAxis(p, at);
      if (Math.abs(up) > 0.01 || Math.abs(out - o.r) > 0.2) continue;
      if (Math.abs(out - o.r) > 0.01) return false;
      on++;
    }
    return on >= 6;
  });
}
// Whether each open edge that turns far has corners of the mesh along it, not only at its ends: a rounded
// corner made a chamfer keeps both ends. The mesh has one at least every 0.35 rad (build.ts TESS_QUERY),
// so an edge that turns 45° must have some; one that turns less may have none.
const TURN = Math.PI / 4;
function curvesKept(body: Body, corners: V3[], t: V3): boolean {
  let near: Near | null = null;
  return body.edges.every((e) => {
    if (e.length < 3 || circleOf(e)) return true;
    let turn = 0;
    for (let i = 2; i < e.length; i++) {
      const [a, b] = [sub(e[i - 1], e[i - 2]), sub(e[i], e[i - 1])];
      turn += Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
    }
    if (turn < TURN) return true;
    near ??= new Near(corners, 0.5);
    const ends = [plus(e[0], t), plus(e[e.length - 1], t)];
    for (let i = 1; i < e.length; i++) {
      const [a, b] = [plus(e[i - 1], t), plus(e[i], t)];
      const n = Math.max(1, Math.ceil(Math.hypot(...sub(b, a)) / 0.5));
      for (let k = 0; k <= n; k++) {
        const at = a.map((x, j) => x + ((b[j] - x) * k) / n) as V3;
        if (near.find(at, (c) => !ends.some((p) => Math.hypot(...sub(corners[c], p)) < 0.06) && offLine(corners[c], a, b) < 0.06) >= 0) return true;
      }
    }
    return false;
  });
}
// How far a point is from a straight piece.
function offLine(p: V3, a: V3, b: V3): number {
  const [ab, ap] = [sub(b, a), sub(p, a)];
  const f = Math.min(1, Math.max(0, dot(ap, ab) / (dot(ab, ab) || 1)));
  return Math.hypot(ap[0] - ab[0] * f, ap[1] - ab[1] * f, ap[2] - ab[2] * f);
}
function sameArea(body: Body, mesh: Points): boolean {
  let area = 0;
  for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((x) => mesh.positions[mesh.indices[i + k] * 3 + x] * 1000) as V3);
    area += Math.hypot(...cross(sub(b, a), sub(c, a))) / 2;
  }
  const own = body.faces.reduce((s, f) => s + f.area, 0);
  return Math.abs(area - own) <= own * 0.02 + 0.5;
}

// Whether every corner lies on an edge of the body moved by t (its curves drawn within 0.05 mm).
function onEdges(corners: V3[], body: Body, t: V3): boolean {
  const [lo, hi] = boxOf(corners);
  const cell = Math.max(1, Math.max(...sub(hi, lo)) / 60);
  const cells = new Map<string, [V3, V3][]>();
  const key = (p: V3, d: V3 = [0, 0, 0]) => p.map((c, i) => Math.floor(c / cell) + d[i]).join();
  for (const e of body.edges)
    for (let i = 1; i < e.length; i++) {
      const [a, b] = [plus(e[i - 1], t), plus(e[i], t)];
      const n = Math.max(1, Math.ceil(Math.hypot(...sub(b, a)) / (cell / 2)));
      let last = "";
      for (let k = 0; k <= n; k++) {
        const at = key(a.map((x, j) => x + ((b[j] - x) * k) / n) as V3);
        if (at === last) continue;
        last = at;
        const list = cells.get(at);
        if (list) list.push([a, b]);
        else cells.set(at, [[a, b]]);
      }
    }
  const on = (p: V3, [a, b]: [V3, V3]) => offLine(p, a, b) < 0.06;
  return corners.every((p) => {
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (cells.get(key(p, [x, y, z]))?.some((s) => on(p, s))) return true;
    return false;
  });
}

// The drawing's own record of where its part stands, moved with it, so a section cut later lines up.
const still = (t: V3) => t.every((x) => x === 0);
const shifted = (o: [number, number], w: V3, h: V3, t: V3): [number, number] => [o[0] + dot(t, h), o[1] + dot(t, cross(w, h))];
export function movePart(part: Part, t: V3): Part {
  if (still(t)) return part;
  const view = (v: View): View => (v.axes ? { ...v, axes: { ...v.axes, o: shifted(v.axes.o, v.axes.w, v.axes.h, t) } } : v);
  const is = (x: unknown): x is View => !!x && typeof x === "object" && !Array.isArray(x) && "lines" in x;
  return Object.fromEntries(Object.entries(part).map(([k, v]) => [k, is(v) ? view(v) : Array.isArray(v) && is(v[0]) ? (v as View[]).map(view) : v])) as Part;
}
export function moveExtra(extra: DrawingEdits["extra"], t: V3): DrawingEdits["extra"] {
  if (still(t)) return extra;
  return extra?.map((x) => ({
    ...x,
    ...(x.sec ? { sec: { ...x.sec, at: x.sec.at + dot(t, x.dir), o: shifted(x.sec.o, x.dir, x.right, t) } } : {}),
    ...(x.out ? { out: { ...x.out, o: shifted(x.out.o, x.dir, x.right, t) } } : {}),
  }));
}
export const moveBody = (b: Body, t: V3): Body => (still(t) ? b : { ...b, faces: b.faces.map((f) => ({ ...f, center: plus(f.center, t) })), edges: b.edges.map((e) => e.map((p) => plus(p, t))) });
