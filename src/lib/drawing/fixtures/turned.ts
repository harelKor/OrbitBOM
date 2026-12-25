// Made-up parts for the tests (Harel, 2026-12-23): round stock with turned steps and a bore, a hex
// shaft with turned ends, and a gear with a bore. Geometry and mesh as Onshape would send them.
import { ShapeUtils, Vector2 } from "three";
import type { Body, Face, V3 } from "../brep";

type P2 = [number, number];
type Made = { body: Body; mesh: { positions: Float32Array; indices: Uint32Array } };
const N = 48;
const ring = (r: number, n = N, turn = 0): P2[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n + turn), r * Math.sin((2 * Math.PI * i) / n + turn)]);
const area = (ps: P2[]) => Math.abs(ps.reduce((t, p, i) => t + p[0] * ps[(i + 1) % ps.length][1] - ps[(i + 1) % ps.length][0] * p[1], 0) / 2);

// Slices along x, each a round (`d`), a hex (`hex`, across flats) or any outline, with one bore through.
type Slice = { len: number; d?: number; hex?: number; outline?: P2[] };
export function sliced(slices: Slice[], bore?: number): Made {
  const faces: Face[] = [];
  const edges: V3[][] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const put = (p: P2, x: number): V3 => [x, p[0], p[1]];
  const outlineOf = (s: Slice): P2[] => s.outline ?? (s.hex ? ring(s.hex / Math.sqrt(3), 6) : ring(s.d! / 2));
  const close = (ps: P2[], x: number) => [...ps, ps[0]].map((p) => put(p, x));
  const tri = (a: V3, b: V3, c: V3) => {
    const at = positions.length / 3;
    for (const p of [a, b, c]) positions.push(p[0] / 1000, p[1] / 1000, p[2] / 1000);
    indices.push(at, at + 1, at + 2);
  };
  const wall = (ps: P2[], x0: number, x1: number, out: boolean) =>
    ps.forEach((p, i) => {
      const q = ps[(i + 1) % ps.length];
      const [a, b, c, d] = [put(p, x0), put(q, x0), put(q, x1), put(p, x1)];
      tri(a, out ? b : c, out ? c : b);
      tri(a, out ? c : d, out ? d : c);
    });
  // A flat face across the axis: `outer` with `inner` cut out, looking along +x or -x.
  const cap = (id: string, outer: P2[], inner: P2[] | null, x: number, plus: boolean) => {
    const v = (l: P2[]) => l.map((p) => new Vector2(...p));
    const all = [...outer, ...(inner ?? [])];
    for (const [a, b, c] of ShapeUtils.triangulateShape(v(outer), inner ? [v(inner)] : [])) {
      const ps = [all[a], all[b], all[c]];
      const ccw = (ps[1][0] - ps[0][0]) * (ps[2][1] - ps[0][1]) - (ps[1][1] - ps[0][1]) * (ps[2][0] - ps[0][0]) > 0;
      const [p, q, r] = (ccw === plus ? ps : [ps[0], ps[2], ps[1]]).map((k) => put(k, x));
      tri(p, q, r);
    }
    faces.push({ id, type: "PLANE", area: area(outer) - (inner ? area(inner) : 0), concave: false, dir: [1, 0, 0], out: [plus ? 1 : -1, 0, 0], loops: inner ? 2 : 1, center: [x, 0, 0] });
  };
  const hole = bore ? ring(bore / 2) : null;
  let x = 0;
  slices.forEach((s, i) => {
    const ps = outlineOf(s);
    const [x0, x1] = [x, x + s.len];
    wall(ps, x0, x1, true);
    if (s.d) faces.push({ id: `round${i}`, type: "CYLINDER", area: Math.PI * s.d * s.len, concave: false, dir: [1, 0, 0], radius: s.d / 2, loops: 2, center: [(x0 + x1) / 2, 0, 0] });
    else
      ps.forEach((p, k) => {
        const q = ps[(k + 1) % ps.length];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const n: V3 = [0, (q[1] - p[1]) / l, -(q[0] - p[0]) / l];
        faces.push({ id: `flat${i}-${k}`, type: "PLANE", area: l * s.len, concave: false, dir: n, out: n, loops: 1, center: [(x0 + x1) / 2, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2] });
        edges.push([put(p, x0), put(p, x1)]);
      });
    for (const at of [x0, x1]) {
      if (s.d) edges.push(close(ps, at));
      else ps.forEach((p, k) => edges.push([put(p, at), put(ps[(k + 1) % ps.length], at)]));
    }
    // The faces at each end: what this slice shows beyond its neighbour.
    const [before, after] = [slices[i - 1], slices[i + 1]];
    const smaller = (o?: Slice) => (o ? (area(outlineOf(o)) < area(ps) ? outlineOf(o) : undefined) : hole);
    const [a, b] = [smaller(before), smaller(after)];
    if (a !== undefined) cap(`end${i}a`, ps, a, x0, false);
    if (b !== undefined) cap(`end${i}b`, ps, b, x1, true);
    x = x1;
  });
  if (hole) {
    wall(hole, 0, x, false);
    faces.push({ id: "bore", type: "CYLINDER", area: Math.PI * bore! * x, concave: true, dir: [1, 0, 0], radius: bore! / 2, loops: 2, center: [x / 2, 0, 0] });
    for (const at of [0, x]) edges.push(close(hole, at));
  }
  return { body: { id: "made", name: "Made", faces, edges }, mesh: { positions: new Float32Array(positions), indices: new Uint32Array(indices) } };
}

