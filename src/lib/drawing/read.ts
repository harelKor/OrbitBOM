// What kind of stock a part is cut from, and the views and sizes its drawing needs
// (plan/auto-drawings.md): plates, square tubes, hex shafts and round parts, with their turned steps. Anything
// else is drawn from the 3D model (`readBlock`).

import { type Body, type Face, type V3, cross, dot, parallel, reach as reachOf, sub, unit } from "./brep";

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
export const READER = 10;

// `sizesOff`: its overall sizes aren't the 3D model's (sizes.ts), found when it was read.
export type Part = { reader?: number; sizesOff?: true } & (
  // `sharp`: inside corners with no radius at all, which a round bit can't cut.
  | { kind: "plate"; thickness: number; front: View; side: View; minInnerRadius?: number; sharp?: number }
  // `solid`: a square bar (no inner walls), drawn from its real outline.
  | { kind: "square-tube"; size: [number, number]; wall?: number; solid?: boolean; length: number; long: View[]; end: View; minInnerRadius?: number }
  | ({ kind: "hex-shaft"; acrossFlats: number; length: number; bore?: number; boreBoth?: boolean; steps?: Step[]; side: View; end: View } & Holed)
  | ({ kind: "round-tube"; od: number; id?: number; boreBoth?: boolean; length: number; steps?: Step[]; side: View; end: View } & Holed)
  // Anything else (a cut gear, a hub, a bent sheet, a milled block), drawn from the 3D model
  // (Harel, 2026-12-23): its face, its side and, unless it's round, its top. `size` is width,
  // height, depth as the face shows it.
  | { kind: "block"; size: [number, number, number]; round?: boolean; front: View; side: View; top?: View }
);
// A turned step: its diameter, from and to along the part (mm from the side view's left).
export type Step = { d: number; from: number; to: number };
// A round bore on a turned part's own axis, from and to along it like a step. `open`: the end it's
// drilled from, "front" the one the end view shows (then `depth` from that end); none: a groove inside another bore.
export type Bore = Step & { faceId: string; open?: "both" | "front" | "back"; depth?: number };
// Holes off that axis (a flange's bolt circle, a cross hole), alike ones together: `n` of them.
// `depth`: they stop in the part; `both`: through both walls of a tube, `one`: through one of them.
export type Drilled = { faceIds: string[]; d: number; n: number; depth?: number; back?: true; both?: true; one?: true; across?: true };
// `unread`: something is cut in it that isn't a round hole (a hex bore, a slot).
type Holed = { bores?: Bore[]; drilled?: Drilled[]; unread?: true };

const EPS = 0.01;
const same = (a: V3, b: V3) => dot(unit(a), unit(b)) > 0.999;
const perp = (a: V3, b: V3) => Math.abs(dot(unit(a), unit(b))) < 1e-3;
const cylinders = (body: Body) => body.faces.filter((f) => f.type === "CYLINDER" && f.dir && f.radius);
const planes = (body: Body) => body.faces.filter((f) => f.type === "PLANE" && f.dir && f.out);

const range = (body: Body, a: V3): [number, number] => reachOf(body.edges, a);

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

// Inside corners where two flat walls meet with no radius. The edges don't say whose they are, so a
// wall is taken as an edge's own when the edge lies in its plane and the wall's far end, as far past
// its middle, is an edge too.
function sharpCorners(body: Body, n: V3): number {
  const upright = body.edges.filter((e) => e.length === 2 && parallel(unit(sub(e[1], e[0])), n)).map((e) => e[0]);
  const flat = (a: V3): V3 => sub(a, n.map((x) => x * dot(a, n)) as V3);
  const near = (a: V3, b: V3) => Math.hypot(...flat(sub(a, b))) < 0.02;
  const spots = upright.filter((p, i) => upright.findIndex((q) => near(p, q)) === i);
  const walls = planes(body).filter((f) => perp(f.out!, n));
  return spots.filter((p) => {
    const own = walls.filter((f) => Math.abs(dot(unit(f.out!), sub(p, f.center))) < EPS && spots.some((q) => !near(p, q) && near(q, sub([f.center[0] * 2, f.center[1] * 2, f.center[2] * 2], p))));
    // Each wall stands on the empty side of the other.
    return own.some((f, i) => own.slice(i + 1).some((g) => Math.abs(dot(unit(f.out!), unit(g.out!))) < 0.9 && dot(f.out!, flat(sub(g.center, p))) > EPS && dot(g.out!, flat(sub(f.center, p))) > EPS));
  }).length;
}

