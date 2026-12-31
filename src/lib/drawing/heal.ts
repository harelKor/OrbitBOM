import "server-only";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Mesh } from "@/lib/model/mesh";
import { meshRev } from "@/lib/model/meshRev";
import { robotModelBuiltAt } from "@/lib/model/build";
import { cachedPayloads, keepPayload } from "@/lib/onshape/studioRevs";
import { processMachines } from "@/lib/status";
import { storageConfigured } from "@/lib/storage/r2";
import { loadBody, saveBody } from "./bodyStore";
import { unpackBody } from "./bodyPack";
import { checksLeft } from "./checks";
import { lockedDrawings } from "./lockDb";
import { agrees, drawnFrom, moveBody, movedMesh, moveExtra, movePart } from "./moved";
import { keptMeshes } from "./partMesh";
import { READER, readBlock, readPart } from "./read";
import { plainRev, remake, revWithViews } from "./remake";
import { outlineView } from "./section";
import { sizesOff } from "./sizes";
import { shopPicture } from "./outdated";
import { processState } from "@/lib/processState";

// Drawings put right from what OrbitParts keeps of them, with no Onshape call (Harel, 2026-12-24): one
// whose part only moved in its Part Studio takes the part's new picture name instead of reading "out
// of date" (73 of 112 did); one an older reader made is read again from its kept geometry; one with an
// older view on it gets that redrawn; and its sizes are checked against the 3D model's.

const { parts, systems, partDrawings } = schema;
type Row = { part: typeof parts.$inferSelect; drawing: typeof partDrawings.$inferSelect };

// The drawing as it was read: nobody saved it since. (Its time to the millisecond, as JavaScript has it.)
const same = (r: Row) => and(eq(partDrawings.partId, r.part.id), r.drawing.rev === null ? isNull(partDrawings.rev) : eq(partDrawings.rev, r.drawing.rev), sql`date_trunc('milliseconds', ${partDrawings.updatedAt}) = ${r.drawing.updatedAt.toISOString()}::timestamptz`);

// "current": the drawing shows the part as it is (put right if it had to be). "changed": its part has
// another shape now. "unsure": nothing kept to tell by. "views": right but for a view added to it that
// only the editor can draw again (an angled picture).
export type Healed = "current" | "changed" | "unsure" | "views";
export async function healDrawing(row: Row, kept3d: Mesh | null): Promise<Healed> {
  const thumb = row.part.thumbnailRev;
  const found = await loadBody(row.part.id).catch(() => null);
  let body = found && unpackBody(found);
  // Only a mesh that is the part's own picture's says anything about the part as it is.
  const mesh = kept3d && thumb && (await meshRev([kept3d])).slice(1) === thumb.slice(1) ? kept3d : null;
  let drawing = row.drawing;
  let moved = false; // found to be this mesh, only elsewhere
  if (thumb && plainRev(drawing.rev) !== thumb) {
    if (!body || !mesh) return "unsure";
    const t = movedMesh(body, mesh);
    // (Kept geometry that is ahead of the drawing is the part as it is, but the drawing isn't.)
    if (!t || !drawnFrom(drawing.part, body)) return "changed";
    moved = true;
    const from = plainRev(drawing.rev);
    // The drawing's own views, and those made with it, moved; an older one on it stays older.
    const extra = moveExtra(drawing.edits.extra, t)?.map((x) => {
      const name = <T extends { rev?: string | null }>(v: T) => ((v.rev ?? null) === from ? { ...v, rev: thumb } : v);
      return { ...x, ...(x.pic ? { pic: name(x.pic) } : {}), ...(x.sec ? { sec: name(x.sec) } : {}), ...(x.out ? { out: name(x.out) } : {}) };
    });
    const next = { rev: revWithViews(thumb, extra), part: movePart(drawing.part, t), edits: { ...drawing.edits, ...(extra ? { extra } : {}) } };
    const [saved] = await db.update(partDrawings).set(next).where(same(row)).returning();
    if (!saved) return "unsure"; // a member saved it meanwhile
    drawing = saved;
    body = moveBody(body, t);
    await saveBody(row.part.id, body).catch((err) => console.error("Drawing body upload failed", row.part.id, err));
  }

  const at = { part: row.part, drawing };
  const locked = lockedDrawings([{ part: row.part, lock: drawing.lock, hasDrawing: true }]).has(row.part.id);
  const old = (drawing.part.reader ?? 0) < READER;
  const machines = processMachines(row.part);
  // A released part's locked drawing is what the shop prints: it's left as it is, only checked.
  const fits = mesh && body && (moved || agrees(body, mesh)) ? mesh : null;
  if (!locked && (old || drawing.rev !== plainRev(drawing.rev))) {
    if (!body) return "unsure";
    const geometry = body;
    // A drawing is only read again from the geometry it was made from, or from the part's as it is now:
    // the kept one may be a version behind, and would take the drawing back to an old shape.
    const own = drawnFrom(drawing.part, geometry);
    if (!own && !fits) return "unsure";
    const part = old ? (readPart(geometry) ?? (fits && blockOf(geometry, fits))) : drawing.part;
    if (!part) return "unsure";
    const made = remake(own ? { part: drawing.part, body: geometry, rev: drawing.rev } : { part: drawing.part, body: null, rev: null }, { part, body: geometry, rev: plainRev(drawing.rev), mesh: fits }, drawing.edits);
    if (!fits && drawing.part.sizesOff) made.part.sizesOff = true;
    await db.update(partDrawings).set({ ...made, checksLeft: checksLeft(made.part, made.edits, machines) }).where(same(at));
    return made.rev === plainRev(made.rev) ? "current" : "views";
  }
  if (fits) {
    const off = sizesOff(drawing.part, fits);
    if (off !== !!drawing.part.sizesOff) {
      const part = { ...drawing.part };
      if (off) part.sizesOff = true;
      else delete part.sizesOff;
      await db.update(partDrawings).set({ part, checksLeft: checksLeft(part, drawing.edits, machines) }).where(same(at));
    }
  }
  return "current";
}

