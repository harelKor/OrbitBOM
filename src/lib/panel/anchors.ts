import { meshesFromTessellation, type Tessellation } from "@/lib/model/mesh";
import { cross, dist, dot, norm, topology, type Topology, type V3 } from "@/lib/model/topology";
import type { TessellatedEdges } from "@/lib/drawing/brep";
import { findAnchor, sigOf, type Anchor, type AnchorKind, type AnchorSig } from "@/lib/reviews/anchor";

// A face, edge or corner picked in Onshape as the CAD page's own link to it, and back (plan/onshape-extension.md).
// OrbitParts knows a face by what it looks like on its mesh, Onshape by an id. Onshape gives both here: the part's mesh
// at the very settings OrbitParts keeps it with, face by face with its id, and its edges' points with theirs. So the
// look is worked out by the CAD page's own code on the same numbers, holes, splits and all. Pure.

// How the kept meshes are read (TESS_QUERY in lib/model/build.ts, which a browser can't import; anchors.test.ts
// compares them).
export const TESS = "angleTolerance=0.35&chordTolerance=0.0005&outputFacetNormals=false&outputVertexNormals=false";
export const EDGES = "angleTolerance=0.35&chordTolerance=0.0005";

export type Entity = "face" | "edge" | "vertex";
export const kindOf = (e: Entity): AnchorKind => (e === "vertex" ? "point" : e);
export const entityOf = (k: AnchorKind): Entity => (k === "point" ? "vertex" : k);

// The CAD page numbers a part's faces and edges after its viewer put the triangles in another order, which nobody can
// know here. A number past every mesh's makes findAnchor go by the look alone.
export const NO_NUMBER = 1e7;

// A part as it is in Onshape now. `faceIds`: per face of `t`. Lengths in metres, as the mesh.
export type PartShape = { t: Topology; pos: Float32Array; idx: Uint32Array; faceIds: string[]; edges: { id: string; points: V3[] }[]; corners: { id: string; at: V3 }[] };

type Facets = { id?: string; faces?: { id?: string }[]; facetPoints?: unknown };
type Vec = { x: number; y: number; z: number };
const at = (v: Vec): V3 => [v.x, v.y, v.z];

// From Onshape's answers about one part: tessellatedfaces (TESS), tessellatededges (EDGES) and, for its corners, bodydetails.
export function readShape(faces: unknown, edges: TessellatedEdges, details?: unknown): PartShape | null {
  const list = (Array.isArray(faces) ? faces : ((faces as { bodies?: unknown[] } | null)?.bodies ?? [])) as Facets[];
  const pos: number[] = [];
  const idx: number[] = [];
  const idOfTri: string[] = [];
  for (const body of list)
    for (const f of body.faces ?? []) {
      // Each face read as a part of its own: the same points and order as in the whole, and its triangles are known.
      const [m] = meshesFromTessellation([{ id: f.id ?? "?", facetPoints: body.facetPoints, faces: [f] }] as Tessellation);
      if (!m) continue;
      const base = pos.length / 3;
      for (const x of m.positions) pos.push(x);
      for (const i of m.indices) idx.push(base + i);
      for (let t = 0; t < m.indices.length / 3; t++) idOfTri.push(f.id ?? "?");
    }
  if (!idx.length) return null;
  const [p, i] = [new Float32Array(pos), new Uint32Array(idx)];
  const t = topology(p, i);
  return {
    t,
    pos: p,
    idx: i,
    faceIds: t.faces.map((f) => idOfTri[f.tris[0]]),
    edges: (edges.bodies ?? []).flatMap((b) => (b.edges ?? []).map((e) => ({ id: e.id, points: (e.vertices ?? []).map(at) }))),
    corners: ((details as { bodies?: { vertices?: { id: string; point: Vec }[] }[] } | undefined)?.bodies ?? []).flatMap((b) => (b.vertices ?? []).map((v) => ({ id: v.id, at: at(v.point) }))),
  };
}

const ON_IT = 5e-5; // m: a corner's place, give or take its rounding
const CHORD = 6e-4; // m: how far two drawings of one curve may be apart (EDGES and TESS allow 0.5 mm)

function toSegment(p: V3, a: V3, b: V3) {
  const ab: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = dot(ab, ab);
  const f = l ? Math.min(1, Math.max(0, dot([p[0] - a[0], p[1] - a[1], p[2] - a[2]], ab) / l)) : 0;
  return dist(p, [a[0] + ab[0] * f, a[1] + ab[1] * f, a[2] + ab[2] * f]);
}
// How far an Onshape edge is from one of the mesh's (m, its points' average), Infinity when it doesn't lie on it. One of
// the mesh's may be several of Onshape's: a circle Onshape keeps in two halves is one here. Both are drawn in straight
// pieces, not always the same ones, so a round edge's points are measured to the circle itself.
function offEdge(points: V3[], e: Topology["edges"][number]) {
  let sum = 0;
  const n = e.points.length;
  const c = e.kind === "circle" && e.center && e.normal && e.radius ? { center: e.center, normal: norm(e.normal), radius: e.radius } : null;
  for (const p of points) {
    let near = Infinity;
    for (let i = 0; i < (e.closed ? n : n - 1); i++) near = Math.min(near, toSegment(p, e.points[i], e.points[(i + 1) % n]));
    if (near > CHORD) return Infinity;
    if (c) {
      const from: V3 = [p[0] - c.center[0], p[1] - c.center[1], p[2] - c.center[2]];
      const up = dot(from, c.normal);
      near = Math.hypot(up, Math.sqrt(Math.max(0, dot(from, from) - up * up)) - c.radius);
    }
    sum += near;
  }
  return points.length ? sum / points.length : Infinity;
}
const nearest = <T,>(list: T[], off: (x: T) => number, most: number) => {
  let [n, best] = [-1, most];
  list.forEach((x, i) => {
    const d = off(x);
    if (d < best) [n, best] = [i, d];
  });
  return n;
};

