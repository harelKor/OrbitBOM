import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { categoryOf, getCategory } from "./categories";
import { moveStock, type MoveCtx } from "./moves";

// Lending parts to other teams (Inventory → Lending, Harel 2026-12-04). A lend's items leave the
// shelf as "lent" moves and come back one by one as "returned" ones, always through moveStock, so
// the shelf count, the item's history and Recent actions all see them.

const { lends, lendItems, inventoryItems, inventoryMoves } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A shelf item (`variantId`: the variant to take from first), or a custom part that isn't on the
// shelf: only its name, no stock moves (Harel, 2026-12-04).
export type LendPick = { itemId: string; count: number; variantId?: string | null } | { name: string; count: number; imagePath?: string | null };
export type LendFields = { team: string; lentOn: string; returnBy: string | null; note: string | null; contactId: string | null };

// Items that can't be lent: a fraction item (Raw Stock sheets, pieces) and a PC station (its stock
// is its PCs, which a move would delete).
export async function unlendable(itemIds: string[]): Promise<Map<string, string>> {
  const [cats, rows] = await Promise.all([
    listCategories(),
    itemIds.length ? db.select({ id: inventoryItems.id, name: inventoryItems.name, category: inventoryItems.category, station: inventoryItems.station }).from(inventoryItems).where(inArray(inventoryItems.id, itemIds)) : [],
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  for (const id of itemIds) {
    const item = byId.get(id);
    if (!item) out.set(id, "One of those items was deleted.");
    else if (item.station) out.set(id, `${item.name} is a PC station and can't be lent.`);
    else if (getCategory(cats, categoryOf(item, cats))?.sheet) out.set(id, `${item.name} is cut into pieces and can't be lent.`);
  }
  return out;
}

// Takes each pick off the shelf and puts it on the lend. Only what was actually there leaves
// (moveStock never goes below zero); an item already out on this lend just grows. Returns how many
// items went.
async function takeOut(tx: Tx, lendId: string, picks: LendPick[], ctx: MoveCtx): Promise<number> {
  let taken = 0;
  for (const pick of picks) {
    if ("name" in pick) {
      await tx.insert(lendItems).values({ lendId, itemId: null, name: pick.name, imagePath: pick.imagePath ?? null, count: pick.count });
      taken++;
      continue;
    }
    const batchId = randomUUID();
    await moveStock(tx, { itemId: pick.itemId, delta: -pick.count, reason: "lent", variantId: pick.variantId }, { ...ctx, batchId });
    // What left, per variant it came off (an item with variants can give from several), so each
    // goes back where it came from.
    const moves = await tx.select({ delta: inventoryMoves.delta, variantId: inventoryMoves.variantId }).from(inventoryMoves).where(eq(inventoryMoves.batchId, batchId));
    const out = moves.filter((m) => m.delta < 0);
    if (!out.length) continue;
    const open = await tx
      .select()
      .from(lendItems)
      .where(and(eq(lendItems.lendId, lendId), eq(lendItems.itemId, pick.itemId), isNull(lendItems.returnedAt)))
      .for("update");
    for (const m of out) {
      const variantId = m.variantId ?? null;
      const row = open.find((r) => r.variantId === variantId);
      if (row) await tx.update(lendItems).set({ count: row.count - m.delta }).where(eq(lendItems.id, row.id));
      else await tx.insert(lendItems).values({ lendId, itemId: pick.itemId, count: -m.delta, variantId });
    }
    taken++;
  }
  return taken;
}

export class NothingToLend extends Error {
  constructor() {
    super("None of those items has anything on the shelf to lend.");
  }
}

export async function createLend(fields: LendFields, picks: LendPick[], ctx: MoveCtx & { memberId: string }) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.insert(lends).values({ ...fields, createdBy: ctx.memberId }).returning({ id: lends.id });
    const taken = await takeOut(tx, lend.id, picks, ctx);
    // Nothing was on the shelf: no empty lend is left behind.
    if (!taken) throw new NothingToLend();
    return { id: lend.id, taken };
  });
}

