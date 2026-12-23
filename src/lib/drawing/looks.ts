// Views to add to a drawing by name, from its main view (Harel, 2026-12-23): the ones a first drawing
// comes with and the ones the MCP tools add. Pure.

import { cross, dot, unit, type Body, type V3 } from "./brep";
import type { Extra } from "./extra";
import type { Part, View, ViewAxes } from "./read";
import { isoAxes, outlineView, sectionView } from "./section";

export const LOOKS = ["isometric", "back", "left", "right", "top", "bottom"] as const;
export type Look = (typeof LOOKS)[number];
type Shape = Parameters<typeof outlineView>[0];

export const mainView = (part: Part): View => (part.kind === "plate" || part.kind === "block" ? part.front : part.kind === "square-tube" ? part.long[0] : part.side);
export const mainKey = (part: Part) => (part.kind === "plate" || part.kind === "block" ? "front" : part.kind === "square-tube" ? "long0" : "side");
// Null for a drawing made before views kept their directions.
export const mainAxes = (part: Part): ViewAxes | null => mainView(part).axes ?? null;

const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
export function lookAxes({ w, h }: ViewAxes, look: Look): { dir: V3; right: V3 } {
  const v = cross(w, h);
  if (look === "isometric") return isoAxes(w, h);
  if (look === "back") return { dir: neg(w), right: neg(h) };
  if (look === "left") return { dir: neg(h), right: w };
  if (look === "right") return { dir: h, right: neg(w) };
  return { dir: look === "top" ? v : neg(v), right: h };
}

const newKey = (taken: Extra[], base: string) => {
  let key = base;
  for (let n = 2; taken.some((x) => x.key === key); n++) key = `${base}${n}`;
  return key;
};

export function lookView(mesh: Shape, body: Body, axes: ViewAxes, look: Look, rev: string | null, taken: Extra[] = []): Extra {
  const { dir, right } = lookAxes(axes, look);
  return { key: newKey(taken, look === "isometric" ? "addiso" : `add${look}`), dir, right, out: { ...outlineView(mesh, body, dir, right, look === "isometric"), rev } };
}

// A section along a line on the main view: "vertical" at `at` mm from its left, seen from the right;
// "horizontal" at `at` mm from its bottom, seen from above.
export function sectionLook(mesh: Shape, body: Body, axes: ViewAxes, line: "vertical" | "horizontal", at: number, rev: string | null, taken: Extra[] = []): Extra {
  const { dir, right } = lookAxes(axes, line === "vertical" ? "right" : "top");
  const names = new Set(taken.map((x) => x.sec?.name));
  const name = [..."ABCDEFGHJKLMNPQRSTUVWXYZ"].find((c) => !names.has(c)) ?? "A";
  return { key: newKey(taken, `addsec${name.toLowerCase()}`), dir, right, sec: { ...sectionView(mesh, body, dir, right, axes.o[line === "vertical" ? 0 : 1] + at), name, rev } };
}

// Whether a plate is worked from its back too: a hole that opens only there, or a pocket's floor
// facing that way.
export function workedFromBack(part: Part, body: Body): boolean {
  const axes = mainAxes(part);
  if (part.kind !== "plate" || !axes) return false;
  if (part.front.holes.some((h) => h.back)) return true;
  const flats = body.faces.filter((f) => f.type === "PLANE" && f.out && dot(unit(f.out), axes.w) < -0.999);
  const lowest = Math.min(...flats.map((f) => dot(f.center, axes.w)));
  return flats.some((f) => f.area > 20 && dot(f.center, axes.w) > lowest + 0.05);
}

// What a first drawing comes with: a small isometric (38 of the team's 40 on system 400 have one)
// and, on a plate worked from both sides, its back.
export function firstViews(part: Part, body: Body, mesh: Shape, rev: string | null): Extra[] {
  const axes = mainAxes(part);
  if (!axes) return [];
  const out: Extra[] = [];
  for (const look of [...(workedFromBack(part, body) ? (["back"] as const) : []), "isometric" as const]) {
    try {
      out.push(lookView(mesh, body, axes, look, rev, out));
    } catch {
      // Too many lines to draw (a gear's teeth seen at an angle, say): the drawing goes without.
    }
  }
  return out;
}

// The pockets and steps of a plate or block: each flat floor between its two faces, how deep it is
// from the side it opens to and where, in the main view's mm.
export function pockets(part: Part, body: Body): { from: "front" | "back"; depth: number; at: [number, number]; area: number }[] {
  const axes = mainAxes(part);
  if (!axes || (part.kind !== "plate" && part.kind !== "block")) return [];
  const { w, h, o } = axes;
  const v = cross(w, h);
  const depths = body.edges.flat().map((p) => dot(p, w));
  const [lo, hi] = depths.reduce(([a, b], d) => [Math.min(a, d), Math.max(b, d)], [Infinity, -Infinity]);
  return body.faces
    .filter((f) => f.type === "PLANE" && f.out && Math.abs(dot(unit(f.out), w)) > 0.999)
    .map((f) => {
      const front = dot(f.out!, w) > 0;
      const at = dot(f.center, w);
      return { from: front ? ("front" as const) : ("back" as const), depth: front ? hi - at : at - lo, at: [dot(f.center, h) - o[0], dot(f.center, v) - o[1]] as [number, number], area: f.area };
    })
    .filter((p) => p.depth > 0.05)
    .sort((a, b) => b.area - a.area);
}