function readPlate(body: Body): Part | null {
  const flats = planes(body);
  const big = flats.reduce<Face | undefined>((a, b) => (!a || b.area > a.area ? b : a), undefined);
  if (!big) return null;
  const n = unit(big.dir!);
  // From its lowest to its highest point: a pocket's floor can be the biggest face, and the rim
  // around it too narrow to count as a level of its own.
  const [low, high] = range(body, n);
  const thickness = high - low;
  let u = plateAxis(body, n) ?? longestAcross(body, n) ?? anyAcross(n);
  let v = cross(n, u);
  const size = (a: V3) => range(body, a)[1] - range(body, a)[0];
  if (size(v) > size(u)) [u, v] = [v, cross(n, v)]; // long side across the sheet
  if (!(thickness > 0) || thickness > 0.25 * Math.min(size(u), size(v))) return null;
  const { holes, minInnerRadius } = holesAndCorners(body, (f) => parallel(f.dir!, n));
  const sharp = sharpCorners(body, n);
  return {
    kind: "plate",
    thickness,
    front: view(body, n, u, { flat: true, holes }),
    side: view(body, u, n, { box: true }),
    ...(minInnerRadius ? { minInnerRadius } : {}),
    ...(sharp ? { sharp } : {}),
  };
}

const onAxis = (f: Face, c: V3, axis: V3, off = 0.05) => {
  const d = sub(f.center, c);
  const along = dot(d, axis);
  return Math.hypot(d[0] - axis[0] * along, d[1] - axis[1] * along, d[2] - axis[2] * along) < off;
};
// Turned from end to end in more than one diameter (a flanged ring), whatever its proportions: a
// plate's thickness would be its flange's alone. Holes drilled in it (a flange's bolt circle, a set
// screw) don't make it anything else.
function turnedAxis(body: Body): V3 | null {
  const convex = cylinders(body).filter((f) => !f.concave).sort((a, b) => b.radius! - a.radius!);
  if (!convex.length) return null;
  const axis = unit(convex[0].dir!);
  const c = convex[0].center;
  const holes = holesOf(body).filter((f) => !(parallel(f.dir!, axis) && onAxis(f, c, axis)));
  const drilled = (f: Face) => holes.some((g) => (f.type === "CYLINDER" ? f.concave && Math.abs(f.radius! - g.radius!) < EPS : f.area <= Math.PI * (g.radius! * 3) ** 2) && !!f.dir && parallel(f.dir, g.dir!) && onAxis(f, g.center, unit(g.dir!), f.loops < 2 && f.type === "CYLINDER" ? g.radius! * 1.05 : 0.05));
  const rest = body.faces.filter((f) => !drilled(f));
  if (!rest.every((f) => f.dir && parallel(f.dir, axis) && (f.type === "PLANE" || onAxis(f, c, axis)))) return null;
  const radii = rest.filter((f) => f.type === "CYLINDER" && !f.concave).map((f) => f.radius!);
  return Math.max(...radii) - Math.min(...radii) > EPS ? axis : null;
}
// Where the edges on a round face lie along its axis: every point at its radius from that axis.
function rims(body: Body, f: Face, axis: V3, centre = f.center): number[] {
  const out: number[] = [];
  for (const e of body.edges)
    for (const p of e) {
      const d = sub(p, centre);
      const along = dot(d, axis);
      if (Math.abs(Math.hypot(d[0] - axis[0] * along, d[1] - axis[1] * along, d[2] - axis[2] * along) - f.radius!) < 0.02) out.push(dot(p, axis));
    }
  return out;
}
// A round face's reach along its axis: from its area (its centre is its middle), out to the rims
// that sit the same way from its middle, since a hole through its wall takes area off it.
function reach(f: Face, axis: V3, at?: number[]): [number, number] {
  const half = f.area / (4 * Math.PI * f.radius!);
  const c = dot(f.center, axis);
  if (at) {
    const far = at.map((x) => Math.abs(x - c)).filter((h) => h > half - 0.05).sort((x, y) => x - y);
    const h = far.find((h) => [c - h, c + h].every((x) => at.some((y) => Math.abs(x - y) < 0.05)));
    if (h !== undefined) return [c - h, c + h];
  }
  return [c - half, c + half];
}
// The turned steps of a round or hex part, left to right; faces of one step in pieces joined.
function stepsOf(body: Body, faces: Face[], axis: V3, a0: number): Step[] {
  const out: Step[] = [];
  for (const { f, r } of faces.map((f) => ({ f, r: reach(f, axis, rims(body, f, axis)) })).sort((a, b) => a.r[0] - b.r[0])) {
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
const ring = ([x, y]: [number, number], r: number): [number, number][] => Array.from({ length: 49 }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / 48), y + r * Math.sin((2 * Math.PI * i) / 48)]);
// What ends a hole: a drill's cone, a flat bottom, or the floor a counterbore leaves, on its axis
// further along `way`.
const bottom = (body: Body, f: Face, way: V3) =>
  body.faces.some((g) => g !== f && dot(sub(g.center, f.center), way) > EPS && !!g.dir && parallel(g.dir, way) && onAxis(g, f.center, unit(way), 0.1) && (g.type === "CONE" ? g.loops === 1 : g.type === "PLANE" && g.area <= Math.PI * f.radius! ** 2 * 1.01 && dot(g.out ?? way, way) < 0));

