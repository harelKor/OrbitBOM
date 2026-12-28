// Where the part is in the camera's picture (Harel, 2026-12-27: no more ring to aim with). A small
// frame in, a soft outline and a box out, several times a second, so the scan's light can hug the part
// wherever it's held. The picture's rim is taken to be the bench and whatever else is behind; what
// differs from it, near the middle and in one piece, is the part. Scan's eye (eye.worker.ts) knows
// better what stands out, so once it has looked, its 16 × 16 map joins in (`hint`). Plain maths.

export type Box = { x: number; y: number; w: number; h: number }; // 0..1 of the frame
export type Hint = { grid: Float32Array; size: number; box: Box }; // box: what the eye was shown
export type Finding = { mask: Float32Array; box: Box; share: number };
export type Point = { x: number; y: number }; // 0..1 of the frame
export type FindAsk = { id: number; rgba: Uint8ClampedArray; w: number; h: number; hint: Hint | null; aim: Point | null }; // aim: where they tapped
export type FindSay = { id: number; found: Finding | null; points: Point[] };

const CLUSTERS = 6; // colours the background is made of
const MIN_SHARE = 0.012; // of the frame: smaller is a speck
const TAPPED_SHARE = 0.004; // they said there's something
const TAPPED_NEAR = 0.07; // a tap lands this far off a thin part
const MAX_SHARE = 0.8; // larger is a wall, not a part
const HINT_ALONE = 0.04; // smaller than this and only the eye sees it: a streak in the bench

function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (a: Float32Array, n: number, m: number, at: (i: number, j: number) => number) => {
    const out = new Float32Array(a.length);
    for (let j = 0; j < m; j++) {
      let sum = 0;
      let count = 0;
      for (let i = 0; i <= Math.min(r, n - 1); i++) {
        sum += a[at(i, j)];
        count++;
      }
      for (let i = 0; i < n; i++) {
        out[at(i, j)] = sum / count;
        if (i + r + 1 < n) {
          sum += a[at(i + r + 1, j)];
          count++;
        }
        if (i - r >= 0) {
          sum -= a[at(i - r, j)];
          count--;
        }
      }
    }
    return out;
  };
  return pass(pass(src, w, h, (x, y) => y * w + x), h, w, (y, x) => y * w + x);
}

// Brightness counts less than colour, so a shadow stays part of the bench.
function colours(rgba: Uint8ClampedArray, n: number) {
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    c[i * 3] = y * 0.6;
    c[i * 3 + 1] = (b - y) * 0.8;
    c[i * 3 + 2] = (r - y) * 0.9;
  }
  return c;
}

// The rim's main colours, each with how much it varies.
function background(c: Float32Array, w: number, h: number) {
  const rim: number[] = [];
  const deep = Math.max(2, Math.round(Math.min(w, h) * 0.06));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < deep || y < deep || x >= w - deep || y >= h - deep) rim.push(y * w + x);
  const centres = Array.from({ length: CLUSTERS }, (_, k) => {
    const i = rim[Math.floor(((k + 0.5) * rim.length) / CLUSTERS)] * 3;
    return [c[i], c[i + 1], c[i + 2]];
  });
  const share = new Float32Array(CLUSTERS);
  const wide = new Float32Array(CLUSTERS);
  for (let round = 0; round < 5; round++) {
    const sum = centres.map(() => [0, 0, 0, 0, 0]);
    for (const p of rim) {
      let best = 0;
      let near = Infinity;
      for (let k = 0; k < CLUSTERS; k++) {
        const d = (c[p * 3] - centres[k][0]) ** 2 + (c[p * 3 + 1] - centres[k][1]) ** 2 + (c[p * 3 + 2] - centres[k][2]) ** 2;
        if (d < near) {
          near = d;
          best = k;
        }
      }
      const s = sum[best];
      s[0] += c[p * 3];
      s[1] += c[p * 3 + 1];
      s[2] += c[p * 3 + 2];
      s[3]++;
      s[4] += near;
    }
    sum.forEach((s, k) => {
      share[k] = s[3] / rim.length;
      wide[k] = s[3] ? Math.sqrt(s[4] / s[3]) : 0;
      if (s[3]) centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
    });
  }
  return centres.map((at, k) => ({ at, wide: 7 + wide[k] * 1.6 })).filter((_, k) => share[k] > 0.03);
}

