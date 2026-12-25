// A part's views, sizes and notes laid out on an A4 sheet (plan/auto-drawings.md). Only taps,
// fits and the sizes Harel's standards ask for are noted; holes get centre marks only.

import { FIT_BORES, HOLE_MATCH_MM, LENGTH_TOL, SHAFT_TAPS, SHORT_TAPPED, TAPS, TOOLS } from "@/config/drawings";
import type { DrawingEdits } from "@/db/schema";
import { cross, dot, type V3 } from "./brep";
import type { ExtraView } from "./extra";
import type { Bore, Drilled, Hole, Part, Step, View } from "./read";
import type { Dim, DimDir, Drawing, Line, Note, PlacedView, Pt, Ref, TitleBlock, Tol } from "./types";

export const SHEET = { w: 297, h: 210 }; // A4 landscape
export const MARGIN = 10;
export const TITLE = { w: 120, h: 36 };
// Largest first: a part is drawn at the biggest scale that fits, so it fills the sheet.
const SCALES = [4, 3, 2.5, 2, 1.5, 1.25, 1, 0.85, 0.75, 0.65, 0.6, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15, 0.1];
const GAP = 22;
// Room left around the views for their dimensions and notes.
const AREA = { x0: MARGIN + 10, x1: SHEET.w - MARGIN - 12, y0: MARGIN + 22, y1: SHEET.h - MARGIN - TITLE.h - 10 };

export const fmt = (n: number) => String(Math.round(n * 100) / 100);
// Arrows one automatic note may have; with more holes than that they'd bury the part.
const MAX_ARROWS = 8;
const near = (a: number, b: number) => Math.abs(a - b) <= HOLE_MATCH_MM;

type Placed = { key: string; view: View; x: number; y: number; s: number; r?: number; href?: string }; // top-left corner on the sheet
const toSheet = (p: Placed, [px, py]: [number, number]): Pt => [p.x + px * p.s, p.y + (p.view.h - py) * p.s];
const box = (p: Placed) => ({ x0: p.x, y0: p.y, x1: p.x + p.view.w * p.s, y1: p.y + p.view.h * p.s });

// Long views stacked on the left, the end view (or side view, for plates) beside them. A small
// end view gets a bigger scale of its own so its sizes stay readable.
function arrange(main: View[], beside: View, besideLeft: boolean, keys: { main: (i: number) => string; beside: string }, smaller = 0): Placed[] {
  let skip = smaller; // steps below the biggest scale that fits, to leave room for added views
  for (const s of SCALES) {
    const big = Math.max(beside.w, beside.h);
    const bs = besideLeft ? s : Math.max(s, SCALES.find((x) => big * x <= 45) ?? s);
    const mainW = Math.max(...main.map((v) => v.w)) * s;
    const mainH = main.reduce((t, v) => t + v.h * s, 0) + GAP * (main.length - 1);
    const width = mainW + GAP + beside.w * bs;
    const height = Math.max(mainH, beside.h * bs);
    const last = s === SCALES[SCALES.length - 1];
    if (!last && (width > AREA.x1 - AREA.x0 || height > AREA.y1 - AREA.y0)) continue;
    if (!last && skip-- > 0) continue;
    const x = AREA.x0 + (AREA.x1 - AREA.x0 - width) / 2;
    const y = AREA.y0 + (AREA.y1 - AREA.y0 - height) / 2;
    const mx = besideLeft ? x + beside.w * bs + GAP : x;
    let my = y + (height - mainH) / 2;
    const placed = main.map((view, i) => {
      const p = { key: keys.main(i), view, x: mx, y: my, s };
      my += view.h * s + GAP;
      return p;
    });
    const bx = besideLeft ? x : x + mainW + GAP;
    return [...placed, { key: keys.beside, view: beside, x: bx, y: y + (height - beside.h * bs) / 2, s: bs }];
  }
  throw new Error("unreachable");
}

function viewLines(p: Placed): Line[] {
  const lines: Line[] = p.view.lines.map((l) => ({ pts: l.map((pt) => toSheet(p, pt)), stroke: "visible", view: p.key }));
  for (const h of p.view.holes) {
    // A stepped hole has one centre mark, its widest step's.
    if (p.view.holes.some((g) => g.d > h.d && Math.hypot(g.at[0] - h.at[0], g.at[1] - h.at[1]) < 0.05)) continue;
    const [cx, cy] = toSheet(p, h.at);
    const r = (h.d / 2) * p.s + 2;
    const stroke = r < 6 ? "thin" : "center"; // a chain line too short to show its dash is drawn plain
    lines.push({ pts: [[cx - r, cy], [cx + r, cy]], stroke, view: p.key }, { pts: [[cx, cy - r], [cx, cy + r]], stroke, view: p.key });
  }
  if (p.view.axis) {
    const b = box(p);
    const y = (b.y0 + b.y1) / 2;
    lines.push({ pts: [[b.x0 - 3, y], [b.x1 + 3, y]], stroke: "center", view: p.key });
  }
  if (p.view.cut) lines.push(...hatch(p.view.cut.map((l) => l.map((pt) => toSheet(p, pt)))).map((pts): Line => ({ pts, stroke: "thin", view: p.key })));
  return lines;
}

// A section's cut faces hatched as ISO draws them: thin lines at 45°, HATCH mm apart on the sheet
// whatever the scale, inside the outlines (a hole's outline among them takes its middle out).
const HATCH = 2.2;
export function hatch(loops: Pt[][]): Pt[][] {
  const out: Pt[][] = [];
  const all = loops.flat();
  if (!all.length) return out;
  const sums = all.map((q) => q[0] + q[1]);
  const step = HATCH * Math.SQRT2;
  // One line per constant x + y; a hair off a round number, so none runs through a corner.
  for (let c = Math.floor(Math.min(...sums) / step) * step + 0.0137; c < Math.max(...sums); c += step) {
    const xs: number[] = [];
    for (const l of loops)
      l.forEach((a, i) => {
        const b = l[(i + 1) % l.length];
        const [fa, fb] = [a[0] + a[1] - c, b[0] + b[1] - c];
        if (fa < 0 !== fb < 0) xs.push(a[0] + ((b[0] - a[0]) * fa) / (fa - fb));
      });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > 0.05) out.push([[xs[i], c - xs[i]], [xs[i + 1], c - xs[i + 1]]]);
  }
  return out;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
const CHAR = 1.9; // mm per character of 3.5 mm lettering
const ROW = 3.5 * 1.3;
const hits = (a: Rect, b: Rect, pad = 1.5) => a.x0 < b.x1 + pad && a.x1 + pad > b.x0 && a.y0 < b.y1 + pad && a.y1 + pad > b.y0;
// Whether the segment p→q crosses the rectangle (sampled: the rectangles are text-sized).
const crosses = (p: Pt, q: Pt, r: Rect) => {
  for (let i = 1; i < 20; i++) {
    const [x, y] = [p[0] + ((q[0] - p[0]) * i) / 20, p[1] + ((q[1] - p[1]) * i) / 20];
    if (x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1) return true;
  }
  return false;
};
// Arial's widths (em) of the characters a size is written with, to place a tolerance right after
// its number; anything else counts as an average letter.
const GLYPH: Record<string, number> = { ".": 0.278, ",": 0.278, " ": 0.278, "+": 0.584, "−": 0.584, "-": 0.333, "±": 0.549, "Ø": 0.778, "×": 0.584, "°": 0.4, i: 0.222, l: 0.222, j: 0.222, f: 0.278, t: 0.278, r: 0.333, m: 0.833, w: 0.722, M: 0.833, W: 0.944 };
export function textWidth(s: string, size = 3.5) {
  let em = 0;
  for (const ch of s) em += GLYPH[ch] ?? (/[0-9]/.test(ch) ? 0.556 : /[A-Z]/.test(ch) ? 0.667 : 0.5);
  return em * size;
}
// A tolerance as drawn: two small lines (over above, under below), or one "±" when they match.
export const TOL_SIZE = 2.2;
// Two decimals, three for a finer one: a +0.018 rounded to +0.02 is another fit.
const tolSize = (x: number) => Math.abs(x).toFixed(3).replace(/0$/, "");
const tolNum = (x: number) => (Math.abs(x) < 5e-4 ? "0" : `${x > 0 ? "+" : "−"}${tolSize(x)}`);
export function tolParts(t?: Tol): { up: string; low: string } | { sym: string } | null {
  if (!t || (Math.abs(t[0]) < 5e-4 && Math.abs(t[1]) < 5e-4)) return null;
  if (Math.abs(t[0] + t[1]) < 1e-9 && t[0] > 0) return { sym: `±${tolSize(t[0])}` };
  return { up: tolNum(t[0]), low: tolNum(t[1]) };
}
export function tolWidth(t?: Tol) {
  const p = tolParts(t);
  if (!p) return 0;
  return 0.5 + ("sym" in p ? textWidth(p.sym, TOL_SIZE + 0.4) : Math.max(textWidth(p.up, TOL_SIZE), textWidth(p.low, TOL_SIZE)));
}
// The tolerance in words, after a size (" +0.05/−0.10", " ±0.05"), for QA and the MCP tools.
export function tolText(t?: Tol) {
  const p = tolParts(t);
  return !p ? "" : "sym" in p ? ` ${p.sym}` : ` ${p.up}/${p.low}`;
}
// A dimension's whole label on one line: its number, tolerance and words after.
export const dimLabel = (d: Pick<Dim, "text" | "tol" | "after">) => `${d.text}${tolText(d.tol)}${d.after ? ` ${oneLine(d.after)}` : ""}`;
// A note's words with its tolerance after the first line.
export function noteLabel(n: Pick<Note, "text" | "tol">) {
  if (!n.tol) return n.text;
  const [first, ...rest] = n.text.split("\n");
  return [first + tolText(n.tol), ...rest].join("\n");
}
export const oneLine = (s: string) => s.trim().replace(/\s*\n\s*/g, " ");

