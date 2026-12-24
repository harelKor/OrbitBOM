import "server-only";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { listCategories } from "@/lib/data/categories";
import { categoryOf, getCategory } from "@/lib/inventory/categories";
import { orderMaterial } from "@/lib/inventory/restock";
import { applyEachPartChanges } from "./apply";
import { buyMaterialFirst } from "./buyFirst";
import type { PartChanges } from "./changes";

const { inventoryItems } = schema;

// A member's edit of parts, from the part's own fields or Bulk edit. Picking a Raw Stock material
// the shop keeps but has none of (Harel, 2026-12-24: "do that too") orders it and gives the parts
// COTS as Process 1, like a new material (buyFirst.ts). An edit that sets the type or processes
// itself is saved as it is, and so is a part that already had this material.
export async function applyMemberChanges(edits: { id: string; changes: PartChanges }[], memberId: string): Promise<{ message?: string }> {
  const itemId = edits.find((e) => e.changes.inventoryItemId)?.changes.inventoryItemId;
  const picked = itemId && edits.every(({ changes: c }) => c.classification === undefined && c.process1 === undefined && c.addedProcesses === undefined && c.status === undefined);
  if (!picked || !(await ranOut(itemId))) {
    await applyEachPartChanges(edits, { memberId, via: "ui" });
    return {};
  }
  return db.transaction(async (tx) => {
    let waiting = 0;
    await applyEachPartChanges(edits, {
      memberId,
      via: "ui",
      tx,
      adjust: (row, changes) => {
        const first = changes.inventoryItemId === itemId && row.inventoryItemId !== itemId ? buyMaterialFirst(row) : null;
        if (!first) return changes;
        waiting++;
        return { ...changes, ...first };
      },
    });
    if (!waiting) return {};
    const sent = await orderMaterial(tx, itemId, memberId);
    if (!sent) return {};
    return { message: sent.made ? `${sent.name} has run out: sent ${sent.quantity} to Released. COTS is Process 1 until it's here.` : `${sent.name} has run out and is already on order. COTS is Process 1 until it's here.` };
  });
}

async function ranOut(itemId: string): Promise<boolean> {
  const [item] = await db.select({ name: inventoryItems.name, category: inventoryItems.category, inStock: inventoryItems.inStock }).from(inventoryItems).where(eq(inventoryItems.id, itemId));
  if (!item || item.inStock > 0) return false;
  const cats = await listCategories();
  return getCategory(cats, categoryOf(item, cats))?.group === "consumables";
}
