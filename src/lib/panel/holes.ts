import { HOLE_MATCH_MM, HOLE_SIZES, NEARLY_MM, type HoleSize } from "@/config/holeSizes";
import type { BodyDetails } from "@/lib/drawing/brep";

// Hole sizes inside Onshape: what a picked hole is, and the ones in a part that are nearly one of the team's
// sizes. Pure.

const UNITS: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

// The diameter in mm in what Onshape writes about the pick ("Diameter:7.200mm", "Radius: 0.1 in"), or null.
export function diameterIn(text: string): number | null {
  const m = /\b(diameter|radius)\s*:?\s*([\d.,]+)\s*(mm|cm|m|in|ft)\b/i.exec(text);
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n * UNITS[m[3].toLowerCase()] * (m[1].toLowerCase() === "radius" ? 2 : 1);
}

// `fits`: it's this size of ours. `near`: it isn't, but these are close. Null: nothing like ours.
export type HoleNote = { d: number; fits?: HoleSize; near?: HoleSize[] };
export function holeNote(d: number): HoleNote | null {
  const by = HOLE_SIZES.map((s) => ({ s, off: Math.abs(s.mm - d) })).sort((a, b) => a.off - b.off);
  // 0.001: a size right at the edge, past the computer's own rounding.
  if (by[0].off <= HOLE_MATCH_MM + 0.001) return { d, fits: by[0].s };
  const near = by.filter((x) => x.off <= NEARLY_MM + 0.001).slice(0, 2);
  return near.length ? { d, near: near.map((x) => x.s) } : null;
}

export type OddHole = { partId: string; d: number; near: HoleSize[]; at: [number, number, number][] }; // part mm, one per hole

// The holes of these bodies that are nearly one of ours, by part and size, and how many holes were looked at. A
// hole is a round wall with the material outside it and a rim at each end; rounded inner corners have one.
export function oddHoles(details: BodyDetails): { seen: number; odd: OddHole[] } {
  let seen = 0;
  const odd = new Map<string, OddHole>();
  for (const b of details.bodies ?? [])
    for (const f of b.faces ?? []) {
      const s = f.surface;
      if (String(s?.type ?? "").toUpperCase() !== "CYLINDER" || !s?.radius || f.orientation !== false || (f.loops?.length ?? 0) < 2) continue;
      seen++;
      const note = holeNote(s.radius * 2000);
      if (!note?.near) continue;
      const d = Math.round(note.d * 1000) / 1000;
      const key = `${b.id} ${d}`;
      const one = odd.get(key) ?? { partId: b.id, d, near: note.near, at: [] };
      const lo = f.box?.minCorner;
      const hi = f.box?.maxCorner;
      if (lo && hi) one.at.push([(lo.x + hi.x) * 500, (lo.y + hi.y) * 500, (lo.z + hi.z) * 500]);
      odd.set(key, one);
    }
  return { seen, odd: [...odd.values()].sort((a, b) => a.partId.localeCompare(b.partId) || a.d - b.d) };
}
