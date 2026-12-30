import "server-only";
import { gunzipSync } from "node:zlib";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LayoutData } from "@/db/schema";
import { decodeMeshes, type Mesh } from "@/lib/model/mesh";
import { flatMesh, flatSource, NeedsOnshapeError } from "@/lib/model/part";
import { isRough } from "@/lib/drawing/dxf";
import { ensureShapeFile, fineShape, notNow, shapeFiles } from "@/lib/model/shopShape";
import { lockMoved, madeFrom } from "@/lib/versions/madeFrom";
import { OnshapeError } from "@/lib/onshape/client";
import { getObject, imageUrl, storageConfigured } from "@/lib/storage/r2";
import { pieceBase, pieceLabel, pieceRows, sortedRows } from "@/lib/inventory/stock";
import { amountsToMake } from "@/lib/qa/qa";
import { partsMovedSince } from "./staleDb";
import { DEFAULT_GAP, DEFAULT_MARGIN, advisePlate, flattenMesh, type FlatGeom, type FlatPart, type Placement, type StockPiece } from "./layout";

const { parts, systems, groupMembers, partGroups, inventoryItems, inventoryGroups } = schema;

export type MissingPart = { partId: string; name: string; reason: string };
// A part as the layout window gets it: flat, plus where its saved 3D mesh is (for the preview)
// and whether a member chose its face (`chosen`). A sheet metal part is its flat pattern, and its
// `onshapePartId` the flat body's.
// `rev`: the shape it's made from, as released.
export type BatchPart = FlatPart & { meshUrl: string | null; onshapePartId: string; chosen: boolean; rev: string | null };
type FlatRow = FlatPart & { meshFile: string; onshapePartId: string; chosen: boolean; rev: string | null };
type Member = { id: string; onshapeConnected: boolean };
export type BatchStock = { itemId: string; name: string; locationId: string | null; pieces: StockPiece[] } | null;
export type BatchLayout = {
  groupId: string;
  name: string;
  material: string | null;
  parts: BatchPart[];
  missing: MissingPart[];
  stock: BatchStock;
  movedSincePush: boolean; // a part changed for the shop since the layout was put in Onshape
  saved: LayoutData | null; // the window's last state and the batch's Onshape assembly
};

// Flat frames by mesh file and part id; a mesh file never changes once written. Least recently
// used ones go past the cap, so a season of batches can't fill the server's memory (audit
// 2026-12-20 Q6; a part's outline is a few KB).
const flatCache = new Map<string, FlatGeom | null>();
const FLAT_CACHE_MAX = 1000;
// undefined: not kept yet.
function flatGet(key: string): FlatGeom | null | undefined {
  if (!flatCache.has(key)) return undefined;
  const geom = flatCache.get(key) as FlatGeom | null;
  flatCache.delete(key);
  flatCache.set(key, geom);
  return geom;
}
function flatSet(key: string, geom: FlatGeom | null) {
  flatCache.set(key, geom);
  while (flatCache.size > FLAT_CACHE_MAX) flatCache.delete(flatCache.keys().next().value!);
  return geom;
}

// Curves the 3D model only comes near (drawing/dxf.ts): cut and placed from a finer reading.
const curved = (g: FlatGeom | null | undefined): g is FlatGeom => !!g?.plate && isRough([g.outline, ...g.holes]);
const faceKey = (face: readonly number[] | null) => face?.map((n) => n.toFixed(4)).join(",") ?? "auto";

const nameOf = (p: { displayName: string | null; onshapeName: string | null }) => p.displayName ?? p.onshapeName ?? "Unnamed part";
type Part = typeof parts.$inferSelect;
export const CHANGED_REASON = "Changed after release. Press Update in Shop Fab on the part, then open Auto Layout again.";
const revOf = (p: Part) => p.releasedSnapshot?.thumbnailRev ?? p.thumbnailRev;