// The holes of a turned part (`c` on its axis), and which way along the axis more of them open: its
// end view looks at that end. `half`: how far its outside is from the axis where a cross hole is.
function turnedHoles(body: Body, axis: V3, c: V3, off: number, half: number): { w: V3; bores: Bore[]; axial: { f: Face; back?: true }[]; cross: Face[]; drilled: Drilled[]; unread?: true } {
  const [a0, a1] = range(body, axis);
  const round = cylinders(body).filter((f) => f.concave);
  const central = (f: Face) => parallel(f.dir!, axis) && onAxis(f, c, axis, off);
  const own = sortRound(body, round.filter(central));
  // A bore cut open along its length (a slit tube) is still the bore.
  const middle = own.holes.length ? own.holes : own.corners;
  const { holes: others, corners } = sortRound(body, round.filter((f) => !central(f)));

  const pieces: Bore[] = [];
  for (const { f, r } of middle.map((f) => ({ f, at: rims(body, f, axis, f.loops >= 2 ? f.center : c) })).map(({ f, at }) => ({ f, r: f.loops >= 2 || !at.length ? reach(f, axis, at) : ([Math.min(...at), Math.max(...at)] as [number, number]) })).sort((x, y) => x.r[0] - y.r[0])) {
    const last = pieces[pieces.length - 1];
    if (last && Math.abs(last.d - 2 * f.radius!) < EPS && r[0] - a0 - last.to < 0.05) last.to = Math.max(last.to, r[1] - a0);
    else if (r[1] - r[0] > 0.3) pieces.push({ faceId: f.id, d: 2 * f.radius!, from: r[0] - a0, to: r[1] - a0 });
  }
  // Open to an end: only wider bores between, no bottom, and no more than a chamfer or a countersink
  // from the end.
  const cones = body.faces.filter((f) => f.type === "CONE" && f.loops >= 2 && !!f.dir && central(f)).map((f) => dot(f.center, axis) - a0);
  const ends = body.faces.filter((f) => !!f.dir && parallel(f.dir, axis) && onAxis(f, c, axis, off) && f.loops === 1 && (f.type === "CONE" || f.type === "PLANE")).map((f) => dot(f.center, axis) - a0);
  const opens = (b: Bore, up: boolean) => {
    const past = pieces.filter((p) => p !== b && (up ? p.from >= b.to - EPS : p.to <= b.from + EPS));
    if (past.some((p) => p.d < b.d - EPS || (Math.abs(p.d - b.d) < EPS && !past.some((q) => q.d > b.d + EPS)))) return false;
    if (ends.some((x) => (up ? x > b.to - EPS : x < b.from + EPS))) return false;
    const [edge, at] = up ? [a1 - a0, b.to] : [0, b.from];
    return past.length > 0 || Math.abs(edge - at) < 1.5 || cones.some((x) => (up ? x > at - EPS : x < at + EPS));
  };
  const open = pieces.map((b) => ({ b, up: opens(b, true), down: opens(b, false) }));

  const down: V3 = [-axis[0], -axis[1], -axis[2]];
  const along = others.filter((f) => parallel(f.dir!, axis)).map((f) => ({ f, up: !bottom(body, f, axis), down: !bottom(body, f, down) }));
  const only = (way: "up" | "down") => [...open, ...along].filter((x) => x[way] && !x[way === "up" ? "down" : "up"]).length;
  const up = only("down") <= only("up");
  const bores = open.map(({ b, ...o }): Bore => ({ ...b, ...(o.up && o.down ? { open: "both" as const } : o.up || o.down ? { open: o.up === up ? ("front" as const) : ("back" as const), depth: o.up ? a1 - a0 - b.from : b.to } : {}) }));

  const drilled: Drilled[] = [];
  const add = (d: Omit<Drilled, "n">) => {
    const like = drilled.find((x) => Math.abs(x.d - d.d) < EPS && Math.abs((x.depth ?? 0) - (d.depth ?? 0)) < 0.05 && x.back === d.back && x.both === d.both && x.one === d.one && x.across === d.across);
    if (like) [like.n, like.faceIds] = [like.n + 1, [...like.faceIds, ...d.faceIds]];
    else drilled.push({ ...d, n: 1 });
  };
  const axial = along.map(({ f, ...o }) => ({ f, ...(o.up !== o.down && o.up !== up ? { back: true as const } : {}) }));
  along.forEach(({ f, ...o }, i) => {
    const r = reach(f, axis, rims(body, f, axis));
    add({ faceIds: [f.id], d: 2 * f.radius!, ...(o.up && o.down ? {} : { depth: r[1] - r[0] }), ...(axial[i].back ? { back: true as const } : {}) });
  });
  // Cross holes: the two walls of a tube are one hole.
  const cross = others.filter((f) => !parallel(f.dir!, axis));
  const left = [...cross];
  while (left.length) {
    const f = left.shift()!;
    const w = unit(f.dir!);
    const mate = left.find((g) => Math.abs(g.radius! - f.radius!) < EPS && parallel(g.dir!, w) && onAxis(g, f.center, w));
    const blind = (g: Face) => bottom(body, g, w) || bottom(body, g, [-w[0], -w[1], -w[2]]);
    if (mate && !blind(f) && !blind(mate)) {
      left.splice(left.indexOf(mate), 1);
      add({ faceIds: [f.id, mate.id], d: 2 * f.radius!, both: true, across: true });
      continue;
    }
    const mid = dot(c, w);
    const own = rims(body, f, w).filter((x) => !mate || Math.abs(x - dot(f.center, w)) < Math.abs(x - dot(mate.center, w)));
    const [lo, hi] = own.length ? [Math.min(...own), Math.max(...own)] : [dot(f.center, w), dot(f.center, w)];
    // How deep from the outside: its lip is on the side its middle is.
    const depth = dot(f.center, w) >= mid ? Math.max(half, hi - mid) - (lo - mid) : hi - mid + Math.max(half, mid - lo);
    add({ faceIds: [f.id], d: 2 * f.radius!, across: true, ...(blind(f) ? { depth: Math.min(depth, hi - lo + f.radius!) } : lo < mid && hi > mid ? {} : { one: true as const }) });
  }
  // Cut in it, but no round hole: flat walls facing the axis (a hex bore, a keyway), a slot's ends.
  const inward = planes(body).some((f) => perp(f.dir!, axis) && dot(unit(f.out!), sub(c, f.center)) > 0.5);
  return { w: up ? axis : down, bores, axial, cross, drilled, ...(inward || corners.length ? { unread: true as const } : {}) };
}
// The end view's holes: each one open to it, whichever half of the part its middle is in.
function endHoles(end: View, c: V3, bores: Bore[], axial: { f: Face; back?: true }[]) {
  const { w, h, o } = end.axes!;
  const at = (p: V3): [number, number] => [dot(p, h) - o[0], dot(p, cross(w, h)) - o[1]];
  // One bore straight through is drawn as its end's edges have it.
  const stepped = bores.some((b) => Math.abs(b.d - bores[0].d) > EPS);
  for (const b of bores) {
    if (b.open !== "front" && b.open !== "both") continue;
    if (!end.holes.some((x) => Math.abs(x.d - b.d) < EPS)) end.holes.push({ faceId: b.faceId, at: at(c), d: b.d });
    if (stepped) end.lines.push(ring(at(c), b.d / 2));
  }
  for (const { f, back } of axial) end.holes.push({ faceId: f.id, at: at(f.center), d: 2 * f.radius!, ...(back ? { back } : {}) });
}
// The rims of the cross holes a side view shows: on a round wall they're curves no flat edge draws.
const crossRims = (side: View) => side.lines.push(...side.holes.map((h) => ring(h.at, h.d / 2)));
const holed = (h: ReturnType<typeof turnedHoles>): Holed => ({ ...(h.bores.length ? { bores: h.bores } : {}), ...(h.drilled.length ? { drilled: h.drilled } : {}), ...(h.unread ? { unread: h.unread } : {}) });
// Whether a bore opens at both ends: right through, or one drilled from each.
const atBothEnds = (bores: Bore[], d: number) => {
  const open = bores.filter((b) => Math.abs(b.d - d) < EPS).map((b) => b.open);
  return open.includes("both") || (open.includes("front") && open.includes("back"));
};

