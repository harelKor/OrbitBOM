// Which 3D shape lies on the mat (plan/scan-2.md): each one that could be that big is drawn as the camera would see it
// (pose.ts), turned and moved until it covers the part best, and scored by how well the two outlines agree, holes and
// all. Nothing is learned and no picture is needed, only the part's CAD. Plain maths, run in a worker.
import type { Cut } from "./cut";
import { areaOf, hull, smallestRect, type Pt, type Rect } from "./maths";
import { MOST_SHAPES } from "./parts";
import { ground, type Camera } from "./pose";
import { drawTriangles, frameOf, lay, type Laid, type LightMesh, type Pose } from "./shape";

export type Indexed = { shape: string; poses: Pose[]; skin: Float32Array };
export type Candidate = { shape: string; pose: number; at: Place[]; off: number };
export type Place = { x: number; y: number; turn: number }; // where it would lie to be seen there: its frame's middle (frameOf) on the sheet
export type Fitted = { shape: string; score: number }; // 0..1: how much of the two outlines is the same
// What it covers on the sheet, seen from the camera, mm: how wide each way round, its middle, the area, and how much of it isn't holes.
export type Footprint = Rect & { wide: number[]; mx: number; my: number; area: number; full: number };

const CLOSER = 14; // of those, moved until they fit best
const ROUGH = 110; // px, the picture the first look is on
const FINE = 280;

export const WAYS = 12; // directions its width is taken in, half a turn
const TURNS = 48;
const COS = Array.from({ length: WAYS }, (_, i) => Math.cos((i * Math.PI) / WAYS));
const SIN = Array.from({ length: WAYS }, (_, i) => Math.sin((i * Math.PI) / WAYS));

export function footprint(cut: Cut, cam: Camera): Footprint {
  const h = hull(cut.outline.map(([x, y]) => ground(cam, x, y)));
  const seen = areaOf(hull(cut.outline)) || 1;
  const full = cut.pixels / seen;
  const mid: number[] = [];
  const wide = COS.map((c, i) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const [x, y] of h) {
      const d = x * c + y * SIN[i];
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    mid.push((lo + hi) / 2);
    return hi - lo;
  });
  return { ...smallestRect(h), wide, mx: mid[0], my: mid[WAYS / 2], area: full * areaOf(h), full };
}

// The shapes it could be by size alone, likeliest first: each way each can lie, turned all round, how wide would it look
// from where the camera was? A part's top is nearer and looks bigger, and one seen from the side shows its height.
export function couldBe(index: Indexed[], seen: Footprint, cam: Camera, most = MOST_SHAPES): Candidate[] {
  const [ex, ey, D] = cam.eye;
  const all: Candidate[] = [];
  const lo = new Float64Array(WAYS);
  const hi = new Float64Array(WAYS);
  const miss = new Float64Array(TURNS);
  const askewX = new Float64Array(TURNS);
  const askewY = new Float64Array(TURNS);
  const widest = Math.max(...seen.wide);
  for (const { shape, poses, skin } of index) {
    poses.forEach((p, pose) => {
      if (p.h > 0.6 * D) return;
      // Nowhere near: not worth turning round.
      const up = p.h / (D - p.h);
      const lean = up * Math.hypot(ex - seen.cx, ey - seen.cy);
      if (p.b * 0.9 - 2 > widest || Math.hypot(p.a, p.b) * (1 + up) + lean + 2 < widest || p.a * 0.85 - 2 > seen.a) return;
      const { x, y, up: z } = frameOf(p.down);
      const n = skin.length / 3;
      const flat = new Float64Array(n * 3);
      let low = Infinity;
      let [mx, my] = [0, 0];
      for (let i = 0; i < n; i++) {
        const [a, b, c] = [skin[i * 3], skin[i * 3 + 1], skin[i * 3 + 2]];
        flat[i * 3] = a * x[0] + b * x[1] + c * x[2];
        flat[i * 3 + 1] = a * y[0] + b * y[1] + c * y[2];
        flat[i * 3 + 2] = a * z[0] + b * z[1] + c * z[2];
        low = Math.min(low, flat[i * 3 + 2]);
        mx += flat[i * 3] / n;
        my += flat[i * 3 + 1] / n;
      }
      // Where its middle would be for it to be seen there.
      const half = p.h / 2 / D;
      const cx = seen.cx + (ex - seen.cx) * half;
      const cy = seen.cy + (ey - seen.cy) * half;
      let best = Infinity;
      for (let t = 0; t < TURNS; t++) {
        const c = Math.cos((t * 2 * Math.PI) / TURNS);
        const s = Math.sin((t * 2 * Math.PI) / TURNS);
        lo.fill(Infinity);
        hi.fill(-Infinity);
        for (let i = 0; i < n; i++) {
          const u = flat[i * 3] - mx;
          const w = flat[i * 3 + 1] - my;
          const k = D / (D - flat[i * 3 + 2] + low);
          const X = ex + (cx + u * c - w * s - ex) * k;
          const Y = ey + (cy + u * s + w * c - ey) * k;
          for (let q = 0; q < WAYS; q++) {
            const d = X * COS[q] + Y * SIN[q];
            if (d < lo[q]) lo[q] = d;
            if (d > hi[q]) hi[q] = d;
          }
        }
        let out = 0;
        for (let q = 0; q < WAYS; q++) {
          const d = hi[q] - lo[q] - seen.wide[q];
          out += d > 0 ? d * 0.75 : -d; // shiny round metal shows less of itself than it is (cut.ts)
        }
        miss[t] = out / WAYS;
        askewX[t] = seen.mx - (lo[0] + hi[0]) / 2;
        askewY[t] = seen.my - (lo[WAYS / 2] + hi[WAYS / 2]) / 2;
        if (miss[t] < best) best = miss[t];
      }
      const sure = 0.5 + 0.012 * widest;
      if (best > 8 * sure) return;
      // Its holes: told from above, so only for one that's flat.
      const full = p.area / (areaOf(hull(Array.from({ length: n }, (_, i): Pt => [flat[i * 3], flat[i * 3 + 1]]))) || 1);
      const holes = Math.abs(full - seen.full) / (0.06 + 0.5 * Math.min(1, (p.h * (1 + lean / (p.h || 1))) / p.a));
      let turns = Array.from(miss.keys()).filter((t) => miss[t] <= best + 0.6 * sure && miss[t] <= miss[(t + 1) % TURNS] && miss[t] <= miss[(t + TURNS - 1) % TURNS]);
      // A round one says nothing about its turn by its size: all round then.
      if (turns.length > 7) turns = Array.from({ length: 12 }, (_, i) => (i * TURNS) / 12);
      const at = turns.map((t): Place => {
        const turn = (t * 2 * Math.PI) / TURNS;
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        return { x: cx + askewX[t] - mx * c + my * s, y: cy + askewY[t] - mx * s - my * c, turn };
      });
      all.push({ shape, pose, off: best / sure + 0.5 * holes, at });
    });
  }
  all.sort((a, b) => a.off - b.off);
  const kept = new Set<string>();
  const out: Candidate[] = [];
  for (const c of all) {
    if (!kept.has(c.shape) && kept.size >= most) continue;
    kept.add(c.shape);
    out.push(c);
  }
  return out;
}

