import "server-only";
import { and, asc, desc, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { cachedQuery } from "./cache";

const { lends, lendItems, members } = schema;

// One lent item: its row on the lend (`id`), the inventory item (null: a custom part, `name`), how
// many went and when it came back (null: still out).
export type LentItem = { id: string; itemId: string | null; name: string | null; imagePath: string | null; count: number; returnedAt: string | null };
export type Lend = {
  id: string;
  team: string;
  lentOn: string; // YYYY-MM-DD
  returnBy: string | null;
  note: string | null;
  contactId: string | null;
  createdAt: string;
  items: LentItem[];
};
export type MemberOption = { id: string; name: string };

// Every lend, newest first, with its items in the order they went.
export async function listLends(): Promise<Lend[]> {
  const [rows, items] = await Promise.all([
    cachedQuery(db.select().from(lends).orderBy(desc(lends.lentOn), desc(lends.createdAt)), ["lends"]),
    cachedQuery(db.select().from(lendItems).orderBy(asc(lendItems.createdAt)), ["lend_items"]),
  ]);
  const byLend = new Map<string, LentItem[]>();
  for (const i of items) {
    const list = byLend.get(i.lendId) ?? [];
    list.push({ id: i.id, itemId: i.itemId, name: i.name, imagePath: i.imagePath, count: i.count, returnedAt: i.returnedAt?.toISOString() ?? null });
    byLend.set(i.lendId, list);
  }
  return rows.map((l) => ({
    id: l.id,
    team: l.team,
    lentOn: l.lentOn,
    returnBy: l.returnBy,
    note: l.note,
    contactId: l.contactId,
    createdAt: l.createdAt.toISOString(),
    items: byLend.get(l.id) ?? [],
  }));
}

// A lend is still out while any of its items is.
export const lendOpen = (lend: Pick<Lend, "items">) => lend.items.some((i) => !i.returnedAt);

// What each item has out on lends: the count, and the lend it went on first (its "lent" tag opens
// that one).
export type ItemLent = { count: number; lendId: string };
export async function lentByItem(): Promise<Map<string, ItemLent>> {
  const rows = await cachedQuery(
    db.select({ itemId: lendItems.itemId, lendId: lendItems.lendId, count: lendItems.count }).from(lendItems).where(and(isNull(lendItems.returnedAt), isNotNull(lendItems.itemId))).orderBy(asc(lendItems.createdAt)),
    ["lend_items"],
  );
  const out = new Map<string, ItemLent>();
  for (const r of rows) {
    if (!r.itemId) continue;
    const had = out.get(r.itemId);
    out.set(r.itemId, { count: (had?.count ?? 0) + r.count, lendId: had?.lendId ?? r.lendId });
  }
  return out;
}

// The members a lend's contact is picked from.
export async function memberOptions(): Promise<MemberOption[]> {
  return cachedQuery(db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name)), ["members"]);
}