// Where a note's text sits (its first baseline at `at`) and where its leader leaves it, as svg.ts
// draws them. `extra`: mm more on the first line (its tolerance).
export function noteBox(text: string, at: Pt, leader?: Pt, extra = 0): { rect: Rect; end?: Pt } {
  const rows = text.split("\n");
  const width = Math.max(...rows.map((l, i) => l.length * CHAR + (i ? 0 : extra)));
  const rect = { x0: at[0], y0: at[1] - 3.5, x1: at[0] + width, y1: at[1] + (rows.length - 1) * ROW + 1.2 };
  if (!leader) return { rect };
  const below = leader[1] < at[1];
  return { rect, end: [at[0] + width / 2, below ? rect.y0 : rect.y1] };
}
// A dimension in its own frame: `along` its line (a and b at `pa`, `pb`; lo..hi between them)
// and `off` across it, where the line sits at `at`. P maps (along, off) back to the sheet and
// local does the reverse. Its text is centred at `tc` along, its baseline 1 mm off the line
// (towards the reader's "up"), turned `angle` degrees. svg.ts draws from this, and the editor
// picks and drags with it, so all three agree.
const TEXT_H = 3.5; // a dimension's text height (svg.ts font-size)

export function dimFrame(d: Dim) {
  let P: (along: number, off: number) => Pt;
  let local: (p: Pt) => [number, number];
  let pa: number, pb: number, ea: number, eb: number, angle: number;
  if (d.dir === "a") {
    let [ux, uy] = d.u ?? [d.b[0] - d.a[0], d.b[1] - d.a[1]];
    const l = Math.hypot(ux, uy) || 1;
    [ux, uy] = [ux / l, uy / l];
    // Text reads left to right, or bottom to top.
    if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy > 0)) [ux, uy] = [-ux, -uy];
    const [nx, ny] = [-uy, ux];
    const o = d.a;
    P = (along, off) => [o[0] + ux * along + nx * off, o[1] + uy * along + ny * off];
    local = (p) => [(p[0] - o[0]) * ux + (p[1] - o[1]) * uy, (p[0] - o[0]) * nx + (p[1] - o[1]) * ny];
    [pa, pb] = [0, local(d.b)[0]];
    // b sits off the a→b line only when the dimension measures along `u` (a turned view's).
    [ea, eb] = [0, local(d.b)[1]];
    angle = (Math.atan2(uy, ux) * 180) / Math.PI;
  } else if (d.dir === "v") {
    P = (along, off) => [off, along];
    local = (p) => [p[1], p[0]];
    [pa, pb, ea, eb, angle] = [d.a[1], d.b[1], d.a[0], d.b[0], -90];
  } else {
    P = (along, off) => [along, off];
    local = (p) => [p[0], p[1]];
    [pa, pb, ea, eb, angle] = [d.a[0], d.b[0], d.a[1], d.b[1], 0];
  }
  const [lo, hi] = pa < pb ? [pa, pb] : [pb, pa];
  // With a tolerance or words after: the number, the tolerance just after it, then the words.
  const tw = d.tol || d.after ? textWidth(d.text) + tolWidth(d.tol) + (d.after ? textWidth(` ${oneLine(d.after)}`) : 0) : d.text.length * CHAR;
  // The text always reads level (Harel, 2026-12-19): on a vertical or slanted dimension it sits
  // in a gap in the line, so `w` is how far along the line it reaches.
  const turned = Math.abs(angle) > 1e-6;
  const rad = (angle * Math.PI) / 180;
  const w = turned ? Math.abs(tw * Math.cos(rad)) + Math.abs(TEXT_H * Math.sin(rad)) + 1 : tw;
  const short = hi - lo < 10;
  // Where the text sits before it's slid: centred, or past the arrows of a short dimension
  // (after it; before it on a vertical one, which reads upwards).
  const home = !short ? (lo + hi) / 2 : d.dir === "v" ? lo - 12 - w / 2 : hi + 12 + w / 2;
  const tc = home + (d.tx ?? 0);
  return { P, local, pa, pb, ea, eb, lo, hi, w, tw, turned, short, home, tc, angle, at: d.at };
}

const bboxOf = (pts: Pt[]): Rect => ({
  x0: Math.min(...pts.map((p) => p[0])),
  y0: Math.min(...pts.map((p) => p[1])),
  x1: Math.max(...pts.map((p) => p[0])),
  y1: Math.max(...pts.map((p) => p[1])),
});
// The text of a dimension, as svg.ts draws it.
export function dimRect(d: Dim): Rect {
  const f = dimFrame(d);
  if (f.turned) {
    // Level text centred on the line (svg.ts puts its baseline 1.2 below the centre).
    const [cx, cy] = f.P(f.tc, f.at);
    return { x0: cx - f.tw / 2, y0: cy - 2.6, x1: cx + f.tw / 2, y1: cy + 2 };
  }
  return bboxOf([f.P(f.tc - f.w / 2, f.at - 4.5), f.P(f.tc + f.w / 2, f.at - 4.5), f.P(f.tc - f.w / 2, f.at - 1), f.P(f.tc + f.w / 2, f.at - 1)]);
}
// How far the dimension line runs along: between its arrows, out past them on a short one, and
// on under its text when the text was slid beyond them.
export function dimSpan(d: Dim): [number, number] {
  const f = dimFrame(d);
  const [lo, hi] = f.short ? [f.lo - 10, f.hi + 10] : [f.lo, f.hi];
  return [Math.min(lo, f.tc - f.w / 2 - 1), Math.max(hi, f.tc + f.w / 2 + 1)];
}
// The dimension line itself, a thin strip.
export function dimLine(d: Dim): Rect {
  const f = dimFrame(d);
  const [s0, s1] = dimSpan(d);
  return bboxOf([f.P(s0, f.at - 0.5), f.P(s1, f.at + 0.5)]);
}
// Whether a sheet point is on a dimension's text or line (the editor picks with it).
export function dimHit(d: Dim, p: Pt, pad = 1.2): boolean {
  const f = dimFrame(d);
  const [al, off] = f.local(p);
  const [s0, s1] = dimSpan(d);
  if (f.turned) {
    const r = dimRect(d);
    const onLevel = p[0] >= r.x0 - pad && p[0] <= r.x1 + pad && p[1] >= r.y0 - pad && p[1] <= r.y1 + pad;
    return onLevel || (al >= s0 - pad && al <= s1 + pad && Math.abs(off - f.at) <= pad);
  }
  const onText = al >= f.tc - f.w / 2 - pad && al <= f.tc + f.w / 2 + pad && off >= f.at - 4.5 - pad && off <= f.at - 1 + pad;
  const onLine = al >= s0 - pad && al <= s1 + pad && Math.abs(off - f.at) <= pad;
  return onText || onLine;
}

// Notes go above or below their view, nearest the hole, wherever they clear the views, the
// dimensions, the BOM block and the other notes, and where their leader crosses no text.
const CORNERS: Rect[] = [
  { x0: SHEET.w - MARGIN - TITLE.w, y0: SHEET.h - MARGIN - TITLE.h, x1: SHEET.w - MARGIN, y1: SHEET.h - MARGIN },
  { x0: MARGIN, y0: SHEET.h - MARGIN - 12, x1: MARGIN + 150, y1: SHEET.h - MARGIN }, // the max tool note
];
const inSheet = (r: Rect) => r.x0 >= MARGIN + 3 && r.x1 <= SHEET.w - MARGIN - 3 && r.y0 >= MARGIN + 3 && r.y1 <= SHEET.h - MARGIN - 3;

