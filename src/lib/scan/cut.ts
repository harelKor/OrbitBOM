// The part's own pixels in a photo of the mat (mat.ts). The sheet has one colour, read off the photo itself, so
// what isn't that colour is the part. A shadow is the same colour, darker: it's never taken for the part, which the
// older Scan did. But shiny metal mirrors the sheet and looks just like a shadow, so those pixels are marked as
// not known, and the shapes held against the photo (fit.ts) aren't judged by them. Plain maths, run in a worker.
import type { Mat } from "./mat";
import { hull, type Pt } from "./maths";
import { ground, project, type Camera } from "./pose";

export type Cut = {
  // The window round the part: its corner in the photo, and how many of its own pixels go to one of the photo's.
  x: number;
  y: number;
  k: number;
  w: number;
  h: number;
  part: Float32Array; // how much of each pixel is the part, 0..1
  sure: Float32Array; // how much that says, 0..1
  pixels: number; // of the part, in the photo's
  outline: Pt[]; // the hull round it, px in the photo
  cutOff: boolean; // it runs out of the picture or off the sheet
  others: number; // other things lying on the sheet
};
export type NoCut = { why: "colour" | "empty" | "shiny" };

const EDGE = 3; // mm of the sheet's rim left out
const LEAST_MM2 = 9; // smaller is dirt
const NEAR = 3; // mm: pieces this close are one part (a shine through its middle splits it)
const LONGEST = 520; // px of the window's long side: enough for the finest look at it, and quick for a big part
const DULL = 0.28; // a sheet with less colour than this was printed in black and white

