// What kind of stock a part is cut from, and the views and sizes its drawing needs
// (plan/auto-drawings.md): plates, square tubes, hex shafts and round parts, with their turned steps. Anything
// else is drawn from the 3D model (`readBlock`).

import { type Body, type Face, type V3, cross, dot, parallel, sub, unit } from "./brep";

// `both`: the same hole is on the far side too (through both walls, or at both ends). `back`: it
// opens only to the far side (a bearing seat cut from the back), so its note says so.
export type Hole = { faceId: string; at: [number, number]; d: number; both?: boolean; back?: boolean }; // view coordinates, mm
// How a view sits in the part: seen looking down -w with h to the right, `o` its bottom left (mm
// along h and along up, w × h). A section's cutting line is drawn on a view through it.
export type ViewAxes = { w: V3; h: V3; o: [number, number] };
// One orthographic view in its own millimetres, origin bottom left, x right and y up. `cut`: a
// section's cut faces (closed outlines, holes among them), hatched on the sheet.
// `iso`: seen at an angle, so it can't be dimensioned.
export type View = { w: number; h: number; lines: [number, number][][]; holes: Hole[]; axis?: boolean; axes?: ViewAxes; cut?: [number, number][][]; iso?: true };

// Bumped when the reader changes, so drawings made by an older one are made again.
export const READER = 7;

export type Part = { reader?: number } & (
  | { kind: "plate"; thickness: number; front: View; side: View; minInnerRadius?: number }
  // `solid`: a square bar (no inner walls), drawn from its real outline.
  | { kind: "square-tube"; size: [number, number]; wall?: number; solid?: boolean; length: number; long: View[]; end: View; minInnerRadius?: number }
  | { kind: "hex-shaft"; acrossFlats: number; length: number; bore?: number; boreBoth?: boolean; steps?: Step[]; side: View; end: View }
  | { kind: "round-tube"; od: number; id?: number; boreBoth?: boolean; length: number; steps?: Step[]; side: View; end: View }
  // Anything else (a cut gear, a hub, a bent sheet, a milled block), drawn from the 3D model
  // (Harel, 2026-12-23): its face, its side and, unless it's round, its top. `size` is width,
  // height, depth as the face shows it.
  | { kind: "block"; size: [number, number, number]; round?: boolean; front: View; side: View; top?: View }
);
// A turned step: its diameter, from and to along the part (mm from the side view's left).
export type Step = { d: number; from: number; to: number };

const EPS = 0.01;
const same = (a: V3, b: V3) => dot(unit(a), unit(b)) > 0.999;
const perp = (a: V3, b: V3) => Math.abs(dot(unit(a), unit(b))) < 1e-3;
const cylinders = (body: Body) => body.faces.filter((f) => f.type === "CYLINDER" && f.dir && f.radius);
const planes = (body: Body) => body.faces.filter((f) => f.type === "PLANE" && f.dir && f.out);

function range(body: Body, a: V3): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const e of body.edges)
    for (const p of e) {
      const d = dot(p, a);
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
  return [lo, hi];
}

