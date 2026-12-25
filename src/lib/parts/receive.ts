import "server-only";
import { randomUUID } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { COTS_IN_ROUTE, COTS_IN_STOCK, COTS_ORDERED, ORDER_STATUSES } from "@/config/cots";
import { moveStock } from "@/lib/inventory/moves";
import { shareOut } from "@/lib/orders/share";
import { orderStatus } from "@/lib/status";
import { amountToOrder, applyEachPartChanges, itemForArrival, type Made } from "./apply";
import type { PartChanges } from "./changes";
import { closeOrder, orderCard, splitArrival } from "./orderHistory";

// An order arriving, counted (audit 2026-11-25 ORD-6, built 2026-12-25). Before, an order arrived
// whole or not at all: with 6 of 10 in the box, either 4 pieces that don't exist reached the shelf
// or the 6 that do stayed "In Route". What's here goes on the shelf now, and the rest is, as the
// member says: still coming (stays In Route), to buy again (back on the Order List), or not needed.
export type Rest = "coming" | "again" | "drop";
// One order line: its parts (the same part in several systems), how many came, and how many the
// page said were ordered (`expect`), so two phones counting the same box can't both add it.
export type ReceiveLine = { ids: string[]; got: number; expect: number; rest: Rest };

const { parts } = schema;
const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];

class Refused extends Error {}

export async function receiveOrders(lines: ReceiveLine[], memberId: string | null): Promise<{ error: string } | { batchId: string; shelved: number }> {
  const batchId = randomUUID();
  const ctx = { memberId, via: "ui" as const, batchId };
  try {
    const shelved = await db.transaction(async (tx) => {
      // Locked in id order, as every part edit does, so two counts wait for each other.
      const all = [...new Set(lines.flatMap((l) => l.ids))];
      const rows = await tx.select().from(parts).where(inArray(parts.id, all)).orderBy(asc(parts.id)).for("update");
      const byId = new Map(rows.map((r) => [r.id, r]));
      const made: Made[] = [];
      const edits: { id: string; changes: PartChanges }[] = [];
      let total = 0;
      for (const line of lines) {
        const members = line.ids.map((id) => byId.get(id));
        if (members.some((m) => !m)) throw new Refused("One of these orders was deleted. The page is up to date now.");
        const list = members as (typeof parts.$inferSelect)[];
        if (list.some((m) => !ORDERING.includes(orderStatus(m)))) throw new Refused("Someone already counted one of these in. The page is up to date now.");
        const amounts: number[] = [];
        for (const m of list) amounts.push(m.orderQty ?? (m.classification === "cots" && m.inventoryItemId ? await amountToOrder(tx, m) : Math.max(0, m.quantity - m.stockCount)));
        const ordered = amounts.reduce((n, a) => n + a, 0);
        if (ordered !== line.expect) throw new Refused("One of these orders changed while you were counting. Look at it again and save.");
        const got = shareOut(line.got, amounts);
        total += line.got;
        for (const [i, m] of list.entries()) {
          const missing = amounts[i] - got[i];
          // All of it, or the rest isn't needed: the order is done, with what came.
          if (missing <= 0 || line.rest === "drop") {
            edits.push({ id: m.id, changes: { status: COTS_IN_STOCK, orderQty: got[i] } });
            continue;
          }
          // Some of it: those pieces go on the shelf now, and the amount still to come is what's missing.
          let extra: PartChanges = {};
          if (got[i] > 0) {
            let itemId = m.classification === "cots" ? m.inventoryItemId : null;
            if (!itemId && m.classification === "cots") {
              itemId = await itemForArrival(tx, m, made, ctx);
              if (itemId) extra = { inventoryItemId: itemId };
            }
            if (itemId) {
              await moveStock(tx, { itemId, delta: got[i], reason: "received", partId: m.id }, ctx);
              // Its own count from before it had an item is on the shelf too now, as on a full arrival.
              if (extra.inventoryItemId && m.stockCount > 0) await moveStock(tx, { itemId, delta: m.stockCount, reason: "counted", partId: m.id }, ctx);
            } else extra = { add: { stockCount: got[i] } };
          }
          const to = line.rest === "coming" ? COTS_IN_ROUTE : COTS_ORDERED;
          const card = line.rest === "again" ? await orderCard(tx, m.id) : null;
          await applyEachPartChanges(
            [{ id: m.id, changes: { ...extra, ...(orderStatus(m) !== to && { status: to }), orderQty: missing, ...(line.rest === "again" && { cotsDeliveryDate: null }) } }],
            { ...ctx, tx },
          );
          if (line.rest === "again") await closeOrder(tx, card, got[i]);
          else if (got[i] > 0) await splitArrival(tx, m, got[i]);
        }
      }
      if (edits.length) await applyEachPartChanges(edits, { ...ctx, tx });
      return total;
    });
    return { batchId, shelved };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
}

// Where each item lives, for "Put them here" once an order is counted in.
export async function placesOfParts(ids: string[]) {
  const { inventoryItems } = schema;
  return db
    .select({ partId: parts.id, itemId: inventoryItems.id, name: inventoryItems.name, locationId: inventoryItems.locationId })
    .from(parts)
    .innerJoin(inventoryItems, eq(inventoryItems.id, parts.inventoryItemId))
    .where(inArray(parts.id, ids));
}