// The batch's parts laid flat, from the 3D meshes already in R2 (the robot model's Part Studio
// files) when they are of the released shape, else read once from the version it was released at
// (model/shopShape.ts, 1 call when a `member` with Onshape connected opens the layout). An Onshape
// sheet metal part is laid out as its flat pattern instead of the folded part (Harel, 2026-11-04):
// fetched once per released revision (1 call) when a `member` with Onshape connected opens the
// layout, then read from R2.
export async function batchFlatParts(
  groupId: string,
  member: Member | null = null,
): Promise<{ parts: FlatRow[]; missing: MissingPart[] }> {
  // The faces members chose in the layout window (the batch's saved layout).
  const [group] = await db.select({ saved: partGroups.layoutData, machine: partGroups.machine }).from(partGroups).where(eq(partGroups.id, groupId));
  const faces = group?.saved?.faces ?? {};
  const all = await db
    .select({ part: parts, robotId: systems.robotId, assemblyUrl: systems.assemblyUrl })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .leftJoin(systems, eq(systems.id, parts.systemId))
    // A part removed from CAD stays in its batch but isn't cut (Auto Layout, Layout DXF, Onshape Layout).
    .where(and(eq(groupMembers.groupId, groupId), isNull(parts.removedFromCadAt)));
  // What the batch still has to make (fab/toMake.ts): a part with nothing left in it isn't laid out.
  const amounts = await amountsToMake(group?.machine ?? null, all.map((r) => r.part));
  const rows = all.filter((r) => amounts.get(r.part.id)! > 0);
  const missing: MissingPart[] = [];
  const out: FlatRow[] = [];
  if (!storageConfigured()) {
    return { parts: [], missing: rows.map(({ part }) => ({ partId: part.id, name: nameOf(part), reason: "File storage isn't set up." })) };
  }

  // Sheet metal: its flat pattern, side by side.
  const sheetRows = rows.filter((r) => flatSource(r.part, true));
  const flatQueue = [...sheetRows];
  const flatWorker = async () => {
    for (let row = flatQueue.shift(); row; row = flatQueue.shift()) {
      const { part } = row;
      try {
        let got = await flatMesh(row, member, { fab: true, cachedOnly: !member?.onshapeConnected });
        if (!got) {
          missing.push({ partId: part.id, name: nameOf(part), reason: "Sheet metal: its flat pattern isn't saved yet. Connect Onshape on your profile and open Auto Layout again." });
          continue;
        }
        const face = faces[part.id] ?? null;
        const geomOf = (at: NonNullable<typeof got>) => {
          const cacheKey = `${at.file}|${at.flatPartId}|${faceKey(face)}`;
          const geom = flatGet(cacheKey);
          return geom === undefined ? flatSet(cacheKey, flattenMesh(at.mesh.positions, at.mesh.indices, face)) : geom;
        };
        let geom = geomOf(got);
        const finer = !got.fine && curved(geom) && member?.onshapeConnected ? await flatMesh(row, member, { fab: true, finer: true }).catch(notNow) : null;
        const better = finer && geomOf(finer);
        if (better) [got, geom] = [finer, better];
        if (!geom) missing.push({ partId: part.id, name: nameOf(part), reason: "Its flat pattern couldn't be read." });
        else out.push({ ...geom, partId: part.id, name: nameOf(part), quantity: amounts.get(part.id)!, meshFile: got.file, onshapePartId: got.flatPartId, chosen: !!face, rev: revOf(part), sheetMetal: true });
      } catch (err) {
        if (!(err instanceof OnshapeError || err instanceof NeedsOnshapeError)) throw err;
        missing.push({ partId: part.id, name: nameOf(part), reason: `Sheet metal: ${err.message}` });
      }
    }
  };
  const flats = Promise.all(Array.from({ length: 4 }, flatWorker));

  const byFile = new Map<string, { part: Part; meshId: string }[]>();
  const solid = rows.filter((r) => !sheetRows.includes(r));
  // Changed after release: the shop makes the released shape until it is updated there, and which one
  // is wanted is for a member to say. Left out, so it can't be cut as the wrong one (2026-12-25).
  const changed = solid.filter((r) => lockMoved(r.part));
  for (const { part } of changed) missing.push({ partId: part.id, name: nameOf(part), reason: CHANGED_REASON });
  // The others from a mesh that surely is of the released shape, read from Onshape once when none is.
  const wanted = solid.filter((r) => !changed.includes(r) && madeFrom(r.part, true));
  const files = await shapeFiles(wanted, true);
  const toRead = wanted.filter((r) => !files.has(r.part.id));
  const reader = async () => {
    for (let row = toRead.shift(); row; row = toRead.shift()) {
      const { part } = row;
      if (!member?.onshapeConnected) {
        missing.push({ partId: part.id, name: nameOf(part), reason: "Its released shape isn't saved yet. Connect Onshape on your profile and open Auto Layout again." });
        continue;
      }
      try {
        const at = await ensureShapeFile(row, member, true);
        if (at) files.set(part.id, at);
        else missing.push({ partId: part.id, name: nameOf(part), reason: "Its released shape isn't available." });
      } catch (err) {
        if (!(err instanceof OnshapeError || err instanceof NeedsOnshapeError)) throw err;
        missing.push({ partId: part.id, name: nameOf(part), reason: err.message });
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, reader));
  for (const { part } of solid) {
    if (!madeFrom(part, true)) missing.push({ partId: part.id, name: nameOf(part), reason: "Not from Onshape." });
    const at = files.get(part.id);
    if (!at) continue;
    const list = byFile.get(at.file);
    if (list) list.push({ part, meshId: at.meshId });
    else byFile.set(at.file, [{ part, meshId: at.meshId }]);
  }

  const queue = [...byFile.entries()];
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [file, waiting] = job;
      let meshes: Map<string, Mesh> | null = null;
      for (const { part, meshId } of waiting) {
        const face = faces[part.id] ?? null;
        const cacheKey = `${file}|${meshId}|${faceKey(face)}`;
        let geom = flatGet(cacheKey);
        if (geom === undefined) {
          if (!meshes) {
            const res = await getObject(file);
            if (!res) break;
            const bytes = gunzipSync(new Uint8Array(await res.arrayBuffer()));
            meshes = new Map(decodeMeshes(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)).map((m) => [m.partId, m]));
          }
          const mesh = meshes.get(meshId);
          geom = flatSet(cacheKey, mesh ? flattenMesh(mesh.positions, mesh.indices, face) : null);
        }
        let at = { file, meshId };
        const row = curved(geom) && !files.get(part.id)?.fine ? wanted.find((r) => r.part.id === part.id) : undefined;
        const finer = row && (await fineShape(row, member, true));
        const better = finer?.at && flattenMesh(finer.mesh.positions, finer.mesh.indices, face);
        if (better) [geom, at] = [flatSet(`${finer.at!.file}|${finer.at!.meshId}|${faceKey(face)}`, better), finer.at!];
        if (!geom) missing.push({ partId: part.id, name: nameOf(part), reason: "Its saved 3D shape couldn't be read." });
        else out.push({ ...geom, partId: part.id, name: nameOf(part), quantity: amounts.get(part.id)!, meshFile: at.file, onshapePartId: at.meshId, chosen: !!face, rev: revOf(part) });
      }
      for (const { part: p } of waiting) {
        if (!out.some((o) => o.partId === p.id) && !missing.some((m) => m.partId === p.id)) missing.push({ partId: p.id, name: nameOf(p), reason: "Its saved 3D shape is gone." });
      }
    }
  };
  await Promise.all([...Array.from({ length: 4 }, worker), flats]);
  const order = new Map(rows.map((r, i) => [r.part.id, i]));
  out.sort((a, b) => order.get(a.partId)! - order.get(b.partId)!);
  return { parts: out, missing };
}