// The view seen looking down -w with h to the right. "near" draws only the edges on the nearest
// face (all a prismatic part needs: what's behind it is hidden); "flat" draws every edge that
// lies flat in the view at any depth (a plate's outline even where it steps or thins); `box`
// adds the silhouette. Holes on the near half are drawn, marked `both` when the far half has
// one in the same place. `nearLoops` (with flat): a closed edge (a hole's rim) only on the
// nearest face, so a hole on the far side isn't drawn as if it were seen. `until` (with flat): no
// deeper than this along w, a turned part's widest place, which hides what's behind it.
function view(body: Body, w: V3, h: V3, opts: { near?: boolean; flat?: boolean; nearLoops?: boolean; until?: number; box?: boolean; holes?: Face[]; axis?: boolean }): View {
  const v = cross(w, h);
  const [h0, h1] = range(body, h);
  const [v0, v1] = range(body, v);
  const [d0, d1] = range(body, w);
  const at = (p: V3): [number, number] => [dot(p, h) - h0, dot(p, v) - v0];
  const lines: [number, number][][] = [];
  const drawn = new Set<string>();
  for (const e of body.edges) {
    const depth = dot(e[0], w);
    const closed = e.length > 2 && Math.hypot(...sub(e[0], e[e.length - 1])) < EPS;
    const keep = opts.flat
      ? e.every((p) => Math.abs(dot(p, w) - depth) < EPS) && !(opts.nearLoops && closed && Math.abs(depth - d1) > EPS) && !(opts.until !== undefined && depth < opts.until - EPS)
      : opts.near && e.every((p) => Math.abs(dot(p, w) - d1) < EPS);
    if (!keep) continue;
    const line = e.map(at);
    // Edges at different depths often land on the same line (a plate's top and bottom outline).
    const key = (pts: [number, number][]) => pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
    const k = [key(line), key([...line].reverse())].sort()[0];
    if (drawn.has(k)) continue;
    drawn.add(k);
    lines.push(line);
  }
  const [W, H] = [h1 - h0, v1 - v0];
  if (opts.box) lines.push([[0, 0], [W, 0], [W, H], [0, H], [0, 0]]);
  const mid = (d0 + d1) / 2;
  const seen = (opts.holes ?? []).filter((f) => parallel(f.dir!, w));
  const far = seen.filter((f) => dot(f.center, w) < mid - EPS);
  const near = seen.filter((f) => dot(f.center, w) >= mid - EPS);
  const same = (f: Face, g: Face) => Math.abs(g.radius! - f.radius!) < EPS && Math.hypot(at(g.center)[0] - at(f.center)[0], at(g.center)[1] - at(f.center)[1]) < 0.05;
  // A plate drawn face on shows every level of it, so a hole in the floor of a pocket counts too,
  // though its middle is on the far half (Harel, 2026-12-23).
  const deep = opts.flat && !opts.nearLoops ? far.filter((f) => !near.some((g) => same(f, g))) : [];
  const holes = [...near, ...deep]
    .filter((f, i, all) => all.findIndex((g) => same(f, g)) === i)
    .map((f) => ({
      faceId: f.id,
      at: at(f.center),
      d: 2 * f.radius!,
      ...(near.includes(f) && far.some((g) => same(f, g)) ? { both: true } : {}),
      ...(opts.flat && !opts.nearLoops && fromBack(body, f, w) ? { back: true } : {}),
    }));
  return { w: W, h: H, lines, holes, ...(opts.axis ? { axis: true } : {}), axes: { w, h, o: [h0, v0] } };
}

// Whether a hole seen along -w opens only on the far side: something at its near end closes it or
// steps it down, a floor facing away from the viewer or a drill's cone.
function fromBack(body: Body, f: Face, w: V3): boolean {
  const depth = dot(f.center, w);
  return body.faces.some((g) => {
    if (g === f || dot(g.center, w) <= depth + EPS) return false;
    const d = sub(g.center, f.center);
    const along = dot(d, w);
    if (Math.hypot(d[0] - w[0] * along, d[1] - w[1] * along, d[2] - w[2] * along) > 0.1) return false; // not on its axis
    if (g.type === "CONE") return g.loops === 1;
    return g.type === "PLANE" && !!g.out && dot(unit(g.out), w) < -0.999 && g.area <= Math.PI * f.radius! ** 2 * 1.01;
  });
}