// "Update in Shop Fab" moved the part's fab lock to a new shape (updateFab, Harel 2026-12-31): its drawing
// is drawn again right there from what's kept, with no Onshape call. That update is a release, which
// makes the drawing as it stands the one the shop prints (resetDrawingLock), so here the drawing follows
// the lock although it's locked. A part that only moved goes as healDrawing does; a new shape only when
// the geometry kept beside the drawing is that shape (the 3D model's mesh of the new picture agrees with
// it), drawn with the edits carried over and the doubtful ones in edits.look (remake). Anything else is
// left as it is and reads out of date (outdated.ts). One part at a time on the one small server.
export function redrawAtLock(partId: string, memberId: string | null): Promise<Healed | null> {
  const queue = processState("drawing-redraw-at-lock", () => ({ last: Promise.resolve() as Promise<unknown> }));
  const run = queue.last.then(() => redraw(partId, memberId));
  queue.last = run.catch(() => {});
  return run;
}

async function redraw(partId: string, memberId: string | null): Promise<Healed | null> {
  if (!storageConfigured()) return null;
  const [found] = await db.select({ part: parts, drawing: partDrawings, robotId: systems.robotId }).from(partDrawings).innerJoin(parts, eq(parts.id, partDrawings.partId)).innerJoin(systems, eq(systems.id, parts.systemId)).where(eq(partDrawings.partId, partId));
  const target = found && shopPicture(found.part);
  if (!found || !target) return null;
  if (plainRev(found.drawing.rev) === target) return "current";
  // The shape the shop makes now is the drawing's to show.
  const row: Row = { part: { ...found.part, thumbnailRev: target }, drawing: found.drawing };
  const mesh = (await keptMeshes(found.robotId, [row.part]).catch(() => new Map<string, Mesh>())).get(partId) ?? null;
  const healed = await healDrawing(row, mesh);
  if (healed !== "changed" || !mesh) return healed;
  const packed = await loadBody(partId).catch(() => null);
  const body = packed && unpackBody(packed);
  if (!body || (await meshRev([mesh])).slice(1) !== target.slice(1) || !agrees(body, mesh)) return healed;
  const part = readPart(body) ?? blockOf(body, mesh);
  if (!part) return healed;
  // (The geometry the drawing was made from is gone: its edits are carried by their places alone.)
  const made = remake({ part: row.drawing.part, body: null, rev: null }, { part, body, rev: target, mesh }, row.drawing.edits);
  const [saved] = await db
    .update(partDrawings)
    .set({ ...made, checksLeft: checksLeft(made.part, made.edits, processMachines(row.part)), updatedBy: memberId, updatedAt: new Date() })
    .where(same(row))
    .returning({ rev: partDrawings.rev });
  if (!saved) return "unsure"; // a member saved it meanwhile
  return made.rev === plainRev(made.rev) ? "current" : "views";
}

