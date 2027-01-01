import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { BEFORE_IN_ROUTE, COTS_RELEASED, cotsStatusOf } from "@/config/cots";
import { db, schema } from "@/db";
import { restockShort, usageOf } from "@/lib/data/inventory";
import { categoryOf } from "@/lib/inventory/categories";
import { isOpenOrder, newestOpenOrders, type OpenOrder } from "@/lib/inventory/season";
import { applyPartChanges } from "@/lib/parts/apply";
import { inOrders } from "@/lib/parts/onOrder";
import { pushPartEventsLater } from "@/lib/push/events";

const { parts, inventoryItems } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type OrderItem = Pick<typeof inventoryItems.$inferSelect, "id" | "name" | "cotsLinks" | "price" | "category">;

// The item's order already on its way, or a new General card on Released that refills the shelf.
// Two quick presses: the item stays locked until the first card is in, so the second finds it.
export async function openOrNewOrder(
  tx: Tx,
  item: OrderItem,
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
  return { order: await newOrder(tx, item, quantity, memberId, orderQty), made: true };
}

async function newOrder(tx: Tx, item: OrderItem, quantity: number, memberId: string, orderQty: number | null): Promise<OpenOrder> {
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
  // The card is made already Released, so no status change tells whoever orders (2027-01-01).
  pushPartEventsLater([{ kind: "order", partId: card.id, systemId: null, robotId: null, name: item.name }], memberId);
  return { partId: card.id, status: COTS_RELEASED };
}

// The orders that refill a Raw Stock item's shelf and haven't arrived, and how many pieces they
// bring. A robot's own card for the item isn't one: what it buys is its part's, unless CAD removed the
// part since: then it's the shelf's (its pieces count, but it isn't a card to order more on).
type StockItem = Parameters<typeof restockShort>[0] & { id: string };
export async function stockOnOrder(items: StockItem[], exec: Pick<typeof db, "select"> = db): Promise<Map<string, { pieces: number; cards: { partId: string; status: string; pieces: number }[] }>> {
  const out = new Map<string, { pieces: number; cards: { partId: string; status: string; pieces: number }[] }>();
  if (!items.length) return out;
  const cards = await exec
    .select({ partId: parts.id, itemId: parts.inventoryItemId, designState: parts.designState, systemId: parts.systemId, restock: parts.restock, quantity: parts.quantity, orderQty: parts.orderQty, removed: parts.removedFromCadAt })
    .from(parts)
    .where(and(inArray(parts.inventoryItemId, items.map((i) => i.id)), inOrders(), eq(parts.classification, "cots")));
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const c of cards) {
    const status = cotsStatusOf(c.designState);
    if (!isOpenOrder({ status, systemId: c.systemId, restock: c.restock }) || (c.systemId && !c.restock && !c.removed)) continue;
    // As the order pages count it (orderAmount in lib/cots.ts).
    const pieces = c.orderQty ?? (c.restock ? restockShort(byId.get(c.itemId!)!, 0) : c.quantity);
    const has = out.get(c.itemId!) ?? { pieces: 0, cards: [] };
    has.pieces += pieces;
    if (!c.removed) has.cards.push({ partId: c.partId, status, pieces });
    out.set(c.itemId!, has);
  }
  return out;
}

// The Raw stock planner's Order: `count` more full pieces (Harel, 2026-12-24). A card nobody bought
// yet orders that many more; one already on its way stays as it is, beside a new card. `seen`: the
// pieces on order the member's page counted with; when that changed since, nothing is ordered, so
// two people reading the same page don't order it twice.
export async function orderPieces(itemId: string, count: number, seen: number, memberId: string): Promise<{ error: string } | { made: boolean }> {
  return db.transaction(async (tx) => {
    await tx.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.id, itemId)).for("update");
    const { items, cats } = await usageOf([itemId], tx);
    const item = items[0];
    if (!item) return { error: "Unknown item." };
    const now = (await stockOnOrder([item], tx)).get(itemId);
    if ((now?.pieces ?? 0) !== seen) return { error: "The orders for this changed since the page loaded. Look at the new number and order again." };
    const card = now?.cards.find((c) => c.status === COTS_RELEASED || (BEFORE_IN_ROUTE as string[]).includes(c.status));
    if (card) await applyPartChanges([card.partId], { orderQty: card.pieces + count }, { memberId, via: "ui", tx });
    else await newOrder(tx, { ...item, category: categoryOf(item, cats) }, count, memberId, count);
    return { made: !card };
  });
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