// The holes among some concave cylinders, and what's left (inner corners). A hole usually is one
// face with a rim at each end, but one a pocket's wall cuts into, or one that came in as two
// halves, has faces with a single border: those count when they go (nearly) all the way round.
function sortRound(body: Body, cut: Face[]): { holes: Face[]; corners: Face[] } {
  const holes = cut.filter((f) => f.loops >= 2);
  let rest = cut.filter((f) => f.loops < 2);
  const whole = (faces: Face[]): Face | null => {
    const f = faces[0];
    const axis = unit(f.dir!);
    const c = [0, 1, 2].map((i) => faces.reduce((t, x) => t + x.center[i], 0) / faces.length) as V3;
    const [e1, e2] = [anyAcross(axis), cross(axis, anyAcross(axis))];
    const around = new Set<number>();
    let [lo, hi] = [Infinity, -Infinity];
    for (const e of body.edges)
      for (const p of e) {
        const d = sub(p, c);
        const [x, y, z] = [dot(d, e1), dot(d, e2), dot(d, axis)];
        if (Math.abs(Math.hypot(x, y) - f.radius!) > 0.02) continue;
        around.add(Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 8) % 8);
        [lo, hi] = [Math.min(lo, z), Math.max(hi, z)];
      }
    const area = faces.reduce((t, x) => t + x.area, 0);
    return around.size === 8 && area > 0.75 * 2 * Math.PI * f.radius! * (hi - lo) ? { ...f, center: c, area, loops: 2 } : null;
  };
  for (const f of [...rest]) {
    if (!rest.includes(f)) continue;
    const alone = whole([f]);
    // The other half of the same hole: their boxes' middles sit a radius apart.
    const mate = alone ? undefined : rest.find((g) => g !== f && Math.abs(g.radius! - f.radius!) < EPS && parallel(g.dir!, f.dir!) && Math.abs(Math.hypot(...sub(g.center, f.center)) - f.radius!) < 0.5 * f.radius! && whole([f, g]));
    const hole = alone ?? (mate && whole([f, mate]));
    if (!hole) continue;
    holes.push(hole);
    rest = rest.filter((g) => g !== f && g !== mate);
  }
  return { holes, corners: rest };
}
// Every hole of a part, whichever way it goes.
export const holesOf = (body: Body): Face[] => sortRound(body, cylinders(body).filter((f) => f.concave)).holes;

// The direction of the longest straight edge across n, or any direction across n.
function longestAcross(body: Body, n?: V3): V3 | undefined {
  let best: V3 | undefined;
  let longest = 0;
  for (const e of body.edges) {
    if (e.length !== 2) continue;
    const d = sub(e[1], e[0]);
    const len = Math.hypot(...d);
    if (len > longest && (!n || perp(d, n))) [best, longest] = [unit(d), len];
  }
  return best;
}
const anyAcross = (n: V3) => unit(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));

// The direction across plane normal n that sits a plate level on the sheet: a side of the
// smallest rectangle around its outline (always along one of its outline's hull edges). Where
// sides tie, as a right-angle gusset's legs and its hypotenuse do, the one most of its straight
// edges run along or across wins, so the legs sit level instead of the slope.
function plateAxis(body: Body, n: V3): V3 | undefined {
  const e1 = anyAcross(n);
  const e2 = cross(n, e1);
  const pts = body.edges.flat().map((p): [number, number] => [dot(p, e1), dot(p, e2)]);
  const hull = convexHull(pts);
  if (hull.length < 3) return undefined;
  const straight = body.edges
    .filter((e) => e.length === 2 && perp(sub(e[1], e[0]), n))
    .map((e) => {
      const d = sub(e[1], e[0]);
      return { x: dot(d, e1), y: dot(d, e2), len: Math.hypot(...d) };
    });
  const options = hull.map((p, i) => {
    const q = hull[(i + 1) % hull.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [c, s] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of hull) {
      const [a, b] = [x * c + y * s, -x * s + y * c];
      [x0, x1, y0, y1] = [Math.min(x0, a), Math.max(x1, a), Math.min(y0, b), Math.max(y1, b)];
    }
    const along = straight.reduce((t, e) => {
      const cos = Math.abs(e.x * c + e.y * s) / (e.len || 1);
      return t + (cos > 0.9998 || cos < 0.02 ? e.len : 0);
    }, 0);
    return { c, s, area: (x1 - x0) * (y1 - y0), along };
  });
  const least = Math.min(...options.map((o) => o.area));
  const best = options.filter((o) => o.area <= least * 1.02).reduce((a, b) => (b.along > a.along ? b : a));
  return unit([e1[0] * best.c + e2[0] * best.s, e1[1] * best.c + e2[1] * best.s, e1[2] * best.c + e2[2] * best.s]);
}

