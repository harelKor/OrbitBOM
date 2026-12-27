import "server-only";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LendKind } from "@/db/schema";
import { cachedQuery } from "./cache";

const { lends, lendItems, members } = schema;

// One lent item: its row on the lend (`id`), the inventory item (null: a custom part, `name`), how
// many went and when it came back (null: still out).
export type LentItem = { id: string; itemId: string | null; name: string | null; imagePath: string | null; count: number; returnedAt: string | null; madeForIt: boolean };
export type Lend = {
  id: string;
  team: string;
  direction: "out" | "in"; // in: lent to us (Harel, 2026-12-17)
  kind: LendKind; // "use": taken for something else, which `team` names (Harel, 2026-12-27)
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
    list.push({ id: i.id, itemId: i.itemId, name: i.name, imagePath: i.imagePath, count: i.count, returnedAt: i.returnedAt?.toISOString() ?? null, madeForIt: i.madeForIt });
    byLend.set(i.lendId, list);
  }
  return rows.map((l) => ({
    id: l.id,
    team: l.team,
    direction: l.direction === "in" ? ("in" as const) : ("out" as const),
    kind: l.kind,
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

// What each item has out on lends (`lent`) and in from other teams (`borrowed`): the count, and
// the lend it went on first (its "lent" / "borrowed" tag opens that one).
export type ItemLent = { count: number; lendId: string };
export async function lentByItem(): Promise<{ lent: Map<string, ItemLent>; borrowed: Map<string, ItemLent> }> {
  const rows = await cachedQuery(
    db
      .select({ itemId: lendItems.itemId, lendId: lendItems.lendId, count: lendItems.count, direction: lends.direction })
      .from(lendItems)
      .innerJoin(lends, eq(lends.id, lendItems.lendId))
      .where(and(isNull(lendItems.returnedAt), isNotNull(lendItems.itemId)))
      .orderBy(asc(lendItems.createdAt)),
    ["lend_items", "lends"],
  );
  const lent = new Map<string, ItemLent>();
  const borrowed = new Map<string, ItemLent>();
  for (const r of rows) {
    if (!r.itemId) continue;
    const out = r.direction === "in" ? borrowed : lent;
    const had = out.get(r.itemId);
    out.set(r.itemId, { count: (had?.count ?? 0) + r.count, lendId: had?.lendId ?? r.lendId });
  }
  return { lent, borrowed };
}

// The members a lend's contact is picked from.
export async function memberOptions(): Promise<MemberOption[]> {
  return cachedQuery(db.select({ id: members.id, name: members.name }).from(members).orderBy(asc(members.name)), ["members"]);
}
