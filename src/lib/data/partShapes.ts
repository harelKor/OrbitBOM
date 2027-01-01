import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, notExists, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { itemThumbs } from "@/lib/data/inventory";
import { cachedQuery } from "@/lib/data/cache";
import { partKey } from "@/lib/model/assembly";
import { robotModel } from "@/lib/model/build";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { homeOf, KEPT_IN, keptInLabel, type KeptIn } from "@/lib/parts/keptIn";
import { SHAPE_READER, shapeOf, type ScanPart, type ShapeRow } from "@/lib/scan/parts";
import type { Pose } from "@/lib/scan/shape";
import { displayStatus, partStatusLabel } from "@/lib/status";
import { imageUrl } from "@/lib/storage/r2";

// What Scan holds a part on the mat against (lib/scan/, plan/scan-2.md): the robots' parts and each shape's outlines,
// read off the 3D mesh in a CAD member's browser (components/viewer/partShapes.ts). No Onshape calls, no photos.

const { partShapes, parts, systems, robots, inventoryItems } = schema;

// `open`: the projects this member may see; null = all of them (lib/projectAccess.ts).
export type Open = ReadonlySet<string> | null;

const SHAPE = sql`${parts.thumbnailRev} ~ '^[gh][0-9a-f]{16}$'`;

async function shapedParts() {
  return cachedQuery(
    db
      .select({ id: parts.id, rev: parts.thumbnailRev, robotId: systems.robotId, robot: robots.name, folder: robots.folder, itemId: parts.inventoryItemId, classification: parts.classification })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(and(isNull(parts.removedFromCadAt), isNotNull(parts.thumbnailRev)))
      .orderBy(desc(robots.year), asc(robots.name)),
    ["parts", "systems", "robots"],
  );
}

// `shapes`: how many different ones it has; `unread`: of those, the ones nobody's browser has read yet.
export type ScanRobot = { id: string; name: string; shapes: number; unread: number };

// The parts of the robots in use, or of those in the Old folder (Harel, 2026-12-28, scanning a Blitzer part: it's
// put away on the site, not in the shop). Two answers, so the old ones, which hardly change, aren't sent again.
export async function listPartShapes(old: boolean, open: Open): Promise<{ robots: ScanRobot[]; parts: ScanPart[]; shapes: ShapeRow[] }> {
  const list: ScanPart[] = [];
  const by = new Map<string, { name: string; shapes: Set<string> }>();
  for (const r of await shapedParts()) {
    const shape = shapeOf(r.rev);
    if (!shape || (r.folder === "old") !== old || (open && !open.has(r.robotId))) continue;
    list.push({ id: r.id, shape, robotId: r.robotId, itemId: r.classification === "cots" ? r.itemId : null });
    if (!by.has(r.robotId)) by.set(r.robotId, { name: r.robot, shapes: new Set() });
    by.get(r.robotId)!.shapes.add(shape);
  }
  const wanted = [...new Set(list.map((p) => p.shape))];
  if (!wanted.length) return { robots: [], parts: [], shapes: [] };
  const shapes = await db
    .select({ shape: partShapes.shape, poses: partShapes.poses, skin: partShapes.skin })
    .from(partShapes)
    .where(and(eq(partShapes.reader, SHAPE_READER), inArray(partShapes.shape, wanted)))
    .orderBy(partShapes.shape);
  const read = new Set(shapes.map((s) => s.shape));
  return {
    robots: [...by].map(([id, r]) => ({ id, name: r.name, shapes: r.shapes.size, unread: [...r.shapes].filter((s) => !read.has(s)).length })),
    parts: list.filter((p) => read.has(p.shape)),
    shapes,
  };
}

// Their meshes, for the few that could be it: 15 KB each, so never all of them.
export async function shapeMeshes(shapes: string[]): Promise<{ shape: string; mesh: string }[]> {
  if (!shapes.length) return [];
  return db
    .select({ shape: partShapes.shape, mesh: partShapes.mesh })
    .from(partShapes)
    .where(and(eq(partShapes.reader, SHAPE_READER), inArray(partShapes.shape, shapes)));
}

// Shapes a CAD member's browser has read. Only shapes some part has are kept.
export async function savePartShapes(rows: { shape: string; size: number[]; poses: Pose[]; skin: string; mesh: string }[], memberId: string): Promise<number> {
  const names = rows.flatMap((r) => [`g${r.shape}`, `h${r.shape}`]);
  const live = names.length ? await db.selectDistinct({ rev: parts.thumbnailRev }).from(parts).where(inArray(parts.thumbnailRev, names)) : [];
  const known = new Set(live.map((r) => shapeOf(r.rev)));
  const keep = [...new Map(rows.filter((r) => known.has(r.shape)).map((r) => [r.shape, r])).values()];
  if (!keep.length) return 0;
  await db
    .insert(partShapes)
    .values(keep.map((r) => ({ ...r, reader: SHAPE_READER, createdBy: memberId })))
    .onConflictDoUpdate({
      target: partShapes.shape,
      set: {
        reader: sql`excluded.reader`,
        size: sql`excluded.size`,
        poses: sql`excluded.poses`,
        skin: sql`excluded.skin`,
        mesh: sql`excluded.mesh`,
        createdBy: sql`excluded.created_by`,
        createdAt: sql`now()`,
      },
    });
  // Shapes no part has had for a long time: CAD moved on.
  await db.delete(partShapes).where(
    and(
      sql`${partShapes.createdAt} < now() - interval '120 days'`,
      notExists(db.select({ one: sql`1` }).from(parts).where(sql`${parts.thumbnailRev} in ('g' || ${partShapes.shape}, 'h' || ${partShapes.shape})`)),
    ),
  );
  return keep.length;
}

