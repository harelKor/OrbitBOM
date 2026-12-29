// Parts by their real outline, for Auto Layout (Harel, 2026-12-29: "it takes too much clearance off the
// parts"): the gap used to be kept around each part's rectangle, which leaves half a sheet empty around
// gussets and L plates. Here it is kept from the edge itself. Pure maths, no Onshape calls.
import { pointIn as inLoop } from "@/lib/drawing/flatten";
import type { Nest, NestPart, Placement, Pt } from "./layout";

type Shaped = { w: number; h: number; outline?: Pt[]; holes?: Pt[][] };
// A part turned, its lowest corner at 0, 0. `ox`, `oy`: where its flat-frame origin is then.
export type Turned = { rim: Pt[]; holes: Pt[][]; w: number; h: number; ox: number; oy: number; bands: Map<string, Band[]> };
type Band = { row: number; spans: number[] }; // the x it takes in one row, as start, end, start, end…

const FINE = 0.02; // mm: how closely the simplified rim follows the real one
const SLACK = 0.05; // mm: closer than the gap by this much is still the gap

// Squared distance from a point to a side.
function toSide(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
}

// Fewer points for the same loop: a fillet's fifty become a few.
function thin(loop: Pt[]): Pt[] {
  if (loop.length < 5) return loop;
  const keep = new Set<number>([0]);
  let far = 0;
  loop.forEach((p, i) => (p[0] - loop[0][0]) ** 2 + (p[1] - loop[0][1]) ** 2 > (loop[far][0] - loop[0][0]) ** 2 + (loop[far][1] - loop[0][1]) ** 2 && (far = i));
  keep.add(far);
  const todo: [number, number][] = [[0, far], [far, loop.length]];
  for (let s = todo.pop(); s; s = todo.pop()) {
    const [a, b] = [loop[s[0]], loop[s[1] % loop.length]];
    let [worst, at] = [FINE * FINE, -1];
    for (let i = s[0] + 1; i < s[1]; i++) {
      const d = toSide(loop[i][0], loop[i][1], a[0], a[1], b[0], b[1]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at > 0) {
      keep.add(at);
      todo.push([s[0], at], [at, s[1]]);
    }
  }
  const out = [...keep].sort((a, b) => a - b).map((i) => loop[i]);
  return out.length > 2 ? out : loop;
}

const rects = new Map<string, Pt[]>();
const rectOf = (p: Shaped): Pt[] => {
  const k = `${p.w}x${p.h}`;
  if (rects.size > 2000) rects.clear();
  if (!rects.has(k)) rects.set(k, [[0, 0], [p.w, 0], [p.w, p.h], [0, p.h]]);
  return rects.get(k)!;
};
// Kept per outline: dragging a part asks for the same shapes on every move.
const kept = new WeakMap<Pt[], { rim: Pt[]; holes: Pt[][]; turns: Map<number, Turned> }>();
export function turnedShape(part: Shaped, deg: number): Turned {
  const outline = part.outline && part.outline.length > 2 ? part.outline : rectOf(part);
  let k = kept.get(outline);
  if (!k) kept.set(outline, (k = { rim: thin(outline), holes: part.outline ? (part.holes ?? []).filter((h) => h.length > 2).map(thin) : [], turns: new Map() }));
  const d = ((deg % 360) + 360) % 360;
  const was = k.turns.get(d);
  if (was) return was;
  const quarter = d % 90 === 0 ? [[1, 0], [0, 1], [-1, 0], [0, -1]][d / 90] : null;
  const [c, s] = quarter ?? [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];
  const turn = ([x, y]: Pt): Pt => [x * c - y * s, x * s + y * c];
  const rim = k.rim.map(turn);
  const [x0, y0] = [Math.min(...rim.map((p) => p[0])), Math.min(...rim.map((p) => p[1]))];
  const move = ([x, y]: Pt): Pt => [x - x0, y - y0];
  const out: Turned = {
    rim: rim.map(move),
    holes: k.holes.map((h) => h.map((p) => move(turn(p)))),
    w: Math.max(...rim.map((p) => p[0])) - x0,
    h: Math.max(...rim.map((p) => p[1])) - y0,
    ox: -x0,
    oy: -y0,
    bands: new Map(),
  };
  if (k.turns.size > 400) k.turns.clear();
  k.turns.set(d, out);
  return out;
}

// ---------- how close two copies are ----------

type Put = { s: Turned; x: number; y: number }; // its lowest corner

// The sides of a loop, moved by dx, dy, that come into a box.
function sidesIn(loop: Pt[], dx: number, dy: number, box: number[]): number[] {
  const out: number[] = [];
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [x1, y1, x2, y2] = [loop[j][0] + dx, loop[j][1] + dy, loop[i][0] + dx, loop[i][1] + dy];
    if (Math.max(x1, x2) >= box[0] && Math.min(x1, x2) <= box[2] && Math.max(y1, y2) >= box[1] && Math.min(y1, y2) <= box[3]) out.push(x1, y1, x2, y2);
  }
  return out;
}
const boxOf = (loop: Pt[], by: number) => {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of loop) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  return [x0 - by, y0 - by, x1 + by, y1 + by];
};
const turnOf = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);

