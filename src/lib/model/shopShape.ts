import "server-only";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { logCalls, onshapeClient, OnshapeError } from "@/lib/onshape/client";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { getObject, objectExists, putObject, StorageNotConfiguredError, storageConfigured } from "@/lib/storage/r2";
import { lockMoved, madeFrom } from "@/lib/versions/madeFrom";
import { partKey } from "./assembly";
import { builtAtBom, studioMeshes, TESS_VERSION } from "./build";
import { decodeMeshes, encodeMeshes, type Mesh } from "./mesh";
import { NeedsOnshapeError } from "./part";

// The mesh a part's cut file is drawn from (flat DXF, Auto Layout). The robot's 3D model is used
// only when it surely shows the shape asked for: it is rebuilt after a BOM update, later or not at
// all, and until then it holds the old shape (2026-12-25). Else that very state is read from
// Onshape once (1 call) and kept.
//
// The model is drawn to 0.5 mm. That's enough for lines, circles and arcs, which the cut files fit back
// exactly from their corners (drawing/dxf.ts); an outline with any other curve (`isRough` there) is read
// once at 0.01 mm: `fineShape` (Harel, 2026-12-30).

const { partVersions, systemVersions, systems } = schema;
type Part = typeof schema.parts.$inferSelect;
type Row = { part: Part; robotId: string | null; assemblyUrl: string | null };
type Member = { id: string; onshapeConnected: boolean };
export type ShapeFile = { file: string; meshId: string; fine?: boolean };

// "exact" files were read before 2026-12-30, at the model's quality.
const ownFile = (part: Part, from: NonNullable<ReturnType<typeof madeFrom>>, kind: "fine" | "exact") =>
  from.rev ? `models/parts/${part.id}/${createHash("sha1").update(`${TESS_VERSION}|${kind}|${from.rev}`).digest("hex").slice(0, 20)}.${kind}.bin.gz` : null;

// The parts that are not in the state their system's current BOM version gives them: held back by a
// Revert, moved on alone after one, or waiting in a half-committed update.
async function offCurrent(list: Part[]): Promise<Set<string>> {
  const systemIds = [...new Set(list.map((p) => p.systemId).filter((s): s is string => !!s))];
  if (!systemIds.length) return new Set();
  const [current, rows, drafts] = await Promise.all([
    db.select({ systemId: systems.id, seq: systemVersions.seq }).from(systems).innerJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId)).where(inArray(systems.id, systemIds)),
    db
      .select({ id: partVersions.id, partId: partVersions.partId, seq: systemVersions.seq })
      .from(partVersions)
      .innerJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
      .where(and(inArray(partVersions.partId, list.map((p) => p.id)), eq(systemVersions.state, "committed")))
      .orderBy(desc(systemVersions.seq)),
    db
      .select({ changes: systemVersions.changes })
      .from(systemVersions)
      .where(and(inArray(systemVersions.systemId, systemIds), eq(systemVersions.state, "draft"), isNotNull(systemVersions.partialVersionId))),
  ]);
  const seqOf = new Map(current.map((c) => [c.systemId, c.seq ?? 0]));
  const off = new Set(drafts.flatMap((d) => d.changes.map((c) => c.partId).filter((x): x is string => !!x)));
  for (const p of list) {
    const top = p.systemId ? seqOf.get(p.systemId) : undefined;
    if (top === undefined) continue;
    const at = rows.find((r) => r.partId === p.id && (r.seq ?? 0) <= top);
    // A spare copy stays as it was made while the model moves on with its part.
    if (p.spareOf || (at?.id ?? null) !== p.versionRowId) off.add(p.id);
  }
  return off;
}