// Read again with no mesh (the editor opening one): what the mesh would say comes with the next look.
export async function rereadKept(row: Row): Promise<void> {
  await healDrawing({ ...row, part: { ...row.part, thumbnailRev: null } }, null);
}

export function blockOf(body: Parameters<typeof readBlock>[0], mesh: Mesh) {
  try {
    return readBlock(body, (w, h) => outlineView(mesh, body, w, h, false, 0.02));
  } catch {
    return null; // too many lines for a drawing
  }
}

// A whole robot's drawings, a few at a time, once the answer that found new pictures has gone out.
// What each was last looked at with is kept, so a drawing is only looked at again when it, its part's
// picture, the reader or (for one nothing could be told about) the 3D model has changed.
const AT_ONCE = 40;
let busy = false;
export async function healDrawings(robotId: string): Promise<void> {
  if (busy || !storageConfigured()) return;
  busy = true;
  try {
    const light = await db
      .select({ id: parts.id, thumb: parts.thumbnailRev, rev: partDrawings.rev, reader: sql<number | null>`(${partDrawings.part}->>'reader')::int` })
      .from(partDrawings)
      .innerJoin(parts, eq(parts.id, partDrawings.partId))
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(and(eq(systems.robotId, robotId), isNotNull(parts.thumbnailRev), isNull(parts.removedFromCadAt)));
    if (!light.length) return;
    const key = `drawing-heal:${robotId}`;
    const [before, built] = await Promise.all([cachedPayloads<Record<string, string>>([key]), robotModelBuiltAt(robotId, "bom").then((at) => at ?? robotModelBuiltAt(robotId))]);
    const looked = before.get(key) ?? {};
    const state = (r: { thumb: string | null; rev: string | null; reader: number | null }) => `${r.rev}|${r.thumb}|${r.reader ?? 0}>${READER}`;
    const todo = light.filter((r) => looked[r.id] !== state(r) && looked[r.id] !== `${state(r)}|${built}`).slice(0, AT_ONCE);
    if (!todo.length) return;
    const done: Record<string, string> = Object.fromEntries(light.flatMap((r) => (looked[r.id] ? [[r.id, looked[r.id]]] : [])));
    const meshes = await keptMeshes(robotId, await db.select().from(parts).where(inArray(parts.id, todo.map((r) => r.id))));
    for (const r of todo) {
      const [row] = await db.select({ part: parts, drawing: partDrawings }).from(partDrawings).innerJoin(parts, eq(parts.id, partDrawings.partId)).where(eq(partDrawings.partId, r.id));
      if (!row) continue;
      const result = await healDrawing(row, meshes.get(r.id) ?? null).catch((err) => (console.error("Drawing not looked at", r.id, err), "unsure" as Healed));
      const [now] = await db.select({ rev: partDrawings.rev, reader: sql<number | null>`(${partDrawings.part}->>'reader')::int` }).from(partDrawings).where(eq(partDrawings.partId, r.id));
      if (now) done[r.id] = result === "unsure" ? `${state({ ...now, thumb: row.part.thumbnailRev })}|${built}` : state({ ...now, thumb: row.part.thumbnailRev });
      await new Promise((next) => setImmediate(next)); // one small server: requests go in between
    }
    await keepPayload(key, done);
  } finally {
    busy = false;
  }
}