export const standoff = (length = 40, bore = 4.2) => sliced([{ len: length, d: 8 }], bore);
export const steppedShaft = () => sliced([{ len: 12, d: 8 }, { len: 60, hex: 12.7 }, { len: 6, d: 12 }, { len: 10, d: 8 }], 4.32);
export const steppedRound = () => sliced([{ len: 10, d: 12 }, { len: 25, d: 20 }, { len: 8, d: 10 }]);
export const gear = (teeth = 20) =>
  sliced([{ len: 15, outline: Array.from({ length: teeth * 4 }, (_, i): P2 => { const r = i % 4 < 2 ? 22 : 25; const a = (2 * Math.PI * i) / (teeth * 4); return [r * Math.cos(a), r * Math.sin(a)]; }) }], 16.1);

// A flanged hub (Harel, 2026-12-24): a Ø60 × 6 flange with four M5 holes on its bolt circle, a Ø30
// hub 24 long, a Ø16.1 seat 5 deep from the flange's end, a Ø10 bore right through and a Ø4.2 set
// screw through one wall of the hub. Geometry only.
export function hub(over: { hubD?: number; seat?: number; taps?: number } = {}): Body {
  const { hubD = 30, seat = 5, taps = 4 } = over;
  const L = 30;
  const circle = (c: V3, r: number, way: "x" | "z"): V3[] =>
    Array.from({ length: N + 1 }, (_, i) => {
      const [a, b] = [r * Math.cos((2 * Math.PI * i) / N), r * Math.sin((2 * Math.PI * i) / N)];
      return way === "x" ? [c[0], c[1] + a, c[2] + b] : [c[0] + a, c[1] + b, c[2]];
    });
  const round = (id: string, d: number, x0: number, x1: number, concave = false, y = 0, z = 0): Face => ({ id, type: "CYLINDER", area: Math.PI * d * (x1 - x0), concave, dir: [1, 0, 0], radius: d / 2, loops: 2, center: [(x0 + x1) / 2, y, z] });
  const flat = (id: string, x: number, outer: number, inner: number, out: 1 | -1, loops = 2): Face => ({ id, type: "PLANE", area: (Math.PI * (outer ** 2 - inner ** 2)) / 4, concave: false, dir: [1, 0, 0], out: [out, 0, 0], loops, center: [x, 0, 0] });
  const bolts = Array.from({ length: taps }, (_, i): P2 => [22 * Math.cos((2 * Math.PI * i) / taps + 0.4), 22 * Math.sin((2 * Math.PI * i) / taps + 0.4)]);
  return {
    id: "hub",
    name: "Hub",
    faces: [
      round("flange", 60, 0, 6),
      round("boss", hubD, 6, L),
      round("seat", 16.1, 0, seat, true),
      round("through", 10, seat, L, true),
      ...bolts.map(([y, z], i) => round(`bolt${i}`, 4.2, 0, 6, true, y, z)),
      { id: "screw", type: "CYLINDER", area: Math.PI * 4.2 * (hubD / 2 - 5), concave: true, dir: [0, 0, 1], radius: 2.1, loops: 2, center: [18, 0, (hubD / 2 + 5) / 2] },
      flat("bottom", 0, 60, 16.1, -1, 2 + taps),
      flat("step", 6, 60, hubD, 1, 2 + taps),
      flat("top", L, hubD, 10, 1),
      flat("seat-floor", seat, 16.1, 10, -1),
    ],
    edges: [
      ...[0, 6].flatMap((x) => [circle([x, 0, 0], 30, "x"), ...bolts.map(([y, z]) => circle([x, y, z], 2.1, "x"))]),
      ...[6, L].map((x) => circle([x, 0, 0], hubD / 2, "x")),
      ...[0, seat].map((x) => circle([x, 0, 0], 8.05, "x")),
      ...[seat, L].map((x) => circle([x, 0, 0], 5, "x")),
      ...[5, hubD / 2].map((z) => circle([18, 0, z], 2.1, "z")),
    ],
  };
}
// A shaft drilled from one end only, and one drilled from both with metal left between.
export function blindShaft(length = 60, depths: [number, number?] = [20]): Body {
  const { body } = standoff(length, 4.2);
  const faces = body.faces.filter((f) => f.id !== "bore");
  const edges = body.edges.filter((e) => Math.abs(Math.hypot(e[0][1], e[0][2]) - 2.1) > 0.01);
  const add = (id: string, x0: number, x1: number, floor: number) => {
    faces.push({ id, type: "CYLINDER", area: Math.PI * 4.2 * (x1 - x0), concave: true, dir: [1, 0, 0], radius: 2.1, loops: 2, center: [(x0 + x1) / 2, 0, 0] });
    faces.push({ id: `${id}-tip`, type: "CONE", area: 16, concave: true, dir: [1, 0, 0], loops: 1, center: [floor, 0, 0] });
    for (const x of [x0, x1]) edges.push([...ring(2.1), ring(2.1)[0]].map((p): V3 => [x, p[0], p[1]]));
  };
  add("left", 0, depths[0], depths[0] + 0.6);
  if (depths[1]) add("right", length - depths[1], length, length - depths[1] - 0.6);
  return { ...body, faces, edges };
}
