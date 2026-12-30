import "server-only";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import type { db } from "@/db";
import { schema } from "@/db";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { restockShort, usageOf } from "@/lib/data/inventory";

// The server's side of an order's amount (orderAmount in lib/cots.ts, which the pages show): what is
// kept at In Route, what arrives and what Order History says all come from here (2026-12-25).

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof schema.parts.$inferSelect;
const { partHistory, inventoryMoves } = schema;

// How many a part orders right now with no typed amount: for a card Inventory sent to refill the
// shelf, what the item still misses of its whole need less what its other cards already order;
// else the part's quantity less what the shelf covers (its own count with no item, or a sheet
// item: a part's share of a sheet isn't known) and what a refill order on its way brings for it.
export async function amountToOrder(tx: Tx, part: Part): Promise<number> {
  const itemId = part.inventoryItemId;
  if (!itemId) return Math.max(0, part.quantity - part.stockCount);
  const { usage, items, cats } = await usageOf([itemId], tx);
  const [item] = items;
  const u = usage.get(itemId);
  if (part.restock) return item ? restockShort(item, u?.need ?? 0, (u?.onOrder ?? 0) - (u?.orderOf.get(part.id) ?? 0)) : 0;
  const sheet = !!item && !!getCategory(cats, categoryOf(item, cats))?.sheet;
  return Math.max(0, part.quantity - (sheet ? part.stockCount : (u?.coveredOf.get(part.id) ?? 0) + (u?.coming.get(part.id) ?? 0)));
}

export const orderAmountNow = async (tx: Tx, part: Part) => part.orderQty ?? (await amountToOrder(tx, part));

// How many of the part's order are on the shelf already, counted in one by one (the card's "+") or
// with a box of it, since its status last changed. "−" gives back at most these.
export async function countedIn(tx: Tx, partId: string): Promise<number> {
  const [last] = await tx
    .select({ at: partHistory.at, batchId: partHistory.batchId })
    .from(partHistory)
    .where(and(eq(partHistory.partId, partId), eq(partHistory.field, "designState")))
    .orderBy(desc(partHistory.at))
    .limit(1);
  const moves = await tx
    .select({ delta: inventoryMoves.delta, batchId: inventoryMoves.batchId })
    .from(inventoryMoves)
    .where(and(eq(inventoryMoves.partId, partId), inArray(inventoryMoves.reason, ["received", "used", "counted"]), last ? gte(inventoryMoves.at, last.at) : undefined))
    .orderBy(asc(inventoryMoves.at));
  // What a status change took back off the shelf isn't a piece counted out.
  return moves.reduce((n, m) => (m.batchId === last?.batchId && m.delta < 0 ? n : Math.max(0, n + m.delta)), 0);
}

// Refused: "How many arrived?" was answered for an amount that isn't what is on its way any more
// (someone else answered it first), so the same box is never put on the shelf twice.
export class OrderChangedError extends Error {}
