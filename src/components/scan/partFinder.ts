// The BOM parts Scan can recognise, for the camera: the parts and what their shapes look like
// (/api/parts/looks), the last few frames compared with them, and what a pick teaches.
import type { FoundPart, ScanRobot } from "@/lib/data/partLooks";
import { FRAMES, packLooks, type Look } from "@/lib/recognize/looks";
import { judgeParts, MAX_PART_LEARNED, partShelf, type JudgeOptions, type PartFrame, type PartShelf, type PartVerdict, type ScanPart, type ShapeLooks } from "@/lib/recognize/parts";

export type PartSet = { robots: ScanRobot[]; parts: ScanPart[]; shapes: ShapeLooks[] };
export type PartSets = { now: PartSet | null; old: PartSet | null }; // the robots in use, and the Old folder's

const NOTHING: PartVerdict = { best: [], sure: false };
const FRESH_MS = 5 * 60_000;

// Kept for the visit, so the next scan starts with them.
const kept = new Map<boolean, { at: number; set: PartSet }>();
let laid: { sets: PartSets; shelf: PartShelf } | null = null;

// The parts of the robots in use, or of the Old folder's. A few MB the first time; after that the browser's own copy
// is used when nothing changed. Null: no connection.
export async function loadParts(old: boolean): Promise<PartSet | null> {
  const had = kept.get(old);
  if (had && Date.now() - had.at < FRESH_MS) return had.set;
  const res = await fetch(`/api/parts/looks${old ? "?old=1" : ""}`).catch(() => null);
  const set = res?.ok ? ((await res.json().catch(() => null)) as PartSet | null) : null;
  if (set) kept.set(old, { at: Date.now(), set });
  return set ?? had?.set ?? null;
}

export function partFinder(sets: PartSets) {
  const both = [sets.now, sets.old].flatMap((s) => s ?? []);
  const parts = both.flatMap((s) => s.parts);
  const last = new Set(sets.old?.robots.map((r) => r.id));
  if (laid?.sets.now !== sets.now || laid?.sets.old !== sets.old) laid = { sets, shelf: partShelf([...new Map(both.flatMap((s) => s.shapes).map((s) => [s.shape, s])).values()]) };
  const { shelf } = laid!;
  let frames: PartFrame[] = [];
  let seen: Look[][] | null = null;
  return {
    size: shelf.size,
    add(ways: Look[][]) {
      seen = ways;
      frames = [...frames, shelf.compare(ways)].slice(-FRAMES);
    },
    verdict: (o: JudgeOptions): PartVerdict => (frames.length ? judgeParts(shelf, parts, frames, { ...o, last }) : NOTHING),
    // Another part is in front of the camera.
    forget() {
      frames = [];
      seen = null;
    },
    // What to teach when a part is picked: the newest frame, on white and as it is (either way up: the camera is compared both ways).
    lesson: (): Look[] | null => (seen ? seen.map((way) => way[0]) : null),
  };
}
export type PartFinder = ReturnType<typeof partFinder>;

// Someone picked this part for what the camera saw: for everyone, and here from the next scan.
export function learnPart(partId: string, looks: Look[]) {
  const packed = packLooks(looks.slice(0, 2));
  for (const { set } of kept.values()) {
    const shape = set.parts.find((p) => p.id === partId)?.shape;
    const row = shape && set.shapes.find((s) => s.shape === shape);
    if (!row) continue;
    row.learned = [packed, ...row.learned].slice(0, MAX_PART_LEARNED);
    laid = null;
  }
  void fetch("/api/parts/looks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ learn: { partId, looks: packed } }) }).catch(() => null);
}

// The cards of the parts found, in this order. Null: no connection.
export async function loadFound(ids: string[]): Promise<FoundPart[] | null> {
  if (!ids.length) return [];
  const res = await fetch(`/api/parts/found?ids=${ids.join(",")}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? (((await res.json().catch(() => null)) as { parts: FoundPart[] } | null)?.parts ?? null) : null;
}
