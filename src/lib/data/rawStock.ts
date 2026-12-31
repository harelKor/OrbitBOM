import "server-only";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { groupRawStock, type RawGroup, type Uncounted } from "@/lib/fab/rawStock";
import { stockOnOrder } from "@/lib/inventory/restock";
import { partKey } from "@/lib/model/assembly";
import { builtStudios } from "@/lib/model/build";
import { partModelFile } from "@/lib/model/part";
import { imageUrl, objectExists, storageConfigured } from "@/lib/storage/r2";
import { releasedQuantity } from "@/lib/parts/released";
import { sparesShort } from "@/lib/parts/spareCount";
import { restockShort, usageOf } from "./inventory";

const { batchStock, groupMembers, parts, systems, robots } = schema;

// What the page shows: the robots whose parts count, the one whose saved piece sizes are used, and
// the systems counted twice (Both robots, lib/robotPair.ts).
export type RawStockOf = { robotIds: string[]; sizesOf: string; standIns?: string[] };

// The Raw stock planner: the robots' parts grouped by the stock they're cut from, with what the
// shelf and the orders already have. The layouts are worked out in the browser.
export async function robotRawStock({ robotIds, sizesOf, standIns = [] }: RawStockOf): Promise<{ groups: RawGroup[]; uncounted: Uncounted[] }> {
  const [rows, [robot], out] = await Promise.all([
    db
      .select({
        id: parts.id,
        displayName: parts.displayName,
        onshapeName: parts.onshapeName,
        systemId: parts.systemId,
        systemName: systems.name,
        robotName: robots.name,
        material: parts.material,
        inventoryItemId: parts.inventoryItemId,
        geometry: parts.geometry,
        classification: parts.classification,
        quantity: parts.quantity,
        releasedQuantity,
        designState: parts.designState,
        process1: parts.process1,
        doneProcess1: parts.doneProcess1,
        addedProcesses: parts.addedProcesses,
        qaHeld: parts.qaHeld,
        cotsQa: parts.cotsQa,
        orderQty: parts.orderQty,
        spareOf: parts.spareOf,
        spareQty: parts.spareQty,
        inRobot: parts.inRobot,
      })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(and(inArray(systems.robotId, robotIds), isNull(systems.retired), isNull(parts.removedFromCadAt)))
      .orderBy(desc(robots.kind), asc(systems.name), asc(parts.displayName), asc(parts.id)),
    db.select({ sizes: robots.rawStockSizes }).from(robots).where(eq(robots.id, sizesOf)),
    // The parts whose batch answered for its sheet: off the shelf, or not ours (lib/fab/batchStock.ts).
    db
      .select({ partId: groupMembers.partId, itemId: batchStock.itemId })
      .from(batchStock)
      .innerJoin(groupMembers, eq(groupMembers.groupId, batchStock.groupId))
      .where(and(inArray(batchStock.robotId, robotIds), isNull(batchStock.putBackAt))),
  ]);
  const { items, cats } = await usageOf([...new Set(rows.map((r) => r.inventoryItemId).filter((i): i is string => !!i))]);
  const orders = await stockOnOrder(items);
  const copies = new Map<string, { quantity: number; inRobot: number | null }[]>();
  for (const r of rows) if (r.spareOf) copies.set(r.spareOf, [...(copies.get(r.spareOf) ?? []), r]);
  const twice = new Set(standIns);
  const sheetOut = new Set(out.map((o) => `${o.partId} ${o.itemId}`));
  return groupRawStock(
    rows.map(({ displayName, onshapeName, spareQty, systemId, robotName, ...r }) => ({
      ...r,
      name: displayName ?? onshapeName ?? "Unnamed part",
      robotName: robotIds.length > 1 ? robotName : undefined,
      sheetOut: sheetOut.has(`${r.id} ${r.inventoryItemId}`),
      // Spares not made yet; the copies already made or on their way are parts of their own.
      spares: r.spareOf ? 0 : sparesShort(spareQty, copies.get(r.id) ?? []),
      forTwin: !r.spareOf && twice.has(systemId!),
    })),
    items.map((i) => {
      const onOrder = orders.get(i.id)?.pieces ?? 0;
      return { ...i, onOrder, seasonShort: restockShort(i, 0, onOrder) };
    }),
    cats,
    robot?.sizes ?? {},
  );
}

// Where each plate part's saved 3D shape is, for the planner to draw its real outline: the robot
// model's Part Studio file, else the part's own preview file. Short-lived links; no Onshape calls.
// Read after the page shows (a GET route), since it checks R2 for files.
export async function rawStockMeshes(robotIds: string[]): Promise<{ partId: string; url: string; onshapePartId: string }[]> {
  if (!storageConfigured()) return [];
  const { groups } = await robotRawStock({ robotIds, sizesOf: robotIds[0] });
  const ids = groups.filter((g) => g.kind === "plate").flatMap((g) => g.parts.map((p) => p.partId));
  if (!ids.length) return [];
  const [rows, built] = await Promise.all([
    db
      .select({ id: parts.id, robotId: systems.robotId, sourceDid: parts.sourceDid, sourceEid: parts.sourceEid, onshapePartId: parts.onshapePartId, thumbnailRev: parts.thumbnailRev })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .where(inArray(parts.id, ids)),
    // Kept apart: a season's two robots share document and part ids (Onshape branches), not shapes.
    Promise.all(robotIds.map(async (id) => [id, await builtStudios(id)] as const)).then((list) => new Map(list)),
  ]);
  const files = await Promise.all(
    rows.map(async (r) => {
      if (!r.sourceDid || !r.sourceEid || !r.onshapePartId) return null;
      const file = built.get(r.robotId)?.get(partKey(r.sourceDid, r.sourceEid, r.onshapePartId)) ?? ((await objectExists(partModelFile(r))) ? partModelFile(r) : null);
      return file ? { partId: r.id, file, onshapePartId: r.onshapePartId } : null;
    }),
  );
  const found = files.filter((f): f is NonNullable<typeof f> => !!f);
  const urls = new Map(await Promise.all([...new Set(found.map((f) => f.file))].map(async (f) => [f, await imageUrl(f)] as const)));
  return found.flatMap((f) => {
    const url = urls.get(f.file);
    return url ? [{ partId: f.partId, url, onshapePartId: f.onshapePartId }] : [];
  });
}