export function cutOut(rgba: Uint8ClampedArray, w: number, h: number, mat: Mat, cam: Camera): Cut | NoCut {
  // Looked through at half the size first: enough to find it, and four times quicker.
  const rim: Pt[] = [[EDGE, EDGE], [mat.w - EDGE, EDGE], [mat.w - EDGE, mat.h - EDGE], [EDGE, mat.h - EDGE]].map(([x, y]) => project(cam, x, -y, 0));
  const step = Math.max(1, Math.round(Math.max(w, h) / 960));
  const sw = Math.floor(w / step);
  const sh = Math.floor(h / step);
  const small = new Float32Array(sw * sh * 3);
  const on = new Uint8Array(sw * sh); // 1 the sheet, 2 printed on
  fill(on, sw, sh, rim.map(([x, y]) => [x / step, y / step]), 1);
  const printed = [...mat.at.map(([x, y]) => ({ x, y, w: mat.tag, h: mat.tag })), mat.line];
  for (const p of printed) {
    const q: Pt[] = [[p.x - 1, p.y - 1], [p.x + p.w + 1, p.y - 1], [p.x + p.w + 1, p.y + p.h + 1], [p.x - 1, p.y + p.h + 1]];
    fill(on, sw, sh, q.map(([x, y]) => project(cam, x, -y, 0)).map(([x, y]): Pt => [x / step, y / step]), 2);
  }
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      if (!on[y * sw + x]) continue;
      const o = (y * sw + x) * 3;
      const share = 1 / (step * step);
      for (let j = 0; j < step; j++)
        for (let i = 0; i < step; i++) {
          const s = ((y * step + j) * w + x * step + i) * 4;
          small[o] += rgba[s] * share;
          small[o + 1] += rgba[s + 1] * share;
          small[o + 2] += rgba[s + 2] * share;
        }
    }
  const ink = inkOf(small, on);
  if (!ink) return { why: "colour" };

  // What lies on it, in pieces.
  const is = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) if (on[i] === 1 && partness(small[i * 3], small[i * 3 + 1], small[i * 3 + 2], ink) > 0.5) is[i] = 1;
  const mmpx = 1 / pxPerMm(cam, mat) * step; // mm a small pixel covers, about
  const pieces = piecesOf(is, sw, sh, Math.max(1, Math.round(NEAR / mmpx / 2)), LEAST_MM2 / (mmpx * mmpx));
  if (!pieces.length) return { why: "empty" };
  const mine = pieces[0];

  const pad = Math.ceil(0.2 * Math.max(mine.x1 - mine.x0, mine.y1 - mine.y0) + 5 / mmpx);
  const x0 = Math.max(0, (mine.x0 - pad) * step);
  const y0 = Math.max(0, (mine.y0 - pad) * step);
  const x1 = Math.min(w, (mine.x1 + 1 + pad) * step);
  const y1 = Math.min(h, (mine.y1 + 1 + pad) * step);
  const win = windowOf(rgba, w, x0, y0, x1, y1);
  const { k, w: cw, h: ch, px } = win;
  const part = new Float32Array(cw * ch);
  const sure = new Float32Array(cw * ch);
  const labels = mine.label;
  // A big part is looked at in coarse pixels, which take in a bit of a marker lying a millimetre away: those are left out too.
  const off = new Uint8Array(cw * ch);
  const spot = (x: number, y: number) => Math.min(sh - 1, ((y0 + (y + 0.5) / k) / step) | 0) * sw + Math.min(sw - 1, ((x0 + (x + 0.5) / k) / step) | 0);
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (on[spot(x, y)] !== 1) off[y * cw + x] = 1;
  const skip = k < 1 ? grow(off, cw, ch, 1) : off;
  for (let y = 0; y < ch; y++)
    for (let x = 0; x < cw; x++) {
      const s = spot(x, y);
      if (skip[y * cw + x] || (labels[s] !== 0 && labels[s] !== mine.id)) continue; // off the sheet, over something printed, another thing lying there
      // Its neighbours too: a phone's picture is grainy in a dark shop.
      const q = (y * cw + x) * 3;
      const l = x > 0 ? q - 3 : q;
      const r = x < cw - 1 ? q + 3 : q;
      const u = y > 0 ? -cw * 3 : 0;
      const d = y < ch - 1 ? cw * 3 : 0;
      const at = (c: number) => (2 * px[q + c] + px[l + c] + px[r + c] + px[q + u + c] + px[q + d + c] + px[l + u + c] + px[r + u + c] + px[l + d + c] + px[r + d + c]) / 10;
      const red = at(0);
      const green = at(1);
      const blue = at(2);
      const i = y * cw + x;
      part[i] = partness(red, green, blue, ink);
      // Plainly the sheet, plainly not it, or the sheet's colour and dark: a shadow, or metal that mirrors it.
      sure[i] = part[i] > 0.5 || red * ink.r + green * ink.g + blue * ink.b > 0.8 * ink.light ? 1 : 0.35;
    }
  sharpEdge(px, part, sure, cw, ch);
  let pixels = 0;
  for (const p of part) pixels += p;
  pixels /= k * k;
  const edge = hull(rimOf(part, cw, ch, x0, y0, k));
  const margin = 3 * step;
  const cutOff = edge.some(([x, y]) => x <= margin || y <= margin || x >= w - margin || y >= h - margin || offSheet(ground(cam, x, y), mat));
  if (!pixels) return { why: "empty" };
  return { x: x0, y: y0, k, w: cw, h: ch, part, sure, pixels, outline: edge, cutOff, others: pieces.length - 1 };
}
// Where each row and column first and last goes over half the part, between the pixels: single grains don't count.
function rimOf(part: Float32Array, w: number, h: number, x0: number, y0: number, k: number): Pt[] {
  const out: Pt[] = [];
  const line = (n: number, at: (i: number) => number, put: (i: number) => Pt) => {
    let first = -1;
    let last = -1;
    for (let i = 0; i + 1 < n; i++)
      if (at(i) > 0.5 && at(i + 1) > 0.5) {
        if (first < 0) first = i;
        last = i + 1;
      }
    if (first < 0) return;
    const over = (a: number, b: number) => (a <= 0.5 && b > a ? (b - 0.5) / (b - a) : 0);
    out.push(put(first - (first ? over(at(first - 1), at(first)) : 0)), put(last + (last + 1 < n ? over(at(last + 1), at(last)) : 0)));
  };
  for (let y = 0; y < h; y++) line(w, (i) => part[y * w + i], (i) => [x0 + (i + 0.5) / k, y0 + (y + 0.5) / k]);
  for (let x = 0; x < w; x++) line(h, (i) => part[i * w + x], (i) => [x0 + (x + 0.5) / k, y0 + (i + 0.5) / k]);
  return out;
}

