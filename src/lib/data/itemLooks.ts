import "server-only";
import { and, desc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { MAX_LEARNED, type ItemLooks } from "@/lib/recognize/looks";

// The looks Scan compares the camera with (lib/recognize/looks.ts): read when Scan opens, added to by
// members' browsers. Nothing here is a photo.

const { itemLooks, inventoryItems } = schema;

export async function listItemLooks(): Promise<ItemLooks[]> {
  const rows = await db
    .select({ itemId: itemLooks.itemId, source: itemLooks.source, picture: itemLooks.picture, looks: itemLooks.looks })
    .from(itemLooks)
    .orderBy(desc(itemLooks.createdAt));
  const by = new Map<string, ItemLooks>();
  for (const r of rows) {
    const item = by.get(r.itemId) ?? { itemId: r.itemId, picture: null, looks: "", learned: [] };
    if (r.source === "picture") Object.assign(item, { picture: r.picture, looks: r.looks });
    else item.learned.push(r.looks);
    by.set(r.itemId, item);
  }
  return [...by.values()];
}

// An item's own picture, read again when the picture changed.
export async function savePictureLooks(rows: { itemId: string; picture: string; looks: string }[], memberId: string) {
  const live = await db.select({ id: inventoryItems.id }).from(inventoryItems).where(inArray(inventoryItems.id, rows.map((r) => r.itemId)));
  const known = new Set(live.map((r) => r.id));
  const keep = [...new Map(rows.filter((r) => known.has(r.itemId)).map((r) => [r.itemId, r])).values()];
  if (!keep.length) return 0;
  await db
    .insert(itemLooks)
    .values(keep.map((r) => ({ ...r, source: "picture" as const, createdBy: memberId })))
    .onConflictDoUpdate({
      target: itemLooks.itemId,
      targetWhere: sql`source = 'picture'`,
      set: { picture: sql`excluded.picture`, looks: sql`excluded.looks`, createdBy: sql`excluded.created_by`, createdAt: sql`now()` },
    });
  return keep.length;
}

// A part taken as this item from a scan: what the camera saw of it. The newest few are kept.
export async function learnLooks(itemId: string, looks: string, memberId: string) {
  return db.transaction(async (tx) => {
    const [item] = await tx.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.id, itemId)).for("key share");
    if (!item) return false;
    await tx.insert(itemLooks).values({ itemId, source: "scan", looks, createdBy: memberId });
    const mine = and(eq(itemLooks.itemId, itemId), eq(itemLooks.source, "scan"));
    const newest = await tx.select({ id: itemLooks.id }).from(itemLooks).where(mine).orderBy(desc(itemLooks.createdAt), desc(itemLooks.id)).limit(MAX_LEARNED);
    await tx.delete(itemLooks).where(and(mine, notInArray(itemLooks.id, newest.map((r) => r.id))));
    return true;
  });
}