function readRound(body: Body, axis: V3): Part | null {
  const round = cylinders(body).filter((f) => parallel(f.dir!, axis));
  const outer = round.filter((f) => !f.concave).sort((a, b) => b.radius! - a.radius!)[0];
  if (!outer) return null;
  const any = anyAcross(axis);
  // Wider than its biggest round face (a flange with lugs, part of a bent sheet): not a round part.
  for (const a of [any, cross(axis, any)]) {
    const [lo, hi] = range(body, a);
    if (hi - lo > 2 * outer.radius! + 0.5) return null;
  }
  const [a0, a1] = range(body, axis);
  const on = round.filter((f) => !f.concave && onAxis(f, outer.center, axis));
  const steps = stepsOf(body, on.filter((f) => outer.radius! - f.radius! > EPS), axis, a0);
  const holes = turnedHoles(body, axis, outer.center, 0.05, 0);
  const inner = holes.bores.reduce<Bore | undefined>((a, b) => (!a || b.d > a.d ? b : a), undefined);
  // Seen square on to its cross holes, when it has some.
  const drill = holes.cross.find((f) => perp(f.dir!, axis));
  const across = drill ? unit(drill.dir!) : any;
  const side = view(body, across, axis, { box: !steps.length, axis: true, holes: holes.cross });
  if (steps.length) side.lines.push(...rects([...steps, ...stepsOf(body, on.filter((f) => outer.radius! - f.radius! <= EPS), axis, a0)], outer.radius!));
  crossRims(side);
  const bores = round.filter((f) => f.concave && onAxis(f, outer.center, axis));
  const widest = Math.max(...on.filter((f) => outer.radius! - f.radius! <= EPS).map((f) => reach(f, holes.w, rims(body, f, holes.w))[1]));
  const end = view(body, holes.w, across, { ...(steps.length ? { flat: true, until: widest } : { near: true }), holes: bores });
  endHoles(end, outer.center, holes.bores, holes.axial);
  return {
    kind: "round-tube",
    od: 2 * outer.radius!,
    ...(inner ? { id: inner.d } : {}),
    ...(inner && atBothEnds(holes.bores, inner.d) ? { boreBoth: true } : {}),
    length: a1 - a0,
    ...(steps.length ? { steps } : {}),
    ...holed(holes),
    side,
    end,
  };
}

