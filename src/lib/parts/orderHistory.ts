import "server-only";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import type { db } from "@/db";
import { schema } from "@/db";
import { cotsStatusOf } from "@/config/cots";
import { siteOf } from "@/lib/cots";
import { restockShort, usageOf } from "@/lib/data/inventory";
import { isBought, orderStatus } from "@/lib/status";

// The COTS Order History cards (Harel, 2026-11-02). A COTS part's status move records its order:
// going In Route opens a card, reaching Arrived or In Stock dates its arrival. A move undone
// within a day takes the card back; after a day the card stays and the next move starts a new one.
// A part bought as its Process 1 records its order the same way, from its order status (Harel,
// 2026-11-20): it has no inventory item of its own, so its card has none.

const { cotsOrderHistory } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof schema.parts.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
type Stage = "lower" | "route" | "arrived";

// Arrived is checked by name too, so this works before and after it joins COTS_STATUSES.
function stageOf(part: Part): Stage {
  if (part.classification === "cots" && part.designState === "Arrived") return "arrived";
  const s = part.classification === "cots" ? cotsStatusOf(part.designState) : orderStatus(part);
  if (s === "In Route") return "route";
  if (s === "In Stock" || (s as string) === "Arrived") return "arrived";
  return "lower"; // Not Started, Released, In Order List, Seen
}

const within = (at: Date | null, now: Date) => !!at && now.getTime() - at.getTime() < DAY_MS;

export async function recordOrderHistory(tx: Tx, before: Part, after: Part) {
  if (!isBought(after)) return;
  const from = isBought(before) ? stageOf(before) : "lower";
  const to = stageOf(after);
  if (from === to) return;
  const now = new Date();
  const mine = eq(cotsOrderHistory.partId, after.id);

  // The newest card still waiting to arrive.
  const openCard = async () =>
    (
      await tx
        .select()
        .from(cotsOrderHistory)
        .where(and(mine, isNull(cotsOrderHistory.dismissedAt), isNotNull(cotsOrderHistory.inRouteAt), isNull(cotsOrderHistory.arrivedAt)))
        .orderBy(desc(cotsOrderHistory.inRouteAt))
        .limit(1)
    )[0];

  // The name the order pages show (Harel, 2026-11-20): its own there, else its item's, else the part's.
  const itemId = after.classification === "cots" ? after.inventoryItemId : null;
  const itemName = !after.orderName && itemId ? (await tx.select({ name: schema.inventoryItems.name }).from(schema.inventoryItems).where(eq(schema.inventoryItems.id, itemId)))[0]?.name : undefined;
  // What was ordered (orderAmount in lib/cots.ts): the amount typed on the order pages, else a
  // card Inventory sent orders what its item misses now, else the part's quantity.
  const amount = after.orderQty ?? (after.restock && itemId ? await restockAmount(tx, itemId) : after.quantity);
  const card = (inRouteAt: Date | null, arrivedAt: Date | null) => {
    const link = after.cotsLinks[0];
    return {
      // A made part's item is its material, not what was bought.
      inventoryItemId: itemId,
      partId: after.id,
      name: after.orderName ?? itemName ?? after.displayName ?? after.onshapeName ?? "Unnamed part",
      quantity: amount,
      unitPrice: after.unitPrice,
      vendor: link ? siteOf(link) : null,
      productUrl: link?.url ?? null,
      inRouteAt,
      arrivedAt,
    };
  };

  if (from === "arrived") {
    // Back from Arrived / In Stock: within a day the arrival is taken back.
    const [last] = await tx
      .select()
      .from(cotsOrderHistory)
      .where(and(mine, isNotNull(cotsOrderHistory.arrivedAt)))
      .orderBy(desc(cotsOrderHistory.arrivedAt))
      .limit(1);
    if (!last || !within(last.arrivedAt, now)) return;
    if (!last.inRouteAt || (to === "lower" && within(last.inRouteAt, now))) {
      await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, last.id));
    } else {
      await tx.update(cotsOrderHistory).set({ arrivedAt: null }).where(eq(cotsOrderHistory.id, last.id));
    }
    return;
  }

  if (to === "route") {
    // from === "lower": a new order is on its way.
    await tx.insert(cotsOrderHistory).values(card(now, null));
    return;
  }

  if (to === "arrived") {
    const open = await openCard();
    if (open) await tx.update(cotsOrderHistory).set({ arrivedAt: now }).where(eq(cotsOrderHistory.id, open.id));
    else await tx.insert(cotsOrderHistory).values(card(null, now));
    return;
  }

  // from === "route", to === "lower": an order sent by mistake goes away within a day.
  const open = await openCard();
  if (open && within(open.inRouteAt, now)) await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, open.id));
}

