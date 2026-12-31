// Our items on the mat (plan/scan-2.md). Few of them have a 3D model, but their fields say how big they are: a 44T
// 20 DP gear is 58.4 mm across, an M5×20 has a 5 mm shank. So the part is measured, and every item is held against
// that. What's measured is what the camera saw, so an item is worked out the same way: its top is nearer the lens and
// looks bigger, and its side shows when it isn't straight below. Pure maths.
import type { Cut } from "./cut";
import { footprint, WAYS, type Footprint } from "./fit";
import { hull, type Pt } from "./maths";
import { ground, type Camera } from "./pose";

export type Measured = {
  seen: Footprint;
  mm: number; // of one of the photo's pixels there
  hole: { wide: number[]; share: number } | null; // the largest one: how wide each way, and how much of the whole it is
  loop: number | null; // a belt's length, before its height is known, mm
  screw: Screw | null;
};
export type Screw = { long: number; head: number; headLong: number; shank: number };

export type Sized =
  | { form: "disc"; od: number[]; h: number; hole?: number; loose?: number } // od: the ways it's made, with a rim or without; hole: how wide on average
  | { form: "loop"; length: number; h: number }
  | { form: "screw"; d: number; length: number; head: "tall" | "low" | "flat" | null }
  | { form: "rod"; d: number };

// ---- the part ----

export function measure(cut: Cut, cam: Camera): Measured {
  const seen = footprint(cut, cam);
  const [ax, ay] = ground(cam, cut.x + cut.w / cut.k / 2, cut.y + cut.h / cut.k / 2);
  const [bx, by] = ground(cam, cut.x + cut.w / cut.k / 2 + 1, cut.y + cut.h / cut.k / 2);
  const mm = Math.hypot(bx - ax, by - ay);
  const is = (i: number) => cut.part[i] > 0.5;
  const hole = largestHole(cut);
  const on = (x: number, y: number): Pt => ground(cam, cut.x + (x + 0.5) / cut.k, cut.y + (y + 0.5) / cut.k);
  let loop: number | null = null;
  let wide: { wide: number[]; share: number } | null = null;
  if (hole) {
    const rim: Pt[] = [];
    const { label, id } = hole;
    for (let y = 1; y < cut.h - 1; y++)
      for (let x = 1; x < cut.w - 1; x++) {
        const i = y * cut.w + x;
        if (label[i] !== id) continue;
        // Out to where the part is half the pixel.
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const o = i + dy * cut.w + dx;
          if (label[o] === id) continue;
          const [a, b] = [cut.part[i], cut.part[o]];
          const t = b > a ? Math.min(1, Math.max(0, (0.5 - a) / (b - a))) : 0.5;
          rim.push(on(x + dx * t, y + dy * t));
        }
      }
    const skin = hull(rim);
    if (skin.length > 2) {
      wide = { wide: widths(skin), share: (hole.pixels * mm * mm) / cut.k ** 2 / (Math.PI * (mean(seen.wide) / 2) ** 2) };
      // A thin wall all round: a belt. Its length runs down the middle of the wall.
      const outer = round(cut, (i) => is(i), on);
      const inner = round(cut, (i) => label[i] === id, on);
      const wall = (2 * cut.pixels * mm * mm) / (outer + inner);
      if (wall < 16 && wall < 0.3 * seen.b && hole.pixels > 0.5 * cut.pixels * cut.k ** 2) loop = (outer + inner) / 2 + (Math.PI * mm) / cut.k;
    }
  }
  return { seen, mm, hole: wide, loop, screw: loop ? null : screwOf(cut, cam, seen, mm) };
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const widths = (p: Pt[]) =>
  Array.from({ length: WAYS }, (_, q) => {
    const c = Math.cos((q * Math.PI) / WAYS);
    const s = Math.sin((q * Math.PI) / WAYS);
    let [lo, hi] = [Infinity, -Infinity];
    for (const [x, y] of p) {
      const d = x * c + y * s;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    return hi - lo;
  });

function largestHole(cut: Cut): { label: Int32Array; id: number; pixels: number } | null {
  const { w, h, part } = cut;
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best = { id: 0, pixels: 0 };
  let id = 0;
  for (let s = 0; s < part.length; s++) {
    if (label[s] || part[s] > 0.5) continue;
    id++;
    let n = 0;
    let rim = false;
    let top = 0;
    stack[top++] = s;
    label[s] = id;
    while (top) {
      const i = stack[--top];
      n++;
      const x = i % w;
      const y = (i / w) | 0;
      if (!x || !y || x === w - 1 || y === h - 1) {
        rim = true;
        if (!x && !y) continue;
      }
      for (const o of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1])
        if (o >= 0 && !label[o] && part[o] <= 0.5) {
          label[o] = id;
          stack[top++] = o;
        }
    }
    if (!rim && n > best.pixels) best = { id, pixels: n };
  }
  return best.pixels >= 12 ? { label, ...best } : null;
}