// The mesh's own number of what was picked, or -1. `local`: the point pressed, mm: a corner's own place, for when its
// id isn't known.
export function numberOf(s: PartShape, kind: Entity, id: string, local?: V3 | null): number {
  if (kind === "face") {
    const same = s.faceIds.flatMap((f, n) => (f === id ? [n] : []));
    return same.length ? same.reduce((a, b) => (s.t.faces[b].area > s.t.faces[a].area ? b : a)) : -1;
  }
  if (kind === "edge") {
    const points = s.edges.find((e) => e.id === id)?.points;
    return points ? nearest(s.t.edges, (e) => offEdge(points, e), CHORD) : -1;
  }
  const p = s.corners.find((c) => c.id === id)?.at ?? (local && (local.map((x) => x / 1000) as V3));
  return p ? nearest(s.t.corners, (c) => dist(c, p), ON_IT) : -1;
}

// What was picked as a comment's link keeps it: null when the mesh doesn't show it (a corner in the middle of an edge).
export function sigFor(s: PartShape, kind: Entity, id: string, local?: V3 | null): AnchorSig | null {
  const n = numberOf(s, kind, id, local);
  return n < 0 ? null : sigOf(s.t, s.pos, s.idx, kindOf(kind), n);
}

// What a comment's link is in Onshape now: the ids to pick (a split circle has two), its number and look on this mesh, and how far
// it moved (mm). By the CAD page's own rule, so both show the same one. Null: it's gone.
export function entitiesOf(s: PartShape, a: Pick<Anchor, "kind" | "sig">): { ids: string[]; n: number; sig: AnchorSig; moved: number } | null {
  const n = findAnchor(s.t, s.pos, s.idx, { kind: a.kind, n: NO_NUMBER, sig: a.sig });
  const sig = n < 0 ? null : sigOf(s.t, s.pos, s.idx, a.kind, n);
  if (!sig) return null;
  const ids =
    a.kind === "face"
      ? [s.faceIds[n]]
      : a.kind === "edge"
        ? s.edges.filter((e) => offEdge(e.points, s.t.edges[n]) < Infinity && numberOf(s, "edge", e.id) === n).map((e) => e.id)
        : s.corners.filter((c) => dist(c.at, s.t.corners[n]) < ON_IT).map((c) => c.id);
  return ids.length ? { ids, n, sig, moved: Math.hypot(...sig.c.map((x, k) => x - a.sig.c[k])) } : null;
}

// A round hole: its wall, or the circle at either end of it.
export function isHole(s: PartShape, kind: AnchorKind, n: number): boolean {
  const wall = (k: number) => {
    const f = s.t.faces[k];
    if (f?.kind !== "cylinder") return false;
    const [a, b, c] = [0, 1, 2].map((j) => [0, 1, 2].map((x) => s.pos[s.idx[f.tris[0] * 3 + j] * 3 + x]) as V3);
    const normal = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    const out: V3 = [a[0] - f.point![0], a[1] - f.point![1], a[2] - f.point![2]];
    return dot(normal, out) < 0 && s.t.edges.some((e) => e.closed && e.kind === "circle" && e.faces.includes(k));
  };
  if (kind === "face") return wall(n);
  const e = kind === "edge" ? s.t.edges[n] : null;
  return !!e?.closed && e.kind === "circle" && e.faces.some((k) => wall(k) && Math.abs(s.t.faces[k].radius! - e.radius!) < 1e-4);
}

const num = (x: number) => String(Math.round(x * 10) / 10);
// What a chip says: "Edge 40 mm", "Hole Ø7.2". `hole`: when it's known to be one.
export function sizeText(sig: AnchorSig, kind: AnchorKind, hole = false): string {
  if (kind === "point") return "Corner";
  const r = sig.r ?? 0;
  if (hole) return `Hole Ø${num(2 * r)}`;
  if (kind === "face") return sig.k === "cylinder" ? `Round face Ø${num(2 * r)}` : sig.k === "plane" ? "Flat face" : "Face";
  const whole = Math.abs((sig.s ?? 0) - 2 * Math.PI * r) < 0.1;
  return sig.k === "circle" ? (whole ? `Edge Ø${num(2 * r)}` : `Edge R${num(r)}`) : `Edge ${num(sig.s ?? 0)} mm`;
}