// Part of an order arrived (lib/parts/receive.ts, 2026-12-25): its open card splits in two, the
// pieces that are here dated today and the rest still on its way.
export async function splitArrival(tx: Tx, part: Part, got: number) {
  const now = new Date();
  const [open] = await tx
    .select()
    .from(cotsOrderHistory)
    .where(and(eq(cotsOrderHistory.partId, part.id), isNull(cotsOrderHistory.dismissedAt), isNotNull(cotsOrderHistory.inRouteAt), isNull(cotsOrderHistory.arrivedAt)))
    .orderBy(desc(cotsOrderHistory.inRouteAt))
    .limit(1);
  if (!open) return;
  const { id, createdAt, ...card } = open;
  void createdAt;
  await tx.update(cotsOrderHistory).set({ quantity: Math.max(0, open.quantity - got) }).where(eq(cotsOrderHistory.id, id));
  await tx.insert(cotsOrderHistory).values({ ...card, quantity: got, arrivedAt: now });
}

// The newest card of an order, as it is before its rest goes back to be bought.
export async function orderCard(tx: Tx, partId: string) {
  const [card] = await tx
    .select()
    .from(cotsOrderHistory)
    .where(and(eq(cotsOrderHistory.partId, partId), isNull(cotsOrderHistory.dismissedAt)))
    .orderBy(desc(cotsOrderHistory.createdAt))
    .limit(1);
  return card ?? null;
}

// The rest isn't coming: the order's card ends with what came, whatever the status move did to it.
export async function closeOrder(tx: Tx, card: typeof cotsOrderHistory.$inferSelect | null, got: number) {
  if (!card) return;
  await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, card.id));
  if (got > 0) await tx.insert(cotsOrderHistory).values({ ...card, quantity: got, arrivedAt: card.arrivedAt ?? new Date() });
}

// A partial arrival undone: the newest arrived card joins the open one it was split from.
export async function joinArrival(tx: Tx, partId: string) {
  const cards = await tx.select().from(cotsOrderHistory).where(and(eq(cotsOrderHistory.partId, partId), isNotNull(cotsOrderHistory.inRouteAt))).orderBy(desc(cotsOrderHistory.createdAt));
  const arrived = cards.find((c) => c.arrivedAt);
  if (!arrived) return;
  const open = cards.find((c) => !c.arrivedAt && c.inRouteAt!.getTime() === arrived.inRouteAt!.getTime());
  if (open) {
    await tx.update(cotsOrderHistory).set({ quantity: open.quantity + arrived.quantity }).where(eq(cotsOrderHistory.id, open.id));
    await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, arrived.id));
  } else await tx.update(cotsOrderHistory).set({ arrivedAt: null }).where(eq(cotsOrderHistory.id, arrived.id));
}

// What an item still misses of its whole need (the bigger of Needed for Season and the robots'),
// or of its New need when that's more.
async function restockAmount(tx: Tx, itemId: string) {
  const { items, usage } = await usageOf([itemId], tx);
  const item = items[0];
  const u = usage.get(itemId);
  return item ? restockShort(item, u?.need ?? 0, u?.onOrder ?? 0) : 0;
}
