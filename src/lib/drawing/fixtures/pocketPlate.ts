// A made-up plate for the tests and /dev/drawing (Harel, 2026-12-23): 100 × 60 × 10 mm with a 60 × 40
// pocket 5 deep, a bearing hole and two M5 holes through the pocket's floor, two M5 holes beside it,
// and a bearing seat cut 6 deep from the back. Its geometry and its mesh, as Onshape would send them.
import { ShapeUtils, Vector2 } from "three";
import type { Body, Face, V3 } from "../brep";

type P2 = [number, number];
const N = 24;
const ring = (c: P2, r: number): P2[] => Array.from({ length: N }, (_, i) => [c[0] + r * Math.cos((2 * Math.PI * i) / N), c[1] + r * Math.sin((2 * Math.PI * i) / N)]);
const rect = (x0: number, y0: number, x1: number, y1: number): P2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

export const POCKET = { bearing: [50, 30] as P2, floor: [[30, 20], [70, 40]] as P2[], beside: [[10, 10], [90, 50]] as P2[], seat: [90, 14] as P2 };

export function pocketPlate(): { body: Body; mesh: { positions: Float32Array; indices: Uint32Array } } {
  const faces: Face[] = [];
  const edges: V3[][] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const at = (ps: P2[], z: number): V3[] => ps.map(([x, y]) => [x, y, z]);
  const area = (ps: P2[]) => Math.abs(ps.reduce((t, p, i) => t + p[0] * ps[(i + 1) % ps.length][1] - ps[(i + 1) % ps.length][0] * p[1], 0) / 2);
  const flat = (id: string, outline: P2[], holes: P2[][], z: number, up: boolean) => {
    const start = positions.length / 3;
    for (const p of [outline, ...holes].flat()) positions.push(p[0] / 1000, p[1] / 1000, z / 1000);
    const v = (l: P2[]) => l.map((p) => new Vector2(...p));
    for (const [a, b, c] of ShapeUtils.triangulateShape(v(outline), holes.map(v))) {
      const ps = [outline, ...holes].flat();
      const ccw = (ps[b][0] - ps[a][0]) * (ps[c][1] - ps[a][1]) - (ps[b][1] - ps[a][1]) * (ps[c][0] - ps[a][0]) > 0;
      indices.push(...(ccw === up ? [a, b, c] : [a, c, b]).map((k) => k + start));
    }
    const mid = (k: 0 | 1) => (Math.min(...outline.map((p) => p[k])) + Math.max(...outline.map((p) => p[k]))) / 2;
    faces.push({ id, type: "PLANE", area: area(outline) - holes.reduce((t, x) => t + area(x), 0), concave: false, dir: [0, 0, 1], out: [0, 0, up ? 1 : -1], loops: 1 + holes.length, center: [mid(0), mid(1), z] });
  };
  // Upright walls round an outline; `out`: the material is inside it.
  const wall = (outline: P2[], z0: number, z1: number, out: boolean) => {
    const start = positions.length / 3;
    for (const p of [...at(outline, z0), ...at(outline, z1)]) positions.push(p[0] / 1000, p[1] / 1000, p[2] / 1000);
    const n = outline.length;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [i, (i + 1) % n, ((i + 1) % n) + n, i + n];
      indices.push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]).map((k) => k + start));
    }
  };
  const box = (id: string, ps: P2[], z0: number, z1: number, out: boolean) => {
    wall(ps, z0, z1, out);
    ps.forEach((p, i) => {
      const q = ps[(i + 1) % 4];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n: V3 = [((q[1] - p[1]) / len) * (out ? 1 : -1), (-(q[0] - p[0]) / len) * (out ? 1 : -1), 0];
      faces.push({ id: `${id}${i}`, type: "PLANE", area: len * (z1 - z0), concave: false, dir: n, out: n, loops: 1, center: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (z0 + z1) / 2] });
      for (const z of [z0, z1]) edges.push([[...p, z], [...q, z]]);
      edges.push([[...p, z0], [...p, z1]]);
    });
  };
  const hole = (id: string, c: P2, r: number, z0: number, z1: number) => {
    wall(ring(c, r), z0, z1, false);
    faces.push({ id, type: "CYLINDER", area: 2 * Math.PI * r * (z1 - z0), concave: true, dir: [0, 0, 1], radius: r, loops: 2, center: [c[0], c[1], (z0 + z1) / 2] });
    for (const z of [z0, z1]) edges.push([...at(ring(c, r), z), [c[0] + r, c[1], z]]);
  };
  const [plate, pocket] = [rect(0, 0, 100, 60), rect(20, 10, 80, 50)];
  const m5 = 2.1;
  const inFloor = [ring(POCKET.bearing, 11.175), ...POCKET.floor.map((c) => ring(c, m5))];
  const beside = POCKET.beside.map((c) => ring(c, m5));
  flat("top", plate, [pocket, ...beside], 10, true);
  flat("floor", pocket, inFloor, 5, true);
  flat("bottom", plate, [...inFloor, ...beside, ring(POCKET.seat, 8.05)], 0, false);
  flat("seat-floor", ring(POCKET.seat, 8.05), [], 6, false);
  box("side", plate, 0, 10, true);
  box("wall", pocket, 5, 10, false);
  hole("bearing", POCKET.bearing, 11.175, 0, 5);
  POCKET.floor.forEach((c, i) => hole(`floor-m5-${i}`, c, m5, 0, 5));
  POCKET.beside.forEach((c, i) => hole(`m5-${i}`, c, m5, 0, 10));
  hole("seat", POCKET.seat, 8.05, 0, 6);
  return { body: { id: "pocket", name: "Pocket plate", faces, edges }, mesh: { positions: new Float32Array(positions), indices: new Uint32Array(indices) } };
}
