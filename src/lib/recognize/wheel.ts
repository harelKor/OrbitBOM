// What a wheel's picture itself says (Harel, 2026-12-28: wheels must come back by type and size, not by
// the nearest picture): the rubber's colour, and how big a hex the bore is beside the whole
// wheel. The bore is the ruler: a 1/2" hex is a quarter of a 2" wheel and an eighth of a 4" one, with no
// scale in the picture. Plain maths on one square crop; what isn't clear comes back as null.

export type WheelColor = "green" | "orange" | "blue" | "red" | "yellow" | "black" | "gray" | "light gray";
export type WheelFacts = {
  color: WheelColor | null;
  colorSure: number; // 0..1; black against gray is never as sure as a real colour, light decides it
  bore: "hex" | null;
  ratio: number | null; // the bore's width / the wheel's diameter, across a hex bore's flats
  tilt: number; // how far from flat on the wheel is seen, degrees, roughly
};

type Ellipse = { cx: number; cy: number; a: number; b: number; t: number };

// `mask`: how much each pixel belongs to the part, 0..1, row by row (null = the picture's own alpha).
export function wheelFacts(rgba: ArrayLike<number>, size: number, mask: ArrayLike<number> | null = null): WheelFacts | null {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size && (mask ? mask[y * size + x] > 0.5 : rgba[(y * size + x) * 4 + 3] > 127);
  const wide = rim(on, size);
  if (!wide || wide.a < size * 0.12) return null;
  const e = tighten(rgba, size, wide);
  const hole = findHex(rgba, size, e);
  const { color, sure } = rubber(rgba, size, e, on);
  return { color, colorSure: sure, bore: hole ? "hex" : null, ratio: hole ? hole.width / (2 * e.a) : null, tilt: (Math.acos(Math.min(1, e.b / e.a)) * 180) / Math.PI };
}

// The hex bores wheels come with, inches across the flats. A round one is never measured, so it never fits.
const BORES: Record<string, number> = { '1/2" Hex': 0.5, '3/8" Hex': 0.375, '1/2" ThunderHex': 0.5 };
// How well a wheel of this diameter with this bore fits what was measured: 1 = right on, 0 = can't be.
export function sizeFit(ratio: number, bore: string, inches: number): number | null {
  const b = BORES[bore];
  if (!b || !inches) return null;
  const off = Math.log(ratio / (b / inches));
  return Math.max(0, 1 - (off / 0.24) ** 2);
}

// The makers' colours for hardness (AndyMark's, which WCP and TTB copy). Gray is 80A on Stealth wheels only;
// REV's dark gray compliant wheels are 40A, so a gray compliant one says nothing.
export function durometerOf(type: string, color: WheelColor | null): string | null {
  const t = type.toLowerCase();
  if (!["compliant", "stealth", "star", "sushi"].includes(t) || !color) return null;
  if (color === "gray") return t === "stealth" ? "80A" : null;
  return ({ green: "35A", orange: "40A", blue: "50A", black: "60A" } as Partial<Record<WheelColor, string>>)[color] ?? null;
}

// ---- the outside ----