// Added views nobody placed yet, each in free space on the sheet (Harel, 2026-12-23): an isometric
// small, in the top right if it can; the others at the main view's scale, down to half, near it.
const ISO = [55, 48, 40, 32]; // its longest side on the sheet, mm
function fitExtras(extras: ExtraView[], main: Placed[], dims: Dim[], views: DrawingEdits["views"]): { placed: Placed[]; left: number } {
  const taken: Rect[] = [...main.map(box), ...dims.map(dimLine), ...dims.map(dimRect), ...CORNERS];
  let left = 0;
  const as = (x: ExtraView, s: number, px: number, py: number): Placed => ({ key: x.key, view: x.view, s, x: px, y: py, ...(x.href ? { href: x.href } : {}) });
  const set = extras.flatMap((x) => {
    const o = views?.[x.key];
    return o && o.s > 0 ? [{ ...as(x, o.s, o.cx - (x.view.w * o.s) / 2, o.cy - (x.view.h * o.s) / 2), ...(o.r ? { r: o.r } : {}) }] : [];
  });
  taken.push(...set.map(box));
  const free = extras.filter((x) => !set.some((p) => p.key === x.key)).sort((a, b) => Number(!!a.view.iso) - Number(!!b.view.iso));
  for (const x of free) {
    const big = Math.max(x.view.w, x.view.h);
    const from = box(main[0]);
    const want: Pt = x.view.iso ? [SHEET.w, 0] : [(from.x0 + from.x1) / 2, (from.y0 + from.y1) / 2];
    const scales = x.view.iso ? ISO.map((mm) => mm / big) : SCALES.filter((s) => s <= main[0].s && s >= main[0].s / 2);
    const spot = freePlace(x, scales, want, taken);
    let p: Placed;
    if (spot) p = as(x, spot.s, spot.x, spot.y);
    else {
      left++;
      const s = scales[scales.length - 1] ?? main[0].s / 2;
      p = as(x, s, (AREA.x0 + AREA.x1) / 2 - (x.view.w * s) / 2, (AREA.y0 + AREA.y1) / 2 - (x.view.h * s) / 2);
    }
    set.push(p);
    taken.push(box(p));
  }
  return { placed: extras.map((x) => set.find((p) => p.key === x.key)!), left };
}
// The place nearest `want` where a view clears what's `taken`, at the first scale that has one.
type Spot = { s: number; x: number; y: number };
const nameUnder = (x: Pick<ExtraView, "section">) => (x.section ? 10 : 0); // a section's name goes below it
function* spots(x: ExtraView, s: number): Generator<{ r: Rect; at: Spot }> {
  const [w, h] = [x.view.w * s, x.view.h * s];
  const under = nameUnder(x);
  for (let px = MARGIN + 6; px + w <= SHEET.w - MARGIN - 6; px += 4)
    for (let py = MARGIN + 6; py + h + under <= SHEET.h - MARGIN - 6; py += 4) yield { r: { x0: px, y0: py, x1: px + w, y1: py + h + under }, at: { s, x: px, y: py } };
}
function freePlace(x: ExtraView, scales: number[], want: Pt, taken: Rect[], pad = 7): Spot | null {
  for (const s of scales) {
    let best: { at: Spot; far: number } | undefined;
    for (const { r, at } of spots(x, s)) {
      const far = Math.hypot(at.x + (x.view.w * s) / 2 - want[0], at.y + (x.view.h * s) / 2 - want[1]);
      if ((!best || far < best.far) && !taken.some((t) => hits(r, t, pad))) best = { at, far };
    }
    if (best) return best.at;
  }
  return null;
}
// The places of a drawing's views with one just added in the editor. A drawing nobody has arranged by hand
// makes room for it as it does for its own views (no place kept); in any other nothing moves, and the new
// view gets a place in free space.
export function withPlace(part: Part, title: TitleBlock, edits: DrawingEdits, extras: ExtraView[], x: ExtraView): DrawingEdits["views"] {
  const byHand = [edits.views, edits.moved, edits.shift, edits.arrows, edits.dims, edits.added].some((e) => e && Object.keys(e).length);
  if (!byHand) {
    const { views } = layoutFor(part, title, edits, [...extras, x]);
    const own = views.find((v) => v.key === x.key)!;
    const at = (v: PlacedView): Rect => ({ x0: v.x, y0: v.y, x1: v.x + v.w * v.s, y1: v.y + v.h * v.s });
    if (!views.some((v) => v !== own && hits(at(v), at(own), 0))) return edits.views;
  }
  return { ...edits.views, [x.key]: placeNew(turnViews(applyEdits(layoutFor(part, title, edits, extras), edits)), x) };
}
// Free space near the main view of a drawing as it stands (`d`, turned), smaller if it takes that; else
// clear of the other views at least, else where it covers least of them.
export function placeNew(d: Drawing, x: ExtraView): { cx: number; cy: number; s: number } {
  const main = d.views[0];
  const views = d.views.map((v): Rect => {
    const [w, h] = [v.w * v.s, v.h * v.s];
    const [c, s] = ((a) => [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))])(((v.r ?? 0) * Math.PI) / 180);
    const [hw, hh] = [(w * c + h * s) / 2, (w * s + h * c) / 2];
    const [cx, cy] = [v.x + w / 2, v.y + h / 2];
    return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
  });
  const words = [...d.dims.flatMap((m) => [dimLine(m), dimRect(m)]), ...d.notes.map((n) => noteBox(n.text, n.at, n.leader, tolWidth(n.tol)).rect), ...(d.letters ?? []).map((l) => ({ x0: l.at[0] - 3, y0: l.at[1] - 3, x1: l.at[0] + 3, y1: l.at[1] + 3 }))];
  const from = views[0];
  const want: Pt = [(from.x0 + from.x1) / 2, (from.y0 + from.y1) / 2];
  const scales = SCALES.filter((s) => s <= main.s && s >= main.s / 4);
  const half = scales.filter((s) => s >= main.s / 2);
  const all = [...views, ...words, ...CORNERS];
  const clear = [...views, CORNERS[0]];
  let spot = freePlace(x, half, want, all) ?? freePlace(x, half, want, all, 2) ?? freePlace(x, half, want, clear, 4) ?? freePlace(x, scales, want, clear, 4);
  if (!spot) {
    const over = (r: Rect) => clear.reduce((t, v) => t + Math.max(0, Math.min(r.x1, v.x1) - Math.max(r.x0, v.x0)) * Math.max(0, Math.min(r.y1, v.y1) - Math.max(r.y0, v.y0)), 0);
    let least = Infinity;
    for (const { r, at } of spots(x, scales[scales.length - 1] ?? main.s))
      if (over(r) < least) [least, spot] = [over(r), at];
  }
  // (Bigger than the sheet at every scale: its middle, for the member to shrink.)
  if (!spot) return { cx: SHEET.w / 2, cy: SHEET.h / 2 - 10, s: main.s / 4 };
  return { cx: spot.x + (x.view.w * spot.s) / 2, cy: spot.y + (x.view.h * spot.s) / 2, s: spot.s };
}

// Free space for a note a tool adds to a drawing as it's shown: clear of everything on it, arrows
// to the holes' centres.
export function noteSpot(d: Drawing, view: string, holes: Drawing["holes"], words: string): ReturnType<ReturnType<typeof noter>> {
  const placed = d.views.map((v): Placed => ({ key: v.key, view: { w: v.w, h: v.h, lines: [], holes: [] }, x: v.x, y: v.y, s: v.s }));
  const p = placed.find((x) => x.key === view)!;
  const at = (h: Drawing["holes"][number]): Pt => [(h.at[0] - p.x) / p.s, p.view.h - (h.at[1] - p.y) / p.s];
  const put = noter(placed, d.dims, undefined, d.notes.map((n) => noteBox(n.text, n.at, undefined, tolWidth(n.tol)).rect), Infinity);
  return put(p, holes.map((h) => ({ faceId: h.id, at: at(h), d: h.d })), words);
}
// Free space for a dimension between two points: outside its view on the nearer side, further out
// or on the other side when something is there. Its `off` (dimOff); aligned ones sit 8 mm off.
export function dimSpot(d: Drawing, m: Pick<Dim, "a" | "b" | "dir" | "text" | "tol" | "after">, view: string): number {
  if (m.dir === "a") return 8;
  const v = d.views.find((x) => x.key === view)!;
  const [lo, hi] = m.dir === "h" ? [v.y, v.y + v.h * v.s] : [v.x, v.x + v.w * v.s];
  const mid = m.dir === "h" ? (m.a[1] + m.b[1]) / 2 : (m.a[0] + m.b[0]) / 2;
  const first = mid - lo < hi - mid ? -1 : 1;
  // How bad it is to sit on each: a note with arrows can still move, a view or the BOM block can't.
  const rects: [Rect, number][] = [
    ...d.views.filter((x) => x.key !== view).map((x): [Rect, number] => [{ x0: x.x, y0: x.y, x1: x.x + x.w * x.s, y1: x.y + x.h * x.s }, 20]),
    ...d.dims.flatMap((x): [Rect, number][] => [[dimLine(x), 5], [dimRect(x), 20]]),
    ...d.notes.map((n): [Rect, number] => [noteBox(n.text, n.at).rect, n.points ? 1 : 20]),
    ...CORNERS.map((c): [Rect, number] => [c, 20]),
  ];
  let best = { off: 0, bad: Infinity };
  const at = (side: number, k: number) => (side < 0 ? lo - 8 - 3 * k : hi + 8 + 3 * k);
  for (let k = 0; k < 12; k++)
    for (const side of [first, -first]) {
      const dim: Dim = { ...m, id: "", at: at(side, k) };
      const own = [dimLine(dim), dimRect(dim)];
      const bad = own.reduce((t, r) => t + (inSheet(r) ? 0 : 50) + rects.reduce((s, [o, cost]) => s + (hits(r, o, 0.5) ? cost : 0), 0), 0);
      if (bad < best.bad) best = { off: dimOff(m.a, m.b, m.dir, dim.at), bad };
      if (!bad) return best.off;
    }
  return best.off;
}
// What lies on something it shouldn't, in words: text on text, on the BOM block or off the sheet,
// and a view on another. For a tool that can't see the sheet, or to check what it saw.
export function clashes(d: Drawing): string[] {
  const out: string[] = [];
  const text = [...d.notes.map((n) => ({ id: n.id, r: noteBox(n.text, n.at, undefined, tolWidth(n.tol)).rect })), ...d.dims.map((x) => ({ id: x.id, r: dimRect(x) }))];
  const views = d.views.map((v) => {
    const c = viewCorners(v);
    return { id: `view ${v.key}`, r: bboxOf(c) };
  });
  const each = (list: { id: string; r: Rect }[]) => list.forEach((a, i) => list.slice(i + 1).forEach((b) => hits(a.r, b.r, -0.3) && out.push(`${a.id} is on ${b.id}`)));
  each(text);
  each(views);
  for (const { id, r } of [...text, ...views]) {
    if (r.x0 < MARGIN || r.y0 < MARGIN || r.x1 > SHEET.w - MARGIN || r.y1 > SHEET.h - MARGIN) out.push(`${id} goes off the sheet`);
    else if (hits(r, CORNERS[0], -0.3)) out.push(`${id} is on the BOM block`);
  }
  // A note's or size's words over a view they don't belong to.
  for (const n of d.notes) for (const v of views) if (v.id !== `view ${n.view}` && hits(noteBox(n.text, n.at).rect, v.r, -0.3)) out.push(`${n.id} is on ${v.id}`);
  return [...new Set(out)];
}

