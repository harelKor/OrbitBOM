import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { itemsOfDay, pointsFor, RIGHT, streak, today } from "@/lib/find/find";
import { isDoor, placeIndex, zoneOf, type Place } from "@/lib/inventory/places";
import { cachedQuery } from "./cache";
import { listCategories } from "./categories";
import { itemThumbs } from "./inventory";
import { listPlaces } from "./places";

const { findPlays, inventoryGroups, inventoryItems, members } = schema;

export type FindItem = { id: string; name: string; thumbUrl: string | null; place: string };
export type FindPlay = { name: string; picture: string | null; points: number; outOf: number; seconds: number; me: boolean };
export type FindDay = { day: string; items: FindItem[]; places: Place[]; board: FindPlay[]; mine: { points: number; outOf: number; answers: { item: string; place: string | null }[] } | null; streak: number };

// What can be asked: an item on the shelf whose place is on the map (a drawer, or a zone with a picture).
async function findable() {
  const [rows, groups, places] = await Promise.all([
    cachedQuery(
      db
        .select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, imagePath: inventoryItems.imagePath, inStock: inventoryItems.inStock, locationId: inventoryItems.locationId, groupId: inventoryItems.groupId })
        .from(inventoryItems),
      ["inventory_items"],
    ),
    cachedQuery(db.select({ id: inventoryGroups.id, locationId: inventoryGroups.locationId }).from(inventoryGroups), ["inventory_groups"]),
    listPlaces(),
  ]);
  const byId = placeIndex(places);
  const groupPlace = new Map(groups.map((g) => [g.id, g.locationId]));
  const items = rows.flatMap((i) => {
    const place = byId.get(i.locationId ?? (i.groupId && groupPlace.get(i.groupId)) ?? "");
    if (!place || i.inStock <= 0 || isDoor(place) || !(place.parentId || place.outline)) return [];
    return [{ ...i, place: place.id, picture: !!i.imagePath }];
  });
  return { items, places, zone: (id: string) => zoneOf(id, byId)?.id };
}

export async function findDay(memberId: string): Promise<FindDay> {
  const day = today();
  const [{ items, places }, categories, board, mine] = await Promise.all([
    findable(),
    listCategories(),
    db
      .select({ id: members.id, name: members.name, picture: members.avatarUrl, points: findPlays.points, outOf: findPlays.outOf, seconds: findPlays.seconds })
      .from(findPlays)
      .innerJoin(members, eq(members.id, findPlays.memberId))
      .where(eq(findPlays.day, day))
      .orderBy(desc(findPlays.points), asc(findPlays.seconds)),
    db.select({ day: findPlays.day, points: findPlays.points, outOf: findPlays.outOf, answers: findPlays.answers }).from(findPlays).where(eq(findPlays.memberId, memberId)).orderBy(desc(findPlays.day)).limit(400),
  ]);
  const asked = itemsOfDay(items, day);
  const thumbs = await itemThumbs(asked, categories);
  const now = mine.find((p) => p.day === day);
  return {
    day,
    items: asked.map((i) => ({ id: i.id, name: i.name, thumbUrl: thumbs.get(i.id) ?? null, place: i.place })),
    places,
    board: board.map(({ id, ...p }) => ({ ...p, me: id === memberId })),
    mine: now ? { points: now.points, outOf: now.outOf, answers: now.answers } : null,
    streak: streak(mine.map((p) => p.day), day),
  };
}

// For the Inventory home's box: whether today's round is played.
export async function findSummary(memberId: string): Promise<{ played: { points: number; outOf: number } | null }> {
  const [row] = await db.select({ points: findPlays.points, outOf: findPlays.outOf }).from(findPlays).where(and(eq(findPlays.memberId, memberId), eq(findPlays.day, today())));
  return { played: row ?? null };
}

// Keeps a finished round. The points are counted here, from the places as they are now; a second round on the
// same day (another tab) doesn't replace the first.
export async function keepPlay(memberId: string, answers: { item: string; place: string | null }[], seconds: number): Promise<{ error?: string }> {
  const { items, zone } = await findable();
  const place = new Map(items.map((i) => [i.id, i.place]));
  const real = answers.filter((a) => place.has(a.item));
  if (!real.length) return { error: "These items moved meanwhile. Open the page again." };
  await db
    .insert(findPlays)
    .values({ memberId, day: today(), answers: real, points: real.reduce((n, a) => n + pointsFor(a.place, place.get(a.item)!, zone), 0), outOf: real.length * RIGHT, seconds })
    .onConflictDoNothing();
  return {};
}
