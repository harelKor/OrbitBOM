// Onshape-style measuring on picked faces, edges and points (Harel, 2026-11-09). One pick shows
// its own size (area, diameter, length, coordinates); two show the minimum distance between them
// with its X / Y / Z, the maximum distance, the exact distance between parallel faces, the angle, and the distance
// between hole centres. Everything is in the assembly's frame (Onshape's, Z up), metres in, mm out.
import { cross, dist, dot, len, norm, type Edge, type Face, type V3 } from "./topology";

// A column-major 4×4 (three.js Matrix4.elements): part frame → assembly frame.
export type M4 = ArrayLike<number>;
const at = (m: M4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
const turn = (m: M4, v: V3): V3 => norm([m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]]);

export type Picked =
  | { type: "face"; face: Face; tris: [V3, V3, V3][]; name: string }
  | { type: "edge"; edge: Edge; name: string }
  | { type: "point"; p: V3; name: string };

// A face, edge or corner of one placed part, moved into the assembly's frame.
export function placeFace(face: Face, pos: ArrayLike<number>, idx: ArrayLike<number>, m: M4, name: string): Picked {
  const P = (v: number): V3 => at(m, [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]);
  const tris = face.tris.map((t) => [P(idx[t * 3]), P(idx[t * 3 + 1]), P(idx[t * 3 + 2])] as [V3, V3, V3]);
  const placed: Face = { ...face, normal: face.normal && turn(m, face.normal), axis: face.axis && turn(m, face.axis), point: face.point && at(m, face.point) };
  return { type: "face", face: placed, tris, name };
}
export function placeEdge(edge: Edge, m: M4, name: string): Picked {
  return {
    type: "edge",
    name,
    edge: { ...edge, points: edge.points.map((p) => at(m, p)), dir: edge.dir && turn(m, edge.dir), center: edge.center && at(m, edge.center), normal: edge.normal && turn(m, edge.normal) },
  };
}
export function placePoint(p: V3, m: M4, name: string): Picked {
  return { type: "point", p: at(m, p), name };
}

// A row keeps its number (metres, or m² when `dim` is 2) so the page can show it in mm or inches
// (S9, Onshape's units setting); `value` is the mm text, `approx` the "≈" of a tessellated value.
export type Row = { label: string; value: string; n?: number; dim?: 1 | 2; approx?: boolean };
export type Units = "mm" | "in";
const IN = 0.0254;
export function formatLength(m: number, units: Units = "mm", dim: 1 | 2 = 1) {
  if (units === "in") return dim === 2 ? `${(m / (IN * IN)).toFixed(3)} in²` : `${(m / IN).toFixed(3)} in`;
  return dim === 2 ? `${(m * 1e6).toFixed(2)} mm²` : `${(m * 1000).toFixed(2)} mm`;
}
// A row's value in the chosen units (rows without a number, like the angle, as they are).
export const formatRow = (r: Row, units: Units) => (r.n === undefined ? r.value : `${r.approx ? "≈ " : ""}${formatLength(r.n, units, r.dim)}`);
const lenRow = (label: string, m: number, approx = false): Row => ({ label, value: `${approx ? "≈ " : ""}${formatLength(m)}`, n: m, dim: 1, approx });
const areaRow = (label: string, a: number, approx = false): Row => ({ label, value: `${approx ? "≈ " : ""}${formatLength(a, "mm", 2)}`, n: a, dim: 2, approx });
const deg = (r: number) => `${((r * 180) / Math.PI).toFixed(2)}°`;

// ---------- Closest points ----------

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addk = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

function onSegment(p: V3, a: V3, b: V3): V3 {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  return l2 ? addk(a, ab, clamp01(dot(sub(p, a), ab) / l2)) : a;
}

// The point of triangle abc nearest p (Ericson, Real-Time Collision Detection 5.1.5).
function onTriangle(p: V3, a: V3, b: V3, c: V3): V3 {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b);
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return addk(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c);
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return addk(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return addk(b, sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6)));
  const denom = 1 / (va + vb + vc);
  return addk(addk(a, ab, vb * denom), ac, vc * denom);
}

// The closest points of segments p1q1 and p2q2 (Ericson 5.1.9).
function segSeg(p1: V3, q1: V3, p2: V3, q2: V3): [V3, V3] {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s = 0, t = 0;
  if (a <= 1e-18 && e <= 1e-18) return [p1, p2];
  if (a <= 1e-18) t = clamp01(f / e);
  else {
    const c = dot(d1, r);
    if (e <= 1e-18) s = clamp01(-c / a);
    else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den !== 0 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) [t, s] = [0, clamp01(-c / a)];
      else if (t > 1) [t, s] = [1, clamp01((b - c) / a)];
    }
  }
  return [addk(p1, d1, s), addk(p2, d2, t)];
}

