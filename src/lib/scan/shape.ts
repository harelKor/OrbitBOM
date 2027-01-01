// A part's 3D shape as Scan needs it: how it can lie on a table, how big it looks each way, and a light copy of its
// mesh to draw (fit.ts). Read once per shape in a CAD member's browser from the kept 3D model (components/viewer/
// partShapes.ts), no Onshape calls. What every phone gets is only the sizes (`index`); the meshes of the few shapes
// that could be it come after.
import { Vector3 } from "three";
import { ConvexHull } from "three/examples/jsm/math/ConvexHull.js";
import { areaOf, hull, smallestRect, type Pt } from "./maths";
import { MOST_POSES } from "./parts";

export type Vec3 = [number, number, number];
// How it lies: `down` is the way in the part that points at the table; a ≤ b the sides of the box round it seen from
// above, `h` its height, `area` what it covers. mm.
export type Pose = { down: Vec3; a: number; b: number; h: number; area: number };
export type LightMesh = { v: Float32Array; f: Uint16Array }; // mm; three numbers a corner, three corners a triangle
// `skin`: a few corners of the skin stretched round it, enough to say how big it looks from anywhere (fit.ts).
export type Shape = { size: number[]; poses: Pose[]; skin: Float32Array; mesh: LightMesh };

// Another way of reading one = a new SHAPE_READER (parts.ts).
const FINEST = 0.25; // mm: detail no photo shows
const STEPS = 280; // along its longest side
const MOST_TRIANGLES = 5000;
const LIKELY = 0.02; // of the likeliest way it lies

export function readShape(meshes: { positions: ArrayLike<number>; indices: ArrayLike<number> }[], scale = 1000): Shape | null {
  const mesh = lighten(meshes, scale);
  if (!mesh) return null;
  const points: Vector3[] = [];
  for (let i = 0; i < mesh.v.length; i += 3) points.push(new Vector3(mesh.v[i], mesh.v[i + 1], mesh.v[i + 2]));
  const round = new ConvexHull().setFromPoints(points);
  const poses = posesOf(mesh, round);
  if (!poses.length) return null;
  const flat = poses[0];
  return { size: [flat.b, flat.a, flat.h].sort((x, y) => y - x).map((x) => Math.round(x * 10) / 10), poses, skin: skinOf(round, flat.b), mesh };
}

function lighten(meshes: { positions: ArrayLike<number>; indices: ArrayLike<number> }[], scale: number): LightMesh | null {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions: p } of meshes)
    for (let i = 0; i < p.length; i++) {
      const x = p[i] * scale;
      if (x < lo[i % 3]) lo[i % 3] = x;
      if (x > hi[i % 3]) hi[i % 3] = x;
    }
  const long = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (!(long > 0.5) || long > 5000) return null;
  for (let cell = Math.max(FINEST, long / STEPS); ; cell *= 1.4) {
    // Corners within a cell become one, at the middle of the different ones in it (a lone corner stays where it is).
    const cells = new Map<number, { n: number; x: number; y: number; z: number; at: number; had: Set<string> }>();
    const f: number[] = [];
    const seen = new Set<string>();
    for (const { positions: p, indices } of meshes) {
      const own = new Int32Array(p.length / 3);
      for (let i = 0; i < own.length; i++) {
        const x = p[i * 3] * scale;
        const y = p[i * 3 + 1] * scale;
        const z = p[i * 3 + 2] * scale;
        const k = Math.round((x - lo[0]) / cell) + 2048 * (Math.round((y - lo[1]) / cell) + 2048 * Math.round((z - lo[2]) / cell));
        let c = cells.get(k);
        if (!c) cells.set(k, (c = { n: 0, x: 0, y: 0, z: 0, at: cells.size, had: new Set() }));
        const me = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
        if (!c.had.has(me)) {
          c.had.add(me);
          c.n++;
          c.x += x;
          c.y += y;
          c.z += z;
        }
        own[i] = c.at;
      }
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const t = [own[indices[i]], own[indices[i + 1]], own[indices[i + 2]]];
        if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
        const k = [...t].sort((a, b) => a - b).join();
        if (seen.has(k)) continue;
        seen.add(k);
        f.push(...t);
      }
    }
    if ((f.length / 3 > MOST_TRIANGLES || cells.size > 65_000) && cell < long / 40) continue;
    if (f.length < 12 || cells.size > 65_000) return null;
    const v = new Float32Array(cells.size * 3);
    for (const c of cells.values()) {
      v[c.at * 3] = c.x / c.n;
      v[c.at * 3 + 1] = c.y / c.n;
      v[c.at * 3 + 2] = c.z / c.n;
    }
    return { v, f: Uint16Array.from(f) };
  }
}