// The photo's pixels in there, fewer of them when it's a big part.
function windowOf(rgba: Uint8ClampedArray, w: number, x0: number, y0: number, x1: number, y1: number) {
  const n = Math.max(1, Math.ceil(Math.max(x1 - x0, y1 - y0) / LONGEST));
  const cw = Math.floor((x1 - x0) / n);
  const ch = Math.floor((y1 - y0) / n);
  const px = new Float32Array(cw * ch * 3);
  const share = 1 / (n * n);
  for (let y = 0; y < ch * n; y++) {
    const row = ((y / n) | 0) * cw;
    for (let x = 0; x < cw * n; x++) {
      const o = (row + ((x / n) | 0)) * 3;
      const s = ((y0 + y) * w + x0 + x) * 4;
      px[o] += rgba[s] * share;
      px[o + 1] += rgba[s + 1] * share;
      px[o + 2] += rgba[s + 2] * share;
    }
  }
  return { k: 1 / n, w: cw, h: ch, px };
}

// A blurred edge looks unlike the sheet long before it's half part, so every part came out a pixel too big. Along the
// edge each pixel is mixed from the part's colour just inside and the sheet's just outside: how much of each it is.
const BAND = 3; // px either side of the edge
const REACH = 6; // px round it the two colours are taken from
function sharpEdge(px: Float32Array, part: Float32Array, sure: Float32Array, w: number, h: number) {
  const is = new Uint8Array(w * h);
  const not = new Uint8Array(w * h);
  for (let i = 0; i < is.length; i++) {
    if (part[i] > 0.5) is[i] = 1;
    else not[i] = 1;
  }
  // Thin walls have no middle that far in: a narrower band finds one.
  const outer = grow(is, w, h, BAND);
  const wide = grow(not, w, h, BAND);
  const thin = grow(not, w, h, 1);
  // Sums over a square round each pixel, of the two colours: rgb and how many, inside and outside.
  const S = new Float64Array((w + 1) * (h + 1) * 12);
  for (let y = 0; y < h; y++) {
    const row = new Float64Array(12);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const from = !wide[i] ? 0 : !thin[i] ? 4 : !outer[i] && sure[i] ? 8 : -1;
      if (from >= 0) {
        row[from] += px[i * 3];
        row[from + 1] += px[i * 3 + 1];
        row[from + 2] += px[i * 3 + 2];
        row[from + 3]++;
      }
      const o = ((y + 1) * (w + 1) + x + 1) * 12;
      const up = (y * (w + 1) + x + 1) * 12;
      for (let c = 0; c < 12; c++) S[o + c] = S[up + c] + row[c];
    }
  }
  const m = new Float64Array(12);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!outer[i] || !wide[i] || !sure[i]) continue;
      const a = Math.max(0, y - REACH) * (w + 1);
      const b = Math.min(h, y + REACH + 1) * (w + 1);
      const l = Math.max(0, x - REACH);
      const r = Math.min(w, x + REACH + 1);
      for (let c = 0; c < 12; c++) m[c] = S[(b + r) * 12 + c] - S[(a + r) * 12 + c] - S[(b + l) * 12 + c] + S[(a + l) * 12 + c];
      const at = m[3] >= 3 ? 0 : m[7] >= 3 ? 4 : -1;
      if (at < 0 || m[11] < 3) continue;
      let [up, down] = [0, 0];
      for (let c = 0; c < 3; c++) {
        const sheet = m[8 + c] / m[11];
        const d = m[at + c] / m[at + 3] - sheet;
        up += (px[i * 3 + c] - sheet) * d;
        down += d * d;
      }
      if (down < 200) continue; // the two are too alike to say
      const v = up / down;
      part[i] = v < 0 ? 0 : v > 1 ? 1 : v;
      sure[i] = Math.max(sure[i], part[i] > 0.5 ? 1 : 0);
    }
}
const offSheet = ([x, y]: Pt, m: Mat) => x < EDGE + 0.8 || x > m.w - EDGE - 0.8 || -y < EDGE + 0.8 || -y > m.h - EDGE - 0.8;
export function pxPerMm(c: Camera, m: Mat): number {
  const a = project(c, m.w / 2 - 10, -m.h / 2, 0);
  const b = project(c, m.w / 2 + 10, -m.h / 2, 0);
  const d = project(c, m.w / 2, -m.h / 2 - 10, 0);
  const e = project(c, m.w / 2, -m.h / 2 + 10, 0);
  return (Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(d[0] - e[0], d[1] - e[1])) / 40;
}