export async function addToLend(lendId: string, picks: LendPick[], ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return null;
    return takeOut(tx, lendId, picks, ctx);
  });
}

export async function updateLend(lendId: string, fields: LendFields) {
  const rows = await db.update(lends).set(fields).where(eq(lends.id, lendId)).returning({ id: lends.id });
  return rows.length > 0;
}

// Puts one lent item (or, without `itemRowId`, everything still out on the lend) back on the
// shelf, on the variant it came off.
export async function returnLent(tx: Tx, lendId: string, itemRowId: string | null, ctx: MoveCtx) {
  const rows = await tx
    .select()
    .from(lendItems)
    .where(and(eq(lendItems.lendId, lendId), isNull(lendItems.returnedAt), itemRowId ? eq(lendItems.id, itemRowId) : undefined))
    .orderBy(asc(lendItems.createdAt))
    .for("update");
  const batchId = randomUUID();
  for (const row of rows) {
    if (row.itemId) await moveStock(tx, { itemId: row.itemId, delta: row.count, reason: "returned", variantId: row.variantId }, { ...ctx, batchId });
    await tx.update(lendItems).set({ returnedAt: new Date() }).where(eq(lendItems.id, row.id));
  }
  return rows.length;
}

// A returned item's Back to lent (Harel, 2026-12-04): it leaves the shelf again onto the same lend,
// as much as the shelf has. Nothing there: refused, and the item stays returned.
export async function lendAgain(lendId: string, itemRowId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(lendItems)
      .where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId), isNotNull(lendItems.returnedAt)))
      .for("update");
    if (!row) return false;
    if (!row.itemId) {
      await tx.update(lendItems).set({ returnedAt: null }).where(eq(lendItems.id, row.id));
      return true;
    }
    await tx.delete(lendItems).where(eq(lendItems.id, row.id));
    if (!(await takeOut(tx, lendId, [{ itemId: row.itemId, count: row.count, variantId: row.variantId }], ctx))) throw new NothingToLend();
    return true;
  });
}

// An item's × on the open lend (Harel, 2026-12-04): it leaves the lend. Still out, it goes back
// on the shelf first; a lend left with no items goes too. Returns null when the row is gone, else
// whether the lend went with it.
export async function removeLent(lendId: string, itemRowId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return null;
    const [row] = await tx.select({ id: lendItems.id, imagePath: lendItems.imagePath }).from(lendItems).where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId)));
    if (!row) return null;
    await returnLent(tx, lendId, itemRowId, ctx);
    await tx.delete(lendItems).where(eq(lendItems.id, itemRowId));
    const [left] = await tx.select({ id: lendItems.id }).from(lendItems).where(eq(lendItems.lendId, lendId)).limit(1);
    if (!left) await tx.delete(lends).where(eq(lends.id, lendId));
    // The caller deletes a custom part's photo once this commits.
    return { lendGone: !left, imagePath: row.imagePath };
  });
}

// A custom part's photo, added or changed on the open lend. Returns the photo it replaced (or null),
// or false when the row isn't a custom part on this lend.
export async function setLentPhoto(lendId: string, itemRowId: string, key: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ imagePath: lendItems.imagePath })
      .from(lendItems)
      .where(and(eq(lendItems.id, itemRowId), eq(lendItems.lendId, lendId), isNull(lendItems.itemId)))
      .for("update");
    if (!row) return false as const;
    await tx.update(lendItems).set({ imagePath: key }).where(eq(lendItems.id, itemRowId));
    return row.imagePath;
  });
}

// A lend made by mistake: whatever is still out goes back on the shelf, then the lend is gone.
export async function deleteLend(lendId: string, ctx: MoveCtx) {
  return db.transaction(async (tx) => {
    const [lend] = await tx.select({ id: lends.id }).from(lends).where(eq(lends.id, lendId)).for("update");
    if (!lend) return false;
    await returnLent(tx, lendId, null, ctx);
    await tx.delete(lends).where(eq(lends.id, lendId));
    return true;
  });
}