// Each part's stored mesh file of the shape asked for, when there is one. Never calls Onshape.
export async function shapeFiles(rows: Row[], fab: boolean): Promise<Map<string, ShapeFile>> {
  const out = new Map<string, ShapeFile>();
  if (!storageConfigured() || !rows.length) return out;
  const robots = [...new Set(rows.map((r) => r.robotId).filter((r): r is string => !!r))];
  const [built, off] = await Promise.all([
    Promise.all(robots.map(async (r) => [r, await builtAtBom(r)] as const)).then((e) => new Map(e)),
    offCurrent(rows.map((r) => r.part)),
  ]);
  await Promise.all(
    rows.map(async ({ part, robotId }) => {
      const from = madeFrom(part, fab);
      if (!from || !part.sourceDid || !part.sourceEid || !part.onshapePartId) return;
      const model = robotId ? built.get(robotId) : null;
      const inModel = model?.files.get(partKey(part.sourceDid, part.sourceEid, part.onshapePartId));
      if (inModel && model!.current(part.systemId) && !off.has(part.id) && !(from.lock && lockMoved(part))) {
        out.set(part.id, { file: inModel, meshId: part.onshapePartId });
        return;
      }
      for (const kind of ["fine", "exact"] as const) {
        const own = ownFile(part, from, kind);
        if (own && (await objectExists(own))) return void out.set(part.id, { file: own, meshId: from.onshapePartId, fine: kind === "fine" });
      }
    }),
  );
  return out;
}

// Reads that state from Onshape (1 call) and keeps it.
async function fetchShape(row: Row, member: Member | null, fab: boolean): Promise<{ mesh: Mesh; at: ShapeFile | null } | null> {
  const from = madeFrom(row.part, fab);
  const ref = row.assemblyUrl ? parseOnshapeUrl(row.assemblyUrl) : null;
  if (!from || !ref) return null;
  if (!member?.onshapeConnected) throw new NeedsOnshapeError("This part's exact shape has to be read from Onshape once. Connect your Onshape account first (Profile → Connect Onshape).");
  const client = onshapeClient(member.id, ref.baseUrl, { flow: "exact-shape" });
  const meshes = (await studioMeshes(client, from.studio, `&partId=${encodeURIComponent(from.onshapePartId)}`, null, true).finally(() => logCalls("exact-shape", client))).filter((m) => m.partId === from.onshapePartId);
  if (!meshes.length) throw new OnshapeError("Onshape sent no shape for this part.");
  const own = ownFile(row.part, from, "fine");
  if (own) await putObject(own, gzipSync(encodeMeshes(meshes)), "application/gzip");
  return { mesh: meshes[0], at: own ? { file: own, meshId: from.onshapePartId, fine: true } : null };
}

export async function readMesh({ file, meshId }: ShapeFile): Promise<Mesh | null> {
  const res = await getObject(file);
  if (!res) return null;
  const raw = gunzipSync(new Uint8Array(await res.arrayBuffer()));
  return decodeMeshes(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).find((m) => m.partId === meshId) ?? null;
}

export async function shapeMesh(row: Row, member: Member | null, fab: boolean): Promise<{ mesh: Mesh; fine: boolean } | null> {
  if (!storageConfigured()) throw new StorageNotConfiguredError();
  const at = (await shapeFiles([row], fab)).get(row.part.id);
  const kept = at && (await readMesh(at));
  if (kept) return { mesh: kept, fine: !!at.fine };
  const got = await fetchShape(row, member, fab);
  return got && { mesh: got.mesh, fine: true };
}

// The same shape at a cut file's quality: the kept one, else read from Onshape once (1 call). Null when
// it can't be read now (no account, no calls left, no answer): what there is still gets cut from.
export async function fineShape(row: Row, member: Member | null, fab: boolean): Promise<{ mesh: Mesh; at: ShapeFile | null } | null> {
  const from = madeFrom(row.part, fab);
  const own = from && ownFile(row.part, from, "fine");
  if (!own) return null; // nowhere to keep it, so it would be a call every time
  if (await objectExists(own)) {
    const at = { file: own, meshId: from.onshapePartId, fine: true };
    const mesh = await readMesh(at);
    if (mesh) return { mesh, at };
  }
  return fetchShape(row, member, fab).catch(notNow);
}

export function notNow(err: unknown): null {
  if (err instanceof OnshapeError || err instanceof NeedsOnshapeError) return null;
  throw err;
}

// Its stored file, read from Onshape first when it isn't kept yet.
export async function ensureShapeFile(row: Row, member: Member | null, fab: boolean): Promise<ShapeFile | null> {
  return (await fetchShape(row, member, fab))?.at ?? null;
}
