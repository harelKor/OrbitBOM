// Small linear algebra for Scan's measuring. Plain numbers, row by row.

// Solves A x = b (n × n, changed in place). Null: no answer.
export function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) return null;
    if (p !== c) {
      [a[p], a[c]] = [a[c], a[p]];
      [b[p], b[c]] = [b[c], b[p]];
    }
    for (let r = c + 1; r < n; r++) {
      const k = a[r][c] / a[c][c];
      if (!k) continue;
      for (let j = c; j < n; j++) a[r][j] -= k * a[c][j];
      b[r] -= k * b[c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let j = r + 1; j < n; j++) s -= a[r][j] * x[j];
    x[r] = s / a[r][r];
  }
  return x;
}

export type Pt = [number, number];
// The 3 × 3 matrix that takes each `from` to its `to` (four or more pairs, least squares), last number 1.
export function homography(from: Pt[], to: Pt[]): number[] | null {
  // Moved and scaled to about 1 first, or the squares below lose their digits.
  const norm = (p: Pt[]) => {
    const mx = p.reduce((s, q) => s + q[0], 0) / p.length;
    const my = p.reduce((s, q) => s + q[1], 0) / p.length;
    const k = 1 / (p.reduce((s, q) => s + Math.hypot(q[0] - mx, q[1] - my), 0) / p.length || 1);
    return { mx, my, k };
  };
  const f = norm(from);
  const t = norm(to);
  const ata = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const atb = new Array<number>(8).fill(0);
  for (let i = 0; i < from.length; i++) {
    const x = (from[i][0] - f.mx) * f.k;
    const y = (from[i][1] - f.my) * f.k;
    const u = (to[i][0] - t.mx) * t.k;
    const v = (to[i][1] - t.my) * t.k;
    for (const [row, rhs] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]] as [number[], number][])
      for (let a = 0; a < 8; a++) {
        atb[a] += row[a] * rhs;
        for (let b = 0; b < 8; b++) ata[a][b] += row[a] * row[b];
      }
  }
  const h = solve(ata, atb);
  if (!h) return null;
  // T⁻¹ H F
  const H = [...h, 1];
  const F = [f.k, 0, -f.k * f.mx, 0, f.k, -f.k * f.my, 0, 0, 1];
  const T = [1 / t.k, 0, t.mx, 0, 1 / t.k, t.my, 0, 0, 1];
  const m = mul3(mul3(T, H), F);
  return m.map((x) => x / m[8]);
}
export function mul3(a: number[], b: number[]): number[] {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6];
  return o;
}
export const through = (h: number[], x: number, y: number): Pt => {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
};

// A turn given as an axis times its angle.
export function rotation(rx: number, ry: number, rz: number): number[] {
  const t = Math.hypot(rx, ry, rz);
  if (t < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = [rx / t, ry / t, rz / t];
  const c = Math.cos(t);
  const s = Math.sin(t);
  const v = 1 - c;
  return [c + x * x * v, x * y * v - z * s, x * z * v + y * s, y * x * v + z * s, c + y * y * v, y * z * v - x * s, z * x * v - y * s, z * y * v + x * s, c + z * z * v];
}

// The corners round a set of points, in order.
export function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const half = (q: Pt[]) => {
    const out: Pt[] = [];
    for (const c of q) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(c);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
}
export const areaOf = (p: Pt[]) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;

// The smallest box round a hull, turned as it needs: its long side lies along `angle`.
export type Rect = { a: number; b: number; angle: number; cx: number; cy: number }; // a ≤ b
export function smallestRect(h: Pt[]): Rect {
  let best: Rect = { a: 0, b: 0, angle: 0, cx: h[0]?.[0] ?? 0, cy: h[0]?.[1] ?? 0 };
  let least = Infinity;
  for (let i = 0; i < h.length; i++) {
    const [p, q] = [h[i], h[(i + 1) % h.length]];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-9) continue;
    const [c, s] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of h) {
      const u = x * c + y * s;
      const v = -x * s + y * c;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area >= least) continue;
    least = area;
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    const along = u1 - u0 >= v1 - v0;
    best = { a: Math.min(u1 - u0, v1 - v0), b: Math.max(u1 - u0, v1 - v0), angle: Math.atan2(s, c) + (along ? 0 : Math.PI / 2), cx: u * c - v * s, cy: u * s + v * c };
  }
  return best;
}
