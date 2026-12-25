// What cutting a flat plate takes, from its mesh: how far the tool travels, its holes, and what is
// cleared without going through. Kept in parts.geometry by measureParts (lib/review/review.ts).
import type { PlateCut } from "@/db/schema";
import { polygonArea, type FlatGeom, type Pt } from "./layout";

const length = (loop: Pt[]) => loop.reduce((s, p, i) => s + Math.hypot(loop[(i + 1) % loop.length][0] - p[0], loop[(i + 1) % loop.length][1] - p[1]), 0);

// A loop's diameter when it is round (every point as far from the middle), else null.
function roundOf(loop: Pt[]): number | null {
  if (loop.length < 8) return null;
  const xs = loop.map((p) => p[0]);
  const ys = loop.map((p) => p[1]);
  const c: Pt = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const r = loop.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]));
  const [lo, hi] = [Math.min(...r), Math.max(...r)];
  return hi - lo <= Math.max(0.05, hi * 0.02) ? 2 * hi : null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// `cm3`: the part's volume. Null for what isn't a flat plate.
export function plateCut(flat: FlatGeom, cm3: number): PlateCut | null {
  if (!flat.plate || flat.outline.length < 3 || !(flat.thickness > 0)) return null;
  const holes = new Map<number, number>();
  let cutouts = 0;
  for (const h of flat.holes) {
    const d = roundOf(h);
    if (d) holes.set(round1(d), (holes.get(round1(d)) ?? 0) + 1);
    else cutouts++;
  }
  const area = Math.abs(polygonArea(flat.outline)) - flat.holes.reduce((s, h) => s + Math.abs(polygonArea(h)), 0);
  const cleared = (area * flat.thickness) / 1000 - cm3;
  return {
    mm: Math.round(length(flat.outline) + flat.holes.reduce((s, h) => s + length(h), 0)),
    t: Math.round(flat.thickness * 100) / 100,
    holes: [...holes].sort((a, b) => a[0] - b[0]),
    cutouts,
    // Under 1% of the plate is the mesh's own rounding.
    clearedCm3: cleared > (area * flat.thickness) / 100_000 ? round1(cleared) : 0,
  };
}