// The ellipse most of the outline lies on; fingers on the rim are left out. A wheel seen from the side
// shows its width too, but only across the short axis: the long one stays its diameter.
function rim(on: (x: number, y: number) => boolean, size: number): Ellipse | null {
  const G = 96;
  const S = size / G;
  const at = (x: number, y: number) => on(Math.floor((x + 0.5) * S), Math.floor((y + 0.5) * S));
  const pts: [number, number][] = [];
  let count = 0;
  for (let y = 0; y < G; y++)
    for (let x = 0; x < G; x++) {
      if (!at(x, y)) continue;
      count++;
      if (x > 0 && y > 0 && x < G - 1 && y < G - 1 && !(at(x - 1, y) && at(x + 1, y) && at(x, y - 1) && at(x, y + 1))) pts.push([(x + 0.5) * S, (y + 0.5) * S]);
    }
  if (count < 80 || pts.length < 30) return null;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const score = (e: Ellipse) => {
    const seen = new Uint8Array(48);
    const c = Math.cos(e.t);
    const s = Math.sin(e.t);
    for (const [x, y] of pts) {
      const u = ((x - e.cx) * c + (y - e.cy) * s) / e.a;
      const v = (-(x - e.cx) * s + (y - e.cy) * c) / e.b;
      if (Math.abs(Math.hypot(u, v) - 1) < 0.05) seen[Math.min(47, Math.floor((Math.atan2(v, u) / (2 * Math.PI) + 0.5) * 48))] = 1;
    }
    let hit = 0;
    for (const v of seen) hit += v;
    let out = 0; // most of what's inside has to be the part
    for (let i = 0; i < 24; i++) {
      const w = (i * Math.PI) / 12;
      const x = e.a * 0.85 * Math.cos(w);
      const y = e.b * 0.85 * Math.sin(w);
      if (!on(Math.round(e.cx + x * c - y * s), Math.round(e.cy + x * s + y * c))) out++;
    }
    return hit / 48 - out / 24;
  };
  let best: Ellipse | null = null;
  let top = 0.3;
  const offer = (list: [number, number][]) => {
    const e = conic(list, size);
    if (!e || e.a > size * 0.8 || e.b / e.a < 0.4) return;
    const q = score(e);
    if (q > top) {
      top = q;
      best = e;
    }
  };
  for (let i = 0; i < 400; i++) offer(Array.from({ length: 6 }, () => pts[Math.floor(rnd() * pts.length)]));
  for (let i = 0; i < 3 && best; i++) {
    const e: Ellipse = best;
    const c = Math.cos(e.t);
    const s = Math.sin(e.t);
    offer(pts.filter(([x, y]) => Math.abs(Math.hypot(((x - e.cx) * c + (y - e.cy) * s) / e.a, (-(x - e.cx) * s + (y - e.cy) * c) / e.b) - 1) < 0.06));
  }
  return best;
}

// The conic through the points (least squares), as an ellipse.
function conic(list: [number, number][], size: number): Ellipse | null {
  if (list.length < 6) return null;
  const mx = list.reduce((n, p) => n + p[0], 0) / list.length;
  const my = list.reduce((n, p) => n + p[1], 0) / list.length;
  const M = Array.from({ length: 5 }, () => new Float64Array(6));
  for (const p of list) {
    const x = (p[0] - mx) / size;
    const y = (p[1] - my) / size;
    const v = [x * x, x * y, y * y, x, y, 1];
    for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) M[i][j] += v[i] * v[j];
  }
  for (let i = 0; i < 5; i++) {
    let p = i;
    for (let r = i + 1; r < 5; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-12) return null;
    for (let r = 0; r < 5; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let c = i; c < 6; c++) M[r][c] -= f * M[i][c];
    }
  }
  const [a, b, c, d, e] = M.map((r, i) => r[5] / r[i]);
  const D = 4 * a * c - b * b;
  if (D <= 0) return null;
  const x = (b * e - 2 * c * d) / D;
  const y = (b * d - 2 * a * e) / D;
  const F = 1 + a * x * x + b * x * y + c * y * y;
  const h = Math.hypot(a - c, b);
  const l1 = (a + c - h) / 2;
  if (l1 <= 0 || F <= 0) return null;
  return { cx: mx + x * size, cy: my + y * size, a: Math.sqrt(F / l1) * size, b: Math.sqrt((2 * F) / (a + c + h)) * size, t: 0.5 * Math.atan2(-b, c - a) };
}

// ---- the bore ----

