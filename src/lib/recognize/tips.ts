// Counts a gear's, sprocket's or pulley's teeth from the two maps a small network draws over the camera's
// picture (tips.worker.ts, public/scan/teeth-*.onnx): where a tooth's tip shows on the face towards the
// camera, and the round that face covers, fingers and all. Here those become a circle seen at a slant (an
// ellipse, nearer on one side), the angle of every tip round it, and the number of teeth that spacing means,
// with the ones under a finger counted by the room they leave (Harel, 2026-12-28: a 44T must never be read
// as something else because it's held in a hand). Pure maths; teeth.ts is the older counter, still used
// where the network can't run.

export type Tips = {
  teeth: number | null; // null: it can't say
  confidence: number; // 0..1
  seen: number; // how much of the round has its teeth in view, 0..1
  toothed: number; // 0..1: is there a ring of teeth at all
  ring: Ring | null; // the circle through the tips
};
// In the map's own pixels: centre, half axes, the long axis' angle.
export type Ring = { x: number; y: number; a: number; b: number; turn: number };

export const TIPS_SIZE = 320; // the square picture the network reads, px
export const TIPS_MAP = 160; // its maps, px
export type TipsAsk = { id: number; rgba: Uint8ClampedArray };
export type TipsSay = { kind: "ready"; chip: "gpu" | "cpu" } | { kind: "failed"; why: string } | { kind: "counted"; id: number; tips: Tips | null; ms: number };

// The same circle in the picture the network was given, `size` px.
export function ringIn(r: Ring, size: number): Ring {
  const k = size / TIPS_MAP;
  return { x: (r.x + 0.5) * k, y: (r.y + 0.5) * k, a: r.a * k, b: r.b * k, turn: r.turn };
}

const ENOUGH = 0.9; // the frames' sureness added up
const AHEAD = 1.8; // and this many times any other count's

// The count the last frames agree on: a clear one twice, or a doubtful one more often.
export function settle(frames: ({ teeth: number | null; confidence: number } | null)[]): number | null {
  const sums = new Map<number, { n: number; sure: number }>();
  for (const f of frames) {
    if (!f?.teeth) continue;
    const s = sums.get(f.teeth) ?? { n: 0, sure: 0 };
    sums.set(f.teeth, { n: s.n + 1, sure: s.sure + f.confidence });
  }
  const [best, next] = [...sums].sort((a, b) => b[1].sure - a[1].sure);
  return best && best[1].n >= 2 && best[1].sure >= ENOUGH && best[1].sure >= AHEAD * (next?.[1].sure ?? 0) ? best[0] : null;
}

const MIN_TEETH = 8;
const MAX_TEETH = 130;
const MIN_PEAK = 0.3;
const TWICE = 0.4;
const TAU = Math.PI * 2;

type Peak = { x: number; y: number; v: number };

function peaks(tips: ArrayLike<number>, n: number): Peak[] {
  const out: Peak[] = [];
  for (let y = 1; y < n - 1; y++)
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      const v = tips[i];
      if (v < MIN_PEAK || v < tips[i - 1] || v <= tips[i + 1] || v < tips[i - n] || v <= tips[i + n]) continue;
      if (v < tips[i - n - 1] || v < tips[i - n + 1] || v < tips[i + n - 1] || v < tips[i + n + 1]) continue;
      const bend = (a: number, b: number) => Math.max(-0.5, Math.min(0.5, (0.5 * (a - b)) / (a - 2 * v + b || 1)));
      out.push({ x: x + bend(tips[i - 1], tips[i + 1]), y: y + bend(tips[i - n], tips[i + n]), v });
    }
  return out;
}

// The ellipse with the spread the filled round has.
function roundOf(disc: ArrayLike<number>, n: number): Ring | null {
  let m = 0;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n * n; i++) {
    const v = disc[i] > 0.5 ? 1 : 0;
    m += v;
    mx += v * (i % n);
    my += v * ((i / n) | 0);
  }
  if (m < n * n * 0.01) return null;
  mx /= m;
  my /= m;
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let i = 0; i < n * n; i++)
    if (disc[i] > 0.5) {
      const dx = (i % n) - mx;
      const dy = ((i / n) | 0) - my;
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
    }
  const half = (xx + yy) / 2 / m;
  const spread = Math.hypot((xx - yy) / 2, xy) / m;
  return { x: mx, y: my, a: 2 * Math.sqrt(half + spread), b: 2 * Math.sqrt(Math.max(0.01, half - spread)), turn: 0.5 * Math.atan2(2 * xy, xx - yy) };
}