// The way round something, smoothed over a few mm so a belt's teeth and the pixels' steps don't count.
const SMOOTH = 5; // mm
function round(cut: Cut, is: (i: number) => boolean, on: (x: number, y: number) => Pt): number {
  const { w, h } = cut;
  let start = -1;
  for (let i = 0; i < w * h && start < 0; i++) if (is(i)) start = i;
  if (start < 0) return 0;
  // Along the outer pixels, always keeping to the left (Moore).
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const path: Pt[] = [];
  let [x, y, from] = [start % w, (start / w) | 0, 6];
  const [sx, sy] = [x, y];
  let away = -1;
  for (let n = 0; n < 4 * (w + h) * 4; n++) {
    path.push(on(x, y));
    let k = 0;
    for (; k < 8; k++) {
      const d = (from + 1 + k) % 8;
      const [u, v] = [x + D[d][0], y + D[d][1]];
      if (u < 0 || v < 0 || u >= w || v >= h || !is(v * w + u)) continue;
      [x, y, from] = [u, v, (d + 4) % 8];
      break;
    }
    if (k === 8) break;
    // Back where it began and leaving the same way: a thin spur passes it more than once.
    if (away < 0) away = from;
    else if (path.length > 1 && x === sx + D[(away + 4) % 8][0] && y === sy + D[(away + 4) % 8][1] && from === away) break;
  }
  let raw = 0;
  for (let i = 0; i < path.length; i++) raw += dist(path[i], path[(i + 1) % path.length]);
  const reach = Math.max(1, Math.round((SMOOTH / 2 / raw) * path.length));
  if (path.length < 4 * reach) return raw;
  const soft = path.map((_, i): Pt => {
    let [a, b] = [0, 0];
    for (let j = -reach; j <= reach; j++) {
      const p = path[(i + j + path.length) % path.length];
      a += p[0];
      b += p[1];
    }
    return [a / (2 * reach + 1), b / (2 * reach + 1)];
  });
  return soft.reduce((s, p, i) => s + dist(p, soft[(i + 1) % soft.length]), 0);
}
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Something long and thin: how thick it is along its length, and the thicker end is its head.
function screwOf(cut: Cut, cam: Camera, seen: Footprint, mm: number): Screw | null {
  if (seen.b < 1.35 * seen.a || seen.a > 25) return null;
  const c = Math.cos(seen.angle);
  const s = Math.sin(seen.angle);
  const bin = Math.max(0.4, mm / cut.k);
  const n = Math.ceil(seen.b / bin) + 2;
  const thick = new Float64Array(n);
  const each = (mm / cut.k) ** 2 / bin;
  for (let y = 0; y < cut.h; y++)
    for (let x = 0; x < cut.w; x++) {
      const p = cut.part[y * cut.w + x];
      if (p < 0.05) continue;
      const [gx, gy] = ground(cam, cut.x + (x + 0.5) / cut.k, cut.y + (y + 0.5) / cut.k);
      const i = Math.floor(((gx - seen.cx) * c + (gy - seen.cy) * s + seen.b / 2) / bin) + 1;
      if (i >= 0 && i < n) thick[i] += p * each;
    }
  const own = Array.from(thick).slice(2, n - 2);
  if (own.length < 6) return null;
  const sorted = [...own].sort((a, b) => a - b);
  // The shank is most of it, but the head can be nearly half of a short one.
  const shank = sorted[Math.floor(own.length * 0.35)];
  const end = (list: number[]) => {
    // Its very end is rounded, or half a step.
    let i = 0;
    while (i < 3 && list[i] <= 1.22 * shank) i++;
    if (i === 3) return 0;
    while (i < list.length && list[i] > 1.22 * shank) i++;
    return i;
  };
  const a = end(own);
  const b = end([...own].reverse());
  const headLong = Math.max(a, b);
  const at = a >= b ? own.slice(0, Math.max(1, a)) : own.slice(own.length - Math.max(1, b));
  return { long: seen.b, shank, head: Math.max(...at), headLong: headLong ? (headLong + 1) * bin : 0 };
}

