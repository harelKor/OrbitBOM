// Where the camera was, from the markers it saw. A browser doesn't tell the lens, so that's worked out too: from the
// markers when the phone was held at a slant, and near the usual phone's when it was straight above, where it hardly
// matters for anything but tall parts. Space: mm on the mat, x to the right, y UP the sheet (a mat's own y runs
// down, so it's negative here), z towards the camera.
import { markerPlace, type Mat } from "./mat";
import { homography, mul3, rotation, solve, type Pt } from "./maths";
import type { Tag } from "./tags";

export type Camera = {
  f: number; // px
  cx: number;
  cy: number;
  k1: number; // how much the lens bends straight lines
  r: number[]; // 3 × 3
  t: [number, number, number];
  eye: [number, number, number]; // where it is, mm
};
export type Seen = { mat: Mat; camera: Camera; off: number }; // off: how far the corners are from where they should be, px

const LENS = 0.775; // of the picture's long side: a phone's main camera
const LENS_VARIES = 0.09;
const BEND_VARIES = 0.04;
const BLEED_VARIES = 1.5; // px white spills over black at a marker's corners: bright light, a soft lens, thin ink
const CORNER = 0.35; // px a corner is usually off
export const LEAST_TAGS = 3;
const MOST_OFF = 2.5;

export function project(c: Camera, x: number, y: number, z: number): Pt {
  const { r, t } = c;
  const w = r[6] * x + r[7] * y + r[8] * z + t[2];
  const u = (r[0] * x + r[1] * y + r[2] * z + t[0]) / w;
  const v = (r[3] * x + r[4] * y + r[5] * z + t[1]) / w;
  const b = 1 + c.k1 * (u * u + v * v);
  return [u * b * c.f + c.cx, v * b * c.f + c.cy];
}
// The point `z` mm above the mat that a pixel shows.
export function ground(c: Camera, px: number, py: number, z = 0): Pt {
  const X = (px - c.cx) / c.f;
  const Y = (py - c.cy) / c.f;
  let [u, v] = [X, Y];
  for (let i = 0; i < 4 && c.k1; i++) {
    const b = 1 + c.k1 * (u * u + v * v);
    [u, v] = [X / b, Y / b];
  }
  const { r, eye } = c;
  const [dx, dy, dz] = [r[0] * u + r[3] * v + r[6], r[1] * u + r[4] * v + r[7], r[2] * u + r[5] * v + r[8]];
  const s = (z - eye[2]) / dz;
  return [eye[0] + dx * s, eye[1] + dy * s];
}

export function locate(tags: Tag[], w: number, h: number): Seen | null {
  // Two mats in view: the one more of it shows.
  const by = new Map<Mat, Tag[]>();
  for (const t of tags) {
    const p = markerPlace(t.id);
    if (p) by.set(p.mat, [...(by.get(p.mat) ?? []), t]);
  }
  const [mat, mine] = [...by].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!mat || !mine || mine.length < LEAST_TAGS) return null;
  const from: Pt[] = [];
  const to: Pt[] = [];
  for (const t of mine) {
    markerPlace(t.id)!.corners.forEach(([x, y], i) => {
      from.push([x, -y]);
      to.push(t.corners[i]);
    });
  }
  const m = homography(from, to);
  if (!m) return null;
  const long = Math.max(w, h);
  const start = fromHomography(m, LENS * long, w / 2, h / 2);
  if (!start) return null;

  // Turn (added to the start), place, lens, bend and bleed, moved until the corners fall where they were seen.
  const build = (p: number[]): Camera => {
    const r = mul3(rotation(p[0], p[1], p[2]), start.r);
    const t: Camera["t"] = [p[3], p[4], p[5]];
    return { f: p[6] * long, cx: w / 2, cy: h / 2, k1: p[7], r, t, eye: [-(r[0] * t[0] + r[3] * t[1] + r[6] * t[2]), -(r[1] * t[0] + r[4] * t[1] + r[7] * t[2]), -(r[2] * t[0] + r[5] * t[1] + r[8] * t[2])] };
  };
  const errors = (p: number[]) => {
    const c = build(p);
    const e: number[] = [];
    for (let i = 0; i < from.length; i += 4) {
      const q = [0, 1, 2, 3].map((j) => project(c, from[i + j][0], from[i + j][1], 0));
      const mx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4;
      const my = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
      q.forEach(([x, y], j) => {
        const l = Math.hypot(x - mx, y - my) || 1;
        e.push((x - (p[8] * (x - mx)) / l - to[i + j][0]) / CORNER, (y - (p[8] * (y - my)) / l - to[i + j][1]) / CORNER);
      });
    }
    e.push((p[6] - LENS) / LENS_VARIES, p[7] / BEND_VARIES, p[8] / BLEED_VARIES);
    return e;
  };
  const total = (e: number[]) => e.reduce((s, x) => s + x * x, 0);
  let p = [0, 0, 0, ...start.t, LENS, 0, 0];
  let e = errors(p);
  let damp = 1e-3;
  const STEP = [1e-5, 1e-5, 1e-5, 1e-2, 1e-2, 1e-2, 1e-5, 1e-4, 1e-2];
  for (let round = 0; round < 40; round++) {
    const J = STEP.map((s, k) => errors(p.map((x, i) => (i === k ? x + s : x))).map((x, i) => (x - e[i]) / s));
    const g = J.map((col) => -col.reduce((s, x, i) => s + x * e[i], 0));
    const A = J.map((a) => J.map((b) => a.reduce((s, x, i) => s + x * b[i], 0)));
    let better = false;
    for (let tries = 0; tries < 8 && !better; tries++) {
      const d = solve(A.map((row, i) => row.map((x, j) => (i === j ? x * (1 + damp) : x))), [...g]);
      if (!d) break;
      const next = p.map((x, i) => x + d[i]);
      const ne = errors(next);
      if (total(ne) < total(e)) {
        better = true;
        damp = Math.max(1e-9, damp / 5);
        const gain = total(e) - total(ne);
        [p, e] = [next, ne];
        if (gain < 1e-6 * total(e)) round = 99;
      } else damp *= 6;
    }
    if (!better) break;
  }
  const camera = build(p);
  const off = Math.sqrt((total(e.slice(0, -3)) * CORNER * CORNER) / from.length);
  return camera.eye[2] > 0 && off < MOST_OFF ? { mat, camera, off } : null;
}

// The camera that sees the sheet this way through this lens.
function fromHomography(m: number[], f: number, cx: number, cy: number): { r: number[]; t: [number, number, number] } | null {
  const col = (j: number) => [(m[j] - cx * m[j + 6]) / f, (m[j + 3] - cy * m[j + 6]) / f, m[j + 6]];
  let [a, b, t] = [col(0), col(1), col(2)];
  let k = 2 / (Math.hypot(...a) + Math.hypot(...b));
  if (t[2] * k < 0) k = -k; // the sheet is in front of the camera
  [a, b, t] = [a, b, t].map((v) => v.map((x) => x * k));
  const la = Math.hypot(...a);
  a = a.map((x) => x / la);
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  b = b.map((x, i) => x - d * a[i]);
  const lb = Math.hypot(...b);
  if (lb < 1e-6) return null;
  b = b.map((x) => x / lb);
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return { r: [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]], t: t as [number, number, number] };
}
