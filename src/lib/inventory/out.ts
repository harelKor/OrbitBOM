import "server-only";
import { db } from "@/db";
import { usageOf } from "@/lib/data/inventory";
import type { OpenOrder } from "@/lib/inventory/season";
import { categoryOf, getCategory } from "./categories";
import { heldUnits } from "./counting";
import type { MoveCtx } from "./moves";
import { orderMaterial } from "./restock";
import { countShelf } from "./take";
import { storedVariants } from "./variants";

// "We're out" (Harel, 2027-01-01): whoever finds a shelf empty says so with one button. Production week of
// 2026 started without 6.7 mm plate, and the cart refuses anything the shelf doesn't need on paper (glue,
// blades). The count goes to what only systems have, and what's missing is ordered, one at least.
export type OutAnswer = { name: string; made: boolean; quantity: number; order: OpenOrder };

export async function runOut(itemId: string, ctx: MoveCtx & { memberId: string }): Promise<OutAnswer | null> {
  return db.transaction(async (tx) => {
    const { items, usage, cats } = await usageOf([itemId], tx);
    const item = items[0];
    if (!item || item.station) return null; // a PC station's stock is its PCs
    const sheet = !!getCategory(cats, categoryOf(item, cats))?.sheet;
    // Nothing is in the drawer, so none of the systems' units are either. Variants are counted one by one.
    if (!storedVariants(item.variants).length && item.inStock > 0) {
      const gone = Object.fromEntries(heldUnits({ sheet, usage: usage.get(itemId) }).map((u) => [u.key, false]));
      await countShelf(tx, itemId, 0, ctx, { answer: gone });
    }
    const sent = await orderMaterial(tx, itemId, ctx.memberId);
    return sent && { name: sent.name, made: sent.made, quantity: sent.quantity, order: sent.order };
  });
}