// Whether two edges cross or come nearer than the gap: only the sides near the other one are measured.
function loopsCloser(a: Pt[], ax: number, ay: number, b: Pt[], bx: number, by: number, gap: number): boolean {
  const g2 = gap * gap;
  const [dx, dy] = [ax - bx, ay - by];
  const A = sidesIn(a, dx, dy, boxOf(b, gap));
  if (!A.length) return false;
  const [x0, y0, x1, y1] = boxOf(a, gap);
  const B = sidesIn(b, 0, 0, [x0 + dx, y0 + dy, x1 + dx, y1 + dy]);
  for (let i = 0; i < A.length; i += 4) {
    const [x1, y1, x2, y2] = [A[i], A[i + 1], A[i + 2], A[i + 3]];
    const [lx, hx, ly, hy] = [Math.min(x1, x2) - gap, Math.max(x1, x2) + gap, Math.min(y1, y2) - gap, Math.max(y1, y2) + gap];
    for (let j = 0; j < B.length; j += 4) {
      const [x3, y3, x4, y4] = [B[j], B[j + 1], B[j + 2], B[j + 3]];
      if ((x3 < lx && x4 < lx) || (x3 > hx && x4 > hx) || (y3 < ly && y4 < ly) || (y3 > hy && y4 > hy)) continue;
      if (turnOf(x1, y1, x2, y2, x3, y3) * turnOf(x1, y1, x2, y2, x4, y4) < 0 && turnOf(x3, y3, x4, y4, x1, y1) * turnOf(x3, y3, x4, y4, x2, y2) < 0) return true;
      if (Math.min(toSide(x1, y1, x3, y3, x4, y4), toSide(x2, y2, x3, y3, x4, y4), toSide(x3, y3, x1, y1, x2, y2), toSide(x4, y4, x1, y1, x2, y2)) < g2) return true;
    }
  }
  return false;
}
// `b` inside `a`'s outline: fine only in one of its holes, the gap kept from that hole's edge.
function lost(a: Put, b: Put, gap: number): boolean {
  const p: Pt = [b.s.rim[0][0] + b.x - a.x, b.s.rim[0][1] + b.y - a.y];
  if (!inLoop(p, a.s.rim)) return false;
  const hole = a.s.holes.find((h) => inLoop(p, h));
  return !hole || loopsCloser(hole, a.x, a.y, b.s.rim, b.x, b.y, gap);
}
export function closer(a: Put, b: Put, gap: number): boolean {
  if (a.x > b.x + b.s.w + gap || b.x > a.x + a.s.w + gap || a.y > b.y + b.s.h + gap || b.y > a.y + a.s.h + gap) return false;
  return loopsCloser(a.s.rim, a.x, a.y, b.s.rim, b.x, b.y, gap) || lost(a, b, gap) || lost(b, a, gap);
}

const putOf = (part: Shaped, p: { x: number; y: number; rotation: number }): Put => {
  const s = turnedShape(part, p.rotation);
  return { s, x: p.x - s.ox, y: p.y - s.oy };
};
// The box a placed copy's own outline takes on the sheet.
export function reachOf(part: Shaped, p: { x: number; y: number; rotation: number }) {
  const { s, x, y } = putOf(part, p);
  return { x0: x, y0: y, x1: x + s.w, y1: y + s.h };
}

// Which of the placed copies are off the sheet, or closer than the gap to another.
export function shapesClash(copies: { part: Shaped; p: { x: number; y: number; rotation: number } }[], gap: number, [sheetW, sheetH]: [number, number]): Set<number> {
  const puts = copies.map(({ part, p }) => putOf(part, p));
  const bad = new Set<number>();
  puts.forEach((a, i) => {
    if (a.x < -SLACK || a.y < -SLACK || a.x + a.s.w > sheetW + SLACK || a.y + a.s.h > sheetH + SLACK) bad.add(i);
    for (let j = i + 1; j < puts.length; j++) if (closer(a, puts[j], Math.max(0, gap - SLACK))) bad.add(i).add(j);
  });
  return bad;
}

// ---------- packing ----------

const addSpan = (spans: number[][], a: number, b: number) => b >= a && spans.push([a, b]);
function merged(spans: number[][]): number[] {
  const out: number[] = [];
  for (const [a, b] of spans.sort((p, q) => p[0] - q[0])) {
    if (out.length && a <= out[out.length - 1] + 1e-6) out[out.length - 1] = Math.max(out[out.length - 1], b);
    else out.push(a, b);
  }
  return out;
}