// A point as it lies on the flat round: 1 = on the circle.
function onRound(p: { x: number; y: number }, r: Ring) {
  const c = Math.cos(r.turn);
  const s = Math.sin(r.turn);
  const dx = p.x - r.x;
  const dy = p.y - r.y;
  const u = (dx * c + dy * s) / r.a;
  const v = (-dx * s + dy * c) / r.b;
  return { u, v };
}

// Seen at a slant from close by, the side towards the camera is drawn larger, so its teeth are further
// apart in the picture than the far side's. This undoes it: the turn of the round that keeps its edge an
// edge and evens out the steps along it. p, q: which way, and how strongly.
function levelled(at: { u: number; v: number }, p: number, q: number): number {
  const s = Math.hypot(p, q);
  if (s < 1e-6) return Math.atan2(at.v, at.u);
  const r = Math.hypot(at.u, at.v) || 1;
  const along = (at.u * p + at.v * q) / s / r;
  const across = (-at.u * q + at.v * p) / s / r;
  return Math.atan2(across * Math.sqrt(1 - s * s), along - s) + Math.atan2(q, p);
}

// The ellipse through the peaks themselves, those far off it counting less: finer than the round's edge.
function throughPeaks(list: Peak[], from: Ring): Ring {
  let ring = from;
  for (let pass = 0; pass < 5; pass++) {
    const m = Array.from({ length: 5 }, () => new Float64Array(6));
    let used = 0;
    const scale = from.a;
    for (const p of list) {
      const at = onRound(p, ring);
      const off = Math.hypot(at.u, at.v) - 1;
      const room = pass ? 0.06 : 0.15;
      if (Math.abs(off) > room) continue;
      const w = (1 - (off / room) ** 2) ** 2 * p.v;
      const x = (p.x - from.x) / scale;
      const y = (p.y - from.y) / scale;
      const row = [x * x, x * y, y * y, x, y, 1];
      for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) m[i][j] += w * row[i] * row[j];
      used++;
    }
    if (used < 8) return ring;
    const k = solve5(m);
    const e = k && ellipseOf(k);
    if (!e || e.b / e.a < 0.35 || Math.abs(e.a * scale - from.a) > 0.2 * from.a || Math.hypot(e.x, e.y) > 0.25) return ring;
    ring = { x: from.x + e.x * scale, y: from.y + e.y * scale, a: e.a * scale, b: e.b * scale, turn: e.turn };
  }
  return ring;
}
function solve5(m: Float64Array[]): number[] | null {
  for (let i = 0; i < 5; i++) {
    let p = i;
    for (let r = i + 1; r < 5; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    if (Math.abs(m[i][i]) < 1e-12) return null;
    for (let r = 0; r < 5; r++)
      if (r !== i) {
        const f = m[r][i] / m[i][i];
        for (let c = i; c < 6; c++) m[r][c] -= f * m[i][c];
      }
  }
  return m.map((r, i) => r[5] / r[i]);
}
// a x² + b xy + c y² + d x + e y = 1
function ellipseOf([a, b, c, d, e]: number[]) {
  const det = 4 * a * c - b * b;
  if (det <= 0) return null;
  const x = (b * e - 2 * c * d) / det;
  const y = (b * d - 2 * a * e) / det;
  const f = 1 + a * x * x + b * x * y + c * y * y;
  const h = Math.hypot(a - c, b);
  const long = (a + c - h) / 2;
  const short = (a + c + h) / 2;
  if (long <= 0 || f <= 0) return null;
  return { x, y, a: Math.sqrt(f / long), b: Math.sqrt(f / short), turn: 0.5 * Math.atan2(-b, c - a) };
}

// How well tips at these angles sit on k even places: 1 = every one of them.
function evenness(angles: number[], weights: number[], k: number) {
  let re = 0;
  let im = 0;
  let sum = 0;
  for (let i = 0; i < angles.length; i++) {
    re += weights[i] * Math.cos(k * angles[i]);
    im += weights[i] * Math.sin(k * angles[i]);
    sum += weights[i];
  }
  return { fit: Math.hypot(re, im) / (sum || 1), phase: Math.atan2(im, re) };
}

export function countTips(tips: ArrayLike<number>, disc: ArrayLike<number>, n: number): Tips {
  const none: Tips = { teeth: null, confidence: 0, seen: 0, toothed: 0, ring: null };
  const round = roundOf(disc, n);
  if (!round || round.b < 5) return none;
  const near = peaks(tips, n).filter((p) => {
    const at = onRound(p, round);
    const off = Math.hypot(at.u, at.v);
    return off > 0.82 && off < 1.18;
  });
  if (near.length < 6) return { ...none, ring: round };
  const flat = throughPeaks(near, round);
  const on = near.filter((p) => {
    const at = onRound(p, flat);
    return Math.abs(Math.hypot(at.u, at.v) - 1) < 0.09;
  });
  if (on.length < 6) return { ...none, ring: flat };
  const weights = on.map((p) => p.v);

  // The usual step between neighbours says roughly how many there are…
  const spots = on.map((p) => onRound(p, flat));
  const anglesAt = (p: number, q: number) => spots.map((s) => levelled(s, p, q));
  const sorted = anglesAt(0, 0).sort((a, b) => a - b);
  const steps = sorted.map((a, i) => (i ? a - sorted[i - 1] : a + TAU - sorted[sorted.length - 1])).sort((a, b) => a - b);
  const step = steps[Math.floor(steps.length * 0.42)];
  const about = TAU / Math.max(step, TAU / MAX_TEETH);
  const lo = Math.max(MIN_TEETH, Math.floor(about * 0.78));
  const hi = Math.min(MAX_TEETH, Math.ceil(about * 1.28));
  // …and the count is the one whose even places they all sit on, at the slant that suits it best.
  const slant = Math.sqrt(Math.max(0, 1 - (flat.b / flat.a) ** 2));
  const most = 0.05 + slant * 0.3;
  const tries: { k: number; fit: number; p: number; q: number }[] = [];
  const grid: { p: number; q: number; angles: number[] }[] = [];
  for (let p = -5; p <= 5; p++) for (let q = -5; q <= 5; q++) if (p * p + q * q <= 26) grid.push({ p: (p / 5) * most, q: (q / 5) * most, angles: anglesAt((p / 5) * most, (q / 5) * most) });
  for (let k = lo; k <= hi; k++) {
    let best = { k, fit: 0, p: 0, q: 0 };
    for (const g of grid) {
      const { fit } = evenness(g.angles, weights, k);
      if (fit > best.fit) best = { k, fit, p: g.p, q: g.q };
    }
    tries.push(best);
  }
  tries.sort((a, b) => b.fit - a.fit);
  for (const t of tries.slice(0, 5))
    for (let size = most / 8, pass = 0; pass < 9; pass++) {
      let moved = false;
      for (const [p, q] of [[size, 0], [-size, 0], [0, size], [0, -size]]) {
        if (Math.hypot(t.p + p, t.q + q) > most * 1.15) continue;
        const { fit } = evenness(anglesAt(t.p + p, t.q + q), weights, t.k);
        if (fit > t.fit + 1e-4) {
          Object.assign(t, { fit, p: t.p + p, q: t.q + q });
          moved = true;
          break;
        }
      }
      if (!moved) size /= 2;
    }
  tries.sort((a, b) => b.fit - a.fit);
  const [best, next] = tries;
  const lead = best.fit - (next?.fit ?? 0);
  // How many of its places have a tip on them.
  const angles = anglesAt(best.p, best.q);
  // Tips that also sit on half as many places: every other one is missing or faint (the far edge of a thick
  // pinion's teeth, a glint between them), so it's half that count. A real 28T's are as clear all the way round.
  if (best.k % 2 === 0 && best.k / 2 >= MIN_TEETH && evenness(angles, weights, best.k / 2).fit > TWICE) best.k /= 2;
  const { phase } = evenness(angles, weights, best.k);
  const places = new Set<number>();
  for (const a of angles) {
    const place = (a * best.k - phase) / TAU;
    if (Math.abs(place - Math.round(place)) < 0.25) places.add(((Math.round(place) % best.k) + best.k) % best.k);
  }
  const seen = places.size / best.k;
  const confidence = Math.max(0, Math.min(1, (best.fit - 0.6) / 0.3)) * Math.min(1, lead / 0.15) * Math.min(1, Math.max(0, seen - 0.35) / 0.3);
  return { teeth: confidence > 0.15 ? best.k : null, confidence, seen, toothed: Math.min(1, on.length / 10) * Math.min(1, seen / 0.5), ring: flat };
}