const REACH = 0.62; // how much of the wheel's radius is looked at round the middle
// Strict on purpose: on drawn wheels 23 of 24 answers were within 12%, and it answered for 1 wheel in 16.
// Looser, a hub or a spoke gap passes for a bore.
const SURE = 0.75;
const LEAD = 0.25;
type Try = { v: number; x: number; y: number; r: number; turn: number; q: number; way: number };
type Field = { n: number; gx: Float32Array; gy: Float32Array; need: number; R: number };

// The hex hole in the middle: where six straight edges at 60°, slanted as the wheel is, all fall on a
// change of tone. Looked for by trying every place, size and turn. A round hub fits a hexagon turned any
// way equally badly, so what counts is how much the best turn beats the one 30° off. Nothing found =
// null: a bore that's black in a black hub can't be measured.
function findHex(rgba: ArrayLike<number>, size: number, e: Ellipse): { width: number } | null {
  const rough = tones(rgba, size, e, 56);
  const fine = tones(rgba, size, e, 144);
  const flat = Math.min(1, e.b / e.a);
  const short = e.t + Math.PI / 2; // the way the wheel leans, when its outline shows it
  const tries: Try[] = [];
  const f = rough;
  const mid = f.n / 2;
  for (let r = f.R * 0.07; r < f.R * 0.31; r *= 1.09) {
    let top: Try | null = null;
    let next: Try | null = null;
    const step = Math.max(1, r * 0.2);
    for (let dy = -f.R * 0.3; dy <= f.R * 0.3; dy += step)
      for (let dx = -f.R * 0.3; dx <= f.R * 0.3; dx += step) {
        const m = Math.hypot(dx, dy) / f.R;
        if (m > 0.3) continue;
        // Off the outline's middle, the face leans that way; near it, the outline's own slant is the wheel's.
        const slants = m > 0.09 ? [0.95, 0.82] : [flat];
        const way = m > 0.09 ? Math.atan2(dy, dx) : short;
        for (const q of slants)
          for (let turn = 0; turn < 60; turn += 12) {
            const v = fit(f, mid + dx, mid + dy, r, turn, q, way, 4);
            if (!top || v > top.v) {
              if (top && Math.hypot(top.x - mid - dx, top.y - mid - dy) > r * 0.4) next = top;
              top = { v, x: mid + dx, y: mid + dy, r, turn, q, way };
            }
          }
      }
    if (top) tries.push(top);
    if (next) tries.push(next);
  }
  // The likeliest gone over closely. Its worth: the fit, and how much a twist of 30° spoils it.
  const up = fine.n / rough.n;
  const worth = (t: Try) => {
    const v = fit(fine, t.x, t.y, t.r, t.turn, t.q, t.way, 9);
    return { ...t, v };
  };
  tries.sort((p, q) => q.v - p.v);
  let best: (Try & { lead: number }) | null = null;
  for (const from of tries.slice(0, 10)) {
    let now = worth({ ...from, x: from.x * up, y: from.y * up, r: from.r * up });
    for (let step = 1; step > 0.12; step *= 0.6)
      for (const [key, d] of [["x", 2], ["y", 2], ["r", now.r * 0.06], ["turn", 6], ["q", 0.07], ["way", 0.4]] as const)
        for (const s of [-1, 1]) {
          const t = { ...now, [key]: now[key] + s * d * step };
          if (t.q > 1 || t.q < 0.6) continue;
          t.v = fit(fine, t.x, t.y, t.r, t.turn, t.q, t.way, 9);
          if (t.v > now.v) now = t;
        }
    const off = Math.max(...[0.95, 1, 1.05, 1.1, 1.15].map((k) => fit(fine, now.x, now.y, now.r * k, now.turn + 30, now.q, now.way, 9)));
    const lead = now.v - off;
    if (!best || now.v + lead * 2 + Math.log2(now.r) * 0.2 > best.v + best.lead * 2 + Math.log2(best.r) * 0.2) best = { ...now, lead };
  }
  if (!best || best.v < SURE || best.lead < LEAD) return null;
  return { width: ((2 * best.r) / fine.R) * e.a };
}