// Two ways across the table for a part lying with `down` at it: x, y and up make a right-handed frame.
export function frameOf(down: Vec3): { x: Vec3; y: Vec3; up: Vec3 } {
  const up: Vec3 = [-down[0], -down[1], -down[2]];
  const near: Vec3 = Math.abs(up[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const c = cross(near, up);
  const l = Math.hypot(...c);
  const x: Vec3 = [c[0] / l, c[1] / l, c[2] / l];
  return { x, y: cross(up, x), up };
}
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// The mesh as it lies: x, y round its middle from above, z from the table up. And the box round it there.
export type Laid = { v: Float32Array; f: Uint16Array; h: number; a: number; b: number; angle: number; cx: number; cy: number }; // cx, cy: its middle in frameOf's x and y
export function lay(mesh: LightMesh, down: Vec3): Laid {
  const { x, y, up } = frameOf(down);
  const n = mesh.v.length / 3;
  const v = new Float32Array(n * 3);
  let low = Infinity;
  let high = -Infinity;
  const flat: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py, pz] = [mesh.v[i * 3], mesh.v[i * 3 + 1], mesh.v[i * 3 + 2]];
    const u = px * x[0] + py * x[1] + pz * x[2];
    const w = px * y[0] + py * y[1] + pz * y[2];
    const z = px * up[0] + py * up[1] + pz * up[2];
    v[i * 3] = u;
    v[i * 3 + 1] = w;
    v[i * 3 + 2] = z;
    if (z < low) low = z;
    if (z > high) high = z;
    flat.push([u, w]);
  }
  const r = smallestRect(hull(flat));
  for (let i = 0; i < n; i++) {
    v[i * 3] -= r.cx;
    v[i * 3 + 1] -= r.cy;
    v[i * 3 + 2] -= low;
  }
  return { v, f: mesh.f, h: high - low, a: r.a, b: r.b, angle: r.angle, cx: r.cx, cy: r.cy };
}

