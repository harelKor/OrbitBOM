import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { COTS_IN_STOCK, COTS_ORDERED } from "@/config/cots";
import { OLD_FOLDER } from "@/config/robotFolders";
import type { db } from "@/db";
import { schema } from "@/db";
import { usageOf } from "@/lib/data/inventory";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { coveredWhileWaiting } from "@/lib/inventory/usage";
import { orderStatus } from "@/lib/status";
import { planPartUpdate } from "./changes";
import { raisedSinceOrder } from "./raised";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Pick<typeof db, "select">;
const { parts, partHistory, robots, systems } = schema;

export type RestRow = { partId: string; field: string; oldValue: unknown; newValue: unknown };

// CAD asks for more of a bought part than there is: the rest goes back to the Order List when its shelf
// can't cover it. `short`: In Stock parts → how many of their units are their own (`had`). Two ways here:
// CAD raised a part that was In Stock (sync/applyBom.ts, Harel 2026-12-29), or raised it while its order was
// on its way, and that order has now arrived (parts/apply.ts, Harel 2026-12-31).
// The ones it had stay its own (taken), so it orders only what's missing; a part with no item keeps
// them as its own count, which arriving puts on its new item's shelf. A sheet item's share isn't known,
// and a robot in the Old folder isn't counted: those stay as they are.
export async function orderTheRest(tx: Tx, short: Map<string, number>, now: Date): Promise<{ history: RestRow[]; sent: { partId: string; more: number }[] }> {
  const history: RestRow[] = [];
  const sent: { partId: string; more: number }[] = [];
  if (!short.size) return { history, sent };
  const found = await tx
    .select({ part: parts, folder: robots.folder })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(and(inArray(parts.id, [...short.keys()]), isNull(parts.removedFromCadAt)));
  const rows = found.flatMap((r) => (r.folder === OLD_FOLDER || r.part.restock || r.part.classification !== "cots" || orderStatus(r.part) !== COTS_IN_STOCK ? [] : [r.part]));
  const { items, cats, usage } = await usageOf([...new Set(rows.flatMap((r) => r.inventoryItemId ?? []))], tx);
  for (const part of rows) {
    const had = short.get(part.id)!;
    const item = items.find((i) => i.id === part.inventoryItemId);
    if (item && (item.station || getCategory(cats, categoryOf(item, cats))?.sheet)) continue;
    const covered = item ? coveredWhileWaiting(usage.get(item.id)?.parts ?? [], item.inStock, short).get(part.id) : Math.max(part.stockCount, had);
    if (covered === undefined || covered >= part.quantity) continue;
    const { set, history: changed } = planPartUpdate(part, { status: COTS_ORDERED, orderQty: null, ...(item ? { takenQty: had } : { stockCount: covered }) }, "sync");
    await tx.update(parts).set({ ...set, cotsInStockAt: null, cotsClearedAt: null, stageAt: now, statusAt: now }).where(eq(parts.id, part.id));
    history.push(...changed.map((h) => ({ partId: part.id, ...h })));
    sent.push({ partId: part.id, more: part.quantity - covered });
  }
  return { history, sent };
}

// How much CAD raised each of these parts since its order's amount was decided (raised.ts).
export async function raisedOf(exec: Exec, list: { id: string; quantity: number; orderQty: number | null }[]): Promise<Map<string, number>> {
  const set = list.filter((p) => p.orderQty != null && p.quantity > p.orderQty);
  if (!set.length) return new Map();
  const rows = await exec
    .select({ partId: partHistory.partId, field: partHistory.field, oldValue: partHistory.oldValue, newValue: partHistory.newValue, via: partHistory.via, batchId: partHistory.batchId, at: partHistory.at })
    .from(partHistory)
    .where(and(inArray(partHistory.partId, set.map((p) => p.id)), inArray(partHistory.field, ["quantity", "orderQty"])));
  return new Map(set.map((p) => [p.id, raisedSinceOrder(p, rows.filter((r) => r.partId === p.id))] as const).filter(([, n]) => n > 0));
}
