import "server-only";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { COTS_PROCESS, getMachine } from "@/config/machines";
import { db, schema } from "@/db";
import { OnshapeError, onshapeClient } from "@/lib/onshape/client";
import { studioPath } from "@/lib/onshape/parts";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { versionLabel } from "@/lib/versions/label";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { imageUrl } from "@/lib/storage/r2";
import type { Mesh } from "@/lib/model/mesh";
import { type Body, type BodyDetails, readBodies, type TessellatedEdges } from "./brep";
import { READER, readPart } from "./read";
import { blockOf, healDrawing, rereadKept } from "./heal";
import { agrees } from "./moved";
import { plainRev, remake } from "./remake";
import { sizesOff } from "./sizes";
import { processMachines } from "@/lib/status";
import { checksLeft } from "./checks";
import { loadBody, saveBody } from "./bodyStore";
import { unpackBody } from "./bodyPack";
import { firstViews } from "./looks";
import { keptMeshes, sameShape } from "./partMesh";
import type { TitleBlock } from "./types";
import { isReleased, lockInfo, MADE_AFTER_RELEASE, shopCopy } from "./lock";
import { lockedDrawings } from "./lockDb";
import { outdatedDrawing, shopPicture } from "./outdated";

const { parts, systems, partDrawings } = schema;

const STUDIOS_AT_ONCE = 3;

// A drawing right but for an angled view added to it, whose picture only a browser can draw again.
export const REDRAW_VIEW = "an added view is older: open its drawing and press Draw again";
export type MakeSummary = { made: string[]; skipped: { id: string; reason: string }[]; left: string[] };