// The ways it can lie without tipping over, the steadiest first: on each flat side of the skin stretched round it,
// with its weight over that side.
function posesOf(mesh: LightMesh, skin: ConvexHull): Pose[] {
  const { v, f } = mesh;
  let [vol, mx, my, mz] = [0, 0, 0, 0];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < v.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], v[i]);
    hi[i % 3] = Math.max(hi[i % 3], v[i]);
  }
  for (let i = 0; i < f.length; i += 3) {
    const [a, b, c] = [f[i] * 3, f[i + 1] * 3, f[i + 2] * 3];
    const t = v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) - v[a + 1] * (v[b] * v[c + 2] - v[b + 2] * v[c]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c]);
    vol += t;
    mx += t * (v[a] + v[b] + v[c]);
    my += t * (v[a + 1] + v[b + 1] + v[c + 1]);
    mz += t * (v[a + 2] + v[b + 2] + v[c + 2]);
  }
  let mid = [mx / (4 * vol), my / (4 * vol), mz / (4 * vol)];
  // A mesh with gaps gives a middle outside the part: the box's then.
  if (!mid.every((x, i) => x >= lo[i] && x <= hi[i])) mid = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2);

  const faces = skin.faces.map((q) => ({ n: q.normal, area: q.area, p: [q.edge.head().point, q.edge.next!.head().point, q.edge.next!.next!.head().point] })).sort((a, b) => b.area - a.area);
  const sides: { n: Vector3; p: Set<Vector3> }[] = [];
  for (const q of faces) {
    const side = sides.find((s) => s.n.dot(q.n) > 0.9995);
    if (side) q.p.forEach((p) => side.p.add(p));
    else if (sides.length < 120) sides.push({ n: q.n.clone(), p: new Set(q.p) });
  }
  const found: { pose: Pose; steady: number; laid: Laid; look: Uint8Array; middle: number }[] = [];
  const scored = sides.flatMap(({ n, p }) => {
    const down: Vec3 = [n.x, n.y, n.z];
    const { x, y } = frameOf(down);
    const flat = hull([...p].map((q): Pt => {
      const d = [q.x - mid[0], q.y - mid[1], q.z - mid[2]];
      return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]];
    }));
    if (flat.length < 3 || inside(flat) < 0.02) return [];
    const q = p.values().next().value!;
    const high = (q.x - mid[0]) * n.x + (q.y - mid[1]) * n.y + (q.z - mid[2]) * n.z;
    return [{ down, steady: areaOf(flat) / Math.max(1, high) ** 2 }];
  });
  // A round bar lies on any of its sides, each a narrow strip: together they count as one.
  scored.sort((a, b) => b.steady - a.steady);
  for (const { down, steady } of scored) {
    const laid = lay(mesh, down);
    const look = lookOf(laid);
    let covered = 0;
    for (const x of look) covered += x;
    let middle = 0;
    for (let i = 2; i < laid.v.length; i += 3) middle += laid.v[i];
    middle /= (laid.v.length / 3) * (laid.h || 1);
    const same = found.find((o) => Math.abs(o.laid.a - laid.a) < 0.02 * laid.b + 0.2 && Math.abs(o.laid.b - laid.b) < 0.02 * laid.b + 0.2 && Math.abs(o.laid.h - laid.h) < 0.03 * laid.h + 0.2 && Math.abs(o.middle - middle) < 0.04 && alike(o.look, look));
    if (same) {
      same.steady += steady;
      continue;
    }
    if (found.length >= 14) continue;
    const px = (laid.b * ROOM) / LOOK;
    const round = (x: number) => Math.round(x * 100) / 100;
    found.push({ laid, look, middle, steady, pose: { down: down.map((x) => Math.round(x * 1e5) / 1e5) as Vec3, a: round(laid.a), b: round(laid.b), h: round(laid.h), area: Math.round(covered * px * px * 10) / 10 } });
  }
  found.sort((a, b) => b.steady - a.steady);
  return found.filter((x, i) => i < MOST_POSES && x.steady >= found[0].steady * LIKELY).map((x) => x.pose);
}
// The corners that matter: the one furthest out in the direction the ones so far miss by most, until none is missed by
// more than a hair.
const MOST_CORNERS = 72;
const WAYS = 400;
function skinOf(round: ConvexHull, long: number): Float32Array {
  const corners = [...new Set(round.faces.flatMap((q) => [q.edge.head().point, q.edge.next!.head().point, q.edge.next!.next!.head().point]))];
  const ways = Array.from({ length: WAYS }, (_, i) => {
    const z = 1 - (2 * i + 1) / WAYS;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.399963;
    return [r * Math.cos(a), r * Math.sin(a), z];
  });
  const far = ways.map((d) => {
    let best = corners[0];
    let most = -Infinity;
    for (const c of corners) {
      const x = c.x * d[0] + c.y * d[1] + c.z * d[2];
      if (x > most) [most, best] = [x, c];
    }
    return { best, most, so: -Infinity };
  });
  const out: number[] = [];
  while (out.length < MOST_CORNERS * 3) {
    let worst = far[0];
    for (const f of far) if (f.most - f.so > worst.most - worst.so) worst = f;
    if (worst.most - worst.so < Math.max(0.05, 0.003 * long)) break;
    const c = worst.best;
    out.push(c.x, c.y, c.z);
    far.forEach((f, i) => (f.so = Math.max(f.so, c.x * ways[i][0] + c.y * ways[i][1] + c.z * ways[i][2])));
  }
  return Float32Array.from(out);
}
// How far (0, 0) is inside the outline; negative outside.
function inside(p: Pt[]): number {
  let least = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    least = Math.min(least, (a[0] * b[1] - a[1] * b[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1));
  }
  return least;
}

// Seen from above with its long side level, on a small square.
const LOOK = 72;
const ROOM = 1.06;
function lookOf(l: Laid): Uint8Array {
  const k = LOOK / (l.b * ROOM);
  const [c, s] = [Math.cos(-l.angle) * k, Math.sin(-l.angle) * k];
  const p = new Float64Array((l.v.length / 3) * 2);
  for (let i = 0, j = 0; i < l.v.length; i += 3, j += 2) {
    p[j] = l.v[i] * c - l.v[i + 1] * s + LOOK / 2;
    p[j + 1] = l.v[i] * s + l.v[i + 1] * c + LOOK / 2;
  }
  const m = new Uint8Array(LOOK * LOOK);
  drawTriangles(p, l.f, LOOK, LOOK, (from, to) => m.fill(1, from, to));
  return m;
}
// The same from above, turned a quarter or more if need be.
function alike(a: Uint8Array, b: Uint8Array): boolean {
  const n = LOOK - 1;
  for (let turn = 0; turn < 4; turn++) {
    let [both, any] = [0, 0];
    for (let y = 0; y < LOOK; y++)
      for (let x = 0; x < LOOK; x++) {
        const [u, w] = turn === 0 ? [x, y] : turn === 1 ? [n - y, x] : turn === 2 ? [n - x, n - y] : [y, n - x];
        const p = a[y * LOOK + x];
        const q = b[w * LOOK + u];
        both += p & q;
        any += p | q;
      }
    if (both > 0.965 * any) return true;
  }
  return false;
}

