import "server-only";
import { and, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { db } from "@/db";
import { schema } from "@/db";
import { COTS_ORDERED, cotsStatusOf } from "@/config/cots";
import { siteOf } from "@/lib/cots";
import { isBought, orderStatus } from "@/lib/status";
import { orderAmountNow } from "./orderAmount";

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

// `amount`: what was ordered, worked out before the move was saved. `extra`: how many came on top of
// it. `undo`: a change taken back.
export async function recordOrderHistory(tx: Tx, before: Part, after: Part, { amount: known, extra = 0, undo = false }: { amount?: number; extra?: number; undo?: boolean } = {}) {
  if (!isBought(after)) return;
  let from = isBought(before) ? stageOf(before) : "lower";
  let to = stageOf(after);
  // An order that arrived with CAD wanting more ends In Order List for the rest (orderRest.ts). Undoing
  // that takes back an arrival, not a new order; undoing the undo is that arrival again.
  if (undo && from === "lower" && restCameBack(before, after)) from = "arrived";
  else if (undo && to === "lower" && restCameBack(after, before)) to = "arrived";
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
  // What was ordered, the same amount the order pages show (orderAmount in lib/cots.ts).
  const amount = known ?? (from === "lower" && to === "arrived" && restCameBack(after, before) ? before.orderQty! : from === "lower" ? await orderAmountNow(tx, after) : (after.orderQty ?? after.quantity));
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
    const cards = await tx
      .select()
      .from(cotsOrderHistory)
      .where(and(mine, isNotNull(cotsOrderHistory.arrivedAt)))
      .orderBy(desc(cotsOrderHistory.arrivedAt));
    // Undo of the first of two boxes: that box's card is on its way again, not the last one's.
    const last = (undo && to === "route" && after.orderQty !== before.orderQty && cards.find((c) => c.quantity === after.orderQty)) || cards[0];
    if (!last || !within(last.arrivedAt, now)) return;
    // Undo of an arrival of more than was ordered: the card says what was ordered again.
    const came = before.orderQty ?? (restCameBack(before, after) ? last.quantity : null);
    const more = undo && came != null && after.orderQty != null ? Math.max(0, came - after.orderQty) : 0;
    if (!last.inRouteAt || (to === "lower" && within(last.inRouteAt, now))) {
      await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, last.id));
    } else {
      await tx.update(cotsOrderHistory).set({ arrivedAt: null, quantity: last.quantity - more }).where(eq(cotsOrderHistory.id, last.id));
    }
    return;
  }

  // A cancelled order of a part CAD removed (cancelRemovedOrder), brought back: its own card is back.
  if (undo && from === "lower" && after.removedFromCadAt) {
    const [hidden] = await tx.select().from(cotsOrderHistory).where(and(mine, isNotNull(cotsOrderHistory.dismissedAt), isNull(cotsOrderHistory.arrivedAt))).orderBy(desc(cotsOrderHistory.dismissedAt)).limit(1);
    if (hidden && within(hidden.dismissedAt, now)) {
      await tx.update(cotsOrderHistory).set({ dismissedAt: null, ...(to === "arrived" && { arrivedAt: now }) }).where(eq(cotsOrderHistory.id, hidden.id));
      return;
    }
  }

  if (to === "route") {
    // from === "lower": a new order is on its way.
    await tx.insert(cotsOrderHistory).values(card(now, null));
    return;
  }

  if (to === "arrived") {
    // Undo of a failed QA that ordered it again: the arrival's card never left.
    if (undo && from === "lower" && (await failedSinceArrival(tx, after.id))) return;
    const open = await openCard();
    if (open) await tx.update(cotsOrderHistory).set({ arrivedAt: now, quantity: open.quantity + extra }).where(eq(cotsOrderHistory.id, open.id));
    else await tx.insert(cotsOrderHistory).values(card(null, now));
    return;
  }

  // from === "route", to === "lower": an order sent by mistake goes away within a day.
  const open = await openCard();
  if (open && within(open.inRouteAt, now)) await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, open.id));
}

// Whether going from `b` to `a` takes back an arrival whose rest went back to the Order List: what the
// part held of it falls, and the order has its amount again.
export const restCameBack = (b: Part, a: Part) => (b.takenQty > a.takenQty || b.stockCount > a.stockCount) && (stageOf(a) !== "lower" || (b.orderQty == null && a.orderQty != null));

// A removed part's order was cancelled: its card, if it's still on its way, leaves Order History.
export async function dismissOpenOrder(tx: Tx, partId: string) {
  await tx.update(cotsOrderHistory).set({ dismissedAt: new Date() }).where(and(eq(cotsOrderHistory.partId, partId), isNull(cotsOrderHistory.dismissedAt), isNotNull(cotsOrderHistory.inRouteAt), isNull(cotsOrderHistory.arrivedAt)));
}

// Some of an order came: its card splits into what arrived now and what is still on its way.
export async function splitOrder(tx: Tx, part: Part, came: number) {
  const [card] = await tx
    .select()
    .from(cotsOrderHistory)
    .where(and(eq(cotsOrderHistory.partId, part.id), isNull(cotsOrderHistory.dismissedAt), isNotNull(cotsOrderHistory.inRouteAt)))
    .orderBy(sql`${cotsOrderHistory.arrivedAt} desc nulls first`, desc(cotsOrderHistory.inRouteAt))
    .limit(1);
  // An arrival from another day is that order's own card.
  if (!card || (card.arrivedAt && !within(card.arrivedAt, new Date()))) return;
  await tx.update(cotsOrderHistory).set({ quantity: part.orderQty ?? 0, arrivedAt: null }).where(eq(cotsOrderHistory.id, card.id));
  const { id: _id, ...rest } = card;
  void _id;
  await tx.insert(cotsOrderHistory).values({ ...rest, quantity: came, arrivedAt: new Date() });
}

// Undo of a part delivery: its two cards are one again.
export async function joinOrder(tx: Tx, part: Part, back: number) {
  const cards = await tx.select().from(cotsOrderHistory).where(and(eq(cotsOrderHistory.partId, part.id), isNotNull(cotsOrderHistory.inRouteAt))).orderBy(desc(cotsOrderHistory.arrivedAt));
  const open = cards.find((c) => !c.arrivedAt);
  const came = open && cards.find((c) => c.arrivedAt && c.quantity === back && c.inRouteAt!.getTime() === open.inRouteAt!.getTime());
  if (!open || !came) return;
  await tx.delete(cotsOrderHistory).where(eq(cotsOrderHistory.id, came.id));
  await tx.update(cotsOrderHistory).set({ quantity: open.quantity + back }).where(eq(cotsOrderHistory.id, open.id));
}

async function failedSinceArrival(tx: Tx, partId: string) {
  const { qaChecks } = schema;
  const [fail] = await tx.select({ at: qaChecks.createdAt, outcome: qaChecks.outcome }).from(qaChecks).where(eq(qaChecks.partId, partId)).orderBy(desc(qaChecks.createdAt)).limit(1);
  if (fail?.outcome !== COTS_ORDERED) return false;
  const [card] = await tx.select({ at: cotsOrderHistory.arrivedAt }).from(cotsOrderHistory).where(and(eq(cotsOrderHistory.partId, partId), isNotNull(cotsOrderHistory.arrivedAt))).orderBy(desc(cotsOrderHistory.arrivedAt)).limit(1);
  return !!card?.at && card.at <= fail.at;
}
