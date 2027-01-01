import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getCategory } from "@/lib/inventory/categories";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { spareState, type SpareState } from "@/lib/pit/spares";
import type { PitList, PitTick, Stage } from "@/lib/pit/stages";
import { imageUrl } from "@/lib/storage/r2";
import { listInventory } from "./inventory";

// What the Pit page shows (plan/pit-page.md). Database only, no Onshape.

const { pitEvents, pitLines, pitTicks, parts, systems, robots, members } = schema;

export type PitEvent = { id: string; name: string; startsOn: string | null; robotId: string | null; robotName: string | null; closed: boolean };
export type PitLine = {
  key: string; // the line's id, or "part:<id>" for a BOM spare (the same before and after it has a row)
  id: string | null;
  partId: string | null;
  itemId: string | null;
  list: PitList;
  section: string | null;
  name: string;
  amount: string | null;
  box: string | null;
  photoUrl: string | null;
  thumbUrl: string | null;
  ticks: Partial<Record<Stage, PitTick>>;
  spare: SpareState | null; // a BOM part's
};

// Open events first, the newest first.
export async function listPitEvents(): Promise<PitEvent[]> {
  const rows = await db
    .select({ event: pitEvents, robotName: robots.name })
    .from(pitEvents)
    .leftJoin(robots, eq(robots.id, pitEvents.robotId))
    .orderBy(sql`${pitEvents.closedAt} is not null`, sql`${pitEvents.startsOn} desc nulls last`, desc(pitEvents.createdAt));
  return rows.map(({ event, robotName }) => ({ id: event.id, name: event.name, startsOn: event.startsOn, robotId: event.robotId, robotName, closed: !!event.closedAt }));
}

export async function listPitLines(event: Pick<PitEvent, "id" | "robotId">): Promise<PitLine[]> {
  const [rows, ticks] = await Promise.all([
    db.select().from(pitLines).where(eq(pitLines.eventId, event.id)).orderBy(asc(pitLines.position), asc(pitLines.createdAt)),
    db
      .select({ lineId: pitTicks.lineId, what: pitTicks.what, at: pitTicks.at, by: members.name })
      .from(pitTicks)
      .innerJoin(pitLines, eq(pitLines.id, pitTicks.lineId))
      .leftJoin(members, eq(members.id, pitTicks.memberId))
      .where(eq(pitLines.eventId, event.id)),
  ]);
  const ticksOf = new Map<string, PitLine["ticks"]>();
  for (const t of ticks) ticksOf.set(t.lineId, { ...ticksOf.get(t.lineId), [t.what]: { by: t.by, at: t.at.toISOString() } });

  const itemIds = [...new Set(rows.flatMap((r) => (r.itemId ? [r.itemId] : [])))];
  const [spares, shelf, photos] = await Promise.all([
    sparesOf(event.robotId, rows.flatMap((r) => (r.partId ? [r.partId] : []))),
    itemIds.length ? listInventory({ itemIds }) : null,
    Promise.all(rows.map(async (r) => [r.id, r.photoPath ? await imageUrl(r.photoPath) : null] as const)).then((p) => new Map(p)),
  ]);
  const items = new Map(shelf?.items.map((i) => [i.id, i]));
  const partOf = new Map(spares.map((s) => [s.partId, s]));

  const own = (r: (typeof rows)[number]) => ({ key: r.id, id: r.id, partId: r.partId, itemId: r.itemId, box: r.box, photoUrl: photos.get(r.id) ?? null, ticks: ticksOf.get(r.id) ?? {} });
  const typed: PitLine[] = [];
  const touched = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    if (r.partId && partOf.has(r.partId)) {
      touched.set(r.partId, r);
      continue;
    }
    const item = r.itemId ? items.get(r.itemId) : undefined;
    const thumbUrl = item ? (item.thumbUrl ?? getCategory(shelf!.categories, item.category)?.imageUrl ?? null) : null;
    typed.push({ ...own(r), list: r.list, section: r.section, name: item?.name ?? r.name, amount: r.amount, thumbUrl, spare: null });
  }
  // The BOM's spares by system, then the ones added by hand.
  const bom = spares.map((s): PitLine => {
    const row = touched.get(s.partId);
    const base = row ? own(row) : { id: null, partId: s.partId, itemId: null, box: null, photoUrl: null, ticks: {} };
    return { ...base, key: `part:${s.partId}`, list: "spares", section: s.system, name: s.name, amount: String(s.state.need), thumbUrl: s.thumbUrl, spare: s.state };
  });
  return [...bom, ...typed];
}

// Moves with every tick and line of the event, whoever made it: an open Pit page asks for it and reads the
// page again when it changed (two people pack at once).
export async function pitWord(eventId: string): Promise<string> {
  const [[l], [t]] = await Promise.all([
    db.select({ word: sql<string>`coalesce(md5(string_agg(${pitLines.id}::text || ${pitLines}.xmin::text, ',' order by ${pitLines.id})), '')` }).from(pitLines).where(eq(pitLines.eventId, eventId)),
    db
      .select({ word: sql<string>`coalesce(md5(string_agg(${pitTicks.lineId}::text || ${pitTicks.what}, ',' order by ${pitTicks.lineId}, ${pitTicks.what})), '')` })
      .from(pitTicks)
      .innerJoin(pitLines, eq(pitLines.id, pitTicks.lineId))
      .where(eq(pitLines.eventId, eventId)),
  ]);
  return `${l.word}${t.word}`;
}

// How many parts of each robot need spares: the Pit page says so when the event's own robot has none.
export async function spareNeeds(): Promise<Map<string, number>> {
  const robotId = sql<string>`coalesce(${systems.robotId}, ${parts.robotId})`;
  const rows = await db
    .select({ robotId, n: sql<number>`count(*)::int` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(and(gt(parts.spareQty, 0), isNull(parts.spareOf), isNull(parts.removedFromCadAt)))
    .groupBy(robotId);
  return new Map(rows.map((r) => [r.robotId, r.n]));
}

// The robot's parts that need spares, and the ones already on the list (`kept`: a part whose need was
// set back to 0 after it was packed still shows, so its ticks don't vanish).
async function sparesOf(robotId: string | null, kept: string[]) {
  if (!robotId) return [];
  const rows = await db
    .select({ part: parts, system: systems.name })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(and(or(eq(systems.robotId, robotId), eq(parts.robotId, robotId)), isNull(parts.spareOf), isNull(parts.removedFromCadAt), kept.length ? or(gt(parts.spareQty, 0), inArray(parts.id, kept)) : gt(parts.spareQty, 0)))
    .orderBy(asc(systems.name), asc(sql`coalesce(${parts.displayName}, ${parts.onshapeName})`));
  if (!rows.length) return [];
  const copies = await db.select().from(parts).where(inArray(parts.spareOf, rows.map((r) => r.part.id)));
  return Promise.all(
    rows.map(async ({ part, system }) => ({
      partId: part.id,
      name: part.displayName ?? part.onshapeName ?? "Unnamed part",
      system,
      thumbUrl: part.thumbnailRev ? await imageUrl(thumbKey(part.id, part.thumbnailRev)) : null,
      state: spareState(part, copies.filter((c) => c.spareOf === part.id)),
    })),
  );
}