// The sheet's colour as a direction, how bright it is where the light is good, and how grainy the picture is.
type Ink = { r: number; g: number; b: number; light: number; spread: number; grain: number };
function inkOf(px: Float32Array, on: Uint8Array): Ink | null {
  // Most of the sheet is bare, so its colour is the commonest one on it.
  const N = 24;
  const bins = new Float64Array(N * N);
  const place = (r: number, g: number, b: number) => {
    const s = r + g + b;
    return s < 30 ? -1 : Math.min(N - 1, Math.floor((r / s) * N)) * N + Math.min(N - 1, Math.floor((b / s) * N));
  };
  for (let i = 0; i < on.length; i++) {
    if (on[i] !== 1) continue;
    const r = px[i * 3];
    const g = px[i * 3 + 1];
    const b = px[i * 3 + 2];
    const k = place(r, g, b);
    if (k < 0) continue;
    // Only colours: a big grey part mustn't win.
    if (Math.max(r, g, b) - Math.min(r, g, b) > DULL * Math.max(r, g, b)) bins[k]++;
  }
  let top = 0;
  for (let k = 0; k < bins.length; k++) if (bins[k] > bins[top]) top = k;
  if (bins[top] < 200) return null;
  const [tr, tb] = [(Math.floor(top / N) + 0.5) / N, ((top % N) + 0.5) / N];
  let d = [tr, 1 - tr - tb, tb];
  let near = 0.06;
  for (let round = 0; round < 3; round++) {
    const sum = [0, 0, 0];
    for (let i = 0; i < on.length; i++) {
      if (on[i] !== 1) continue;
      const r = px[i * 3];
      const g = px[i * 3 + 1];
      const b = px[i * 3 + 2];
      const s = r + g + b;
      if (s < 30 || Math.abs(r / s - d[0]) > near || Math.abs(b / s - d[2]) > near) continue;
      sum[0] += r;
      sum[1] += g;
      sum[2] += b;
    }
    const s = sum[0] + sum[1] + sum[2];
    if (!s) return null;
    d = sum.map((x) => x / s);
    near = 0.04;
  }
  const len = Math.hypot(d[0], d[1], d[2]);
  const [r, g, b] = d.map((x) => x / len);
  // How bright, and how far its own pixels are from the colour: grain, and a sheet that isn't printed evenly.
  const lights: number[] = [];
  const offs: number[] = [];
  for (let i = 0; i < on.length; i += 3) {
    if (on[i] !== 1) continue;
    const l = px[i * 3] * r + px[i * 3 + 1] * g + px[i * 3 + 2] * b;
    const off = Math.hypot(px[i * 3] - l * r, px[i * 3 + 1] - l * g, px[i * 3 + 2] - l * b);
    if (off < 0.16 * l + 6) {
      lights.push(l);
      offs.push(off);
    }
  }
  if (lights.length < 100) return null;
  lights.sort((a, z) => a - z);
  offs.sort((a, z) => a - z);
  const light = lights[Math.floor(lights.length * 0.75)];
  const off = offs[Math.floor(offs.length * 0.9)];
  return { r, g, b, light, spread: Math.min(0.1, off / light), grain: Math.min(9, off) };
}