// The middle of the picture, n cells a side, as the way its tone changes at each cell, in the colour it
// changes most in.
function tones(rgba: ArrayLike<number>, size: number, e: Ellipse, n: number): Field {
  const half = e.a * REACH;
  const k = (2 * half) / n;
  const many = Math.max(1, Math.round(k));
  const chan = [0, 1, 2].map(() => new Float32Array(n * n));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      for (let j = 0; j < many; j++)
        for (let i = 0; i < many; i++) {
          const px = Math.min(size - 2, Math.max(0, e.cx - half + (x + (i + 0.5) / many) * k - 0.5));
          const py = Math.min(size - 2, Math.max(0, e.cy - half + (y + (j + 0.5) / many) * k - 0.5));
          const x0 = Math.floor(px);
          const y0 = Math.floor(py);
          const fx = px - x0;
          const fy = py - y0;
          const p = (y0 * size + x0) * 4;
          for (let c = 0; c < 3; c++) chan[c][y * n + x] += ((rgba[p + c] * (1 - fx) + rgba[p + 4 + c] * fx) * (1 - fy) + (rgba[p + size * 4 + c] * (1 - fx) + rgba[p + size * 4 + 4 + c] * fx) * fy) / (many * many);
        }
  const gx = new Float32Array(n * n);
  const gy = new Float32Array(n * n);
  const soft = chan.map((v) => soften(v, n));
  let sum = 0;
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      let top = 0;
      for (const v of soft) {
        const a = v[i + 1] - v[i - 1];
        const b = v[i + n] - v[i - n];
        const m = Math.hypot(a, b);
        if (m > top) {
          top = m;
          gx[i] = a;
          gy[i] = b;
        }
      }
      sum += top;
    }
  return { n, gx: soften(gx, n), gy: soften(gy, n), need: Math.max(4, (sum / (n * n)) * 0.8), R: n / 2 / REACH };
}

// One hexagon, `r` from its middle to its flats, turned by `turn`°, squashed by `q` along `way`: how well
// its sides lie on changes of tone, 0..1. The weakest two sides count most.
function fit(f: Field, cx: number, cy: number, r: number, turn: number, q: number, way: number, dots: number) {
  const { n, gx, gy, need } = f;
  const wx = Math.cos(way);
  const wy = Math.sin(way);
  let sum = 0;
  let least = 9;
  let less = 9;
  for (let side = 0; side < 6; side++) {
    const w = ((turn + side * 60) * Math.PI) / 180;
    const nx = Math.cos(w);
    const ny = Math.sin(w);
    // the side's two ends squashed, so its direction and normal are
    const flat = (x: number, y: number): [number, number] => {
      const d = (x * wx + y * wy) * (q - 1);
      return [x + d * wx, y + d * wy];
    };
    const [tx, ty] = flat(-ny, nx);
    const l = Math.hypot(tx, ty) || 1;
    const ax = ty / l;
    const ay = -tx / l;
    const [mx, my] = flat(nx * r, ny * r);
    let got = 0;
    for (let d = 0; d < dots; d++) {
      const o = ((d + 0.5) / dots - 0.5) * 1.04 * r; // short of the corners
      const x = Math.round(cx + mx + tx * o);
      const y = Math.round(cy + my + ty * o);
      if (x < 1 || y < 1 || x >= n - 1 || y >= n - 1) return 0;
      const i = y * n + x;
      const g = Math.abs(gx[i] * ax + gy[i] * ay);
      got += g / (g + need);
    }
    got /= dots;
    sum += got;
    if (got < least) {
      less = least;
      least = got;
    } else if (got < less) less = got;
  }
  return (sum / 6) * 0.4 + ((least + less) / 2) * 0.6;
}

function soften(src: Float32Array, n: number) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const l = src[y * n + Math.max(0, x - 1)] + src[y * n + Math.min(n - 1, x + 1)];
      const u = src[Math.max(0, y - 1) * n + x] + src[Math.min(n - 1, y + 1) * n + x];
      out[y * n + x] = (src[y * n + x] * 2 + l + u) / 6;
    }
  return out;
}