// Drawings for the chosen parts of one system (plan/auto-drawings.md): 2 Onshape calls per Part
// Studio (its exact geometry), then each part is read and saved. A part whose drawing is
// already from its current revision (and this reader) is skipped unless `force` (Regenerate); its
// edits are kept when it's made again. Runs until `deadline`; the browser calls again with what's left.
export async function makeDrawings(systemId: string, partIds: string[], memberId: string, deadline: number, force = false, { background = false, account = memberId } = {}): Promise<MakeSummary> {
  const summary: MakeSummary = { made: [], skipped: [], left: [] };
  if (!partIds.length) return summary;
  const [system] = await db.select({ assemblyUrl: systems.assemblyUrl, robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId));
  const ref = system?.assemblyUrl ? parseOnshapeUrl(system.assemblyUrl) : null;
  const rows = await db
    // The saved drawing's reader version only, not the drawing itself (its outlines are large).
    .select({
      part: parts,
      drawingOf: partDrawings.partId,
      drawingRev: partDrawings.rev,
      reader: sql<number | null>`(${partDrawings.part}->>'reader')::int`,
      lock: partDrawings.lock,
      hasCopy: sql<boolean>`${partDrawings.released} is not null`,
    })
    .from(parts)
    .leftJoin(partDrawings, eq(partDrawings.partId, parts.id))
    .where(and(eq(parts.systemId, systemId), inArray(parts.id, partIds)));

  // A released part's drawing is what the shop prints: left alone until CAD unlocks it (plan/drawing-lock.md).
  const locked = lockedDrawings(rows.map((r) => ({ part: r.part, lock: r.lock, hasDrawing: r.drawingOf !== null })));
  // What the kept geometry and 3D model can put right needs no Onshape call: a part that only moved in
  // its Part Studio, an older reader's drawing, an older view on it.
  const done = force || !system ? { made: new Set<string>(), views: new Set<string>() } : await fromKept(system.robotId, rows.filter((r) => r.drawingOf !== null && r.part.thumbnailRev && !locked.has(r.part.id) && !(r.drawingRev === r.part.thumbnailRev && r.reader === READER)).map((r) => r.part), deadline);
  const byStudio = new Map<string, typeof rows>();
  for (const r of rows) {
    if (done.made.has(r.part.id)) {
      summary.made.push(r.part.id);
      continue;
    }
    if (done.views.has(r.part.id)) {
      summary.skipped.push({ id: r.part.id, reason: REDRAW_VIEW });
      continue;
    }
    const path = studioPath(r.part);
    if (locked.has(r.part.id)) summary.skipped.push({ id: r.part.id, reason: "Released: unlock its drawing first" });
    else if (!path || !ref) summary.skipped.push({ id: r.part.id, reason: "Not from Onshape" });
    else if (!force && r.drawingRev && r.drawingRev === r.part.thumbnailRev && r.reader === READER) summary.made.push(r.part.id);
    else byStudio.set(path, [...(byStudio.get(path) ?? []), r]);
  }
  if (!byStudio.size) return summary;

  // Automatic drawings (drawFabricatedParts) yield to members' own calls when the budget runs low.
  const client = onshapeClient(account, ref!.baseUrl, { background, flow: "drawing" });
  // Part Studios are read STUDIOS_AT_ONCE at a time: each is two Onshape answers that are mostly
  // waiting on Onshape, so one after another took a minute on a system of many studios.
  const queue = [...byStudio];
  const studio = async (path: string, group: typeof rows) => {
    // Only the chosen parts' geometry: a top-down Part Studio's every body is tens of MB and most
    // of a minute. Should Onshape leave a chosen part out, the whole studio is read once instead.
    const wanted = [...new Set(group.map((r) => r.part.onshapePartId!))];
    const fetchBodies = async (only: boolean) => {
      const q = (extra = "") => {
        const params = new URLSearchParams(extra);
        if (only) for (const id of wanted) params.append("partId", id);
        const s = params.toString();
        return s ? `?${s}` : "";
      };
      const [details, edges] = await Promise.all([
        client.json<BodyDetails>(`partstudios/${path}/bodydetails${q()}`),
        client.json<TessellatedEdges>(`partstudios/${path}/tessellatededges${q("angleTolerance=0.1&chordTolerance=0.00005")}`),
      ]);
      return readBodies(details, edges);
    };
    let bodies = await fetchBodies(true);
    if (wanted.some((id) => !bodies.some((b) => b.id === id && b.faces.length && b.edges.length))) bodies = await fetchBodies(false);
    // Their meshes from the kept 3D model (no Onshape call): isometrics, back views and sections, every
    // view of a part that's no plate, tube or shaft, and a check of the sizes read. Without one it's
    // drawn as before.
    const readOf = new Map(group.map((r) => [r.part.id, ((b) => b && readPart(b))(bodies.find((b) => b.id === r.part.onshapePartId))]));
    const meshes = await keptMeshes(system.robotId, group.map((r) => r.part)).catch((err) => {
      console.error("Drawing meshes not read", path, err);
      return new Map<string, Mesh>();
    });
    const rowsToSave: (typeof partDrawings.$inferInsert)[] = [];
    // A first sync's pictures are drawn in a browser meanwhile: the name a part got since this started.
    const unnamed = group.filter((r) => !r.part.thumbnailRev).map((r) => r.part.id);
    const named = new Map(unnamed.length ? (await db.select({ id: parts.id, rev: parts.thumbnailRev }).from(parts).where(inArray(parts.id, unnamed))).map((p) => [p.id, p.rev]) : []);
    const kept: [string, Body][] = [];
    // For drawings made again: the shape each was made from too, before the new one takes its place.
    const again = new Map<string, { body: Body; mesh: Mesh | null; before: Body | null }>();
    for (const r of group) {
      const body = bodies.find((b) => b.id === r.part.onshapePartId);
      const kept3d = meshes.get(r.part.id);
      const mesh = body && kept3d && sameShape(kept3d, body) ? kept3d : null;
      const part = readOf.get(r.part.id) ?? (mesh && blockOf(body!, mesh));
      if (!part) summary.skipped.push({ id: r.part.id, reason: !body ? "Not found in its Part Studio" : mesh ? "Its shape has too many lines for a drawing" : "Not a plate, tube or shaft, and the 3D model doesn't have it yet (Update BOM with Update 3D views on)" });
      else {
        const now = new Date();
        const rev = r.part.thumbnailRev ?? named.get(r.part.id) ?? null;
        // A first drawing of a part already released starts unlocked, for CAD to tidy and lock; a
        // remade unlocked one with a released copy is flagged for the shop like a save.
        const lock =
          r.drawingOf === null
            ? isReleased(r.part)
              ? { unlockedAt: now.toISOString(), unlockedBy: memberId, reason: MADE_AFTER_RELEASE }
              : null
            : r.hasCopy && r.lock?.unlockedAt
              ? { ...r.lock, changedAt: now.toISOString() }
              : r.lock;
        // (An old section or size is put right only from a mesh that is this very geometry.)
        const exact = mesh && agrees(body!, mesh) ? mesh : null;
        again.set(r.part.id, { body: body!, mesh: exact, before: r.drawingOf === null ? null : await loadBody(r.part.id).then((x) => x && unpackBody(x)).catch(() => null) });
        if (exact && sizesOff(part, exact)) part.sizesOff = true;
        rowsToSave.push({ partId: r.part.id, rev, part, lock, checksLeft: checksLeft(part, {}, processMachines(r.part)), updatedBy: memberId, updatedAt: now, ...(r.drawingOf === null && mesh ? { edits: { extra: firstViews(part, body!, mesh, rev) } } : {}) });
        kept.push([r.part.id, body!]);
      }
    }
    if (rowsToSave.length) {
      // One write for the studio's parts. Their edits are read again under a lock and put onto the new
      // shape: a member may have saved while Onshape answered.
      const machinesOf = new Map(group.map((r) => [r.part.id, processMachines(r.part)]));
      await db.transaction(async (tx) => {
        const had = await tx.select().from(partDrawings).where(inArray(partDrawings.partId, [...again.keys()])).orderBy(partDrawings.partId).for("update");
        for (const old of had) {
          const row = rowsToSave.find((r) => r.partId === old.partId)!;
          const { body, mesh, before } = again.get(old.partId)!;
          const next = remake({ part: old.part, body: before, rev: old.rev }, { part: row.part, body, rev: row.rev ?? null, mesh }, old.edits);
          Object.assign(row, next, { checksLeft: checksLeft(next.part, next.edits, machinesOf.get(old.partId)!) });
        }
        await tx
          .insert(partDrawings)
          .values(rowsToSave)
          .onConflictDoUpdate({
            target: partDrawings.partId,
            set: { rev: sql`excluded.rev`, part: sql`excluded.part`, edits: sql`excluded.edits`, lock: sql`excluded.lock`, checksLeft: sql`excluded.checks_left`, updatedBy: sql`excluded.updated_by`, updatedAt: sql`excluded.updated_at` },
          });
      });
      summary.made.push(...rowsToSave.map((r) => r.partId));
      // Regenerate in the drawing's own window shows this there.
      if (!force) summary.skipped.push(...rowsToSave.filter((r) => r.rev && r.rev !== plainRev(r.rev)).map((r) => ({ id: r.partId, reason: REDRAW_VIEW })));
    }
    // The geometry goes to R2 beside the drawing, so the editor's added views need no Onshape call.
    // A failed upload only means Add view asks for a Regenerate.
    await Promise.all(kept.map(([id, body]) => saveBody(id, body).catch((err) => console.error("Drawing body upload failed", id, err))));
  };
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [path, group] = next;
      if (Date.now() > deadline) summary.left.push(...group.map((r) => r.part.id));
      else
        await studio(path, group).catch((err) => {
          // One Part Studio Onshape can't answer for skips its parts; the others still get drawings.
          if (!(err instanceof OnshapeError)) throw err;
          summary.skipped.push(...group.map((r) => ({ id: r.part.id, reason: err.message })));
        });
    }
  };
  await Promise.all(Array.from({ length: Math.min(STUDIOS_AT_ONCE, queue.length) }, worker));
  return summary;
}