// The x a shape grown by `r` takes in each row of `step` mm: never less than it really takes.
function bandsOf(s: Turned, r: number, step: number): Band[] {
  const key = `${r}|${step}`;
  const was = s.bands.get(key);
  if (was) return was;
  const out: Band[] = [];
  for (let row = Math.floor((-r + 1e-9) / step); row * step < s.h + r - 1e-9; row++) {
    const [lo, hi] = [row * step, (row + 1) * step];
    const spans: number[][] = [];
    const cross: number[] = [];
    const mid = (lo + hi) / 2;
    for (let i = 0; i < s.rim.length; i++) {
      const [[ax, ay], [bx, by]] = [s.rim[i], s.rim[(i + 1) % s.rim.length]];
      if (ay > mid !== by > mid) cross.push(ax + ((mid - ay) * (bx - ax)) / (by - ay));
      if (Math.max(ay, by) < lo - r || Math.min(ay, by) > hi + r) continue;
      // Round its corner, and the strip on both sides of the edge.
      const off = ay < lo ? lo - ay : ay > hi ? ay - hi : 0;
      if (off <= r) addSpan(spans, ax - Math.sqrt(r * r - off * off), ax + Math.sqrt(r * r - off * off));
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 1e-9) continue;
      const [nx, ny] = [(-(by - ay) / len) * r, ((bx - ax) / len) * r];
      const strip: Pt[] = r ? [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]] : [[ax, ay], [bx, by]];
      let [x0, x1] = [Infinity, -Infinity];
      strip.forEach((p, k) => {
        const q = strip[(k + 1) % strip.length];
        const [t0, t1] = p[1] === q[1] ? [0, 1] : [(lo - p[1]) / (q[1] - p[1]), (hi - p[1]) / (q[1] - p[1])].sort((a, b) => a - b);
        if (p[1] === q[1] && (p[1] < lo || p[1] > hi)) return;
        const [f, t] = [Math.max(0, t0), Math.min(1, t1)];
        if (f > t) return;
        for (const u of [f, t]) [x0, x1] = [Math.min(x0, p[0] + u * (q[0] - p[0])), Math.max(x1, p[0] + u * (q[0] - p[0]))];
      });
      addSpan(spans, x0, x1);
    }
    cross.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cross.length; i += 2) addSpan(spans, cross[i], cross[i + 1]);
    if (spans.length) out.push({ row, spans: merged(spans) });
  }
  s.bands.set(key, out);
  return out;
}

type Copy = { partId: string; copy: number; part: NestPart };
type Laid = Put & { of: Copy; rotation: number };
const areaOf = (loop: Pt[]) => Math.abs(loop.reduce((s, p, i) => s + p[0] * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * p[1], 0) / 2);
export const partArea = (p: Shaped) => (p.outline && p.outline.length > 2 ? areaOf(p.outline) : p.w * p.h);
// Not worth it for what is a rectangle anyway.
export const isShaped = (p: Shaped) => partArea(p) < 0.97 * p.w * p.h;

const SORTS: ((a: NestPart, b: NestPart) => number)[] = [
  (a, b) => b.w * b.h - a.w * a.h,
  (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h),
  (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h),
  (a, b) => partArea(b) - partArea(a),
];

// Every copy on one sheet of W × H (inside the margin), each where its top edge comes lowest, then
// leftmost, in quarter turns. The sheet is read in thin rows, so a part slips into another's notch or
// beside its slope; at the end each copy slides the last bit until it is just the gap away. Holes are
// left empty: what's cut out of a part falls away, with anything laid in it.
// The orders are tried in coarse rows and the best one laid again in fine ones.
// `quick`: only whether they fit matters: it stops at the first order that takes them all.
type Packed = { laid: Laid[]; left: Copy[]; w: number; h: number };
const COARSE = 3; // mm
export function shapeNest(parts: NestPart[], W: number, H: number, gap: number, quick = false): { nest: Nest; at: (margin: number) => Placement[] } {
  const better = (a: Packed, b: Packed) => a.left.length < b.left.length || (a.left.length === b.left.length && a.w * a.h < b.w * b.h - 1e-6);
  let best: { pack: Packed; sort: (typeof SORTS)[number] } | null = null;
  for (const sort of SORTS) {
    const pack = packed(parts, sort, W, H, gap, COARSE);
    if (!best || better(pack, best.pack)) best = { pack, sort };
    if (quick && !pack.left.length) break;
  }
  let { pack } = best!;
  if (!quick) {
    const fine = packed(parts, best!.sort, W, H, gap, COARSE / 3);
    settle(pack.laid, gap, 2 * COARSE);
    settle(fine.laid, gap, COARSE);
    const [a, b] = [pack, fine].map((p) => ({ ...p, w: Math.max(0, ...p.laid.map((l) => l.x + l.s.w)), h: Math.max(0, ...p.laid.map((l) => l.y + l.s.h)) }));
    pack = better(a, b) ? a : b;
  }
  const { laid, left, w, h } = pack;
  return {
    nest: { placements: [], width: w, height: h, unplaced: left.map(({ partId, copy }) => ({ partId, copy })) },
    at: (margin) => laid.map((l) => ({ partId: l.of.partId, copy: l.of.copy, x: l.x + l.s.ox + margin, y: l.y + l.s.oy + margin, rotation: l.rotation })),
  };
}

