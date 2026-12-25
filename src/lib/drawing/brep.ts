// A part's exact geometry from Onshape (plan/auto-drawings.md): the `bodydetails` answer for its
// faces and the `tessellatededges` answer for drawing its edges. Read here into millimetres.

export type V3 = [number, number, number];
type Vec = { x: number; y: number; z: number };

type RawFace = {
  id: string;
  area?: number;
  orientation?: boolean;
  box?: { minCorner: Vec; maxCorner: Vec };
  surface?: { type?: string; normal?: Vec; axis?: Vec; radius?: number };
  loops?: { isOuter?: boolean; coedges?: unknown[] }[];
};
type RawBody = { id: string; properties?: { name?: string; material?: { displayName?: string } | null }; faces?: RawFace[] };
export type BodyDetails = { bodies?: RawBody[] };
export type TessellatedEdges = { bodies?: { id: string; edges?: { id: string; vertices?: Vec[] }[] }[] };

export type Face = {
  id: string;
  type: string; // PLANE, CYLINDER, ...
  area: number; // mm²
  concave: boolean; // a cylinder whose material is outside it: holes and inner corners
  dir?: V3; // plane normal or cylinder axis
  out?: V3; // a plane's outward normal (its surface normal may point into the part)
  radius?: number; // mm
  loops: number;
  center: V3; // centre of the face's box, mm. A cylinder's origin can lie anywhere on its axis.
};
export type Body = { id: string; name: string; faces: Face[]; edges: V3[][] }; // edges as polylines, mm

const M = 1000;
const v3 = (v: Vec | undefined, s = 1): V3 => (v ? [v.x * s, v.y * s, v.z * s] : [0, 0, 0]);

// Onshape sends an edge's points as segment pairs (p0 p1 p1 p2 ...); this keeps each point once.
function polyline(points: Vec[]): V3[] {
  const out: V3[] = [];
  for (const p of points) {
    const q = v3(p, M);
    const last = out[out.length - 1];
    if (!last || Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2]) > 1e-6) out.push(q);
  }
  return out;
}

export function readBodies(details: BodyDetails, edges: TessellatedEdges): Body[] {
  return (details.bodies ?? []).map((b) => {
    const tess = edges.bodies?.find((e) => e.id === b.id);
    return {
      id: b.id,
      name: b.properties?.name ?? "",
      faces: (b.faces ?? []).map((f) => {
        const lo = v3(f.box?.minCorner, M);
        const hi = v3(f.box?.maxCorner, M);
        const s = f.surface ?? {};
        const dir = s.normal ?? s.axis;
        return {
          id: f.id,
          type: String(s.type ?? "").toUpperCase(),
          area: (f.area ?? 0) * M * M,
          concave: f.orientation === false,
          ...(dir ? { dir: v3(dir) } : {}),
          ...(s.normal ? { out: v3(s.normal, f.orientation === false ? -1 : 1) } : {}),
          ...(s.radius != null ? { radius: s.radius * M } : {}),
          loops: f.loops?.length ?? 0,
          center: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2],
        };
      }),
      edges: (tess?.edges ?? []).map((e) => polyline(e.vertices ?? [])).filter((p) => p.length > 1),
    };
  });
}

export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const parallel = (a: V3, b: V3) => Math.abs(dot(unit(a), unit(b))) > 0.999;

// How far edges reach along a direction, lowest and highest. A curved edge is kept as short straight
// pieces, so the highest of its points can sit a little inside it (a Ø24.1 plate read 24.09): there the
// curve's own top is worked out from the three points about it.
export function reach(edges: V3[][], along: V3): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  const back: V3 = [-along[0], -along[1], -along[2]];
  for (const e of edges) {
    let [low, high] = [0, 0];
    const d = e.map((p) => dot(p, along));
    d.forEach((x, i) => {
      if (x < d[low]) low = i;
      if (x > d[high]) high = i;
    });
    hi = Math.max(hi, d[high], d[high] > hi - BULGE ? top(e, high, along) : -Infinity);
    lo = Math.min(lo, d[low], d[low] < lo + BULGE ? -top(e, low, back) : Infinity);
  }
  return [lo, hi];
}
const BULGE = 1; // mm: more than a curve ever stands out from its pieces
// The highest place of an edge whose highest point is `i`.
function top(e: V3[], i: number, along: V3): number {
  const at = dot(e[i], along);
  const last = e.length - 1;
  if (e.length < 4) return at;
  const closed = Math.hypot(...sub(e[0], e[last])) < 0.01;
  const [a, b, c] = closed ? [e[(i - 1 + last) % last], e[i % last], e[(i + 1) % last]] : [-1, 0, 1].map((k) => e[Math.min(last - 1, Math.max(1, i)) + k]);
  const [ab, ac] = [sub(b, a), sub(c, a)];
  const n = cross(ab, ac);
  const area2 = dot(n, n);
  if (area2 < 1e-12) return at; // straight
  const [x, y] = [cross(n, ab), cross(ac, n)];
  const to = [0, 1, 2].map((k) => (x[k] * dot(ac, ac) + y[k] * dot(ab, ab)) / (2 * area2)) as V3;
  const r = Math.hypot(...to);
  // Pieces that turn this much at once aren't a curve's.
  if (Math.max(Math.hypot(...ab), Math.hypot(...sub(c, b))) > 0.2 * r) return at;
  const f = dot(along, n) / area2;
  const flat = [0, 1, 2].map((k) => along[k] - n[k] * f) as V3; // the direction, in the curve's own plane
  const m = Math.hypot(...flat);
  if (m < 1e-9) return at;
  const peak = [0, 1, 2].map((k) => a[k] + to[k] + (flat[k] / m) * r) as V3;
  const span = Math.hypot(...ac);
  return Math.hypot(...sub(peak, a)) <= span && Math.hypot(...sub(peak, c)) <= span ? Math.max(at, dot(peak, along)) : at;
}