// ---- the items ----

// "16", '0.875"', '1 5/8"', "9/32", "28.6mm": in mm. A fraction is always in inches.
export function mm(text: string | undefined): number | null {
  const m = /(\d+)[\s-]+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d*\.?\d+)/.exec(text ?? "");
  if (!m) return null;
  const n = m[3] ? +m[1] + +m[2] / +m[3] : m[5] ? +m[4] / +m[5] : +m[6];
  if (!(n > 0)) return null;
  return !/mm/i.test(text!) && (m[5] || m[3] || /["”″]|''|in\b/i.test(text!)) ? n * 25.4 : n;
}
const HEX = 1.1027; // a hexagon's width all round, over its width across the flats
export function boreOf(text: string | undefined): number | undefined {
  if (!text || /pattern|cim|falcon|kraken|775|neo|shifter|xl/i.test(text)) return undefined;
  const d = mm(text);
  if (!d) return undefined;
  return /hex/i.test(text) ? d * HEX : d;
}
const pitchOf = (t: string | undefined) => (/([\d.]+)\s*mm/i.exec(t ?? "")?.[1] ? Number(/([\d.]+)\s*mm/i.exec(t!)![1]) : null);
const SCREWS: Record<string, number> = { "#4-40": 2.84, "#6-32": 3.51, "#8-32": 4.17, "#10-32": 4.83, "#10-24": 4.83, "1/4-20": 6.35, "1/4-28": 6.35, "5/16-18": 7.94, "3/8-16": 9.53 };

// How big an item is by its fields (factsOf in recognize/match.ts); null: they don't say.
export function sizeOf(category: string, f: Record<string, string>): Sized | null {
  const T = Number(f.teeth) || 0;
  const hole = boreOf(f.bore) ?? boreOf(f.boreSize);
  if (category === "gears") {
    const dp = Number(/\d+/.exec(f.dp ?? "")?.[0]) || 0;
    return T && dp ? { form: "disc", od: [((T + 2) / dp) * 25.4], h: 12.7, hole } : null;
  }
  if (category === "pulleys") {
    const p = pitchOf(f.pitch);
    if (!T || !p) return null;
    const d = (T * p) / Math.PI;
    // Most of ours have a rim that keeps the belt on.
    return { form: "disc", od: [d - 0.23 * p, d + 3.8], h: (mm(f.width) ?? 9) + 5, hole, loose: 0.5 };
  }
  if (category === "sprockets") {
    const p = f.chain === "#35" ? 9.525 : f.chain === "#25" ? 6.35 : 0;
    return T && p ? { form: "disc", od: [p * (0.6 + 1 / Math.tan(Math.PI / T))], h: mm(f.thickness) ?? 6, hole, loose: 0.4 } : null;
  }
  if (category === "bearings") {
    const od = mm(f.od);
    const rim = od && od * 1.05 + 1.3;
    if (!od) return null;
    return { form: "disc", od: f.flanged === "Radial" ? [od] : f.flanged === "Flanged" ? [rim!] : [od, rim!], h: mm(f.width) ?? 6, hole };
  }
  if (category === "wheels") {
    const od = mm(f.diameter);
    return od && !/tub/i.test(f.type ?? "") ? { form: "disc", od: [od], h: mm(f.width) ?? 25.4, loose: 1 + 0.01 * od, hole } : null;
  }
  if (category === "belts") {
    const length = mm(f.length) ?? (T && pitchOf(f.pitch) ? T * pitchOf(f.pitch)! : null);
    return length ? { form: "loop", length, h: mm(f.width) ?? 9 } : null;
  }
  if (category === "fasteners") {
    const length = mm(f.length);
    const m = /^M(\d+(?:\.\d+)?)/i.exec(f.thread ?? "");
    const d = m ? +m[1] : SCREWS[f.thread ?? ""];
    if (!length || !d || /nut|washer/i.test(f.kind ?? "")) return null;
    return { form: "screw", d, length, head: /flat/i.test(f.kind ?? "") ? "flat" : /button/i.test(f.kind ?? "") ? "low" : /shcs/i.test(f.kind ?? "") ? "tall" : null };
  }
  if (category === "drills-taps" && /drill/i.test(f.type ?? "")) {
    const d = mm(f.size);
    return d ? { form: "rod", d } : null;
  }
  return null;
}

const HOLE_MOST = 2.6; // another bore puts it behind, not out: a shaft or an insert left in it changes the hole, never the size
// How far what was seen is from that item, in how far off a measurement usually is: under 1 is a fit, over 3 isn't it.
export function misfit(m: Measured, s: Sized, cam: Camera): number {
  const D = cam.eye[2];
  const px = 0.5 * m.mm;
  const lean = [m.seen.cx - cam.eye[0], m.seen.cy - cam.eye[1]];
  if (s.form === "loop") {
    if (!m.loop) return 9;
    const is = m.loop * (1 - s.h / 2 / D) + 1;
    return Math.abs(is - s.length) / (1.5 + 0.006 * s.length);
  }
  // A thin ring can be a bearing or a small belt.
  if (m.loop && (s.form !== "disc" || m.seen.b > 1.2 * m.seen.a)) return 9;
  if (s.form === "disc") {
    // Round, seen as the circle at its foot and the one on top.
    const g = D / (D - s.h);
    const up = g - 1;
    const dq = m.seen.wide.map((_, q) => lean[0] * up * Math.cos((q * Math.PI) / WAYS) + lean[1] * up * Math.sin((q * Math.PI) / WAYS));
    const sure = 0.3 + px + (s.loose ?? 0);
    let best = Infinity;
    for (const od of s.od) {
      const r = od / 2;
      const off = m.seen.wide.map((w, q) => w - Math.max(r, r * g + dq[q]) - Math.max(r, r * g - dq[q]));
      const middle = mean(off);
      const uneven = mean(off.map((x) => Math.abs(x - middle)));
      best = Math.min(best, Math.hypot(middle / (sure + 0.004 * od), uneven / (0.8 + px + 0.012 * od)));
    }
    if (s.hole && best < 6) {
      // Through its hole the sheet shows only where the two circles overlap.
      const through = dq.map((d) => Math.max(0, Math.min(s.hole!, (s.hole! * (1 + g)) / 2 - Math.abs(d))));
      const open = mean(through);
      const is = m.hole ? mean(m.hole.wide) : 0;
      // No hole seen: a dark one is taken for the part itself, which says little.
      if (!m.hole) best = Math.hypot(best, open > 4 ? 1.5 : 0);
      else if (open > 1.5 || is > 1.5) best = Math.hypot(best, Math.min(HOLE_MOST, Math.abs(is - open) / (0.6 + 1.2 * px + 0.02 * s.hole)));
    }
    return best;
  }
  if (!m.screw) return 9;
  const { long, head, headLong, shank } = m.screw;
  if (s.form === "rod") {
    const d = shank * (1 - s.d / 2 / D);
    return Math.hypot((d - s.d) / (0.25 + px), headLong > 0.2 * long ? 3 : 0, long < 6 * s.d ? 4 : 0);
  }
  // It lies on its head and its tip, so its middle is about half the head up.
  const k = 1 - (0.8 * s.d) / D;
  const tall = { tall: s.d, low: 0.55 * s.d, flat: 0, null: 0.6 * s.d }[s.head ?? "null"];
  const wide = { tall: 1.62, low: 1.8, flat: 1.95, null: 1.8 }[s.head ?? "null"] * s.d;
  return Math.hypot(
    (long * k - s.length - tall) / (0.9 + px + 0.006 * s.length),
    (shank * k - s.d) / (0.4 + px),
    (0.7 * (head * k - wide)) / (0.5 + px),
    s.head && headLong ? (0.5 * (headLong * k - (s.head === "flat" ? 0.55 * s.d : tall))) / (0.8 + px) : 0,
  );
}