// The photo's part at another size, and a drawing of a shape held against it.
type Sheet = { w: number; h: number; k: number; // k: its pixels to one of the photo's
  x: number; y: number; part: Float32Array; sure: Float32Array; whole: number; marked: Uint32Array };
function sheetOf(cut: Cut, long: number): Sheet {
  const k = Math.min(3, long / Math.max(cut.w, cut.h));
  const w = Math.max(1, Math.floor(cut.w * k));
  const h = Math.max(1, Math.floor(cut.h * k));
  const part = new Float32Array(w * h);
  const sure = new Float32Array(w * h);
  let whole = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let p = 0;
      let s = 0;
      if (k >= 1) {
        // Between its pixels, so a small part's edge stays where it is.
        const fx = Math.min(cut.w - 1.001, Math.max(0, (x + 0.5) / k - 0.5));
        const fy = Math.min(cut.h - 1.001, Math.max(0, (y + 0.5) / k - 0.5));
        const q = Math.floor(fy) * cut.w + Math.floor(fx);
        const a = fx % 1;
        const b = fy % 1;
        for (const [i, m] of [[q, (1 - a) * (1 - b)], [q + 1, a * (1 - b)], [q + cut.w, (1 - a) * b], [q + cut.w + 1, a * b]]) {
          p += cut.part[i] * cut.sure[i] * m;
          s += cut.sure[i] * m;
        }
      } else {
        const x0 = Math.floor(x / k);
        const y0 = Math.floor(y / k);
        const x1 = Math.max(x0 + 1, Math.min(cut.w, Math.floor((x + 1) / k)));
        const y1 = Math.max(y0 + 1, Math.min(cut.h, Math.floor((y + 1) / k)));
        const n = (x1 - x0) * (y1 - y0);
        for (let j = y0; j < y1; j++)
          for (let i = x0; i < x1; i++) {
            const q = j * cut.w + i;
            p += (cut.part[q] * cut.sure[q]) / n;
            s += cut.sure[q] / n;
          }
      }
      part[y * w + x] = p;
      sure[y * w + x] = s;
      whole += p;
    }
  return { w, h, k: k * cut.k, x: cut.x, y: cut.y, part, sure, whole, marked: new Uint32Array(w * h) };
}