// The drawings the kept geometry and 3D model are enough for (heal.ts), by part id; `views`: all but a
// view added to them, which another read from Onshape wouldn't change.
async function fromKept(robotId: string, rows: (typeof parts.$inferSelect)[], deadline: number): Promise<{ made: Set<string>; views: Set<string> }> {
  const out = { made: new Set<string>(), views: new Set<string>() };
  if (!rows.length) return out;
  const meshes = await keptMeshes(robotId, rows).catch(() => new Map<string, Mesh>());
  for (const part of rows) {
    if (Date.now() > deadline) break;
    const [drawing] = await db.select().from(partDrawings).where(eq(partDrawings.partId, part.id));
    const result = drawing && (await healDrawing({ part, drawing }, meshes.get(part.id) ?? null).catch((err) => (console.error("Drawing not read again", part.id, err), null)));
    if (result === "current") out.made.add(part.id);
    if (result === "views") out.views.add(part.id);
  }
  return out;
}

// A saved drawing made by an older reader (one that missed holes in pockets, say), read again from
// the geometry kept with it: no Onshape call. Its edits stay. A released part's locked drawing is
// what the shop prints, so it's left as it is.
export async function rereadDrawing(partId: string): Promise<void> {
  const [row] = await db
    .select({ part: parts, drawing: partDrawings })
    .from(partDrawings)
    .innerJoin(parts, eq(parts.id, partDrawings.partId))
    .where(and(eq(partDrawings.partId, partId), sql`coalesce((${partDrawings.part}->>'reader')::int, 0) < ${READER}`));
  if (!row || lockedDrawings([{ part: row.part, lock: row.drawing.lock, hasDrawing: true }]).has(partId)) return;
  await rereadKept(row);
}