function noter(views: Placed[], dims: Dim[], missed: () => void = () => {}, texts: Rect[] = [], arrows = MAX_ARROWS) {
  const solid: Rect[] = [...views.map(box), ...dims.map(dimLine), ...CORNERS];
  const text: Rect[] = [...dims.map(dimRect), ...texts];
  // One arrow to each hole's centre (Harel, 2026-12-23); past MAX_ARROWS only the first's, the
  // "12×" says the rest.
  return (p: Placed, holes: Hole[], words: string): Pick<Note, "leader" | "more" | "points" | "at"> => {
    const pointed = holes.length > arrows ? holes.slice(0, 1) : holes;
    const tips = pointed.map((h) => toSheet(p, h.at));
    const c: Pt = [tips.reduce((t, q) => t + q[0], 0) / tips.length, tips.reduce((t, q) => t + q[1], 0) / tips.length];
    const more = tips.length > 1 ? { more: tips.slice(1) } : {};
    const points = pointed.map((h): Ref => ({ v: p.key, p: h.at, hole: h.faceId }));
    const b = box(p);
    const rows = words.split("\n");
    const width = Math.max(...rows.map((l) => l.length)) * CHAR;
    const height = rows.length * ROW;
    const prefer = c[1] <= (b.y0 + b.y1) / 2 ? -1 : 1;
    let first: Pt | undefined;
    for (const side of [prefer, -prefer])
      for (let step = 0; step < 12; step++)
        for (const shift of [0, -12, 12, -24, 24, -40, 40, -60, 60]) {
          const x = Math.min(Math.max(c[0] - width / 2 + 8 + shift, MARGIN + 4), SHEET.w - MARGIN - 4 - width);
          const y = side < 0 ? b.y0 - 10 - height + 3.5 - step * 4 : b.y1 + 12 + step * 4;
          const at: Pt = [x, y];
          const { rect } = noteBox(words, at);
          first ??= at;
          if (!inSheet(rect) || solid.some((o) => hits(rect, o)) || text.some((o) => hits(rect, o) || tips.some((tip) => crosses(noteBox(words, at, tip).end!, tip, o)))) continue;
          text.push(rect);
          return { leader: tips[0], ...more, points, at };
        }
    missed();
    text.push(noteBox(words, first!).rect);
    return { leader: tips[0], ...more, points, at: first! };
  };
}

// Tap and bearing fit notes for the holes seen in these views; every other hole gets none. Holes
// of one kind in a view share one note with an arrow to each (Harel, 2026-12-23), a hole that
// opens only on the back apart from the others. `apart`: bearing holes with a note of their own.
function holeNotes(views: Placed[], place: ReturnType<typeof noter>, apart: Set<string>, ends?: Placed): Note[] {
  const notes: Note[] = [];
  const seen = new Set<string>();
  const times = (holes: Hole[]) => (holes.length > 1 ? `${holes.length}× ` : "");
  for (const p of views) {
    const take = (d: number) => {
      const found = p.view.holes.filter((h) => near(h.d, d) && !seen.has(h.faceId));
      found.forEach((h) => seen.add(h.faceId));
      return found;
    };
    const sides = (holes: Hole[]) => [holes.filter((h) => !h.back), holes.filter((h) => h.back)].filter((g) => g.length);
    for (const tap of TAPS)
      for (const holes of sides(take(tap.drillMm))) {
        const both = holes.every((h) => h.both) ? (p === ends ? ", both ends" : ", both sides") : "";
        const text = `${times(holes)}${tap.note}${both}${holes[0].back ? FROM_BACK : ""}`;
        notes.push({ id: `tap:${tap.drillMm}:${holes[0].faceId}`, kind: "tap", text, view: p.key, ...place(p, holes, text) });
      }
    for (const bearing of FIT_BORES) {
      const found = take(bearing.boreMm);
      const groups = [...sides(found.filter((h) => !apart.has(h.faceId))), ...found.filter((h) => apart.has(h.faceId)).map((h) => [h])];
      for (const holes of groups) {
        const text = `${times(holes)}${bearing.fit} fit for\n${bearing.name}\nØ${fmt(holes[0].d)}${holes[0].back ? FROM_BACK : ""}`;
        const id = holes.length > 1 ? `fits:${bearing.boreMm}:${p.key}${holes[0].back ? ":back" : ""}` : `fit:${holes[0].faceId}`;
        notes.push({ id, kind: "fit", text, view: p.key, ...place(p, holes, text) });
      }
    }
  }
  return notes;
}
const FROM_BACK = ", from the back";

// The bearing holes whose own note (`fit:<hole>`) a member changed before holes of a kind shared
// one: each keeps its note, so one hole's fit never passes to the others.
function notedApart(e: DrawingEdits): Set<string> {
  const ids = [...(e.hidden ?? []), ...(e.qa ?? []), ...(e.qaOff ?? []), ...[e.text, e.moved, e.arrows, e.shift, e.tips, e.tol, e.after, e.points].flatMap((m) => Object.keys(m ?? {}))];
  return new Set(ids.filter((id) => id.startsWith("fit:")).map((id) => id.slice(4)));
}
// A part's drawing laid out for its edits: its views where they were put and those holes apart. The
// edits themselves go on after (applyEdits).
export const layoutFor = (part: Part, title: TitleBlock, edits: DrawingEdits, extras?: ExtraView[]): Drawing => partDrawing(part, title, edits.views, extras, undefined, notedApart(edits));

// The biggest shop endmill that fits the tightest inner corner (TOOLS); smaller than every one,
// the corner's raw diameter, so the shop sees it needs a special tool.
export function maxToolText(r: number): string {
  const tool = TOOLS.filter((t) => t.mm <= 2 * r + 1e-6).sort((a, b) => b.mm - a.mm)[0];
  return `Max tool ${tool ? tool.label : `Ø${fmt(2 * r)}`} (inner corners R${fmt(r)})`;
}
const toolNote = (r?: number): Note[] => (r ? [{ id: "tool", kind: "tool", text: maxToolText(r), at: [MARGIN + 5, SHEET.h - MARGIN - 6] }] : []);

// A horizontal dimension across the top of a view, or a vertical one down its right side.
const across = (id: string, p: Placed, text: string, below = false): Dim => {
  const b = box(p);
  const y = below ? b.y1 : b.y0;
  return { id, a: [b.x0, y], b: [b.x1, y], at: below ? y + 8 : y - 8, dir: "h", text, view: p.key };
};
const down = (id: string, p: Placed, text: string): Dim => {
  const b = box(p);
  return { id, a: [b.x1, b.y0], b: [b.x1, b.y1], at: b.x1 + 8, dir: "v", text, view: p.key };
};

// `views`: where members put, sized and turned each view (edits.views). The views are laid out
// there, unturned; turnViews turns them once the edits are on.
// `extras`: views added with Add view (extra.ts), placed where `views` puts them.
// Callers with a member's edits use layoutFor.
export function partDrawing(part: Part, title: TitleBlock, views?: DrawingEdits["views"], extras: ExtraView[] = [], image?: string, apart: Set<string> = new Set()): Drawing {
  // With an added view nobody placed, the part's own views give way a few scales until it and the
  // notes have room.
  const loose = extras.some((x) => !((views?.[x.key]?.s ?? 0) > 0));
  let best: { d: Drawing; crowded: number } | undefined;
  for (let smaller = 0; smaller < (loose ? 5 : 1); smaller++) {
    const next = layOut(part, title, views, extras, image, apart, smaller);
    if (!best || next.crowded < best.crowded) best = next;
    if (!best.crowded) break;
  }
  return best!.d;
}