export type ShapesJob = { robotId: string; studios: (string | null)[]; keys: string[]; parts: { shape: string; s: number; partId: string }[] };

// The next robot with shapes to read, from its kept 3D model: `first` before the others, the Old folder's last, never one of `skip`
// (a browser that couldn't read some of its shapes asks for the next).
export async function nextShapesJob(first: string | null, skip: string[]): Promise<ShapesJob | null> {
  const rows = await db
    .select({ robotId: systems.robotId, rev: parts.thumbnailRev, did: parts.sourceDid, eid: parts.sourceEid, partId: parts.onshapePartId, year: robots.year, folder: robots.folder })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(
      and(
        isNull(parts.removedFromCadAt),
        isNotNull(parts.onshapePartId),
        SHAPE,
        notExists(db.select({ one: sql`1` }).from(partShapes).where(and(eq(partShapes.reader, SHAPE_READER), sql`${partShapes.shape} = substr(${parts.thumbnailRev}, 2)`))),
      ),
    );
  const by = new Map<string, typeof rows>();
  for (const r of rows) if (!skip.includes(r.robotId)) by.set(r.robotId, [...(by.get(r.robotId) ?? []), r]);
  const order = [...by].sort(([a, x], [b, y]) => Number(b === first) - Number(a === first) || Number(x[0].folder === "old") - Number(y[0].folder === "old") || y[0].year - x[0].year);
  for (const [robotId, mine] of order) {
    const model = await robotModel(robotId, undefined, "bom");
    if (!model) continue;
    const studioOf = new Map(model.placements.map((p) => [p.k, p.s]));
    const jobs = new Map<string, ShapesJob["parts"][number]>();
    for (const r of mine) {
      const s = r.did && r.eid ? studioOf.get(partKey(r.did, r.eid, r.partId!)) : undefined;
      const shape = shapeOf(r.rev);
      if (shape && s !== undefined && model.studios[s] && !jobs.has(shape)) jobs.set(shape, { shape, s, partId: r.partId! });
    }
    if (jobs.size) return { robotId, studios: model.studios, keys: model.keys, parts: [...jobs.values()] };
  }
  return null;
}

// A part as Scan's list shows it.
export type FoundPart = {
  id: string;
  name: string;
  thumbUrl: string | null;
  itemId: string | null; // a bought part's inventory item
  systemId: string;
  system: string;
  robotId: string;
  robot: string;
  status: string; // for its colour
  statusLabel: string;
  quantity: number;
  place: KeptIn | null; // where it is
  placeLabel: string | null;
  belongs: string | null; // where it should be, when it isn't there
};

// The parts asked for that this member may see, in the order asked.
export async function foundParts(ids: string[], open: Open): Promise<FoundPart[]> {
  if (!ids.length) return [];
  const rows = await db
    .select({ part: parts, systemId: systems.id, system: systems.name, robotId: robots.id, robot: robots.name, item: { id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, imagePath: inventoryItems.imagePath } })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .leftJoin(inventoryItems, and(eq(inventoryItems.id, parts.inventoryItemId), eq(parts.classification, "cots")))
    .where(and(inArray(parts.id, ids), isNull(parts.removedFromCadAt)));
  const seen = rows.filter((r) => !open || open.has(r.robotId)).sort((a, b) => ids.indexOf(a.part.id) - ids.indexOf(b.part.id));
  const items = seen.flatMap((r) => (r.item ? [r.item] : []));
  const pictures = items.length ? await itemThumbs(items, await listCategories()) : new Map<string, string>();
  return Promise.all(
    seen.map(async ({ part, systemId, system, robotId, robot, item }): Promise<FoundPart> => {
      const place = (KEPT_IN as readonly string[]).includes(part.keptIn ?? "") ? (part.keptIn as KeptIn) : null;
      const home = homeOf(part);
      return {
        id: part.id,
        name: item?.name ?? part.displayName ?? part.onshapeName ?? "Unnamed part",
        thumbUrl: (item && pictures.get(item.id)) || (part.thumbnailRev ? await imageUrl(thumbKey(part.id, part.thumbnailRev)) : null),
        itemId: item?.id ?? null,
        systemId,
        system,
        robotId,
        robot,
        status: displayStatus(part),
        statusLabel: partStatusLabel(part),
        quantity: part.quantity,
        place,
        placeLabel: place && keptInLabel(place, system),
        belongs: home && home !== place ? keptInLabel(home, system) : null,
      };
    }),
  );
}
