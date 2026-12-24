import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { COTS_RELEASED, cotsStatusOf } from "@/config/cots";
import { db, schema } from "@/db";
import { restockShort, usageOf } from "@/lib/data/inventory";
import { categoryOf } from "@/lib/inventory/categories";
import { newestOpenOrders, type OpenOrder } from "@/lib/inventory/season";

const { parts, inventoryItems } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// The item's order already on its way, or a new General card on Released that refills the shelf.
// Two quick presses: the item stays locked until the first card is in, so the second finds it.
export async function openOrNewOrder(
  tx: Tx,
  item: Pick<typeof inventoryItems.$inferSelect, "id" | "name" | "cotsLinks" | "price" | "category">,
  quantity: number,
  memberId: string,
  orderQty: number | null = null, // typed amount, when the shelf's own need doesn't ask for that many
): Promise<{ order: OpenOrder; made: boolean }> {
  await tx.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.id, item.id)).for("update");
  const cards = await tx
    .select({ partId: parts.id, designState: parts.designState, systemId: parts.systemId, restock: parts.restock, at: parts.createdAt })
    .from(parts)
    .where(and(eq(parts.inventoryItemId, item.id), isNull(parts.removedFromCadAt), eq(parts.classification, "cots")));
  const open = newestOpenOrders(cards.map((c) => ({ ...c, itemId: item.id, status: cotsStatusOf(c.designState) }))).get(item.id);
  if (open) return { order: open, made: false };
  const [card] = await tx
    .insert(parts)
    .values({
      systemId: null,
      robotId: null,
      isManual: true,
      displayName: item.name,
      classification: "cots",
      classSource: "manual",
      inventoryItemId: item.id,
      cotsLinks: item.cotsLinks,
      unitPrice: item.price,
      cotsCategory: item.category,
      quantity,
      orderQty,
      restock: true,
      designState: COTS_RELEASED,
      stageAt: new Date(), // arrives in COTS Released (src/lib/seen.ts)
      lastModifiedBy: memberId,
    })
    .returning({ id: parts.id });
  return { order: { partId: card.id, status: COTS_RELEASED }, made: true };
}

// Orders a material the shop has run out of, for a part that waits for it (Harel, 2026-12-24): what
// the item misses of its need, and at least one (how much of a sheet or tube a part takes isn't
// known, so those can miss nothing).
export async function orderMaterial(tx: Tx, itemId: string, memberId: string) {
  const { items, cats, usage } = await usageOf([itemId], tx);
  const item = items[0];
  if (!item) return null;
  const u = usage.get(itemId);
  const short = restockShort(item, u?.need ?? 0, u?.onOrder ?? 0);
  const quantity = Math.max(short, 1);
  const sent = await openOrNewOrder(tx, { ...item, category: categoryOf(item, cats) }, quantity, memberId, short ? null : quantity);
  return { ...sent, name: item.name, quantity };
}