// `aim`: the piece there is the part, however much more there is elsewhere (Harel, 2026-12-28: "a focus feature like in
// camera by tapping on the screen at the object").
export function findPart(rgba: Uint8ClampedArray, w: number, h: number, hint?: Hint | null, aim?: Point | null): Finding | null {
  const n = w * h;
  const c = colours(rgba, n);
  const bench = background(c, w, h);
  let score: Float32Array = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let far = Infinity;
    for (const b of bench) far = Math.min(far, Math.hypot(c[i * 3] - b.at[0], c[i * 3 + 1] - b.at[1], c[i * 3 + 2] - b.at[2]) / b.wide);
    score[i] = Math.min(1, Math.max(0, (far - 0.7) / 1.8));
  }
  // A part the bench's own colour still has edges: they fill in what colour missed.
  const edge = new Float32Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      edge[i] = Math.min(1, (Math.abs(c[(i + 1) * 3] - c[(i - 1) * 3]) + Math.abs(c[(i + w) * 3] - c[(i - w) * 3])) / 45);
    }
  const busy = blur(edge, w, h, 2);
  let rimBusy = 0;
  for (let x = 0; x < w; x++) rimBusy += busy[2 * w + x] + busy[(h - 3) * w + x];
  rimBusy /= 2 * w;
  const smooth = blur(score, w, h, 1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let s = Math.max(smooth[i], Math.min(0.8, Math.max(0, busy[i] - rimBusy * 1.5) * 1.6));
      if (hint) {
        const gx = (((x + 0.5) / w - hint.box.x) / hint.box.w) * hint.size - 0.5;
        const gy = (((y + 0.5) / h - hint.box.y) / hint.box.h) * hint.size - 0.5;
        const seen = sample(hint.grid, hint.size, gx, gy);
        s = seen < 0 ? s * 0.8 : s * 0.45 + 0.55 * seen;
      }
      const dx = (x + 0.5) / w - (aim?.x ?? 0.5);
      const dy = (y + 0.5) / h - (aim?.y ?? 0.5);
      score[i] = s * Math.exp(-(dx * dx + dy * dy) / 0.22); // a part is held near the middle
    }
  score = blur(score, w, h, 1);
  const cut = Math.max(0.24, otsu(score));

  // One piece: the one with the most to it, or the one tapped.
  const seen = new Int32Array(n);
  let best = 0;
  let most = 0;
  let nearest = TAPPED_NEAR * Math.max(w, h);
  let label = 0;
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (seen[i] || score[i] < cut) continue;
    label++;
    let sum = 0;
    let off = Infinity;
    seen[i] = label;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      sum += score[p];
      const x = p % w;
      if (aim) off = Math.min(off, Math.hypot(x + 0.5 - aim.x * w, ((p / w) | 0) + 0.5 - aim.y * h));
      if (x > 0) visit(p - 1);
      if (x < w - 1) visit(p + 1);
      if (p >= w) visit(p - w);
      if (p < n - w) visit(p + w);
    }
    if (aim ? off < nearest : sum > most) {
      most = sum;
      nearest = off;
      best = label;
    }
  }
  function visit(q: number) {
    if (seen[q] || score[q] < cut) return;
    seen[q] = label;
    stack.push(q);
  }
  if (!best) return null;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  let count = 0;
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (seen[i] !== best) continue;
    mask[i] = 1;
    count++;
    const x = i % w;
    const y = (i / w) | 0;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const share = count / n;
  if (share < (aim ? TAPPED_SHARE : MIN_SHARE) || share > MAX_SHARE) return null;
  if (hint && !aim && share < HINT_ALONE && !findPart(rgba, w, h)) return null;
  fillHoles(mask, w, h);
  return { mask: blur(mask, w, h, 1), box: { x: x0 / w, y: y0 / h, w: (x1 - x0 + 1) / w, h: (y1 - y0 + 1) / h }, share };
}

