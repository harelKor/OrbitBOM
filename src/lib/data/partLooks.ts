import "server-only";
import { and, eq, inArray, isNotNull, isNull, notExists, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { itemThumbs } from "@/lib/data/inventory";
import { cachedQuery } from "@/lib/data/cache";
import { partKey } from "@/lib/model/assembly";
import { robotModel } from "@/lib/model/build";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { homeOf, KEPT_IN, keptInLabel, type KeptIn } from "@/lib/parts/keptIn";
import { MAX_PART_LEARNED, PART_EYE, shapeOf, type ScanPart, type ShapeLooks } from "@/lib/recognize/parts";
import { robotNotOld } from "@/lib/robotFolders";
import { displayStatus, partStatusLabel } from "@/lib/status";
import { imageUrl } from "@/lib/storage/r2";

// What Scan compares BOM parts with (lib/recognize/parts.ts): each part's shape, and every shape's looks, read
// off the 3D mesh in a CAD member's browser (components/viewer/partLooks.ts). No Onshape calls, no photos.

const { partLooks, parts, systems, robots, inventoryItems } = schema;

// `open`: the projects this member may see; null = all of them (lib/projectAccess.ts).
export type Open = ReadonlySet<string> | null;

const SHAPE = sql`${parts.thumbnailRev} ~ '^[gh][0-9a-f]{16}$'`;

async function shapedParts() {
  return cachedQuery(
    db
      .select({ id: parts.id, rev: parts.thumbnailRev, robotId: systems.robotId, itemId: parts.inventoryItemId, classification: parts.classification })
      .from(parts)
      .innerJoin(systems, eq(systems.id, parts.systemId))
      .innerJoin(robots, eq(robots.id, systems.robotId))
      .where(and(isNull(parts.removedFromCadAt), isNotNull(parts.thumbnailRev), robotNotOld)),
    ["parts", "systems", "robots"],
  );
}

// A robot's parts, or every current robot's. `unread`: shapes nobody's browser has read yet.
export async function listPartLooks(robotId: string | null, open: Open): Promise<{ parts: ScanPart[]; shapes: ShapeLooks[]; unread: number }> {
  const rows = (await shapedParts()).filter((r) => (!robotId || r.robotId === robotId) && (!open || open.has(r.robotId)));
  const list: ScanPart[] = [];
  for (const r of rows) {
    const shape = shapeOf(r.rev);
    if (shape) list.push({ id: r.id, shape, robotId: r.robotId, itemId: r.classification === "cots" ? r.itemId : null });
  }
  const wanted = [...new Set(list.map((p) => p.shape))];
  if (!wanted.length) return { parts: [], shapes: [], unread: 0 };
  const shapes = await db
    .select({ shape: partLooks.shape, size: partLooks.size, looks: partLooks.looks, learned: partLooks.learned })
    .from(partLooks)
    .where(and(eq(partLooks.eye, PART_EYE), inArray(partLooks.shape, wanted)))
    .orderBy(partLooks.shape);
  const read = new Set(shapes.map((s) => s.shape));
  return { parts: list.filter((p) => read.has(p.shape)), shapes, unread: wanted.length - shapes.length };
}

// Shapes a CAD member's browser has read. Only shapes some part has are kept; one read again with the same eye
// keeps what people taught it.
export async function savePartLooks(rows: { shape: string; looks: string; size: number[] }[], memberId: string): Promise<number> {
  const names = rows.flatMap((r) => [`g${r.shape}`, `h${r.shape}`]);
  const live = names.length ? await db.selectDistinct({ rev: parts.thumbnailRev }).from(parts).where(inArray(parts.thumbnailRev, names)) : [];
  const known = new Set(live.map((r) => shapeOf(r.rev)));
  const keep = [...new Map(rows.filter((r) => known.has(r.shape)).map((r) => [r.shape, r])).values()];
  if (!keep.length) return 0;
  await db
    .insert(partLooks)
    .values(keep.map((r) => ({ ...r, eye: PART_EYE, createdBy: memberId })))
    .onConflictDoUpdate({
      target: partLooks.shape,
      set: {
        eye: sql`excluded.eye`,
        looks: sql`excluded.looks`,
        size: sql`excluded.size`,
        learned: sql`case when ${partLooks.eye} = excluded.eye then ${partLooks.learned} else '{}'::text[] end`,
        createdBy: sql`excluded.created_by`,
        createdAt: sql`now()`,
      },
    });
  // Shapes no part has had for a long time: CAD moved on.
  await db.delete(partLooks).where(
    and(
      sql`${partLooks.createdAt} < now() - interval '120 days'`,
      notExists(db.select({ one: sql`1` }).from(parts).where(sql`${parts.thumbnailRev} in ('g' || ${partLooks.shape}, 'h' || ${partLooks.shape})`)),
    ),
  );
  return keep.length;
}

// Someone picked this part for what the camera saw: its shape is known by that too from now on. The newest
// few are kept.
export async function learnPart(partId: string, looks: string, open: Open): Promise<boolean> {
  const [part] = await db.select({ rev: parts.thumbnailRev, robotId: systems.robotId }).from(parts).innerJoin(systems, eq(systems.id, parts.systemId)).where(eq(parts.id, partId));
  const shape = shapeOf(part?.rev);
  if (!shape || (open && !open.has(part.robotId))) return false;
  const done = await db
    .update(partLooks)
    .set({ learned: sql`(array_prepend(${looks}::text, ${partLooks.learned}))[1:${sql.raw(String(MAX_PART_LEARNED))}]` })
    .where(and(eq(partLooks.shape, shape), eq(partLooks.eye, PART_EYE)))
    .returning({ shape: partLooks.shape });
  return done.length > 0;
}

export type LooksJob = { robotId: string; studios: (string | null)[]; keys: string[]; parts: { shape: string; s: number; partId: string }[] };

// The next robot with shapes to read, from its kept 3D model: `first` before the others, never one of `skip`
// (a browser that couldn't read some of its shapes asks for the next).
export async function nextLooksJob(first: string | null, skip: string[]): Promise<LooksJob | null> {
  const rows = await db
    .select({ robotId: systems.robotId, rev: parts.thumbnailRev, did: parts.sourceDid, eid: parts.sourceEid, partId: parts.onshapePartId, year: robots.year })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(
      and(
        isNull(parts.removedFromCadAt),
        isNotNull(parts.onshapePartId),
        SHAPE,
        robotNotOld,
        notExists(db.select({ one: sql`1` }).from(partLooks).where(and(eq(partLooks.eye, PART_EYE), sql`${partLooks.shape} = substr(${parts.thumbnailRev}, 2)`))),
      ),
    );
  const by = new Map<string, typeof rows>();
  for (const r of rows) if (!skip.includes(r.robotId)) by.set(r.robotId, [...(by.get(r.robotId) ?? []), r]);
  const order = [...by].sort(([a, x], [b, y]) => Number(b === first) - Number(a === first) || y[0].year - x[0].year);
  for (const [robotId, mine] of order) {
    const model = await robotModel(robotId, undefined, "bom");
    if (!model) continue;
    const studioOf = new Map(model.placements.map((p) => [p.k, p.s]));
    const jobs = new Map<string, LooksJob["parts"][number]>();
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