function packed(parts: NestPart[], sort: (typeof SORTS)[number], W: number, H: number, gap: number, step: number): Packed {
  const copies = [...parts].sort(sort).flatMap((part) => Array.from({ length: Math.max(0, part.quantity) }, (_, copy): Copy => ({ partId: part.partId, copy, part })));
  const rows: number[][] = [];
  const laid: Laid[] = [];
  const left: Copy[] = [];
  // The sheet only fills up, so a copy of the same part never goes lower than the one before it.
  const from = new Map<string, number>();
  const full = new Set<string>();
  let [w, h] = [0, 0];
  for (const of of copies) {
    if (full.has(of.partId)) {
      left.push(of);
      continue;
    }
    let pick: { s: Turned; x: number; k: number; top: number; rotation: number } | null = null;
    for (const rotation of isShaped(of.part) ? [0, 90, 180, 270] : [0, 90]) {
      const s = turnedShape(of.part, rotation);
      if (s.w > W + 1e-6 || s.h > H + 1e-6) continue;
      const bands = bandsOf(s, 0, step);
      const key = `${of.partId}|${rotation}`;
      let k = from.get(key) ?? 0;
      for (; k * step + s.h <= H + 1e-6 && (!pick || k * step + s.h <= pick.top + 1e-6); k++) {
        const x = firstFree(rows, bands, k, W - s.w);
        if (x === null) continue;
        const top = k * step + s.h;
        if (!pick || top < pick.top - 1e-6 || x < pick.x) pick = { s, x, k, top, rotation };
        break;
      }
      from.set(key, k);
    }
    if (!pick) {
      full.add(of.partId);
      left.push(of);
      continue;
    }
    const { s, x, k, rotation } = pick;
    laid.push({ s, x, y: k * step, of, rotation });
    for (const b of bandsOf(s, gap, step)) {
      const row = k + b.row;
      if (row < 0) continue;
      const spans: number[][] = [];
      const list = rows[row] ?? [];
      for (let i = 0; i < list.length; i += 2) spans.push([list[i], list[i + 1]]);
      for (let i = 0; i < b.spans.length; i += 2) spans.push([b.spans[i] + x, b.spans[i + 1] + x]);
      rows[row] = merged(spans);
    }
    [w, h] = [Math.max(w, x + s.w), Math.max(h, pick.top)];
  }
  return { laid, left, w, h };
}

// The leftmost x free in every row the shape takes, or null.
function firstFree(rows: number[][], bands: Band[], k: number, most: number): number | null {
  let x = 0;
  for (let moved = true; moved; ) {
    moved = false;
    for (const b of bands) {
      const taken = rows[k + b.row];
      if (!taken) continue;
      for (let i = 0; i < b.spans.length; i += 2)
        for (let j = 0; j < taken.length; j += 2) {
          if (x + b.spans[i + 1] <= taken[j] + 1e-9) break;
          if (x + b.spans[i] >= taken[j + 1] - 1e-9) continue;
          x = taken[j + 1] - b.spans[i];
          moved = true;
          if (x > most + 1e-6) return null;
        }
    }
  }
  return x;
}

// Down, then left, up to `most` mm each, as far as the gap allows.
function settle(laid: Laid[], gap: number, most: number) {
  const free = (l: Laid, x: number, y: number) => !laid.some((o) => o !== l && closer({ s: l.s, x, y }, o, gap));
  for (let pass = 0; pass < 2; pass++)
    for (const l of [...laid].sort((a, b) => a.y - b.y || a.x - b.x))
      for (const [dx, dy] of [[0, 1], [1, 0]]) {
        let [lo, hi] = [0, Math.min(most, dx ? l.x : l.y)];
        if (hi < 0.01) continue;
        if (free(l, l.x - dx * hi, l.y - dy * hi)) lo = hi;
        else for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (free(l, l.x - dx * mid, l.y - dy * mid)) lo = mid;
          else hi = mid;
        }
        [l.x, l.y] = [l.x - dx * lo, l.y - dy * lo];
      }
}