function sample(grid: Float32Array, size: number, x: number, y: number) {
  if (x < -0.5 || y < -0.5 || x > size - 0.5 || y > size - 0.5) return -1; // it wasn't shown this far out
  const cx = Math.min(size - 1, Math.max(0, x));
  const cy = Math.min(size - 1, Math.max(0, y));
  const ix = Math.min(size - 2, Math.floor(cx));
  const iy = Math.min(size - 2, Math.floor(cy));
  const fx = cx - ix;
  const fy = cy - iy;
  const at = (a: number, b: number) => grid[b * size + a];
  return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy;
}

// The cut that best splits the scores in two.
function otsu(v: Float32Array): number {
  const bins = new Float32Array(64);
  for (const s of v) bins[Math.min(63, Math.floor(s * 64))]++;
  let all = 0;
  for (let i = 0; i < 64; i++) all += i * bins[i];
  let below = 0;
  let sum = 0;
  let best = 0;
  let cut = 0;
  for (let i = 0; i < 64; i++) {
    below += bins[i];
    sum += i * bins[i];
    const above = v.length - below;
    if (!below || !above) continue;
    const between = below * above * (sum / below - (all - sum) / above) ** 2;
    if (between > best) {
      best = between;
      cut = i;
    }
  }
  return (cut + 1) / 64;
}

// A bore or a wheel's spokes belong to the part: only what reaches the rim is outside.
function fillHoles(mask: Float32Array, w: number, h: number) {
  const out = new Uint8Array(mask.length);
  const stack: number[] = [];
  const add = (i: number) => {
    if (mask[i] || out[i]) return;
    out[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    add(x);
    add((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    add(y * w);
    add(y * w + w - 1);
  }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w;
    if (x > 0) add(p - 1);
    if (x < w - 1) add(p + 1);
    if (p >= w) add(p - w);
    if (p < mask.length - w) add(p + w);
  }
  for (let i = 0; i < mask.length; i++) if (!out[i]) mask[i] = 1;
}

// Where the part has corners and fine detail: what the scan's light hangs its net on.
const MOST_POINTS = 12;
export function corners(rgba: Uint8ClampedArray, w: number, h: number, mask: Float32Array): Point[] {
  const y = new Float32Array(w * h);
  for (let i = 0; i < y.length; i++) y[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  const xx = new Float32Array(w * h);
  const yy = new Float32Array(w * h);
  const xy = new Float32Array(w * h);
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const p = j * w + i;
      const gx = y[p + 1] - y[p - 1];
      const gy = y[p + w] - y[p - w];
      xx[p] = gx * gx;
      yy[p] = gy * gy;
      xy[p] = gx * gy;
    }
  const [a, b, c] = [blur(xx, w, h, 1), blur(yy, w, h, 1), blur(xy, w, h, 1)];
  const list: { p: number; s: number }[] = [];
  for (let p = 0; p < y.length; p++) {
    if (mask[p] < 0.6) continue;
    // the weaker of the two directions it changes in (Shi-Tomasi)
    const s = (a[p] + b[p] - Math.sqrt((a[p] - b[p]) ** 2 + 4 * c[p] ** 2)) / 2;
    if (s > 12) list.push({ p, s });
  }
  list.sort((m, n) => n.s - m.s);
  const out: Point[] = [];
  const apart = Math.max(4, w * 0.09);
  for (const { p } of list) {
    const at = { x: ((p % w) + 0.5) / w, y: (((p / w) | 0) + 0.5) / h };
    if (out.every((o) => Math.hypot((o.x - at.x) * w, (o.y - at.y) * h) >= apart)) out.push(at);
    if (out.length >= MOST_POINTS) break;
  }
  return out;
}

// The square the eye looks at: the part with a little room round it, or the middle when there's none.
export function eyeSquare(box: Box | null, w: number, h: number, room = 1.22): { x: number; y: number; side: number } {
  const short = Math.min(w, h);
  if (!box) return { x: (w - short) / 2, y: (h - short) / 2, side: short };
  const side = Math.min(Math.max(w, h), Math.max(short * 0.18, Math.max(box.w * w, box.h * h) * room));
  return { x: (box.x + box.w / 2) * w - side / 2, y: (box.y + box.h / 2) * h - side / 2, side };
}