// The found outline runs a little wide (it's soft): drawn in to where the picture itself changes.
function tighten(rgba: ArrayLike<number>, size: number, e: Ellipse): Ellipse {
  const c = Math.cos(e.t);
  const s = Math.sin(e.t);
  const at = (f: number, i: number) => {
    const w = (i * Math.PI) / 36;
    const x = Math.min(size - 1, Math.max(0, Math.round(e.cx + f * (e.a * Math.cos(w) * c - e.b * Math.sin(w) * s))));
    const y = Math.min(size - 1, Math.max(0, Math.round(e.cy + f * (e.a * Math.cos(w) * s + e.b * Math.sin(w) * c))));
    return (y * size + x) * 4;
  };
  const gap = Math.max(0.018, 1.6 / e.a);
  let best = 1;
  let top = 0;
  for (let f = 0.92; f <= 1.02; f += 0.01) {
    let v = 0;
    for (let i = 0; i < 72; i++) {
      const p = at(f - gap, i);
      const q = at(f + gap, i);
      const d = Math.abs(rgba[p] - rgba[q]) + Math.abs(rgba[p + 1] - rgba[q + 1]) + Math.abs(rgba[p + 2] - rgba[q + 2]);
      v += d / (d + 40);
    }
    if (v > top) {
      top = v;
      best = f;
    }
  }
  return { ...e, a: e.a * best, b: e.b * best };
}

// ---- the rubber ----

function rubber(rgba: ArrayLike<number>, size: number, e: Ellipse, on: (x: number, y: number) => boolean): { color: WheelColor | null; sure: number } {
  const c = Math.cos(e.t);
  const s = Math.sin(e.t);
  const tally = new Map<string, number>();
  let n = 0;
  const lights: number[] = [];
  for (let i = 0; i < 144; i++)
    for (const f of [0.84, 0.88, 0.92]) {
      const w = (i * Math.PI) / 72;
      const x = Math.round(e.cx + e.a * f * Math.cos(w) * c - e.b * f * Math.sin(w) * s);
      const y = Math.round(e.cy + e.a * f * Math.cos(w) * s + e.b * f * Math.sin(w) * c);
      if (!on(x, y)) continue;
      const p = (y * size + x) * 4;
      const [r, g, b] = [rgba[p], rgba[p + 1], rgba[p + 2]];
      const top = Math.max(r, g, b);
      const low = Math.min(r, g, b);
      n++;
      if (top - low < Math.max(38, top * 0.42)) {
        lights.push(top);
        continue;
      }
      let h = top === r ? (g - b) / (top - low) : top === g ? 2 + (b - r) / (top - low) : 4 + (r - g) / (top - low);
      h = (h * 60 + 360) % 360;
      const name = h < 11 || h >= 330 ? "red" : h < 40 ? "orange" : h < 66 ? "yellow" : h < 175 ? "green" : h < 260 ? "blue" : "";
      if (name) tally.set(name, (tally.get(name) ?? 0) + 1);
    }
  if (n < 60) return { color: null, sure: 0 };
  const [first] = [...tally].sort((p, q) => q[1] - p[1]);
  if (first && first[1] > n * 0.45) return { color: first[0] as WheelColor, sure: Math.min(1, (first[1] / n) * 1.2) };
  if (lights.length < n * 0.6) return { color: null, sure: 0 };
  lights.sort((p, q) => p - q);
  const mid = lights[lights.length >> 1];
  if (mid < 62) return { color: "black", sure: mid < 45 ? 0.75 : 0.55 };
  if (mid < 92) return { color: null, sure: 0 }; // black in bright light or gray in the shade
  return mid < 185 ? { color: "gray", sure: 0.55 } : { color: "light gray", sure: 0.5 };
}
