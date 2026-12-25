// A drawing's overall sizes against the 3D model's own (Harel, 2026-12-24): a second opinion on the
// reader, from the mesh and not from what it read. Measured along the drawing's own directions, so
// where the part stands in its Part Studio doesn't matter. Pure.

import { cross, type V3 } from "./brep";
import type { Part, View } from "./read";

const OFF = 0.2; // mm

export function sizesOff(part: Part, mesh: { positions: ArrayLike<number> }): boolean {
  // A block is measured from the mesh itself.
  if (part.kind === "block" || !mesh.positions.length) return false;
  const reach = (a: V3) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let i = 0; i + 2 < mesh.positions.length; i += 3) {
      const d = (mesh.positions[i] * a[0] + mesh.positions[i + 1] * a[1] + mesh.positions[i + 2] * a[2]) * 1000;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    return hi - lo;
  };
  // A round side is flat strips in the mesh, up to half a millimetre inside the true one on each side
  // (build.ts TESS_QUERY), so a mesh a little smaller than the drawing is still the same part.
  const off = (size: number, a: V3, round: boolean) => {
    const by = size - reach(a);
    return by < -OFF || by > OFF + (round ? 2 * Math.min(0.5, 0.016 * (size / 2)) : 0);
  };
  const across = (v: View, round: boolean) => !!v.axes && (off(v.w, v.axes.h, round) || off(v.h, cross(v.axes.w, v.axes.h), round));
  if (part.kind === "plate") return across(part.front, true) || (!!part.front.axes && off(part.thickness, part.front.axes.w, false));
  const long = part.kind === "square-tube" ? part.long[0] : part.side;
  if (!long.axes || !part.end.axes) return false; // made before views kept their directions
  // A tube sawn round at its end (a coped joint) is a curve there too.
  return off(part.length, long.axes.h, part.kind === "square-tube") || across(part.end, true);
}