export type Fitter = { score: (laid: Laid, x: number, y: number, turn: number, fine: boolean) => number };
export function fitter(cut: Cut, cam: Camera): Fitter {
  const sheets = [sheetOf(cut, ROUGH), sheetOf(cut, FINE)];
  let stamp = 0;
  let at = new Float64Array(0);
  return {
    score(laid, x, y, turn, fine) {
      const s = sheets[fine ? 1 : 0];
      const { v } = laid;
      const { r, t, f, cx, cy, k1 } = cam;
      const n = v.length / 3;
      if (at.length < n * 2) at = new Float64Array(n * 2);
      const c = Math.cos(turn);
      const q = Math.sin(turn);
      for (let i = 0; i < n; i++) {
        const u = v[i * 3];
        const w = v[i * 3 + 1];
        const X = u * c - w * q + x;
        const Y = u * q + w * c + y;
        const Z = v[i * 3 + 2];
        const d = r[6] * X + r[7] * Y + r[8] * Z + t[2];
        const a = (r[0] * X + r[1] * Y + r[2] * Z + t[0]) / d;
        const b = (r[3] * X + r[4] * Y + r[5] * Z + t[1]) / d;
        const bend = 1 + k1 * (a * a + b * b);
        at[i * 2] = (a * bend * f + cx - s.x) * s.k;
        at[i * 2 + 1] = (b * bend * f + cy - s.y) * s.k;
      }
      const me = ++stamp;
      const { marked, part, sure } = s;
      let both = 0;
      let drawn = 0;
      drawTriangles(at, laid.f, s.w, s.h, (from, to) => {
        for (let i = from; i < to; i++)
          if (marked[i] !== me) {
            marked[i] = me;
            both += part[i];
            drawn += sure[i];
          }
      }, true);
      return both / Math.max(1e-6, s.whole + drawn - both);
    },
  };
}

export function fitShapes(cut: Cut, cam: Camera, candidates: Candidate[], meshes: Map<string, LightMesh>, index: Map<string, Pose[]>): Fitted[] {
  const fit = fitter(cut, cam);
  const first: { shape: string; laid: Laid; score: number; x: [number, number, number] }[] = [];
  for (const c of candidates) {
    const mesh = meshes.get(c.shape);
    const pose = index.get(c.shape)?.[c.pose];
    if (!mesh || !pose) continue;
    const laid = lay(mesh, pose.down);
    let best = -1;
    let x: [number, number, number] = [0, 0, 0];
    for (const p of c.at) {
      const [c, s] = [Math.cos(p.turn), Math.sin(p.turn)];
      const at: [number, number, number] = [p.x + laid.cx * c - laid.cy * s, p.y + laid.cx * s + laid.cy * c, p.turn];
      const v = fit.score(laid, ...at, false);
      if (v > best) [best, x] = [v, at];
    }
    first.push({ shape: c.shape, laid, score: best, x });
  }
  // Nudged on the small picture, so one that started a little off isn't dropped for it.
  first.sort((a, b) => b.score - a.score);
  const some = first.slice(0, CLOSER * 3);
  for (const o of some) [o.score, o.x] = settle((p) => fit.score(o.laid, p[0], p[1], p[2], false), o.x, [1 + o.laid.b * 0.02, 0.09], 26);
  some.sort((a, b) => b.score - a.score);
  const out = new Map<string, number>();
  some.slice(0, CLOSER).forEach((o) => {
    const [score] = settle((p) => fit.score(o.laid, p[0], p[1], p[2], true), o.x, [0.6 + o.laid.b * 0.004, 0.025], 60);
    out.set(o.shape, Math.max(out.get(o.shape) ?? 0, score));
  });
  // The rest, by the first look, after those.
  const last = Math.min(1, ...out.values());
  for (const o of [...some.slice(CLOSER), ...first.slice(CLOSER * 3)]) if (!out.has(o.shape)) out.set(o.shape, Math.min(last, o.score) * 0.95);
  return [...out].map(([shape, score]) => ({ shape, score })).sort((a, b) => b.score - a.score);
}

// Moves x, y and the turn to where `f` is highest (the simplex method: no slopes, as the score goes in steps).
function settle(f: (p: number[]) => number, start: [number, number, number], step: [number, number], tries: number): [number, [number, number, number]] {
  const s = [start, [start[0] + step[0], start[1], start[2]], [start[0], start[1] + step[0], start[2]], [start[0], start[1], start[2] + step[1]]].map((p) => ({ p: [...p], v: f(p as number[]) }));
  let used = 4;
  const by = (a: { v: number }, b: { v: number }) => b.v - a.v;
  s.sort(by);
  while (used < tries) {
    const c = [0, 1, 2].map((i) => (s[0].p[i] + s[1].p[i] + s[2].p[i]) / 3);
    const go = (k: number) => {
      const p = c.map((x, i) => x + k * (x - s[3].p[i]));
      used++;
      return { p, v: f(p) };
    };
    const r = go(1);
    if (r.v > s[0].v) {
      const e = go(2);
      s[3] = e.v > r.v ? e : r;
    } else if (r.v > s[2].v) s[3] = r;
    else {
      const h = go(r.v > s[3].v ? 0.5 : -0.5);
      if (h.v > Math.max(s[3].v, r.v)) s[3] = h;
      else
        for (let i = 1; i < 4; i++) {
          s[i].p = s[i].p.map((x, j) => (x + s[0].p[j]) / 2);
          s[i].v = f(s[i].p);
          used++;
        }
    }
    s.sort(by);
  }
  return [s[0].v, s[0].p as [number, number, number]];
}