// The steps of a turned part: each one's length under the side view, its diameter off the end it's
// nearest to (Harel: every step has both).
function stepDims(steps: Step[], p: Placed, length: number): Dim[] {
  const b = box(p);
  const out = { left: 0, right: 0 };
  const dims = steps.map((st, i): Dim => {
    const side = st.from < length - st.to ? "left" : "right";
    const x = p.x + (side === "left" ? st.from : st.to) * p.s;
    const r = (st.d / 2) * p.s;
    const mid = (b.y0 + b.y1) / 2;
    const off = 9 + 12 * out[side]++;
    return { id: `dim:step-d:${i}`, a: [x, mid - r], b: [x, mid + r], at: side === "left" ? b.x0 - off : b.x1 + off, dir: "v", text: `Ø${fmt(st.d)}`, view: p.key };
  });
  return [...dims, ...steps.map((st, i): Dim => ({ id: `dim:step-l:${i}`, a: [p.x + st.from * p.s, b.y1], b: [p.x + st.to * p.s, b.y1], at: b.y1 + 9, dir: "h", text: fmt(st.to - st.from), view: p.key }))];
}
// A shaft's or standoff's bore: tapped at the sizes the team taps, else its diameter.
function boreText(d: number, both: boolean | undefined, length: number): { text: string; tapped: boolean } {
  const tap = SHAFT_TAPS.find((t) => near(d, t.drillMm));
  return tap ? { text: `${tap.note}${both && length > SHORT_TAPPED ? ", both ends" : ""}`, tapped: true } : { text: `Ø${fmt(d)}`, tapped: false };
}
// One bore, one size, right through: a tube's inside, or a shaft's tap at both ends.
export const plainBore = (bores: Bore[] | undefined): boolean => !bores?.length || (bores.every((b) => near(b.d, bores[0].d)) && bores.some((b) => b.open === "both"));
type HoleWords = { id: string; kind: Note["kind"]; text: string; faceIds: string[] };
const sized = (d: number, tap: { note: string } | undefined, tail: string): Pick<HoleWords, "kind" | "text"> => {
  if (tap) return { kind: "tap", text: `${tap.note}${tail}` };
  const fit = FIT_BORES.find((b) => near(d, b.boreMm));
  return fit ? { kind: "fit", text: `${fit.fit} fit for\n${fit.name}\nØ${fmt(d)}${tail}` } : { kind: "bore", text: `Ø${fmt(d)}${tail}` };
};
// Every bore of a turned part in words, with how deep it goes: a machinist can't see it from outside.
export function boreWords(bores: Bore[]): HoleWords[] {
  const done = new Set<Bore>();
  return bores.flatMap((b): HoleWords[] => {
    if (done.has(b)) return [];
    const tap = SHAFT_TAPS.find((t) => near(b.d, t.drillMm));
    const same = bores.filter((x) => !done.has(x) && near(x.d, b.d));
    const say = (list: Bore[], tail: string): HoleWords[] => {
      list.forEach((x) => done.add(x));
      return [{ id: `bore:${b.faceId}`, ...sized(b.d, tap, tail), faceIds: list.map((x) => x.faceId) }];
    };
    if (b.open === "both") return say(same.filter((x) => x.open === "both"), " through");
    if (!b.open) return say([b], ` groove, ${fmt(b.to - b.from)} wide`);
    const mate = same.find((x) => x !== b && x.open && x.open !== b.open && x.open !== "both" && Math.abs(x.depth! - b.depth!) < 0.05);
    if (mate) return say([b, mate], `, ${fmt(b.depth!)} deep, both ends`);
    return say([b], `, ${fmt(b.depth!)} deep${b.open === "back" ? FROM_BACK : ""}`);
  });
}
// Holes off a turned part's axis in words: how many, their size or tap, how deep, and where from.
export const drilledWords = (list: Drilled[]): HoleWords[] =>
  list.map((h) => {
    const tail = `${h.depth ? `, ${fmt(h.depth)} deep` : ""}${h.both ? ", both sides" : h.one ? ", one side" : ""}${h.back ? FROM_BACK : ""}`;
    const w = sized(h.d, TAPS.find((t) => near(h.d, t.drillMm)), tail);
    return { id: `hole:${h.faceIds[0]}`, ...w, text: `${h.n > 1 ? `${h.n}× ` : ""}${w.text}`, faceIds: h.faceIds };
  });

// A turned part's bores and holes, each kind a note with arrows to the ones the views show: on the
// end view, and across the axis on the side view. One no view shows is said all the same.
function turnedNotes(part: { bores?: Bore[]; drilled?: Drilled[] }, side: Placed, end: Placed, put: ReturnType<typeof noter>): Note[] {
  const across = new Set((part.drilled ?? []).filter((h) => h.across).flatMap((h) => h.faceIds));
  return [...boreWords(part.bores ?? []), ...drilledWords(part.drilled ?? [])].map((w): Note => {
    const on = across.has(w.faceIds[0]) ? side : end;
    const seen = on.view.holes.filter((h) => w.faceIds.includes(h.faceId));
    // A bore has one place on the end view, and a hidden one is still in its middle.
    const middle: Hole = { faceId: w.faceIds[0], at: [on.view.w / 2, on.view.h / 2], d: 0 };
    const at = on === end && w.id.startsWith("bore:") ? [seen[0] ?? middle] : seen;
    const spot = put(on, at.length ? at : [middle], w.text);
    return { id: w.id, kind: w.kind, text: w.text, view: on.key, ...(at.length ? spot : { at: spot.at }) };
  });
}

