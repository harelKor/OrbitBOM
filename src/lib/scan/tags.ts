// Finds the mat's markers in a photo (mat.ts). Dark patches with four straight sides are looked at on a half-size
// copy; what's inside says which marker it is; then each side is found again on the full picture to a fraction of a
// pixel, since all the measuring rests on these corners. Plain maths, run in a worker.
import { CELLS, CODES } from "./mat";
import { areaOf, homography, hull, through, type Pt } from "./maths";

export type Grey = { data: Uint8Array | Uint8ClampedArray; w: number; h: number };
export type Tag = { id: number; corners: Pt[] }; // clockwise from its top left as printed, in pixels (a pixel's middle is .5)

const FIND_SIDE = 960; // the copy the markers are looked for on
const MIN_SIDE = 14; // of a marker there, px: smaller can't be read
const DARKER = 0.8; // than round it
const WRONG = 3; // squares that may be read wrong

const BITS = CODES.map((c) => Uint8Array.from(c, (x) => (x === "1" ? 1 : 0)));

export function greyOf(rgba: Uint8ClampedArray, w: number, h: number): Grey {
  const data = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return { data, w, h };
}

function smaller(g: Grey, k: number): Grey {
  const w = Math.floor(g.w / k);
  const h = Math.floor(g.h / k);
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += g.data[(y * k + j) * g.w + x * k + i];
      data[y * w + x] = s / (k * k);
    }
  return { data, w, h };
}

export function findTags(full: Grey): Tag[] {
  const k = Math.max(1, Math.round(Math.max(full.w, full.h) / FIND_SIDE));
  const g = k > 1 ? smaller(full, k) : full;
  const { w, h } = g;
  // Darker than the square round it.
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g.data[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.round(Math.max(w, h) / 30);
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      if (g.data[y * w + x] < mean * DARKER) dark[y * w + x] = 1;
    }
  }
  const out = new Map<number, Tag>();
  const stack = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (dark[start] !== 1) continue;
    // One dark patch: each row's first and last pixel is all its outline needs.
    let n = 0;
    let top = 0;
    stack[top++] = start;
    dark[start] = 2;
    const rows = new Map<number, [number, number]>();
    while (top) {
      const i = stack[--top];
      n++;
      const x = i % w;
      const y = (i - x) / w;
      const row = rows.get(y);
      if (!row) rows.set(y, [x, x]);
      else if (x < row[0]) row[0] = x;
      else if (x > row[1]) row[1] = x;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || dark[ny * w + nx] !== 1) continue;
          dark[ny * w + nx] = 2;
          stack[top++] = ny * w + nx;
        }
    }
    if (rows.size < MIN_SIDE * 0.7 || n < MIN_SIDE * MIN_SIDE * 0.3 || n > (w * h) / 20) continue;
    const edge: Pt[] = [];
    for (const [y, [a, b]] of rows) edge.push([a, y], [a, y + 1], [b + 1, y], [b + 1, y + 1]);
    const quad = quadOf(hull(edge));
    if (!quad) continue;
    const tag = readTag(full, quad.map(([x, y]): Pt => [x * k, y * k]));
    if (tag && !out.has(tag.id)) out.set(tag.id, tag);
  }
  return [...out.values()];
}

// The four corners of a patch that has them. Clockwise on the picture.
function quadOf(h: Pt[]): Pt[] | null {
  if (h.length < 4) return null;
  let best: Pt[] | null = null;
  let most = 0;
  const far = (a: Pt, b: Pt, side: number) => {
    let at: Pt | null = null;
    let d = 0;
    for (const p of h) {
      const c = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) * side;
      if (c > d) [d, at] = [c, p];
    }
    return { at, d };
  };
  for (let i = 0; i < h.length; i++)
    for (let j = i + 1; j < h.length; j++) {
      const p = far(h[i], h[j], 1);
      const q = far(h[i], h[j], -1);
      if (p.at && q.at && p.d + q.d > most) [most, best] = [p.d + q.d, [h[i], q.at, h[j], p.at]];
    }
  if (!best) return null;
  const sides = best.map((p, i) => Math.hypot(p[0] - best[(i + 1) % 4][0], p[1] - best[(i + 1) % 4][1]));
  if (Math.min(...sides) < MIN_SIDE * 0.6 || Math.max(...sides) > 3 * Math.min(...sides)) return null;
  if (areaOf(best) < 0.86 * areaOf(h)) return null;
  const turn = best.reduce((s, a, i) => s + a[0] * best[(i + 1) % 4][1] - best[(i + 1) % 4][0] * a[1], 0);
  return turn > 0 ? best : best.reverse();
}

