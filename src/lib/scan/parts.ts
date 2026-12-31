// The robots' parts for Scan's mat (plan/scan-2.md): which parts have which shape, and which of them the part on the
// mat could be, from how well each shape fits what the camera saw (fit.ts). Pure, and light enough for every page.
import type { Pose } from "./shape";

// Another way of reading a shape (shape.ts): change it and every shape is read again.
export const SHAPE_READER = "mat1";
export const MOST_POSES = 6;
export const MOST_SHAPES = 60; // looked at closely in a scan: their meshes are fetched

// A part picture is named by its mesh: "h" (once "g") and the mesh's hash. Null: not one of those.
export const shapeOf = (thumbnailRev: string | null | undefined): string | null => /^[gh]([0-9a-f]{16})$/.exec(thumbnailRev ?? "")?.[1] ?? null;

export type ShapeRow = { shape: string; poses: Pose[]; skin: string };
// A BOM part as the matcher needs it. A bought part goes by its inventory item.
export type ScanPart = { id: string; shape: string; robotId: string; itemId: string | null };

export type PartHit = { itemId: string | null; partIds: string[]; shape: string; score: number };
export type PartVerdict = { best: PartHit[]; clear: boolean }; // best first; `clear`: the first one stands out
export const NO_PARTS: PartVerdict = { best: [], clear: false };

const LEAST = 0.6; // of the two outlines is the same: under it, it isn't that part
const NEAR = 0.12; // no further than this behind the best to be offered beside it
// On made-up photos the first one was right every time it was this far ahead of the next shape (16 of 16), and
// wrong now and then below it.
const CLEAR = 0.02;
const SURE = 0.8;
export const MAX_PARTS = 8;

// `first`: of parts that fit as well this robot's come first, and `last`'s (the Old folder's) after the others. Bought
// parts of one inventory item are one answer, wherever they're used.
export function judge(fitted: { shape: string; score: number }[], parts: ScanPart[], o: { robotId?: string | null; first?: string | null; last?: ReadonlySet<string> } = {}): PartVerdict {
  const score = new Map(fitted.map((f) => [f.shape, f.score]));
  const turnOf = (robot: string) => (robot === o.first ? 0 : o.last?.has(robot) ? 2 : 1);
  const hits = new Map<string, PartHit & { turn: number }>();
  for (const p of parts) {
    const s = score.get(p.shape);
    if (s === undefined || s < LEAST || (o.robotId && p.robotId !== o.robotId)) continue;
    const key = p.itemId ?? p.id;
    const had = hits.get(key);
    if (!had) hits.set(key, { itemId: p.itemId, partIds: [p.id], shape: p.shape, score: s, turn: turnOf(p.robotId) });
    else {
      had.partIds.push(p.id);
      had.turn = Math.min(had.turn, turnOf(p.robotId));
      if (s > had.score) Object.assign(had, { shape: p.shape, score: s });
    }
  }
  const all = [...hits.values()].sort((a, b) => b.score - a.score || a.turn - b.turn);
  if (!all.length) return NO_PARTS;
  const [top] = all;
  const next = all.find((h) => h.shape !== top.shape);
  return {
    best: all.filter((h) => h.score >= top.score - NEAR).slice(0, MAX_PARTS).map(({ itemId, partIds, shape, score: s }) => ({ itemId, partIds, shape, score: s })),
    clear: top.score >= SURE && top.score - (next?.score ?? 0) >= CLEAR,
  };
}
