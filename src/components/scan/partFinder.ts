// The robots' parts for Scan's mat: which parts there are, the ways each shape can lie (/api/parts/shapes), and the
// meshes of the few the part on the mat could be.
import type { FoundPart, ScanRobot } from "@/lib/data/partShapes";
import type { ScanPart, ShapeRow } from "@/lib/scan/parts";

export type PartSet = { robots: ScanRobot[]; parts: ScanPart[]; shapes: ShapeRow[] };
export type PartSets = { now: PartSet | null; old: PartSet | null }; // the robots in use, and the Old folder's

const FRESH_MS = 5 * 60_000;

// Kept for the visit, so the next scan starts with them.
const kept = new Map<boolean, { at: number; set: PartSet }>();

// The parts of the robots in use, or of the Old folder's. The browser's own copy is used when nothing changed. Null:
// no connection.
export async function loadParts(old: boolean): Promise<PartSet | null> {
  const had = kept.get(old);
  if (had && Date.now() - had.at < FRESH_MS) return had.set;
  const res = await fetch(`/api/parts/shapes${old ? "?old=1" : ""}`).catch(() => null);
  const set = res?.ok ? ((await res.json().catch(() => null)) as PartSet | null) : null;
  if (set) kept.set(old, { at: Date.now(), set });
  return set ?? had?.set ?? null;
}

const MOST_KEPT = 600; // meshes, about 15 KB each
const meshes = new Map<string, string>();
export async function loadMeshes(shapes: string[]): Promise<{ shape: string; mesh: string }[]> {
  const missing = shapes.filter((s) => !meshes.has(s));
  if (missing.length) {
    const res = await fetch(`/api/parts/shapes/meshes?s=${missing.join(",")}`).catch(() => null);
    const got = res?.ok ? ((await res.json().catch(() => null)) as { meshes: { shape: string; mesh: string }[] } | null) : null;
    if (meshes.size > MOST_KEPT) for (const s of [...meshes.keys()].slice(0, MOST_KEPT / 2)) if (!shapes.includes(s)) meshes.delete(s);
    for (const m of got?.meshes ?? []) meshes.set(m.shape, m.mesh);
  }
  return shapes.flatMap((shape) => (meshes.has(shape) ? [{ shape, mesh: meshes.get(shape)! }] : []));
}

// The cards of the parts found, in this order. Null: no connection.
export async function loadFound(ids: string[]): Promise<FoundPart[] | null> {
  if (!ids.length) return [];
  const res = await fetch(`/api/parts/found?ids=${ids.join(",")}`, { cache: "no-store" }).catch(() => null);
  return res?.ok ? (((await res.json().catch(() => null)) as { parts: FoundPart[] } | null)?.parts ?? null) : null;
}
