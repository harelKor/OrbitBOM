"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { orderPieces } from "@/lib/inventory/restock";
import { SIZE_KEY } from "@/lib/inventory/stock";
import { requireCapability } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";

// The Raw stock planner's piece size for one stock group, kept for the whole team. Merged into the
// column (jsonb ||), so two people choosing for different groups don't overwrite each other.
export async function setRawStockSize(robotId: string, groupKey: string, size: string): Promise<{ error?: string }> {
  await requireCapability("work");
  if (!isUuid(robotId) || !groupKey || groupKey.length > 200 || !SIZE_KEY.test(size) || size[0] === "f") return { error: "That size can't be saved." };
  await db
    .update(schema.robots)
    .set({ rawStockSizes: sql`${schema.robots.rawStockSizes} || ${JSON.stringify({ [groupKey]: size })}::jsonb` })
    .where(eq(schema.robots.id, robotId));
  return {};
}

// Orders full pieces of a Raw Stock item from its planner card. `seen`: the pieces on order the page
// counted with. The page is read again either way, so a refusal shows the new numbers.
export async function orderRawStock(itemId: string, count: number, seen: number): Promise<{ error?: string; message?: string }> {
  const member = await requireCapability("work");
  if (!isUuid(itemId) || !Number.isInteger(count) || count < 1 || count > 999 || !Number.isFinite(seen)) return { error: "That amount can't be ordered." };
  const res = await orderPieces(itemId, count, seen, member.id);
  revalidatePath("/robots", "layout");
  if ("error" in res) return res;
  revalidatePath("/inventory");
  revalidatePath("/cots", "layout");
  return { message: `Sent ${count} to Orders.` };
}