function layOut(part: Part, title: TitleBlock, views: DrawingEdits["views"], extras: ExtraView[], image: string | undefined, apart: Set<string>, smaller: number): { d: Drawing; crowded: number } {
  let crowded = 0;
  let placed: Placed[];
  const at = (list: Placed[]) =>
    list.map((p): Placed => {
      const o = views?.[p.key];
      if (!o || !(o.s > 0)) return p;
      return { ...p, s: o.s, x: o.cx - (p.view.w * o.s) / 2, y: o.cy - (p.view.h * o.s) / 2, ...(o.r ? { r: o.r } : {}) };
    });
  let dims: Dim[] = [];
  let notes: Note[] = [];
  let stock: string;
  // The added views go in once the part's own views and sizes are laid out, the notes after both.
  let added: Placed[] = [];
  const note = (texts: Rect[] = []) => {
    const more = fitExtras(extras, placed, dims, views);
    added = more.placed;
    crowded += more.left;
    const names = extras.flatMap((x) => (x.section ? [noteBox(...sectionName(x, added.find((p) => p.key === x.key)!)).rect] : []));
    return noter([...placed, ...added], dims, () => crowded++, [...names, ...texts]);
  };

  if (part.kind === "plate") {
    placed = at(arrange([part.front], part.side, true, { main: () => "front", beside: "side" }, smaller));
    const [front, side] = placed;
    // The bounding sizes too (Harel, 2026-12-22): X under the plate, Y on its right.
    dims = [across("dim:thickness", side, fmt(part.thickness)), across("dim:overall-x", front, fmt(part.front.w), true), down("dim:overall-y", front, fmt(part.front.h))];
    notes = [...holeNotes([front], note(), apart), ...toolNote(part.minInnerRadius)];
    stock = `${fmt(part.thickness)} mm plate`;
  } else if (part.kind === "square-tube") {
    placed = at(arrange(part.long, part.end, false, { main: (i) => `long${i}`, beside: "end" }, smaller));
    const end = placed[placed.length - 1];
    const [x, y] = part.size;
    dims = [across("dim:length", placed[0], fmt(part.length)), across("dim:width", end, fmt(x), true), down("dim:height", end, fmt(y))];
    if (part.wall) {
      const b = box(end);
      dims.push({ id: "dim:wall", a: [b.x0, b.y0], b: [b.x0 + part.wall * end.s, b.y0], at: b.y0 - 8, dir: "h", text: fmt(part.wall), view: end.key });
    }
    notes = [...holeNotes(placed, note(), apart, end), ...toolNote(part.minInnerRadius)];
    // A solid bar is a bar, or plate stock when its BOM material is a plate (CNC'd from it).
    const [thin, wide] = [Math.min(x, y), Math.max(x, y)];
    stock = !part.solid
      ? `${fmt(x)}×${fmt(y)}${part.wall ? `×${fmt(part.wall)}` : ""} tube, ${fmt(part.length)} long`
      : /plate/i.test(title.material ?? "")
        ? `${fmt(thin)} mm plate, ${fmt(wide)}×${fmt(part.length)}`
        : `${fmt(x)}×${fmt(y)} bar, ${fmt(part.length)} long`;
  } else if (part.kind === "hex-shaft") {
    placed = at(arrange([part.side], part.end, false, { main: () => "side", beside: "end" }, smaller));
    const [side, end] = placed;
    dims = [{ ...across("dim:length", side, fmt(part.length)), tol: LENGTH_TOL }, down("dim:flats", end, fmt(part.acrossFlats)), ...stepDims(part.steps ?? [], side, part.length)];
    const put = note();
    const bore = end.view.holes[0];
    if (!plainBore(part.bores)) notes = turnedNotes(part, side, end, put);
    else {
      if (bore && (!part.bores || part.bore)) {
        const { text } = boreText(bore.d, part.boreBoth, part.length);
        notes = [{ id: `bore:${bore.faceId}`, kind: "bore", text, view: end.key, ...put(end, [bore], text) }];
      }
      notes.push(...turnedNotes({ ...part, bores: undefined }, side, end, put));
    }
    stock = `${fmt(part.acrossFlats)} hex, ${fmt(part.length)} long`;
  } else if (part.kind === "block") {
    const { front: face, side: left, top, size, round } = part;
    placed = at(arrange(top ? [face, top] : [face], left, false, { main: (i) => (i ? "top" : "front"), beside: "side" }, smaller));
    const [front, side] = [placed[0], placed[placed.length - 1]];
    dims = round
      ? [across("dim:od", front, `Ø${fmt(size[0])}`, true), across("dim:depth", side, fmt(size[2]))]
      : [across("dim:width", front, fmt(size[0])), down("dim:height", front, fmt(size[1])), across("dim:depth", side, fmt(size[2]))];
    notes = holeNotes(placed, note(), apart);
    stock = round ? `Ø${fmt(size[0])}×${fmt(size[2])}` : size.map(fmt).join("×");
  } else {
    placed = at(arrange([part.side], part.end, false, { main: () => "side", beside: "end" }, smaller));
    const [side, end] = placed;
    const b = box(end);
    const cx = (b.x0 + b.x1) / 2;
    const cy = (b.y0 + b.y1) / 2;
    const plain = plainBore(part.bores);
    const bore = plain ? end.view.holes.find((h) => near(h.d, part.id ?? 0)) : undefined;
    const bored = part.id && bore ? boreText(part.id, part.boreBoth, part.length) : null;
    dims = [
      { ...across("dim:length", side, fmt(part.length)), ...(!part.id || bored?.tapped || (!plain && part.bores!.every((b) => SHAFT_TAPS.some((t) => near(b.d, t.drillMm)))) ? { tol: LENGTH_TOL } : {}) },
      across("dim:od", end, `Ø${fmt(part.od)}`, true),
      ...stepDims(part.steps ?? [], side, part.length),
    ];
    if (!plain) {
      // Blind or in steps: each bore with its depth, not one inner size and a wall.
      notes = turnedNotes(part, side, end, note());
    } else if (bored?.tapped) {
      // A standoff: its tap, not a tube's inner size and wall.
      const put = note();
      notes = [{ id: `bore:${bore!.faceId}`, kind: "bore", text: bored.text, view: end.key, ...put(end, [bore!], bored.text) }, ...turnedNotes({ ...part, bores: undefined }, side, end, put)];
    } else if (part.id) {
      const r = (part.id / 2) * end.s;
      dims.push({ id: "dim:id", a: [cx - r, cy], b: [cx + r, cy], at: b.y0 - 8, dir: "h", text: `Ø${fmt(part.id)}`, view: end.key });
      notes = [{ id: "wall", kind: "size", text: `Wall ${fmt((part.od - part.id) / 2)}`, at: [b.x0, b.y1 + 18], view: end.key }];
      notes.push(...turnedNotes({ ...part, bores: undefined }, side, end, note([noteBox(notes[0].text, notes[0].at).rect])));
    } else notes = turnedNotes(part, side, end, note());
    stock = `Ø${fmt(part.od)}${part.id && plain ? `×${fmt((part.od - part.id) / 2)}` : ""} tube, ${fmt(part.length)} long`;
  }

  placed = [...placed, ...added];

  // A section view: its name under it, and its cutting line on the first view it shows in.
  const cuts: Line[] = [];
  const letters: NonNullable<Drawing["letters"]> = [];
  for (const x of extras) {
    const p = placed.find((q) => q.key === x.key);
    if (!p || !x.section) continue;
    const [text, at] = sectionName(x, p);
    notes.push({ id: `section:${x.key}`, kind: "section", text, at, view: p.key });
    for (const q of placed) {
      const line = q.key === p.key ? null : cuttingLine(q, x.section);
      if (!line) continue;
      cuts.push(...line.lines);
      letters.push(...line.ends.map((at) => ({ at, text: x.section!.name, view: q.key })));
      break;
    }
  }

  const picks = snapsOf(placed);
  const d: Drawing = {
    kind: part.kind,
    sheet: SHEET,
    lines: [...placed.flatMap(viewLines), ...cuts],
    ...(letters.length ? { letters } : {}),
    views: placed.map((p): PlacedView => ({ key: p.key, x: p.x, y: p.y, s: p.s, w: p.view.w, h: p.view.h, ...(p.r ? { r: p.r } : {}), ...(p.href ? { href: p.href } : {}) })),
    holes: [...placed.flatMap((p) => p.view.holes.map((h) => ({ id: h.faceId, view: p.key, at: toSheet(p, h.at), r: (h.d / 2) * p.s, d: h.d }))), ...picks.circles],
    snaps: picks.snaps,
    edges: picks.edges,
    dims,
    notes,
    title,
    stock,
    ...(image ? { image: { href: image, x: MARGIN + 4, y: MARGIN + 4, w: 50, h: 38 } } : {}),
  };
  return { d, crowded };
}

// A section's name and where it goes, centred under its view.
function sectionName(x: ExtraView, p: Placed): [string, Pt] {
  const b = box(p);
  const text = `Section ${x.section!.name}-${x.section!.name}`;
  return [text, [(b.x0 + b.x1) / 2 - (text.length * CHAR) / 2, b.y1 + 8]];
}

// A section's cutting line on a view that sees its plane edge on: a chain line just past the view,
// an arrow at each end the way the section looks, and where its letters go.
function cuttingLine(p: Placed, cut: { w: V3; at: number }): { lines: Line[]; ends: Pt[] } | null {
  const ax = p.view.axes;
  if (!ax || Math.abs(dot(ax.w, cut.w)) > 1e-3) return null;
  const n: Pt = [dot(cut.w, ax.h), dot(cut.w, cross(ax.w, ax.h))];
  const c = cut.at - n[0] * ax.o[0] - n[1] * ax.o[1]; // n · (x, y) = c in the view's own mm
  const pad = 5 / p.s;
  // Where the line meets the view's box, a little outside it.
  const [x0, y0, x1, y1] = [-pad, -pad, p.view.w + pad, p.view.h + pad];
  const on: Pt[] = [];
  if (Math.abs(n[1]) > 1e-9) for (const x of [x0, x1]) on.push([x, (c - n[0] * x) / n[1]]);
  if (Math.abs(n[0]) > 1e-9) for (const y of [y0, y1]) on.push([(c - n[1] * y) / n[0], y]);
  const inBox = on.filter((q) => q[0] >= x0 - 1e-6 && q[0] <= x1 + 1e-6 && q[1] >= y0 - 1e-6 && q[1] <= y1 + 1e-6);
  const a = inBox[0];
  const b = inBox.find((q) => Math.hypot(q[0] - a[0], q[1] - a[1]) > pad);
  if (!a || !b) return null;
  const [A, B] = [toSheet(p, a), toSheet(p, b)];
  // The section looks along -w; the sheet's y runs down.
  const look: Pt = [-n[0], n[1]];
  const arrow = (q: Pt): Line[] => {
    const tip: Pt = [q[0] + look[0] * 5, q[1] + look[1] * 5];
    const wing = (s: number): Pt => [tip[0] - look[0] * 2.2 - look[1] * s, tip[1] - look[1] * 2.2 + look[0] * s];
    return [{ pts: [q, tip], stroke: "visible", view: p.key }, { pts: [wing(0.9), tip, wing(-0.9)], stroke: "visible", view: p.key }];
  };
  // Past the arrow's tip: beside the line's end it would sit on an overall dimension's number.
  const letter = (q: Pt): Pt => [q[0] + look[0] * 8, q[1] + look[1] * 8];
  return { lines: [{ pts: [A, B], stroke: "center", view: p.key }, ...arrow(A), ...arrow(B)], ends: [letter(A), letter(B)] };
}

// What the editor's Dimension tool snaps to: each view's line ends and corners, its box corners,
// its hole centres, and its straight edges (a click on one dimensions its length).
function snapsOf(placed: Placed[]): Pick<Drawing, "snaps" | "edges"> & { circles: Drawing["holes"] } {
  const circles: Drawing["holes"] = [];
  const snaps: Drawing["snaps"] = [];
  const edges: Drawing["edges"] = [];
  const seen = new Set<string>();
  const add = (at: Pt, view: string, kind: "vertex" | "center") => {
    const k = `${view}:${at[0].toFixed(2)},${at[1].toFixed(2)}`;
    if (seen.has(k)) return;
    seen.add(k);
    snaps.push({ at, view, kind });
  };
  for (const p of placed) {
    if (p.view.iso) continue; // nothing on it is a true size
    for (const l of p.view.lines) {
      const pts = l.map((q) => toSheet(p, q));
      // A whole circle: its centre is a point to dimension to, its rim gives its Ø.
      const c = circleOf(l);
      if (c) {
        const sameHole = p.view.holes.some((h) => Math.hypot(h.at[0] - c.at[0], h.at[1] - c.at[1]) < 0.05 && Math.abs(h.d / 2 - c.r) < 0.05);
        if (!sameHole) {
          circles.push({ id: `circle:${p.key}:${c.at[0].toFixed(2)},${c.at[1].toFixed(2)}:${c.r.toFixed(2)}`, view: p.key, at: toSheet(p, c.at), r: c.r * p.s, d: 2 * c.r, circle: true });
          add(toSheet(p, c.at), p.key, "center");
        }
        continue;
      }
      add(pts[0], p.key, "vertex");
      add(pts[pts.length - 1], p.key, "vertex");
      // A box outline (5 points) or a polyline's straight runs: every segment of 2+ mm.
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 2) continue;
        if (l.length <= 5) add(b, p.key, "vertex");
        if (l.length === 2 || l.length === 5) edges.push({ a, b, view: p.key });
      }
    }
    for (const h of p.view.holes) add(toSheet(p, h.at), p.key, "center");
  }
  return { snaps, edges, circles };
}