// A drawing for every part of the system that's made here by a machine (not bought, not printed),
// after a first sync's Suggest has set them up (Harel, 2026-12-21: "every fabricated part gets a
// drawing when suggested, it happens when everything is synced"). Parts with a current drawing
// are skipped (makeDrawings); background calls, until `deadline`.
export async function drawFabricatedParts(systemId: string, memberId: string, deadline: number): Promise<MakeSummary> {
  const rows = await db
    .select({ id: parts.id, process1: parts.process1 })
    .from(parts)
    .where(and(eq(parts.systemId, systemId), isNull(parts.removedFromCadAt), eq(parts.classification, "inhouse"), eq(parts.isManual, false)));
  const ids = rows.filter((r) => r.process1 && r.process1 !== COTS_PROCESS && getMachine(r.process1)?.kind !== "print").map((r) => r.id);
  const all: MakeSummary = { made: [], skipped: [], left: ids };
  while (all.left.length && Date.now() < deadline) {
    const s = await makeDrawings(systemId, all.left, memberId, deadline, false, { background: true });
    all.made.push(...s.made);
    all.skipped.push(...s.skipped);
    if (s.left.length === all.left.length) break;
    all.left = s.left;
  }
  return all;
}

// A part's saved drawing with its BOM block filled from the part as it is now, and the system's
// other part names (for "fit for <part>" notes). A database read only. While the part is released
// and its drawing unlocked, the shop's copy (the one kept at unlock) unless `live` (the editor).
// A released part's block shows the quantity, material and version it was released at, as To Fab.
export async function loadDrawing(partId: string, { live = false }: { live?: boolean } = {}) {
  const [row] = await db
    .select({ drawing: schema.partDrawings, part: schema.parts, system: schema.systems.name, robot: schema.robots.name })
    .from(schema.partDrawings)
    .innerJoin(schema.parts, eq(schema.parts.id, schema.partDrawings.partId))
    .innerJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId))
    .innerJoin(schema.robots, eq(schema.robots.id, schema.systems.robotId))
    .where(eq(schema.partDrawings.partId, partId));
  if (!row) return null;
  const { part } = row;
  const released = isReleased(part);
  const copy = live ? { ...shopCopy(row.drawing, false), kept: false } : shopCopy(row.drawing, released);
  // `rev` without its mark for an older view (remake.ts), which `outdated` and `oldViews` say.
  const drawing = { ...row.drawing, rev: plainRev(copy.rev), part: copy.part, edits: copy.edits, updatedAt: copy.updatedAt };
  const rel = released ? part.releasedSnapshot : null;
  // Process 1, then the added processes (Harel, 2026-11-20).
  const processes = [part.process1, ...part.addedProcesses.map((p) => p.machine)]
    .filter((p): p is string => !!p)
    .map((p) => (p === COTS_PROCESS ? "COTS" : (getMachine(p)?.name ?? p)));
  // The system's other parts, for "fit for <part>" notes in the editor.
  const [others, version] = await Promise.all([
    db
      .select({ id: schema.parts.id, displayName: schema.parts.displayName, onshapeName: schema.parts.onshapeName, thumbnailRev: schema.parts.thumbnailRev })
      .from(schema.parts)
      .where(and(eq(schema.parts.systemId, part.systemId!), ne(schema.parts.id, part.id), isNull(schema.parts.removedFromCadAt))),
    partVersion(part.id, part.systemId!, part.versionRowId),
  ]);
  const title: TitleBlock = {
    name: part.displayName ?? part.onshapeName ?? "Unnamed part",
    ...((rel ? rel.material : part.material) ? { material: (rel ? rel.material : part.material)!, ...(part.inventoryItemId ? { stocked: true } : {}) } : {}),
    processes,
    quantity: rel?.quantity ?? part.quantity,
    system: row.system,
    robot: row.robot,
    ...((rel?.versionLabel ?? version) ? { revision: (rel?.versionLabel ?? version)! } : {}),
    date: drawing.updatedAt.toISOString().slice(0, 10),
  };
  return {
    drawing,
    part,
    title,
    // The kept copy is of the released shape: "out of date" is about the working copy only, judged
    // against the shape the shop makes (outdated.ts).
    outdated: !copy.kept && outdatedDrawing(copy.rev, part),
    // Its own views are the part's, only one added to it isn't.
    oldViews: !copy.kept && outdatedDrawing(copy.rev, part) && drawing.rev === shopPicture(part),
    // When the row was last saved, sent back with a save: one made meanwhile by someone else refuses it (lockDb.ts).
    savedAt: row.drawing.updatedAt.toISOString(),
    lock: lockInfo(released, row.drawing.lock),
    // Unlocked and a released copy kept: the shop sees the copy, `live` the working one.
    kept: copy.kept || (live && released && !!row.drawing.released),
    others: [...new Set(others.map((o) => o.displayName ?? o.onshapeName).filter((n): n is string => !!n))].sort(),
    // The same parts with their ids and thumbnails, for the editor's Fit picker.
    fitParts: async () => {
      const named = others.filter((o) => o.displayName ?? o.onshapeName);
      const list = await Promise.all(
        named.map(async (o) => ({ id: o.id, name: (o.displayName ?? o.onshapeName)!, thumbUrl: o.thumbnailRev ? await imageUrl(thumbKey(o.id, o.thumbnailRev)) : null })),
      );
      return list.sort((a, b) => a.name.localeCompare(b.name));
    },
  };
}

// The Onshape version the part card shows ("V82"): the system's version, or the part's own when
// a Revert or a partial commit left it behind its newest state. Database reads only.
async function partVersion(partId: string, systemId: string, rowId: string | null): Promise<string | null> {
  const { partVersions, systemVersions } = schema;
  const cols = { id: systemVersions.id, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef };
  const [rows, [system], [latest]] = await Promise.all([
    db
      .select({ rowId: partVersions.id, ...cols })
      .from(partVersions)
      .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
      .where(and(eq(partVersions.partId, partId), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq)),
    db
      .select(cols)
      .from(systems)
      .innerJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId))
      .where(eq(systems.id, systemId)),
    db
      .select(cols)
      .from(systemVersions)
      .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq))
      .limit(1),
  ]);
  const own = rows.find((r) => r.rowId === rowId);
  if (own && rows[0] && rows[0].rowId !== own.rowId) return versionLabel(own);
  const v = system ?? latest ?? own;
  return v ? versionLabel(v) : null;
}
