import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { BEFORE_IN_ROUTE, COTS_ARRIVED, COTS_IN_ROUTE, COTS_IN_STOCK, ORDER_STATUSES } from "@/config/cots";
import type { db } from "@/db";
import { schema } from "@/db";
import { isBought, orderStatus } from "@/lib/status";
import { amountToOrder } from "./orderAmount";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Part = typeof schema.parts.$inferSelect;
const { partHistory } = schema;
const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];
const ON_THE_WAY: string[] = [COTS_IN_ROUTE, COTS_ARRIVED];

// The order amounts a CAD change has to write down or let go, worked out before anything is saved:
// - a part that leaves keeps what it ordered up to now, as its need is gone from here on;
// - one on its way whose quantity changes keeps what was bought, so that is what arrives;
// - one that comes back before it was bought follows its need again, if the amount was only kept here.
export async function keptAmounts(tx: Tx, moves: { part: Part; leaves?: boolean; returns?: boolean; quantity?: number }[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  for (const { part, leaves, returns, quantity } of moves) {
    if (!isBought(part)) continue;
    const status = orderStatus(part);
    if (returns && part.orderQty != null && (BEFORE_IN_ROUTE as string[]).includes(status)) {
      const [last] = await tx
        .select({ via: partHistory.via, was: partHistory.oldValue, now: partHistory.newValue })
        .from(partHistory)
        .where(and(eq(partHistory.partId, part.id), eq(partHistory.field, "orderQty")))
        .orderBy(desc(partHistory.at))
        .limit(1);
      if (last?.via === "sync" && last.was == null && last.now === part.orderQty) out.set(part.id, null);
    }
    if (part.orderQty != null) continue;
    const gone = leaves && !part.removedFromCadAt && ORDERING.includes(status);
    const moved = !leaves && !part.removedFromCadAt && quantity !== undefined && quantity !== part.quantity && ON_THE_WAY.includes(status);
    if (!gone && !moved) continue;
    const amount = await amountToOrder(tx, part);
    if (amount > 0) out.set(part.id, amount);
  }
  return out;
}