// A closed polyline that is a circle (its points all the same distance from their middle, 2%),
// in the view's own mm: its centre and radius.
function circleOf(l: [number, number][]): { at: Pt; r: number } | null {
  if (l.length < 12) return null;
  const [f, e] = [l[0], l[l.length - 1]];
  const ring = Math.hypot(f[0] - e[0], f[1] - e[1]) < 1e-3 ? l.slice(1) : l;
  const at: Pt = [ring.reduce((s, q) => s + q[0], 0) / ring.length, ring.reduce((s, q) => s + q[1], 0) / ring.length];
  const rs = ring.map((q) => Math.hypot(q[0] - at[0], q[1] - at[1]));
  const r = rs.reduce((s, x) => s + x, 0) / rs.length;
  if (r < 0.3 || rs.some((x) => Math.abs(x - r) > 0.02 * r)) return null;
  // Closed: the ends meet (or nearly: one step apart at most).
  const step = (2 * Math.PI * r) / ring.length;
  if (Math.hypot(f[0] - e[0], f[1] - e[1]) > step * 1.5) return null;
  return { at, r };
}

// A view-relative point on the sheet, or null when its view is gone (the part was read as
// another kind, or a tube lost a drilled face). On a hole's centre, or its edge with `ang`, when
// the hole is still there.
// Points on a turned drawing (Drawing.turned) are turned with their view; `ang` is kept unturned.
export function refToSheet(d: Pick<Drawing, "views" | "holes" | "turned">, ref: Ref): Pt | null {
  const v = d.views.find((x) => x.key === ref.v);
  const xf = v && d.turned ? viewXf(v) : null;
  if (ref.hole) {
    const h = d.holes.find((x) => x.id === ref.hole && x.view === ref.v) ?? d.holes.find((x) => x.id === ref.hole);
    if (h && ref.ang == null) return h.at;
    const ang = (ref.ang ?? 0) + (xf ? xf.rad : 0);
    if (h) return [h.at[0] + Math.cos(ang) * h.r, h.at[1] + Math.sin(ang) * h.r];
  }
  if (!v) return null;
  const p: Pt = [v.x + ref.p[0] * v.s, v.y + (v.h - ref.p[1]) * v.s];
  return xf ? xf.fwd(p) : p;
}

// A view's turn about its centre: fwd takes an unturned sheet point to where it's drawn, inv
// back; vec / unvec turn a direction.
export type ViewXf = { c: Pt; deg: number; rad: number; turned: boolean; fwd: (p: Pt) => Pt; inv: (p: Pt) => Pt; vec: (p: Pt) => Pt; unvec: (p: Pt) => Pt };
export function viewXf(v: PlacedView): ViewXf {
  const c: Pt = [v.x + (v.w * v.s) / 2, v.y + (v.h * v.s) / 2];
  const deg = v.r ?? 0;
  const rad = (deg * Math.PI) / 180;
  const [cos, sin] = [Math.cos(rad), Math.sin(rad)];
  const vec = (p: Pt): Pt => [p[0] * cos - p[1] * sin, p[0] * sin + p[1] * cos];
  const unvec = (p: Pt): Pt => [p[0] * cos + p[1] * sin, -p[0] * sin + p[1] * cos];
  const fwd = (p: Pt): Pt => plus(c, vec(minus2(p, c)));
  const inv = (p: Pt): Pt => plus(c, unvec(minus2(p, c)));
  return { c, deg, rad, turned: Math.abs(deg % 360) > 1e-9, fwd, inv, vec, unvec };
}
// The view's four corners as drawn (top left, top right, bottom right, bottom left).
export function viewCorners(v: PlacedView): Pt[] {
  const xf = viewXf(v);
  const [x1, y1] = [v.x + v.w * v.s, v.y + v.h * v.s];
  return ([[v.x, v.y], [x1, v.y], [x1, y1], [v.x, y1]] as Pt[]).map(xf.fwd);
}

// A dimension turned with its view: a horizontal or vertical one becomes aligned, measuring
// along its turned direction, its line and text the same distance from the part as before.
export function turnDim(d: Dim, xf: ViewXf): Dim {
  if (!xf.turned) return d;
  const f = dimFrame(d);
  const u = minus2(f.P(1, 0), f.P(0, 0));
  const line = xf.fwd(f.P(f.pa, f.at));
  const text = xf.fwd(f.P(f.tc, f.at));
  const out: Dim = { ...d, dir: "a", a: xf.fwd(d.a), b: xf.fwd(d.b), u: xf.vec(u), at: 0 };
  delete out.tx;
  out.at = dimFrame(out).local(line)[1];
  const g = dimFrame(out);
  const tx = g.local(text)[0] - g.home;
  return Math.abs(tx) > 1e-6 ? { ...out, tx } : out;
}
// A note turned with its view: its arrow tip turns, its text stays level and moves with it.
export function turnNote(n: Note, xf: ViewXf): Note {
  if (!xf.turned) return n;
  const { rect } = noteBox(n.text, n.at);
  const c: Pt = [(rect.x0 + rect.x1) / 2, (rect.y0 + rect.y1) / 2];
  return { ...n, at: plus(n.at, minus2(xf.fwd(c), c)), ...(n.leader ? { leader: xf.fwd(n.leader) } : {}), ...(n.more ? { more: n.more.map(xf.fwd) } : {}) };
}

// Each view's lines, holes, snaps, notes and dimensions turned with it, for drawing (the edits
// are applied before, on the unturned views). Lines are matched to views by where they lie.
export function turnViews(d: Drawing): Drawing {
  if (d.turned) return d;
  const xfs = new Map(d.views.filter((v) => v.r && Math.abs(v.r % 360) > 1e-9).map((v) => [v.key, viewXf(v)]));
  if (!xfs.size) return { ...d, turned: true };
  const of = (key?: string) => (key ? xfs.get(key) : undefined);
  return {
    ...d,
    turned: true,
    lines: d.lines.map((l) => {
      const xf = of(l.view);
      return xf ? { ...l, pts: l.pts.map(xf.fwd) } : l;
    }),
    holes: d.holes.map((h) => (of(h.view) ? { ...h, at: of(h.view)!.fwd(h.at) } : h)),
    snaps: d.snaps.map((s) => (of(s.view) ? { ...s, at: of(s.view)!.fwd(s.at) } : s)),
    edges: d.edges.map((e) => (of(e.view) ? { ...e, a: of(e.view)!.fwd(e.a), b: of(e.view)!.fwd(e.b) } : e)),
    ...(d.letters ? { letters: d.letters.map((l) => (of(l.view) ? { ...l, at: of(l.view)!.fwd(l.at) } : l)) } : {}),
    dims: d.dims.map((x) => (of(x.view) ? turnDim(x, of(x.view)!) : x)),
    notes: d.notes.map((n) => (of(n.view) ? turnNote(n, of(n.view)!) : n)),
  };
}
const minus2 = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];

// The view a sheet point is on (or within 15 mm of, for notes placed beside a view), as a Ref.
// `view` pins it to one view (a dimension's second point). `hole`: that hole's edge, facing the
// point; with `centre`, its centre.
export function sheetToRef(d: Pick<Drawing, "views" | "holes" | "turned">, at: Pt, opts: { view?: string; hole?: string; centre?: boolean } = {}): Ref | null {
  // On a turned drawing, the point as it would sit on each view unturned.
  const flat = (v: PlacedView) => (d.turned ? viewXf(v).inv(at) : at);
  const dist = (v: PlacedView) => {
    const p = flat(v);
    const dx = Math.max(v.x - p[0], 0, p[0] - (v.x + v.w * v.s));
    const dy = Math.max(v.y - p[1], 0, p[1] - (v.y + v.h * v.s));
    return Math.hypot(dx, dy);
  };
  const v = opts.view ? d.views.find((x) => x.key === opts.view) : [...d.views].sort((a, b) => dist(a) - dist(b))[0];
  if (!v || (!opts.view && dist(v) > 15)) return null;
  const p = flat(v);
  const ref: Ref = { v: v.key, p: [(p[0] - v.x) / v.s, v.h - (p[1] - v.y) / v.s] };
  const h = opts.hole ? (d.holes.find((x) => x.id === opts.hole && x.view === v.key) ?? d.holes.find((x) => x.id === opts.hole)) : undefined;
  if (h && opts.centre) return { ...ref, hole: h.id };
  const turn = d.turned ? viewXf(v).rad : 0;
  return h ? { ...ref, hole: h.id, ang: Math.atan2(at[1] - h.at[1], at[0] - h.at[0]) - turn } : ref;
}