const UNIT: Pt[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
const at = (g: Grey, x: number, y: number) => {
  // Between the four pixels round it.
  const fx = Math.min(g.w - 1.001, Math.max(0, x - 0.5));
  const fy = Math.min(g.h - 1.001, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const [a, b] = [fx - x0, fy - y0];
  const i = y0 * g.w + x0;
  return (g.data[i] * (1 - a) + g.data[i + 1] * a) * (1 - b) + (g.data[i + g.w] * (1 - a) + g.data[i + g.w + 1] * a) * b;
};

function readTag(g: Grey, quad: Pt[]): Tag | null {
  const m = homography(UNIT, quad);
  if (!m) return null;
  const cell = (i: number, j: number) => {
    let s = 0;
    for (const dx of [0.3, 0.5, 0.7]) for (const dy of [0.3, 0.5, 0.7]) s += at(g, ...through(m, (i + dx) / CELLS, (j + dy) / CELLS));
    return s / 9;
  };
  // Its black frame, and the white all round it.
  let black = 0;
  let white = 0;
  let darkest = 255;
  for (let i = 0; i < CELLS; i++) {
    for (const [a, b, c, d] of [[i, 0, i, -0.62], [i, 7, i, 7.62], [0, i, -0.62, i], [7, i, 7.62, i]]) {
      black += cell(a, b) / 32;
      const v = cell(c, d);
      white += v / 32;
      darkest = Math.min(darkest, v);
    }
  }
  if (white < black * 1.5 + 12 || darkest < black + (white - black) * 0.3) return null;
  const mid = (black + white) / 2;
  const seen = new Uint8Array(36);
  for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) seen[j * 6 + i] = cell(i + 1, j + 1) > mid ? 1 : 0;
  for (let turn = 0; turn < 4; turn++) {
    for (let id = 0; id < BITS.length; id++) {
      let wrong = 0;
      for (let j = 0; j < 6 && wrong <= WRONG; j++)
        for (let i = 0; i < 6; i++) {
          // where the printed square (i, j) is when its top left corner is the quad's corner `turn`
          const [x, y] = turn === 0 ? [i, j] : turn === 1 ? [5 - j, i] : turn === 2 ? [5 - i, 5 - j] : [j, 5 - i];
          if (seen[y * 6 + x] !== BITS[id][j * 6 + i]) wrong++;
        }
      if (wrong > WRONG) continue;
      const corners = sharpen(g, quad, (black + white) / 2);
      return corners && { id, corners: [0, 1, 2, 3].map((c) => corners[(c + turn) % 4]) };
    }
  }
  return null;
}

// Each side as the line where the grey passes halfway from black to white, and the corners where they cross.
function sharpen(g: Grey, quad: Pt[], mid: number): Pt[] | null {
  const centre: Pt = [quad.reduce((s, p) => s + p[0], 0) / 4, quad.reduce((s, p) => s + p[1], 0) / 4];
  const lines: { x: number; y: number; dx: number; dy: number }[] = [];
  for (let s = 0; s < 4; s++) {
    const [a, b] = [quad[s], quad[(s + 1) % 4]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let [nx, ny] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    if ((a[0] - centre[0]) * nx + (a[1] - centre[1]) * ny < 0) [nx, ny] = [-nx, -ny];
    const reach = Math.max(3, l * 0.09); // less than a square, so a black one inside isn't taken for the outside
    const n = Math.max(8, Math.min(40, Math.round(l / 3)));
    let points: Pt[] = [];
    for (let i = 0; i < n; i++) {
      const t = 0.08 + (0.84 * i) / (n - 1);
      const [x, y] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      let before = at(g, x - nx * reach, y - ny * reach);
      for (let d = -reach + 0.5; d <= reach; d += 0.5) {
        const v = at(g, x + nx * d, y + ny * d);
        if (before < mid && v >= mid) {
          const e = d - 0.5 + (0.5 * (mid - before)) / (v - before);
          points.push([x + nx * e, y + ny * e]);
          break;
        }
        before = v;
      }
    }
    let line = lineOf(points);
    if (!line) return null;
    const off = (p: Pt) => Math.abs((p[0] - line!.x) * line!.dy - (p[1] - line!.y) * line!.dx);
    const usual = points.map(off).sort((p, q) => p - q)[points.length >> 1];
    points = points.filter((p) => off(p) <= 3 * usual + 0.1);
    line = lineOf(points);
    if (!line) return null;
    lines.push(line);
  }
  const out: Pt[] = [];
  for (let c = 0; c < 4; c++) {
    const [p, q] = [lines[(c + 3) % 4], lines[c]];
    const d = p.dx * q.dy - p.dy * q.dx;
    if (Math.abs(d) < 0.2) return null;
    const t = ((q.x - p.x) * q.dy - (q.y - p.y) * q.dx) / d;
    out.push([p.x + p.dx * t, p.y + p.dy * t]);
  }
  return out;
}
function lineOf(p: Pt[]) {
  if (p.length < 5) return null;
  const x = p.reduce((s, q) => s + q[0], 0) / p.length;
  const y = p.reduce((s, q) => s + q[1], 0) / p.length;
  let [xx, yy, xy] = [0, 0, 0];
  for (const q of p) {
    xx += (q[0] - x) ** 2;
    yy += (q[1] - y) ** 2;
    xy += (q[0] - x) * (q[1] - y);
  }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy);
  return { x, y, dx: Math.cos(t), dy: Math.sin(t) };
}
