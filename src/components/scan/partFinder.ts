// The BOM parts Scan can recognise, for the camera: the parts and what their shapes look like
// (/api/parts/looks), the last few frames compared with them, and what a pick teaches.
import type { FoundPart } from "@/lib/data/partLooks";
import { FRAMES, packLooks, type Look } from "@/lib/recognize/looks";
import { judgeParts, partShelf, type JudgeOptions, type PartFrame, type PartVerdict, type ScanPart, type ShapeLooks } from "@/lib/recognize/parts";

export type PartSet = { parts: ScanPart[]; shapes: ShapeLooks[]; unread: number };

const NOTHING: PartVerdict = { best: [], sure: false };

// A robot's parts, or (null) every current robot's. A few MB the first time; after that the browser's own copy
// is used when nothing changed. Null: no connection.
export async function loadParts(robotId: string | null): Promise<PartSet | null> {
  const res = await fetch(`/api/parts/looks?${robotId ? `robot=${robotId}` : "all=1"}`).catch(() => null);
  return res?.ok ? ((await res.json().catch(() => null)) as PartSet | null) : null;
}

export function partFinder(set: PartSet) {
  const shelf = partShelf(set.shapes);
  let frames: PartFrame[] = [];
  let seen: Look[][] | null = null;
  return {
    size: shelf.size,
    unread: set.unread, // shapes not read yet: they can't be found
    add(ways: Look[][]) {
      seen = ways;
      frames = [...frames, shelf.compare(ways)].slice(-FRAMES);
    },
    frames: () => frames.length,
    verdict: (o: JudgeOptions): PartVerdict => (frames.length ? judgeParts(shelf, set.parts, frames, o) : NOTHING),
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

// Someone picked this part for what the camera saw.
export const learnPart = (partId: string, looks: Look[]) =>
  void fetch("/api/parts/looks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ learn: { partId, looks: packLooks(looks.slice(0, 2)) } }) }).catch(() => null);

// The cards of the parts found, in this order. Null: no connection.
export async function loadFound(ids: string[]): Promise<FoundPart[] | null> {
  if (!ids.length) return [];
  const res = await fetch(`/api/parts/found?ids=${ids.join(",")}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? (((await res.json().catch(() => null)) as { parts: FoundPart[] } | null)?.parts ?? null) : null;
}