// Every pixel whose middle is inside a triangle, as runs along the rows: `run(from, to)` in the picture's own order.
// `p`: two numbers a corner, in pixels. `front`: only the triangles facing the camera, which cover the same.
export function drawTriangles(p: Float64Array, f: Uint16Array, w: number, h: number, run: (from: number, to: number) => void, front = false) {
  for (let t = 0; t < f.length; t += 3) {
    let a = f[t] * 2;
    let b = f[t + 1] * 2;
    let c = f[t + 2] * 2;
    if (front && (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]) >= 0) continue;
    let k: number;
    if (p[b + 1] < p[a + 1]) (k = a), (a = b), (b = k);
    if (p[c + 1] < p[b + 1]) (k = b), (b = c), (c = k);
    if (p[b + 1] < p[a + 1]) (k = a), (a = b), (b = k);
    const y0 = p[a + 1];
    const y1 = p[b + 1];
    const y2 = p[c + 1];
    const from = Math.max(0, Math.ceil(y0 - 0.5));
    const to = Math.min(h - 1, Math.ceil(y2 - 0.5) - 1);
    if (from > to) continue;
    const long = (p[c] - p[a]) / (y2 - y0);
    const up = y1 > y0 ? (p[b] - p[a]) / (y1 - y0) : 0;
    const down = y2 > y1 ? (p[c] - p[b]) / (y2 - y1) : 0;
    for (let y = from; y <= to; y++) {
      const m = y + 0.5;
      const u = p[a] + (m - y0) * long;
      const v = m < y1 ? p[a] + (m - y0) * up : p[b] + (m - y1) * down;
      let l = Math.ceil((u < v ? u : v) - 0.5);
      let r = Math.ceil((u < v ? v : u) - 0.5);
      if (l < 0) l = 0;
      if (r > w) r = w;
      if (l < r) run(y * w + l, y * w + r);
    }
  }
}

// ---- kept in the database and sent to a phone ----

// The mesh in as few bytes as it takes: each corner as three 16-bit steps across its box, each triangle as three
// 16-bit numbers, base64.
export function packMesh(m: LightMesh): string {
  const lo = [Infinity, Infinity, Infinity];
  let long = 0;
  for (let i = 0; i < m.v.length; i++) lo[i % 3] = Math.min(lo[i % 3], m.v[i]);
  for (let i = 0; i < m.v.length; i++) long = Math.max(long, m.v[i] - lo[i % 3]);
  const n = m.v.length / 3;
  const buf = new ArrayBuffer(8 + n * 6 + m.f.length * 2);
  const view = new DataView(buf);
  view.setUint32(0, n, true);
  view.setFloat32(4, long, true);
  for (let i = 0; i < m.v.length; i++) view.setUint16(8 + i * 2, Math.round(((m.v[i] - lo[i % 3]) / long) * 65535), true);
  for (let i = 0; i < m.f.length; i++) view.setUint16(8 + n * 6 + i * 2, m.f[i], true);
  let s = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
// The skin's corners, a 256th of its longest side at a time: every phone gets every shape's.
export function packSkin(v: Float32Array): string {
  const lo = [0, 1, 2].map((c) => v.reduce((m, x, i) => (i % 3 === c ? Math.min(m, x) : m), Infinity));
  const long = v.reduce((m, x, i) => Math.max(m, x - lo[i % 3]), 0);
  let s = "";
  v.forEach((x, i) => (s += String.fromCharCode(Math.round(((x - lo[i % 3]) / long) * 255))));
  return `${Math.round(long * 100) / 100}:${btoa(s)}`;
}
export function unpackSkin(packed: string): Float32Array {
  const [long, s] = packed.split(":");
  try {
    return Float32Array.from(atob(s ?? ""), (c) => (c.charCodeAt(0) / 255) * Number(long));
  } catch {
    return new Float32Array(0);
  }
}
export function unpackMesh(packed: string): LightMesh | null {
  let s: string;
  try {
    s = atob(packed);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
  if (bytes.length < 8) return null;
  const view = new DataView(bytes.buffer);
  const n = view.getUint32(0, true);
  const long = view.getFloat32(4, true);
  const rest = (bytes.length - 8 - n * 6) / 2;
  if (!(long > 0) || rest < 12 || rest % 3) return null;
  const v = new Float32Array(n * 3);
  for (let i = 0; i < v.length; i++) v[i] = (view.getUint16(8 + i * 2, true) / 65535) * long;
  const f = new Uint16Array(rest);
  for (let i = 0; i < rest; i++) if ((f[i] = view.getUint16(8 + n * 6 + i * 2, true)) >= n) return null;
  return { v, f };
}