// A face, edge or point as its triangles, straight pieces or itself: lists of 3, 2 or 1 corners.
type Piece = V3[];
function piecesOf(x: Picked): Piece[] {
  if (x.type === "point") return [[x.p]];
  if (x.type === "face") return x.tris;
  const p = x.edge.points;
  if (p.length < 2) return [p];
  const out: Piece[] = p.slice(1).map((q, i) => [p[i], q]);
  if (x.edge.closed && p.length > 2) out.push([p[p.length - 1], p[0]]);
  return out;
}

const onPiece = (p: V3, q: Piece): V3 => (q.length === 3 ? onTriangle(p, q[0], q[1], q[2]) : q.length === 2 ? onSegment(p, q[0], q[1]) : q[0]);
const sidesOf = (p: Piece): [V3, V3][] => (p.length === 3 ? [[p[0], p[1]], [p[1], p[2]], [p[2], p[0]]] : p.length === 2 ? [[p[0], p[1]]] : []);

// Where segment ab goes through triangle t, or null.
function pierce(a: V3, b: V3, t: Piece): V3 | null {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0]));
  const da = dot(n, sub(a, t[0])), db = dot(n, sub(b, t[0]));
  if (da * db > 0 || da === db) return null; // one side, or flat along it (its corners and sides say then)
  const p = addk(a, sub(b, a), da / (da - db));
  for (let i = 0; i < 3; i++) if (dot(n, cross(sub(t[(i + 1) % 3], t[i]), sub(p, t[i]))) < 0) return null;
  return p;
}

type Found = { d: number; a: V3; b: V3 };
// Two pieces' closest points: a corner of one against the other, or side against side, or 0 where
// a side of one goes through the other.
function pieceGap(P: Piece, Q: Piece, found: Found) {
  const take = (a: V3, b: V3) => {
    const d = dist(a, b);
    if (d < found.d) Object.assign(found, { d, a, b });
  };
  for (const p of P) take(p, onPiece(p, Q));
  for (const q of Q) take(onPiece(q, P), q);
  const S = sidesOf(P), T = sidesOf(Q);
  for (const s of S) for (const t of T) take(...segSeg(s[0], s[1], t[0], t[1]));
  const through = (sides: [V3, V3][], tri: Piece) => {
    if (tri.length === 3) for (const [a, b] of sides) {
      const x = pierce(a, b, tri);
      if (x) take(x, x);
    }
  };
  through(S, Q);
  through(T, P);
}

type Box = [number, number, number, number, number, number];
const boxOf = (points: V3[]): Box => {
  const b: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of points) for (let k = 0; k < 3; k++) {
    if (p[k] < b[k]) b[k] = p[k];
    if (p[k] > b[k + 3]) b[k + 3] = p[k];
  }
  return b;
};
const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(0, a[0] - b[3], b[0] - a[3]), Math.max(0, a[1] - b[4], b[1] - a[4]), Math.max(0, a[2] - b[5], b[2] - a[5]));

// The exact closest points of two picks. Pieces go in runs of 24 with a box round each run and
// each piece, so big faces compare only what could still be closer than the best so far.
export function closest(x: Picked, y: Picked): Found {
  const runs = (pieces: Piece[]) => {
    const out: { box: Box; pieces: { p: Piece; box: Box }[] }[] = [];
    for (let i = 0; i < pieces.length; i += 24) {
      const part = pieces.slice(i, i + 24);
      out.push({ box: boxOf(part.flat()), pieces: part.map((p) => ({ p, box: boxOf(p) })) });
    }
    return out;
  };
  const A = runs(piecesOf(x)), B = runs(piecesOf(y));
  const found: Found = { d: Infinity, a: A[0].pieces[0].p[0], b: B[0].pieces[0].p[0] };
  const pairs = A.flatMap((r) => B.map((s) => ({ r, s, d: boxGap(r.box, s.box) }))).sort((p, q) => p.d - q.d);
  for (const { r, s, d } of pairs) {
    if (d >= found.d) break;
    for (const p of r.pieces) {
      if (boxGap(p.box, s.box) >= found.d) continue;
      for (const q of s.pieces) if (boxGap(p.box, q.box) < found.d) pieceGap(p.p, q.p, found);
    }
    if (found.d === 0) break;
  }
  return found;
}

const cornersOf = (x: Picked): V3[] => {
  if (x.type === "point") return [x.p];
  if (x.type === "edge") return x.edge.points;
  const seen = new Map<string, V3>();
  for (const t of x.tris) for (const v of t) seen.set(v.join(","), v);
  return [...seen.values()];
};

// The farthest pair, one point on each, like Onshape's maximum distance. Faces and edges are
// flat triangles and straight pieces, so the farthest pair is always two of their corners: only
// the corners are compared (thinned on huge faces, which then makes it approximate).
export function farthest(x: Picked, y: Picked): { d: number; a: V3; b: V3; thinned: boolean } {
  const A = cornersOf(x), B = cornersOf(y);
  const step = Math.max(1, Math.ceil(Math.sqrt((A.length * B.length) / 1.5e6)));
  const found = { d: -1, a: A[0], b: B[0], thinned: step > 1 };
  for (let i = 0; i < A.length; i += step)
    for (let j = 0; j < B.length; j += step) {
      const d = dist(A[i], B[j]);
      if (d > found.d) Object.assign(found, { d, a: A[i], b: B[j] });
    }
  return found;
}