// 0..1: how surely a pixel isn't the bare sheet.
function partness(r: number, g: number, b: number, ink: Ink): number {
  const l = r * ink.r + g * ink.g + b * ink.b;
  const off = Math.sqrt((r - l * ink.r) ** 2 + (g - l * ink.g) ** 2 + (b - l * ink.b) ** 2);
  const colour = off / (3 + 0.7 * ink.grain + (0.055 + 0.6 * ink.spread) * l);
  // Blacker than any shadow.
  const dark = (0.2 * ink.light) / Math.max(1, l);
  const v = Math.max(colour - 0.5, dark - 0.5);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// The patches of `is`, those within `reach` pixels of each other as one, biggest first; specks left out.
type Piece = { id: number; n: number; x0: number; y0: number; x1: number; y1: number; label: Int32Array };
function piecesOf(is: Uint8Array, w: number, h: number, reach: number, least: number): Piece[] {
  const wide = grow(is, w, h, reach);
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const out: Piece[] = [];
  let id = 0;
  for (let s = 0; s < w * h; s++) {
    if (!wide[s] || label[s]) continue;
    const p: Piece = { id: ++id, n: 0, x0: w, y0: h, x1: 0, y1: 0, label };
    let top = 0;
    stack[top++] = s;
    label[s] = id;
    while (top) {
      const i = stack[--top];
      const x = i % w;
      const y = (i - x) / w;
      if (is[i]) {
        p.n++;
        if (x < p.x0) p.x0 = x;
        if (x > p.x1) p.x1 = x;
        if (y < p.y0) p.y0 = y;
        if (y > p.y1) p.y1 = y;
      }
      if (x > 0 && wide[i - 1] && !label[i - 1]) (label[i - 1] = id), (stack[top++] = i - 1);
      if (x < w - 1 && wide[i + 1] && !label[i + 1]) (label[i + 1] = id), (stack[top++] = i + 1);
      if (y > 0 && wide[i - w] && !label[i - w]) (label[i - w] = id), (stack[top++] = i - w);
      if (y < h - 1 && wide[i + w] && !label[i + w]) (label[i + w] = id), (stack[top++] = i + w);
    }
    if (p.n >= least) out.push(p);
  }
  return out.sort((a, b) => b.n - a.n);
}
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const a = new Uint8Array(w * h);
  const b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) if ((m[y * w + x] && (last = x), x - last <= r)) a[y * w + x] = 1;
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) if ((m[y * w + x] && (last = x), last - x <= r)) a[y * w + x] = 1;
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) if ((a[y * w + x] && (last = y), y - last <= r)) b[y * w + x] = 1;
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) if ((a[y * w + x] && (last = y), last - y <= r)) b[y * w + x] = 1;
  }
  return b;
}

// A four-sided patch painted in.
function fill(m: Uint8Array, w: number, h: number, q: Pt[], v: number) {
  const ys = q.map((p) => p[1]);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++) {
    const xs: number[] = [];
    for (let i = 0; i < q.length; i++) {
      const [a, b] = [q[i], q[(i + 1) % q.length]];
      if (a[1] <= y + 0.5 !== b[1] <= y + 0.5) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(w, Math.round(xs[k + 1])); x++) m[y * w + x] = v;
  }
}