function readHex(body: Body, axis: V3, sides: Face[]): Part {
  // Seen on the flat its cross holes go into, when it has some.
  const drills = holesOf(body).filter((f) => perp(f.dir!, axis));
  const flat = unit((sides.find((s) => drills.some((f) => parallel(f.dir!, s.out!))) ?? sides[0]).out!);
  const [f0, f1] = range(body, flat);
  const [a0, a1] = range(body, axis);
  // (Drawn a hair off centre in CAD, it's still turned on the hex's own axis.)
  // Turned ends: the hex itself runs only as far as its flats do, the steps are drawn as they are.
  const up = cross(flat, axis);
  const mid = [0, 1, 2].map((i) => (flat[i] * (f0 + f1)) / 2 + (up[i] * range(body, up).reduce((a, b) => a + b, 0)) / 2) as V3;
  const holes = turnedHoles(body, axis, mid, 0.2, (f1 - f0) / 2);
  const bores = cylinders(body).filter((f) => f.concave && parallel(f.dir!, axis) && f.loops >= 2 && onAxis(f, mid, axis, 0.2));
  const bore = holes.bores.find((b) => b.open === "both" || b.open === "front") ?? holes.bores[0];
  const steps = stepsOf(body, cylinders(body).filter((f) => !f.concave && f.loops >= 2 && parallel(f.dir!, axis) && 2 * f.radius! < f1 - f0 - EPS && onAxis(f, mid, axis, 0.2)), axis, a0);
  const side = view(body, flat, axis, { near: true, box: !steps.length, holes: holes.cross });
  let hexEnd: number | undefined;
  if (steps.length) {
    const on = body.edges.filter((e) => e.every((p) => Math.abs(dot(p, flat) - f1) < EPS)).flat();
    const xs = on.map((p) => dot(p, axis) - a0);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    hexEnd = Math.max(...on.map((p) => dot(p, holes.w)));
    side.lines.push([[x0, 0], [x1, 0], [x1, side.h], [x0, side.h], [x0, 0]], ...rects(steps, side.h / 2));
  }
  // End on, flats top and bottom.
  const end = view(body, holes.w, cross(flat, axis), { ...(hexEnd === undefined ? { near: true } : { flat: true, until: hexEnd }), holes: bores });
  endHoles(end, mid, holes.bores, holes.axial);
  return {
    kind: "hex-shaft",
    acrossFlats: f1 - f0,
    length: a1 - a0,
    ...(bore ? { bore: bore.d } : {}),
    ...(bore && atBothEnds(holes.bores, bore.d) ? { boreBoth: true } : {}),
    ...(steps.length ? { steps } : {}),
    ...holed(holes),
    side,
    end,
  };
}