// A dimension's length in the part's millimetres: the run between two points of one view along
// its direction (straight between them when aligned), at that view's scale.
export function measure(d: Pick<Drawing, "views">, view: string, a: Pt, b: Pt, dir: DimDir): number {
  const v = d.views.find((x) => x.key === view);
  const run = dir === "h" ? Math.abs(b[0] - a[0]) : dir === "v" ? Math.abs(b[1] - a[1]) : Math.hypot(b[0] - a[0], b[1] - a[1]);
  return v ? run / v.s : run;
}

// A placed dimension's line: `off` sheet mm beyond the point furthest that way (above, below,
// left or right), so it keeps clear of the part when the drawing is laid out again.
export function dimAt(a: Pt, b: Pt, dir: "h" | "v", off: number): number {
  const [pa, pb] = dir === "h" ? [a[1], b[1]] : [a[0], b[0]];
  return off < 0 ? Math.min(pa, pb) + off : Math.max(pa, pb) + off;
}
export function dimOff(a: Pt, b: Pt, dir: "h" | "v", at: number): number {
  const [pa, pb] = dir === "h" ? [a[1], b[1]] : [a[0], b[0]];
  return at < Math.min(pa, pb) ? at - Math.min(pa, pb) : at - Math.max(pa, pb);
}

const plus = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];

// Whether a member already dimensioned the plate's whole X or Y by hand (drawings made before
// 2026-12-22 had no automatic one): then the automatic one isn't drawn beside it.
export function overallDrawn(d: Pick<Drawing, "views" | "holes" | "turned">, e: DrawingEdits, axis: "x" | "y"): boolean {
  const v = d.views.find((x) => x.key === "front");
  if (!v) return false;
  const [i, size] = axis === "x" ? [0, v.w] : [1, v.h];
  return (e.dims ?? []).some((m) => m.a.v === "front" && m.b.v === "front" && !e.hidden?.includes(m.id) && (m.dir === (axis === "x" ? "h" : "v") || (m.dir === "a" && Math.abs(m.a.p[1 - i] - m.b.p[1 - i]) < 0.05)) && Math.abs(Math.abs(m.a.p[i] - m.b.p[i]) - size) < 0.05);
}

// The member's edits on top of the automatic notes and dimensions: hidden, retyped or moved ones
// (a note's text and arrow apart), and the notes and dimensions they added. Positions are kept
// against the part (Ref) or as a shift from where the drawing put them, so they stay put when the
// drawing is made again at another scale; older saves' sheet positions still work.
// On the unturned drawing: a shift or an added note's `off` is in its view's own unturned frame,
// so it turns with the view (turnViews, after).
export function applyEdits(d: Drawing, e: DrawingEdits): Drawing {
  const hidden = new Set(e.hidden ?? []);
  for (const axis of ["x", "y"] as const) if (overallDrawn(d, e, axis)) hidden.add(`dim:overall-${axis}`);
  // A dimension's tolerance and the words after its number (the Dimension / Note popup).
  const extras = (id: string): Pick<Dim, "tol" | "after"> => {
    // [0, 0] takes off the tolerance the drawing gives a length by itself.
    const [tol, after] = [e.tol?.[id], e.after?.[id]?.trim()];
    return { ...(tol ? { tol: tol[0] || tol[1] ? tol : undefined } : {}), ...(after ? { after } : {}) };
  };
  // Where a note's arrow points, on its own view's unturned frame (an arrow can reach another view,
  // turned another way).
  const tipOn = (ref: Ref, view?: string): Pt | null => {
    const p = refToSheet(d, ref);
    const [from, to] = [d.views.find((v) => v.key === ref.v), d.views.find((v) => v.key === view)];
    return p && from && to && from !== to ? viewXf(to).inv(viewXf(from).fwd(p)) : p;
  };
  // A note's other arrows as a member left them (`edits.points`), in place of the drawing's own.
  const others = (id: string, view?: string): Pick<Note, "more" | "points"> => {
    const points = e.points?.[id];
    if (!points) return {};
    const more = points.map((r) => tipOn(r, view)).filter((q): q is Pt => !!q);
    return { more: more.length ? more : undefined, points: undefined };
  };
  const notes: Note[] = d.notes
    .filter((n) => !hidden.has(n.id))
    .map((n) => {
      const tip = e.tips?.[n.id] ? tipOn(e.tips[n.id], n.view) : null;
      const shift = e.shift?.[n.id];
      return {
        ...n,
        ...(e.text?.[n.id] != null ? { text: e.text[n.id] } : {}),
        ...(e.tol?.[n.id] ? { tol: e.tol[n.id] } : {}),
        ...(shift ? { at: plus(n.at, shift) } : e.moved?.[n.id] ? { at: e.moved[n.id] } : {}),
        ...(tip ? { leader: tip } : e.arrows?.[n.id] ? { leader: e.arrows[n.id] } : {}),
        ...others(n.id, n.view),
      };
    });
  for (const a of e.added ?? []) {
    if (hidden.has(a.id)) continue;
    const link = a.fitTargetName && (a.fitPartId || a.fitInventoryItemId) ? { name: a.fitTargetName, ...(a.fitPartId ? { partId: a.fitPartId } : { itemId: a.fitInventoryItemId }) } : undefined;
    const tip = a.ref ? refToSheet(d, a.ref) : null;
    const at = tip && a.off ? plus(tip, a.off) : a.at;
    const hole = a.dia && a.ref?.hole ? (d.holes.find((h) => h.id === a.ref!.hole && h.view === a.ref!.v) ?? d.holes.find((h) => h.id === a.ref!.hole)) : undefined;
    let leader = tip ?? a.leader;
    const extra = leader ? others(a.id, tip && a.ref ? a.ref.v : undefined) : {};
    // A Ø note reads the hole's size, the sign before the number; the popup's words go below it.
    const times = a.dia && extra.more ? `${extra.more.length + 1}× ` : "";
    const size = a.dia && !a.text.trim() ? (hole ? `${times}Ø${fmt(hole.d)}` : "Ø") : a.text;
    const after = a.dia ? e.after?.[a.id]?.trim() : "";
    const text = after ? `${size}\n${after}` : size;
    const tol = e.tol?.[a.id];
    // Its arrows stop on the edge and run at the centre, wherever the text goes.
    if (a.dia) {
      const aim = (h: Drawing["holes"][number] | undefined, p: Pt): Pt => {
        if (!h || h.view !== a.ref?.v) return p;
        const to = noteBox(text, at, h.at, tolWidth(tol)).end!;
        const l = Math.hypot(to[0] - h.at[0], to[1] - h.at[1]) || 1;
        return [h.at[0] + ((to[0] - h.at[0]) / l) * h.r, h.at[1] + ((to[1] - h.at[1]) / l) * h.r];
      };
      if (leader) leader = aim(hole, leader);
      if (extra.more) extra.more = extra.more.map((p) => aim(d.holes.find((h) => h.view === a.ref?.v && Math.abs(Math.hypot(p[0] - h.at[0], p[1] - h.at[1]) - h.r) < 0.01), p));
    }
    notes.push({ id: a.id, kind: a.dia ? "dia" : "custom", text, at, added: true, ...(leader ? { leader } : {}), ...(link ? { link } : {}), ...(tip && a.ref ? { view: a.ref.v } : {}), ...(tol ? { tol } : {}), ...extra });
  }
  const dims: Dim[] = d.dims
    .filter((x) => !hidden.has(x.id))
    .map((x) => {
      // A shift is sheet mm: across the line moves the line, along it slides the text.
      const shift = e.shift?.[x.id];
      const [across, along] = shift ? (x.dir === "h" ? [shift[1], shift[0]] : [shift[0], shift[1]]) : [0, 0];
      return { ...x, ...(e.text?.[x.id] != null ? { text: e.text[x.id] } : {}), ...(shift ? { at: x.at + across, ...(along ? { tx: along } : {}) } : {}), ...extras(x.id) };
    });
  for (const m of e.dims ?? []) {
    if (hidden.has(m.id)) continue;
    const [a, b] = [refToSheet(d, m.a), refToSheet(d, m.b)];
    if (!a || !b) continue;
    const text = m.text?.trim() ? m.text : fmt(measure(d, m.a.v, a, b, m.dir));
    const at = m.dir === "a" ? m.off : dimAt(a, b, m.dir, m.off);
    dims.push({ id: m.id, a, b, dir: m.dir, at, text, added: true, view: m.a.v, ...(m.tx ? { tx: m.tx } : {}), ...extras(m.id) });
  }
  return { ...d, notes, dims };
}

// Fit notes the drawing made itself (bearings) name what they fit; one whose line matches a part
// or inventory item by name links to it, like a note added with the Fit picker.
export function linkNotes(d: Drawing, targets: { name: string; partId?: string; itemId?: string }[]): Drawing {
  if (!targets.length) return d;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const byName = new Map<string, (typeof targets)[number]>();
  for (const t of targets) if (!byName.has(norm(t.name))) byName.set(norm(t.name), t);
  const notes = d.notes.map((nt) => {
    if (nt.link || nt.kind === "tool") return nt;
    const line = nt.text.split("\n").find((l) => byName.has(norm(l)));
    const t = line ? byName.get(norm(line))! : undefined;
    return t ? { ...nt, link: { name: line!.trim(), ...(t.partId ? { partId: t.partId } : { itemId: t.itemId }) } } : nt;
  });
  return { ...d, notes };
}
