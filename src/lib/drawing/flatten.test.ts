import { ShapeUtils, Vector2 } from "three";
import { expect, it } from "vitest";
import { isRough, loopEntities, writeDxf } from "./dxf";
import { pocketPlate } from "./fixtures/pocketPlate";
import { flattenMesh, mul4, rotateZ4, signedArea, translate4, type P2, type P3 } from "./flatten";

// A synthetic 120 × 50 × 6 plate with a Ø10 hole at (30, 25): through, or a 3 mm deep pocket
// from the top. Facets are wound outward, as Onshape's are.
function plate(pocket: boolean) {
  const pts: P3[] = [];
  const idx: number[] = [];
  const add = (a: P3, b: P3, c: P3, want: P3) => {
    const n = cross(sub(b, a), sub(c, a));
    const tri = n[0] * want[0] + n[1] * want[1] + n[2] * want[2] > 0 ? [a, b, c] : [a, c, b];
    for (const p of tri) idx.push(pts.push(p) - 1);
  };
  const [W, H, T, cx, cy, r] = [120, 50, 6, 30, 25, 5];
  const corners = [Math.atan2(-cy, -cx), Math.atan2(-cy, W - cx), Math.atan2(H - cy, W - cx), Math.atan2(H - cy, -cx)];
  const angles = [...Array.from({ length: 24 }, (_, k) => -Math.PI + (k * 2 * Math.PI) / 24), ...corners].sort((a, b) => a - b);
  const ray = (t: number): P2 => {
    const [dx, dy] = [Math.cos(t), Math.sin(t)];
    const s = Math.min(dx > 0 ? (W - cx) / dx : dx < 0 ? -cx / dx : Infinity, dy > 0 ? (H - cy) / dy : dy < 0 ? -cy / dy : Infinity);
    return [cx + dx * s, cy + dy * s];
  };
  const outer = angles.map(ray);
  const hole = angles.map((t): P2 => [cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  const m = angles.length;
  const at = (p: P2, z: number): P3 => [p[0], p[1], z];
  for (let k = 0; k < m; k++) {
    const k1 = (k + 1) % m;
    for (const [z, want] of [[0, [0, 0, -1]], [T, [0, 0, 1]]] as const) {
      add(at(outer[k], z), at(outer[k1], z), at(hole[k1], z), want as P3);
      add(at(outer[k], z), at(hole[k1], z), at(hole[k], z), want as P3);
    }
    const out: P3 = [outer[k][0] - cx, outer[k][1] - cy, 0];
    add(at(outer[k], 0), at(outer[k1], 0), at(outer[k1], T), out);
    add(at(outer[k], 0), at(outer[k1], T), at(outer[k], T), out);
    const inward: P3 = [cx - hole[k][0], cy - hole[k][1], 0];
    const z0 = pocket ? T / 2 : 0;
    add(at(hole[k], z0), at(hole[k1], z0), at(hole[k1], T), inward);
    add(at(hole[k], z0), at(hole[k1], T), at(hole[k], T), inward);
    if (pocket) {
      add(at([cx, cy], 0), at(hole[k], 0), at(hole[k1], 0), [0, 0, -1]); // back face under the pocket
      add(at([cx, cy], T / 2), at(hole[k], T / 2), at(hole[k1], T / 2), [0, 0, 1]); // its floor
    }
  }
  return { pts, idx };
}
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Tilted at an odd angle in the robot, optionally upside down, then in metres like the .obm file.
function tilt(pts: P3[], idx: number[], upsideDown: boolean) {
  const rot = mul4(translate4(212, -80, 431), mul4(rotX(37), mul4(rotateZ4(23), upsideDown ? rotX(180) : rotX(0))));
  const moved = pts.map((p) => apply(rot, p));
  return { positions: Float32Array.from(moved.flat().map((x) => x / 1000)), indices: Uint32Array.from(idx), moved };
}
function rotX(deg: number) {
  const r = (deg * Math.PI) / 180;
  return [1, 0, 0, 0, 0, Math.cos(r), -Math.sin(r), 0, 0, Math.sin(r), Math.cos(r), 0, 0, 0, 0, 1];
}
const apply = (m: number[], p: P3): P3 => [0, 1, 2].map((r) => m[r * 4] * p[0] + m[r * 4 + 1] * p[1] + m[r * 4 + 2] * p[2] + m[r * 4 + 3]) as P3;
const det3 = (m: number[]) =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

it("lays a tilted through-hole plate flat and writes its hole as a circle", () => {
  const { pts, idx } = plate(false);
  const { positions, indices, moved } = tilt(pts, idx, false);
  const flat = flattenMesh(positions, indices)!;
  expect(flat.thickness).toBeCloseTo(6, 2);
  expect(flat.size[0]).toBeCloseTo(120, 2);
  expect(flat.size[1]).toBeCloseTo(50, 2);
  expect(det3(flat.matrix)).toBeCloseTo(1, 6);
  for (const p of moved) {
    const q = apply(flat.matrix, p);
    expect(q[2]).toBeGreaterThan(-0.01);
    expect(q[2]).toBeLessThan(6.01);
  }
  expect(flat.loops.map((l) => l.hole)).toEqual([false, true]);
  const entities = flat.loops.flatMap((l) => loopEntities(l.pts));
  const circles = entities.filter((e) => e.type === "circle");
  expect(circles).toHaveLength(1);
  expect(circles[0].type === "circle" && circles[0].r).toBeCloseTo(5, 2);
  expect(entities.filter((e) => e.type === "line")).toHaveLength(4);
  const dxf = writeDxf(flat.loops.map((l) => l.pts));
  expect(dxf).toContain("AC1009");
  expect(dxf.trim().endsWith("EOF")).toBe(true);
});

it("turns an upside-down pocketed plate so the pocket faces up, never mirrored", () => {
  const { pts, idx } = plate(true);
  const { positions, indices, moved } = tilt(pts, idx, true);
  const flat = flattenMesh(positions, indices)!;
  expect(det3(flat.matrix)).toBeCloseTo(1, 6);
  // The pocket floor (originally z = 3 under the top) lands at z = 3 above the back face.
  const floor = apply(flat.matrix, moved[pts.findIndex((p) => p[0] === 30 && p[1] === 25 && p[2] === 3)]);
  expect(floor[2]).toBeCloseTo(3, 2);
  const back = apply(flat.matrix, moved[pts.findIndex((p) => p[0] === 30 && p[1] === 25 && p[2] === 0)]);
  expect(back[2]).toBeCloseTo(0, 2);
  // Only the outline is cut; the pocket isn't.
  expect(flat.loops).toHaveLength(1);
});

// The holes a flat DXF cuts, by diameter.
const cuts = (f: ReturnType<typeof flattenMesh>) => f!.loops.filter((l) => l.hole).map((l) => Math.round(20 * Math.sqrt(Math.abs(signedArea(l.pts)) / Math.PI)) / 10).sort((a, b) => a - b);

it("cuts a countersunk hole at its drill size, whichever side is up, or both", () => {
  // 100 × 40 × 4 with three Ø5.2 holes: countersunk to Ø10 from the top, the bottom, and both.
  const pts: P3[] = [];
  const idx: number[] = [];
  const add = (...ps: P3[]) => ps.forEach((p) => idx.push(pts.push(p) - 1));
  const N = 48;
  const ring = (x: number, d: number): P2[] => Array.from({ length: N }, (_, i) => [x + (d / 2) * Math.cos((2 * Math.PI * i) / N), 20 + (d / 2) * Math.sin((2 * Math.PI * i) / N)]);
  const outer: P2[] = [[0, 0], [100, 0], [100, 40], [0, 40]];
  // Each hole's diameter at each height, bottom to top.
  const holes: [number, [number, number][]][] = [
    [20, [[0, 5.2], [1.6, 5.2], [4, 10]]],
    [50, [[0, 10], [2.4, 5.2], [4, 5.2]]],
    [80, [[0, 8], [1.4, 5.2], [2.6, 5.2], [4, 8]]],
  ];
  const cap = (z: number, up: boolean) => {
    const rims = holes.map(([x, l]) => ring(x, l.find((s) => s[0] === z)![1]));
    const all = [outer, ...rims].flat();
    for (const t of ShapeUtils.triangulateShape(outer.map((p) => new Vector2(...p)), rims.map((r) => r.map((p) => new Vector2(...p))))) {
      const [p, q, r] = t.map((i) => all[i]);
      const ccw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      add([...p, z], ...((ccw === up ? [[...q, z], [...r, z]] : [[...r, z], [...q, z]]) as P3[]));
    }
  };
  const band = (a: P2[], z0: number, b: P2[], z1: number, out: boolean) =>
    a.forEach((p, i) => {
      const j = (i + 1) % a.length;
      const [q, r, s]: P3[] = [[...a[j], z0], [...b[j], z1], [...b[i], z1]];
      add([...p, z0], ...(out ? [q, r] : [r, q]));
      add([...p, z0], ...(out ? [r, s] : [s, r]));
    });
  cap(0, false);
  cap(4, true);
  band(outer, 0, outer, 4, true);
  for (const [x, l] of holes) for (let k = 0; k + 1 < l.length; k++) band(ring(x, l[k][1]), l[k][0], ring(x, l[k + 1][1]), l[k + 1][0], false);
  for (const over of [false, true]) {
    const { positions, indices } = tilt(pts, idx, over);
    expect(cuts(flattenMesh(positions, indices))).toEqual([5.2, 5.2, 5.2]);
  }
  // As many corners in a hole as a detailed print has: more than one call takes as arguments (2027-01-01).
  const { positions, indices } = tilt(pts, idx, false);
  const at = 3 * pts.findIndex((p) => Math.abs(p[0] - 82.6) < 1e-9 && p[2] === 1.4);
  const many = new Float32Array(positions.length + 3 * 150_000);
  many.set(positions);
  for (let i = positions.length; i < many.length; i++) many[i] = positions[at + (i % 3)];
  expect(cuts(flattenMesh(many, indices))).toEqual([5.2, 5.2, 5.2]);
});

it("leaves out a seat that doesn't go through", () => {
  const { mesh } = pocketPlate();
  // Its bearing hole, the two M5 holes in the pocket's floor and the two beside it; not the Ø16.1 seat.
  const got = cuts(flattenMesh(mesh.positions, mesh.indices));
  expect(got).toHaveLength(5);
  expect(got.some((d) => Math.abs(d - 16.1) < 0.4)).toBe(false);
});

it("fits arcs to a rounded corner", () => {
  const loop: P2[] = [[0, 0], [100, 0]];
  for (let k = 0; k <= 9; k++) {
    const t = (k * Math.PI) / 18; // 0..90° in 10° steps, radius 10 around (100, 10)
    loop.push([100 + 10 * Math.sin(t), 10 - 10 * Math.cos(t)]);
  }
  loop.push([110, 50], [0, 50]);
  const entities = loopEntities(loop);
  const arcs = entities.filter((e) => e.type === "arc");
  expect(arcs).toHaveLength(1);
  expect(arcs[0].type === "arc" && arcs[0].r).toBeCloseTo(10, 3);
  expect(entities.filter((e) => e.type === "line")).toHaveLength(4);
});

it("keeps every hole of a plate however it's tilted", () => {
  // Rows of holes give long thin facets, whose normals are mostly rounding once the plate is tilted.
  const [W, H, T] = [400, 60, 6];
  const holes = Array.from({ length: 40 }, (_, i): P2 => [12 + 9.6 * i, i % 2 ? 8 : 52]);
  const outer: P2[] = [[0, 0], [W, 0], [W, H], [0, H]];
  const rims = holes.map((c) => Array.from({ length: 18 }, (_, k): P2 => [c[0] + 2.5 * Math.cos((k * Math.PI) / 9), c[1] + 2.5 * Math.sin((k * Math.PI) / 9)]));
  const flat2 = [outer, ...rims].flat();
  const pts: P3[] = [];
  const idx: number[] = [];
  const add = (...ps: P3[]) => ps.forEach((p) => idx.push(pts.push(p) - 1));
  for (const [a, b, c] of ShapeUtils.triangulateShape(outer.map((p) => new Vector2(...p)), rims.map((r) => r.map((p) => new Vector2(...p))))) {
    const [p, q, r] = [flat2[a], flat2[b], flat2[c]];
    const ccw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
    const [x, y] = ccw ? [q, r] : [r, q];
    add([...p, T], [...x, T], [...y, T]);
    add([...p, 0], [...y, 0], [...x, 0]);
  }
  const wall = (l: P2[], out: boolean) => l.forEach((p, i) => ((q) => (add([...p, 0], ...((out ? [[...q, 0], [...q, T]] : [[...q, T], [...q, 0]]) as P3[])), add([...p, 0], ...((out ? [[...q, T], [...p, T]] : [[...p, T], [...q, T]]) as P3[]))))(l[(i + 1) % l.length]));
  wall(outer, true);
  rims.forEach((r) => wall(r, false));
  const wrong: string[] = [];
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 60; k++) {
    const [x, y, z] = [random() * 360, random() * 360, random() * 360];
    const m = mul4(translate4(random() * 900 - 450, random() * 900 - 450, random() * 600), mul4(rotX(x), mul4(rotateZ4(z), rotX(y))));
    const out = flattenMesh(Float32Array.from(pts.flatMap((p) => apply(m, p)).map((v) => v / 1000)), Uint32Array.from(idx));
    const n = out?.loops.filter((l) => l.hole).length;
    if (n !== 40 || out!.loops.length !== 41 || Math.abs(out!.size[0] - W) > 0.01) wrong.push(`${k}: ${n} holes of ${out?.loops.length}`);
  }
  expect(wrong).toEqual([]);
});

// The 3D model's mesh is up to 0.5 mm off a curve (Harel, 2026-12-30: "make sure it's high / fine").
it("knows an outline the model's mesh only comes near", () => {
  const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): P2[] =>
    Array.from({ length: n + 1 }, (_, k) => ((a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)])(((from + ((to - from) * k) / n) * Math.PI) / 180));
  const box: P2[] = [[0, 0], [100, 0], [100, 60], [0, 60]];
  const round = [...arc(94, 6, 6, -90, 0, 5), ...arc(94, 54, 6, 0, 90, 5), ...arc(6, 54, 6, 90, 180, 5), ...arc(6, 6, 6, 180, 270, 5)];
  const hole = arc(50, 30, 4, 360, 0, 18).slice(1);
  // Lines, circles and fillets come back exact, and so does a chamfered corner.
  expect(isRough([box, hole])).toBe(false);
  expect(isRough([round, hole])).toBe(false);
  expect(isRough([[[0, 0], [90, 0], [100, 10], [100, 60], [0, 60]]])).toBe(false);
  // A shallow arc in two sides, and an ellipse.
  const shallow: P2[] = [[0, 0], [100, 0], ...arc(50, 60 - 200, Math.hypot(50, 200), 76, 104, 2).filter((p) => p[1] > 1)];
  expect(isRough([shallow])).toBe(true);
  const ellipse = (n: number) => Array.from({ length: n }, (_, k): P2 => [40 * Math.cos((2 * Math.PI * k) / n), 22 * Math.sin((2 * Math.PI * k) / n)]);
  expect(isRough([box, ellipse(20).reverse()])).toBe(true);
  // From a mesh within 0.01 mm, what is written stays within 0.03 mm of the ellipse.
  const at = loopEntities(ellipse(280)).flatMap((e): P2[] => {
    if (e.type === "circle") return [];
    if (e.type === "line") return [e.a, [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2]];
    const sweep = (((e.end - e.start) % 360) + 360) % 360;
    return arc(e.c[0], e.c[1], e.r, e.start, e.start + sweep, 20);
  });
  expect(at.length).toBeGreaterThan(20);
  // Off the ellipse along its slope: |f| / |grad f|.
  const off = at.map(([x, y]) => Math.abs((x / 40) ** 2 + (y / 22) ** 2 - 1) / Math.hypot((2 * x) / 1600, (2 * y) / 484));
  expect(Math.max(...off)).toBeLessThan(0.03);
});

it("needs no finer mesh for a real plate of the team's", () => {
  const flat = ((m) => flattenMesh(m.positions, m.indices)!)(pocketPlate().mesh);
  expect(isRough(flat.loops.map((l) => l.pts))).toBe(false);
});

it("finds a shallow arc wherever its loop begins", () => {
  // Two lines' worth of slot with a big arc of three sides, longer than any other side.
  const on = (cx: number, cy: number, r: number, deg: number): P2 => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  const loop: P2[] = [on(0, 0, 70, 82), on(0, 0, 70, 87), on(0, 0, 70, 92), on(0, 0, 70, 97), [-9, 65], [-4, 62], [3, 61], [8, 64]];
  for (let k = 0; k < loop.length; k++) {
    const arcs = loopEntities([...loop.slice(k), ...loop.slice(0, k)]).filter((e) => e.type === "arc");
    expect(arcs.some((a) => a.type === "arc" && Math.abs(a.r - 70) < 0.01)).toBe(true);
  }
});