// ---------- What a pick says ----------

const dirOf = (x: Picked): V3 | null =>
  x.type === "face" ? (x.face.normal ?? x.face.axis ?? null) : x.type === "edge" ? (x.edge.dir ?? x.edge.normal ?? null) : null;
// Flat things (a flat face, a circle) point the way they face; the rest along themselves.
const facesOut = (x: Picked) => (x.type === "face" ? !!x.face.normal : x.type === "edge" && !x.edge.dir);
const centreOf = (x: Picked): { c: V3; axis?: V3 } | null =>
  x.type === "face" && x.face.kind === "cylinder" ? { c: x.face.point!, axis: x.face.axis } : x.type === "edge" && x.edge.kind === "circle" ? { c: x.edge.center!, axis: x.edge.normal } : null;

export function describe(x: Picked): Row[] {
  if (x.type === "point") return [lenRow("X", x.p[0]), lenRow("Y", x.p[1]), lenRow("Z", x.p[2])];
  if (x.type === "edge") {
    const e = x.edge;
    if (e.kind === "circle") {
      const rows = [lenRow("Diameter", e.radius! * 2), lenRow("Radius", e.radius!)];
      return e.closed ? rows : [...rows, lenRow("Arc length", e.length)];
    }
    return [lenRow("Length", e.length, e.kind !== "line")];
  }
  const f = x.face;
  if (f.kind === "cylinder") return [lenRow("Diameter", f.radius! * 2), lenRow("Radius", f.radius!), areaRow("Area", f.area, true)];
  return [areaRow("Area", f.area, f.kind !== "plane")];
}

export function measure(picks: Picked[]): { rows: Row[]; line: [V3, V3] | null } {
  if (picks.length === 1) return { rows: describe(picks[0]), line: null };
  if (picks.length !== 2) return { rows: [], line: null };
  const [x, y] = picks;
  const rows: Row[] = [];
  const c = closest(x, y);
  const exact = (x.type === "point" || (x.type === "face" && x.face.kind === "plane")) && (y.type === "point" || (y.type === "face" && y.face.kind === "plane"));
  rows.push(lenRow("Minimum distance", c.d, !exact));
  rows.push(lenRow("ΔX", Math.abs(c.b[0] - c.a[0])), lenRow("ΔY", Math.abs(c.b[1] - c.a[1])), lenRow("ΔZ", Math.abs(c.b[2] - c.a[2])));
  // Maximum distance, where it differs from the minimum (two points have one distance). Exact on
  // corners, flat faces and straight edges; round ones are their tessellation (≈).
  if (x.type !== "point" || y.type !== "point") {
    const f = farthest(x, y);
    const straight = (p: Picked) => p.type === "point" || (p.type === "face" && p.face.kind === "plane") || (p.type === "edge" && p.edge.kind === "line");
    rows.push(lenRow("Maximum distance", f.d, !(straight(x) && straight(y) && !f.thinned)));
  }
  // Parallel flat faces: the distance between their planes, exactly.
  if (x.type === "face" && y.type === "face" && x.face.kind === "plane" && y.face.kind === "plane" && Math.abs(dot(x.face.normal!, y.face.normal!)) > 0.99999) {
    rows.splice(1, 0, lenRow("Normal distance", Math.abs(dot(x.face.normal!, [y.face.point![0] - x.face.point![0], y.face.point![1] - x.face.point![1], y.face.point![2] - x.face.point![2]]))));
  }
  // Two holes, shafts or round edges: between their centres (their axes when parallel).
  const cx = centreOf(x), cy = centreOf(y);
  if (cx && cy) {
    let d = dist(cx.c, cy.c);
    if (cx.axis && cy.axis && Math.abs(dot(cx.axis, cy.axis)) > 0.99999 && (x.type === "face" || y.type === "face")) d = len(cross([cy.c[0] - cx.c[0], cy.c[1] - cx.c[1], cy.c[2] - cx.c[2]], cx.axis));
    rows.splice(1, 0, lenRow("Centre distance", d));
  }
  // The angle between them. A line or an axis against a flat face is measured from the face, not
  // from the way it points: square to it is 90°, lying along it 0°.
  const dx = dirOf(x), dy = dirOf(y);
  if (dx && dy) {
    const between = Math.acos(Math.min(1, Math.abs(dot(dx, dy))));
    const a = facesOut(x) === facesOut(y) ? between : Math.PI / 2 - between;
    rows.push({ label: "Angle", value: a < 1e-4 ? "0° (parallel)" : deg(a) });
  }
  return { rows, line: c.d > 0 ? [c.a, c.b] : null };
}