// The shelf's pieces of the batch's material: the inventory item most of its parts are linked to,
// else an item named like their material.
export async function batchStock(groupId: string): Promise<{ material: string | null; stock: BatchStock }> {
  const rows = await db
    .select({ itemId: parts.inventoryItemId, material: parts.material })
    .from(groupMembers)
    .innerJoin(parts, eq(parts.id, groupMembers.partId))
    .where(eq(groupMembers.groupId, groupId));
  const most = <T,>(xs: T[]) => {
    const n = new Map<T, number>();
    xs.forEach((x) => n.set(x, (n.get(x) ?? 0) + 1));
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const material = most(rows.map((r) => r.material).filter((m): m is string => !!m)) ?? null;
  const itemId = most(rows.map((r) => r.itemId).filter((m): m is string => !!m));
  const cols = { id: inventoryItems.id, name: inventoryItems.name, specs: inventoryItems.specs, inStock: inventoryItems.inStock, pieces: inventoryItems.pieces, locationId: inventoryItems.locationId, groupLocation: inventoryGroups.locationId };
  const base = db
    .select(cols)
    .from(inventoryItems)
    .leftJoin(inventoryGroups, eq(inventoryGroups.id, inventoryItems.groupId));
  const [item] = itemId ? await base.where(eq(inventoryItems.id, itemId)) : material ? await base.where(eq(inventoryItems.name, material)) : [];
  if (!item) return { material, stock: null };
  // Its place on the shop map (the dialog's map icon flies there), or its group's.
  const locationId = item.locationId ?? item.groupLocation ?? null;
  const pb = pieceBase(item.specs, item.name);
  const rowsNow = sortedRows(pieceRows(item.inStock, item.pieces, pb), pb);
  const pieces: StockPiece[] = rowsNow.flatMap((r) => {
    const { primary, sub } = pieceLabel(r.size, pb);
    const m = /^(\d+(?:\.\d+)?)×(\d+(?:\.\d+)?)$/.exec(primary);
    if (!m) return [];
    return [{ size: r.size, label: primary, share: sub, x: Number(m[1]), y: Number(m[2]), count: r.count }];
  });
  return { material, stock: { itemId: item.id, name: item.name, locationId, pieces } };
}

// Auto Layout's own places for the batch: on the smallest stock piece that takes it all, or a default sheet.
export const ownPlaces = ({ parts, stock }: Pick<BatchLayout, "parts" | "stock">, gap = DEFAULT_GAP, margin = DEFAULT_MARGIN): Placement[] => advisePlate(parts, stock?.pieces ?? [], gap, margin).nest.placements;

// What the layout window needs to lay the batch out. The window nests, not this small server.
export async function batchLayout(groupId: string, member: Member | null = null): Promise<BatchLayout | null> {
  const [group] = await db.select({ id: partGroups.id, name: partGroups.name, saved: partGroups.layoutData }).from(partGroups).where(eq(partGroups.id, groupId));
  if (!group) return null;
  const [{ parts: flat, missing }, { material, stock }] = await Promise.all([batchFlatParts(groupId, member), batchStock(groupId)]);
  const pushed = group.saved?.onshape?.createdAt;
  const movedSincePush = !!pushed && (await partsMovedSince([{ groupId, since: new Date(pushed) }]))(groupId, new Date(pushed)).length > 0;
  // Each part's mesh file, signed for the 3D preview (the same file the layout was read from).
  const parts = await Promise.all(flat.map(async ({ meshFile, ...p }) => ({ ...p, meshUrl: await imageUrl(meshFile) })));
  return { groupId, name: group.name, material, parts, missing, stock, movedSincePush, saved: group.saved ?? null };
}
