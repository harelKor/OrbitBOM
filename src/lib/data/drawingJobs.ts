import "server-only";
import { eq, getTableColumns } from "drizzle-orm";
import { db, schema } from "@/db";
import { inIds } from "@/db/ids";
import { addedViews } from "@/lib/drawing/addedViews";
import { drawingJobs, type PartJobs } from "@/lib/drawing/jobs";
import { applyEdits, layoutFor } from "@/lib/drawing/layout";
import { processState } from "@/lib/processState";
import { processMachines } from "@/lib/status";

const { parts, partDrawings } = schema;

// Laying a sheet out takes a few ms: kept while the drawing stays as it was saved.
const KEEP = 600;
const kept = processState("drawing-jobs", () => new Map<string, PartJobs>());

// What the drawings of these parts ask for (lib/drawing/jobs.ts), by part. A spare copy has its part's; while
// a drawing is unlocked, the copy the shop works from. A part with no drawing isn't in the answer.
export async function jobsOf(partIds: string[]): Promise<Record<string, PartJobs>> {
  const asked = partIds.length ? await db.select({ id: parts.id, spareOf: parts.spareOf }).from(parts).where(inIds(parts.id, partIds)) : [];
  const source = new Map(asked.map((p) => [p.id, p.spareOf ?? p.id]));
  if (!source.size) return {};
  const rows = await db
    .select({ part: getTableColumns(parts), at: partDrawings.updatedAt, drawing: partDrawings.part, edits: partDrawings.edits, released: partDrawings.released })
    .from(partDrawings)
    .innerJoin(parts, eq(parts.id, partDrawings.partId))
    .where(inIds(partDrawings.partId, [...new Set(source.values())]));
  const by = new Map<string, PartJobs>();
  for (const r of rows) {
    const machines = processMachines(r.part);
    const key = `${r.part.id}:${r.at.getTime()}:${machines.join()}`;
    let jobs = kept.get(key);
    if (!jobs) {
      const { part, edits } = r.released ?? { part: r.drawing, edits: r.edits };
      try {
        jobs = drawingJobs(part, applyEdits(layoutFor(part, { name: "" }, edits, await addedViews(r.part.id, edits)), edits), edits, machines);
      } catch (err) {
        console.error("drawing jobs: layout failed", r.part.id, err);
        continue;
      }
      if (kept.size >= KEEP) kept.delete(kept.keys().next().value!);
      kept.set(key, jobs);
    }
    by.set(r.part.id, jobs);
  }
  return Object.fromEntries([...source].flatMap(([id, of]) => (by.has(of) ? [[id, by.get(of)!]] : [])));
}