// Andrew's monotone chain, counter-clockwise, without collinear points.
function convexHull(points: [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-9) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

const holesAndCorners = (body: Body, isAcross: (f: Face) => boolean) => {
  const { holes, corners } = sortRound(body, cylinders(body).filter((f) => f.concave && isAcross(f)));
  return { holes, ...(corners.length ? { minInnerRadius: Math.min(...corners.map((f) => f.radius!)) } : {}) };
};

function readPlate(body: Body): Part | null {
  const flats = planes(body);
  const big = flats.reduce<Face | undefined>((a, b) => (!a || b.area > a.area ? b : a), undefined);
  if (!big) return null;
  const n = unit(big.dir!);
  const levels = flats.filter((f) => parallel(f.dir!, n) && f.area > big.area * 0.5).map((f) => dot(f.center, n));
  const thickness = Math.max(...levels) - Math.min(...levels);
  let u = plateAxis(body, n) ?? longestAcross(body, n) ?? anyAcross(n);
  let v = cross(n, u);
  const size = (a: V3) => range(body, a)[1] - range(body, a)[0];
  if (size(v) > size(u)) [u, v] = [v, cross(n, v)]; // long side across the sheet
  if (!(thickness > 0) || thickness > 0.25 * Math.min(size(u), size(v))) return null;
  const { holes, minInnerRadius } = holesAndCorners(body, (f) => parallel(f.dir!, n));
  return {
    kind: "plate",
    thickness,
    front: view(body, n, u, { flat: true, holes }),
    side: view(body, u, n, { box: true }),
    ...(minInnerRadius ? { minInnerRadius } : {}),
  };
}

const onAxis = (f: Face, c: V3, axis: V3, off = 0.05) => {
  const d = sub(f.center, c);
  const along = dot(d, axis);
  return Math.hypot(d[0] - axis[0] * along, d[1] - axis[1] * along, d[2] - axis[2] * along) < off;
};
// Turned from end to end in more than one diameter (a flanged ring), whatever its proportions: a
// plate's thickness would be its flange's alone.
function turnedAxis(body: Body): V3 | null {
  const outer = cylinders(body).filter((f) => !f.concave).sort((a, b) => b.radius! - a.radius!);
  if (!outer.length || outer[0].radius! - outer[outer.length - 1].radius! <= EPS) return null;
  const axis = unit(outer[0].dir!);
  return body.faces.every((f) => f.dir && parallel(f.dir, axis) && (f.type === "PLANE" || onAxis(f, outer[0].center, axis))) ? axis : null;
}
// A whole round face's reach along its axis, from its area (its centre is its middle).
function reach(f: Face, axis: V3): [number, number] {
  const half = f.area / (4 * Math.PI * f.radius!);
  const c = dot(f.center, axis);
  return [c - half, c + half];
}
// The turned steps of a round or hex part, left to right; faces of one step in pieces joined.
function stepsOf(faces: Face[], axis: V3, a0: number): Step[] {
  const out: Step[] = [];
  for (const { f, r } of faces.map((f) => ({ f, r: reach(f, axis) })).sort((a, b) => a.r[0] - b.r[0])) {
    const s = { d: 2 * f.radius!, from: r[0] - a0, to: r[1] - a0 };
    const last = out[out.length - 1];
    if (last && Math.abs(last.d - s.d) < EPS && s.from - last.to < 0.05) last.to = Math.max(last.to, s.to);
    else if (s.to - s.from > 0.3) out.push(s);
  }
  return out;
}
// Steps as the side view shows them, `r` its half height.
const rects = (steps: Step[], r: number): [number, number][][] =>
  steps.map(({ d, from, to }) => [[from, r - d / 2], [to, r - d / 2], [to, r + d / 2], [from, r + d / 2], [from, r - d / 2]]);
// Whether a bore opens at both ends: right through, or one drilled from each (a chamfer allowed).
const atBothEnds = (bores: Face[], axis: V3, a0: number, a1: number) =>
  [a0, a1].every((end) => bores.some((f) => reach(f, axis).some((x) => Math.abs(x - end) < 1.5)));

function readRound(body: Body, axis: V3): Part | null {
  const round = cylinders(body).filter((f) => parallel(f.dir!, axis));
  const outer = round.filter((f) => !f.concave).sort((a, b) => b.radius! - a.radius!)[0];
  if (!outer) return null;
  const inner = round.filter((f) => f.concave).sort((a, b) => b.radius! - a.radius!)[0];
  const across = anyAcross(axis);
  // Wider than its biggest round face (a flange with lugs, part of a bent sheet): not a round part.
  for (const a of [across, cross(axis, across)]) {
    const [lo, hi] = range(body, a);
    if (hi - lo > 2 * outer.radius! + 0.5) return null;
  }
  const [a0, a1] = range(body, axis);
  const on = round.filter((f) => !f.concave && onAxis(f, outer.center, axis));
  const steps = stepsOf(on.filter((f) => outer.radius! - f.radius! > EPS), axis, a0);
  const bores = round.filter((f) => f.concave && onAxis(f, outer.center, axis));
  const side = view(body, across, axis, { box: !steps.length, axis: true });
  if (steps.length) side.lines.push(...rects([...steps, ...stepsOf(on.filter((f) => outer.radius! - f.radius! <= EPS), axis, a0)], outer.radius!));
  return {
    kind: "round-tube",
    od: 2 * outer.radius!,
    ...(inner ? { id: 2 * inner.radius! } : {}),
    ...(inner && atBothEnds(bores.filter((f) => Math.abs(f.radius! - inner.radius!) < EPS), axis, a0, a1) ? { boreBoth: true } : {}),
    length: a1 - a0,
    ...(steps.length ? { steps } : {}),
    side,
    end: view(body, axis, across, { ...(steps.length ? { flat: true, until: Math.max(...on.filter((f) => outer.radius! - f.radius! <= EPS).map((f) => reach(f, axis)[1])) } : { near: true }), holes: bores }),
  };
}

function readHex(body: Body, axis: V3, sides: Face[]): Part {
  const flat = unit(sides[0].out!);
  const [f0, f1] = range(body, flat);
  const bores = cylinders(body).filter((f) => f.concave && parallel(f.dir!, axis) && f.loops >= 2);
  const bore = bores[0];
  const [a0, a1] = range(body, axis);
  // (Drawn a hair off centre in CAD, it's still turned on the hex's own axis.)
  // Turned ends: the hex itself runs only as far as its flats do, the steps are drawn as they are.
  const up = cross(flat, axis);
  const mid = [0, 1, 2].map((i) => (flat[i] * (f0 + f1)) / 2 + (up[i] * range(body, up).reduce((a, b) => a + b, 0)) / 2) as V3;
  const steps = stepsOf(cylinders(body).filter((f) => !f.concave && f.loops >= 2 && parallel(f.dir!, axis) && 2 * f.radius! < f1 - f0 - EPS && onAxis(f, mid, axis, 0.2)), axis, a0);
  const side = view(body, flat, axis, { near: true, box: !steps.length });
  let hexEnd: number | undefined;
  if (steps.length) {
    const xs = body.edges.filter((e) => e.every((p) => Math.abs(dot(p, flat) - f1) < EPS)).flat().map((p) => dot(p, axis) - a0);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    hexEnd = a0 + x1;
    side.lines.push([[x0, 0], [x1, 0], [x1, side.h], [x0, side.h], [x0, 0]], ...rects(steps, side.h / 2));
  }
  return {
    kind: "hex-shaft",
    acrossFlats: f1 - f0,
    length: a1 - a0,
    ...(bore ? { bore: 2 * bore.radius! } : {}),
    ...(bore && atBothEnds(bores.filter((f) => Math.abs(f.radius! - bore.radius!) < EPS), axis, a0, a1) ? { boreBoth: true } : {}),
    ...(steps.length ? { steps } : {}),
    side,
    // End on, flats top and bottom.
    end: view(body, axis, cross(flat, axis), { ...(hexEnd === undefined ? { near: true } : { flat: true, until: hexEnd }), holes: bores }),
  };
}

function readSquare(body: Body, axis: V3, sides: Face[]): Part {
  const d1 = unit(sides[0].out!);
  const d2 = unit(cross(axis, d1));
  const [a0, a1] = range(body, axis);
  const r1 = range(body, d1);
  const r2 = range(body, d2);
  // Inner walls face the middle of the tube; the wall is their distance from the outside.
  const mid: V3 = [0, 0, 0].map((_, i) => d1[i] * (r1[0] + r1[1]) / 2 + d2[i] * (r2[0] + r2[1]) / 2) as V3;
  let wall: number | undefined;
  for (const f of planes(body)) {
    if (!perp(f.dir!, axis) || dot(f.out!, sub(mid, f.center)) <= 0) continue;
    const d = parallel(f.dir!, d1) ? d1 : d2;
    const [lo, hi] = d === d1 ? r1 : r2;
    const at = dot(f.center, d);
    const t = Math.min(hi - at, at - lo);
    if (t > 0 && (wall === undefined || t < wall)) wall = t;
  }
  const { holes, minInnerRadius } = holesAndCorners(body, (f) => perp(f.dir!, axis));
  // A tube's long views are its near face and its outline box (the inner walls behind stay
  // hidden). A solid bar has no inner walls, so every edge lying flat in the view is its real
  // outline: a rounded or stepped end shows as it is, not boxed in. An end view is every edge
  // lying flat too: the nearest end alone isn't the outline when that end is rounded or cut.
  const solid = wall === undefined;
  const longOpts = solid ? { flat: true, nearLoops: true, holes } : { near: true, box: true, holes };
  // One long view per drilled face, the face with the most holes first. A face whose holes all
  // go through to a face already shown needs no view of its own.
  const faces: { w: V3; holes: Face[] }[] = [];
  for (const h of holes) {
    const w = unit(h.dir!);
    const outward: V3 = dot(sub(h.center, mid), w) < 0 ? [-w[0], -w[1], -w[2]] : w;
    const face = faces.find((f) => same(f.w, outward)) ?? faces[faces.push({ w: outward, holes: [] }) - 1];
    face.holes.push(h);
  }
  faces.sort((a, b) => b.holes.length - a.holes.length);
  const long: View[] = [];
  const shown: V3[] = [];
  for (const f of faces) {
    const opposite = shown.find((w) => same(w, [-f.w[0], -f.w[1], -f.w[2]]));
    if (opposite && view(body, opposite, axis, { holes }).holes.filter((h) => h.both).length >= f.holes.length) continue;
    shown.push(f.w);
    long.push(view(body, f.w, axis, longOpts));
  }
  if (!long.length) long.push(view(body, d1, axis, longOpts));
  // Holes along the axis (tapped ends) show on the end view, looking at the end that has them.
  const ends = cylinders(body).filter((f) => f.concave && f.loops >= 2 && parallel(f.dir!, axis));
  const atFar = ends.filter((f) => dot(f.center, axis) < (a0 + a1) / 2).length;
  const endW: V3 = atFar > ends.length - atFar ? [-axis[0], -axis[1], -axis[2]] : axis;
  return {
    kind: "square-tube",
    size: [r1[1] - r1[0], r2[1] - r2[0]],
    ...(wall ? { wall } : { solid: true }),
    length: a1 - a0,
    long,
    end: view(body, endW, d1, { flat: true, nearLoops: true, holes: ends }),
    ...(minInnerRadius ? { minInnerRadius } : {}),
  };
}

// A view added in the drawing editor, looking straight down -w with h to the right (one of the
// view cube's six faces, at any quarter turn): a plate seen face on draws every edge lying flat in
// the view (as its front view does); anything else the near face's edges and its outline. Holes
// across the view are drawn, so the Dimension tool, hole notes and Ø leaders work on it.
export function straightView(body: Body, w: V3, h: V3): View {
  const holes = holesOf(body);
  const big = planes(body).reduce<Face | undefined>((a, b) => (!a || b.area > a.area ? b : a), undefined);
  const faceOn = !!big && parallel(big.dir!, w);
  return view(body, unit(w), unit(h), faceOn ? { flat: true, holes } : { near: true, box: true, holes });
}

// A part that's none of the kinds above, seen from its face: along its biggest round or flat face,
// the way that shows more of it. Its views come from the 3D model (`outline`, section.ts), since the
// edges alone don't say which are hidden.
export function readBlock(body: Body, outline: (w: V3, h: V3) => { w: number; h: number; o: [number, number]; lines: [number, number][][]; holes: Hole[] }): Part | null {
  const biggest = body.faces.filter((f) => f.dir).reduce<Face | undefined>((a, b) => (!a || b.area > a.area ? b : a), undefined);
  if (!biggest) return null;
  const n = unit(biggest.dir!);
  const h = plateAxis(body, n) ?? anyAcross(n);
  const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
  const see = (w: V3, right: V3): View => {
    const { o, ...v } = outline(w, right);
    return { ...v, axes: { w, h: right, o } };
  };
  const [one, other] = [see(n, h), see(neg(n), neg(h))];
  const front = other.lines.length > one.lines.length ? other : one;
  const { w, h: right } = front.axes!;
  const side = see(neg(right), w); // from the left, drawn on the right (first angle)
  const across = Math.abs(front.w - front.h) < 0.2;
  const round = across && cylinders(body).some((f) => !f.concave && parallel(f.dir!, w) && Math.abs(2 * f.radius! - front.w) < 0.2);
  return { kind: "block", reader: READER, size: [front.w, front.h, side.w], ...(round ? { round } : {}), front, side, ...(across ? {} : { top: see(cross(w, right), right) }) };
}

export function readPart(body: Body): Part | null {
  const part = readKind(body);
  return part && { ...part, reader: READER };
}

function readKind(body: Body): Part | null {
  const biggest = body.faces.reduce<Face | undefined>((a, b) => (!a || b.area > a.area ? b : a), undefined);
  if (!biggest) return null;
  if (biggest.type === "CYLINDER" && !biggest.concave) {
    const round = readRound(body, unit(biggest.dir!));
    if (round) return round;
  }
  const turned = turnedAxis(body);
  const ring = turned && readRound(body, turned);
  if (ring) return ring;
  const plate = readPlate(body);
  if (plate) return plate;
  const hex = hexAxis(body);
  if (hex) return readHex(body, hex, outside(body, hex));
  const axis = longestAcross(body);
  if (!axis) return null;
  const outward = outside(body, axis);
  const dirs = directions(outward);
  if (dirs.length === 6) return readHex(body, axis, outward);
  if (dirs.length === 4) return readSquare(body, axis, outward);
  return null;
}

// The flat faces along an axis that are the part's outside, and the ways they look.
function outside(body: Body, axis: V3): Face[] {
  const sides = planes(body).filter((f) => perp(f.dir!, axis));
  return sides.filter((f) => {
    const [lo, hi] = range(body, unit(f.out!));
    return Math.abs(dot(f.center, unit(f.out!)) - hi) < EPS && hi > lo;
  });
}
function directions(faces: Face[]): V3[] {
  const dirs: V3[] = [];
  for (const f of faces) if (!dirs.some((d) => same(d, f.out!))) dirs.push(unit(f.out!));
  return dirs;
}
// The axis of a regular hex however short it is: on a short standoff the hex's own edges are longer
// than its flats, so the longest edge lies across it.
function hexAxis(body: Body): V3 | null {
  for (const end of planes(body).filter((f) => f.loops >= 1)) {
    const axis = unit(end.dir!);
    const dirs = directions(outside(body, axis));
    if (dirs.length === 6 && dirs.every((a) => dirs.every((b) => [0.5, 1].some((c) => Math.abs(Math.abs(dot(a, b)) - c) < 0.005)))) return axis;
  }
  return null;
}