function readSquare(body: Body, axis: V3, sides: Face[]): Part | null {
  const d1 = unit(sides[0].out!);
  const d2 = unit(cross(axis, d1));
  const [a0, a1] = range(body, axis);
  const r1 = range(body, d1);
  const r2 = range(body, d2);
  // Inner walls face the middle of the tube; the wall is their distance from the outside.
  const mid: V3 = [0, 0, 0].map((_, i) => d1[i] * (r1[0] + r1[1]) / 2 + d2[i] * (r2[0] + r2[1]) / 2) as V3;
  let wall: number | undefined;
  const walled = new Set<string>();
  for (const f of planes(body)) {
    if (!perp(f.dir!, axis) || dot(f.out!, sub(mid, f.center)) <= 0) continue;
    const d = parallel(f.dir!, d1) ? d1 : d2;
    const [lo, hi] = d === d1 ? r1 : r2;
    const at = dot(f.center, d);
    const t = Math.min(hi - at, at - lo);
    if (t > 0) walled.add(`${d === d1}${hi - at < at - lo}`);
    if (t > 0 && (wall === undefined || t < wall)) wall = t;
  }
  // An angle or a channel is walled on two or three sides: not a tube, so it's drawn from the 3D model.
  if (wall !== undefined && walled.size < 4) return null;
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
