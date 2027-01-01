import { samePlace } from "@/lib/versions/moves";

// Neighbours (the other systems drawn around the open one inside Onshape): the sums that need no meshes. Places are
// 4x4, row-major, metres; boxes and gaps are in mm. Pure.

type Place = readonly number[];
export type V = [number, number, number];
export type Box = { min: V; max: V };

export const ROUND_MM = 60; // further than this isn't near
export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export function multiply(a: Place, b: Place): number[] {
  return Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + a[(i >> 2) * 4 + k] * b[k * 4 + (i % 4)], 0));
}
// A place taken back: a turn and a move only, no stretching.
export function inverse(t: Place): number[] {
  const out = [...IDENTITY];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 4 + c] = t[c * 4 + r];
    out[r * 4 + 3] = -(t[r] * t[3] + t[4 + r] * t[7] + t[8 + r] * t[11]);
  }
  return out;
}

// The box round a mesh where it stands.
export function boxOf(positions: ArrayLike<number>, t: Place): Box {
  const min: V = [Infinity, Infinity, Infinity];
  const max: V = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let r = 0; r < 3; r++) {
      const x = (t[r * 4] * positions[i] + t[r * 4 + 1] * positions[i + 1] + t[r * 4 + 2] * positions[i + 2] + t[r * 4 + 3]) * 1000;
      if (x < min[r]) min[r] = x;
      if (x > max[r]) max[r] = x;
    }
  return { min, max };
}
export const joined = (boxes: Box[]): Box | null =>
  boxes.length ? { min: [0, 1, 2].map((r) => Math.min(...boxes.map((b) => b.min[r]))) as V, max: [0, 1, 2].map((r) => Math.max(...boxes.map((b) => b.max[r]))) as V } : null;
// The least two boxes can be apart (0: they overlap), so the gap of what's in them is at least this.
export const apart = (a: Box, b: Box) => Math.hypot(...[0, 1, 2].map((r) => Math.max(0, a.min[r] - b.max[r], b.min[r] - a.max[r])));
// Where to look to see it with some room round it (`look` of the bridge).
export const lookAt = (b: Box): { at: V; half: number } => ({ at: [0, 1, 2].map((r) => (b.min[r] + b.max[r]) / 2) as V, half: Math.max(40, (Math.hypot(...[0, 1, 2].map((r) => b.max[r] - b.min[r])) / 2) * 1.05) });

// Where the robot stands in a tab that isn't a system's own assembly or Basepart (a plates tab, a sub-assembly): the
// one motion that takes the robot's places of the tab's parts to their places here. Null when they don't agree on one:
// then nothing can be drawn round them in the right spot. `groups`: whose parts they are in the robot's model.
export function frameOf(tab: { k: string; t: Place }[], robot: { k: string; t: Place; g?: number }[]): { at: number[]; groups: number[] } | null {
  const places = new Map<string, { t: Place; g?: number }[]>();
  for (const p of robot) places.set(p.k, [...(places.get(p.k) ?? []), p]);
  const known = tab.filter((p) => places.has(p.k)).slice(0, 300);
  const guesses: { at: number[]; n: number; groups: Set<number> }[] = [];
  for (const p of known) {
    const seen = new Set<(typeof guesses)[number]>(); // a part speaks once for each place, however many copies it has
    for (const r of places.get(p.k)!) {
      const at = multiply(p.t, inverse(r.t));
      let g = guesses.find((x) => samePlace(x.at, at));
      if (!g) guesses.push((g = { at, n: 0, groups: new Set() }));
      if (!seen.has(g)) g.n++;
      seen.add(g);
      if (r.g !== undefined) g.groups.add(r.g);
    }
  }
  const best = guesses.reduce<(typeof guesses)[number] | null>((a, g) => (!a || g.n > a.n ? g : a), null);
  return best && best.n >= known.length * 0.6 ? { at: best.at, groups: [...best.groups] } : null;
}

// The team's rule for room round parts that move (cad.md): 10 mm from a tube that bends, 5 mm from a stiff one, 3 mm
// from pulleys and gears. By the parts' names; null when the rule says nothing about them.
const TURNS = /pulley|gear|sprocket|\bbelt\b|\bchain\b/i;
const TUBE = /\b(tube|tubing|roller|pipe)\b/i;
export type Room = { level: "ok" | "warn" | "bad"; text: string };
export function roomFor(names: (string | null | undefined)[], mm: number): Room | null {
  if (mm < 0.05) return { level: "bad", text: "They touch or overlap" };
  const is = (r: RegExp) => names.some((n) => !!n && r.test(n));
  if (is(TUBE)) return mm >= 10 ? { level: "ok", text: "Enough, even for a tube that bends" } : mm >= 5 ? { level: "warn", text: "Enough only if the tube is stiff: one that bends needs 10 mm" } : { level: "bad", text: "Too close to a tube: 5 mm if it's stiff, 10 if it bends" };
  if (is(TURNS)) return mm >= 3 ? { level: "ok", text: "Enough from a pulley or gear" } : { level: "bad", text: "Too close to a pulley or gear: leave 3 mm" };
  return null;
}
export const gapText = (mm: number) => (mm < 0.05 ? "0 mm" : `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`);

// A thin square bar between two points, so the smallest gap shows on the model (metres, in the tab's frame).
export function bar(a: V, b: V, thick = 0.6): { positions: Float32Array; index: Uint32Array; edges: Float32Array } {
  const d = [0, 1, 2].map((r) => b[r] - a[r]);
  const long = Math.hypot(...d) || 1;
  const n = d.map((x) => x / long);
  const side = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const cross = (p: number[], q: number[]) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const u0 = cross(n, side);
  const u = u0.map((x) => x / Math.hypot(...u0));
  const v = cross(n, u);
  const h = thick / 2;
  const corner = (p: V, i: number) => [0, 1, 2].map((r) => (p[r] + (i === 0 || i === 3 ? -h : h) * u[r] + (i < 2 ? -h : h) * v[r]) / 1000);
  const points = [0, 1, 2, 3].map((i) => corner(a, i)).concat([0, 1, 2, 3].map((i) => corner(b, i)));
  const sides = [0, 1, 2, 3].flatMap((i) => [i, (i + 1) % 4, 4 + ((i + 1) % 4), i, 4 + ((i + 1) % 4), 4 + i]);
  return { positions: new Float32Array(points.flat()), index: new Uint32Array([...sides, 0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]), edges: new Float32Array(0) };
}
